/* One disposable scene. Gameplay coordinates change only on commit / undo / reset. */
(function () {
  'use strict';
  const query = new URLSearchParams(window.location.search);
  const debug = query.get('debug') === '1';
  if (window.location.protocol === 'file:') {
    for (const link of document.querySelectorAll('.return-to-flight')) link.hidden = true;
  }
  document.getElementById('start-chamber-control').hidden = !debug;
  document.getElementById('chamber-navigation').hidden = !debug;
  const startForm = document.getElementById('start-form');
  for (const id of ['start-chamber', 'chamber-select']) {
    const select = document.getElementById(id);
    P001Chambers.chambers.forEach((chamber, index) => {
      const option = document.createElement('option');
      option.value = String(index); option.textContent = 'Chamber ' + (index + 1);
      select.appendChild(option);
    });
    select.value = '0';
  }
  const selectedIndex = select => {
    const index = Number(select.value);
    return Number.isInteger(index) && index >= 0 && index < P001Chambers.chambers.length ? index : 0;
  };
  startForm.addEventListener('submit', function startSession(event) {
  event.preventDefault();
  if (startForm.dataset.started || !startForm.reportValidity()) return;
  startForm.dataset.started = 'true';
  document.getElementById('start-screen').hidden = true;
  document.getElementById('session-view').hidden = false;
  const C = P001Core, { field, chambers, routes } = P001Chambers;
  const $ = id => document.getElementById(id);
  const canvas = $('field'), ctx = canvas.getContext('2d');
  const operatorButtons = { Stretch: $('stretch'), Shear: $('shear') };
  const log = new P001Telemetry(undefined, undefined, $('tester-id').value.trim() || null);
  const PREVIEW_MS = 260, MOVE_MS = 260, SETTLE_MS = 350, CLEAR_MS = 650, BOUNDARY_MS = 360;
  const UNIT = 78, CENTER = { x: canvas.width / 2, y: canvas.height / 2 };
  const CORE_COLORS = ['#e4e9ee', '#8fdded', '#c3b1ef'];
  const DEFAULT_HINT = '按住預覽，放開執行（鍵盤 1／2）。移出按鈕或按 Esc 取消。';
  const OP_HINT = { Stretch: '伸展：離中央直線越遠，移得越遠。', Shear: '傾移：上半場往右，下半場往左。' };
  const SHORT_OP = { Stretch: '伸', Shear: '傾' };
  const initialChamber = debug ? selectedIndex($('start-chamber')) : 0;
  let chamberIndex = initialChamber, run = 1, attempt = 1, actionCount = 0, visit = 0;
  let navigationMode = initialChamber === 0 ? 'sequential' : 'selected';
  const completedChambers = new Set(), completedRoutes = new Set();
  const routeAt = index => routes.find(route => route.chamber === index);
  let route = null, returnToFinish = false, endingIndex = null;
  const activeChamber = () => route || chambers[chamberIndex];
  let state, chamberStarted, phase = 'idle', preview = null, motion = null, resolveAt = 0;
  let gridOperator = null, gridAmount = 0, gridReturn = null, pulseAt = -Infinity;
  let soundContext = null;
  const ease = t => t * t * (3 - 2 * t);
  const clamp = t => Math.min(1, Math.max(0, t));
  const mix = (a, b, t) => a + (b - a) * t;
  const screen = p => ({ x: CENTER.x + p.x * UNIT, y: CENTER.y - p.y * UNIT });
  function record(event, data = {}) {
    return log.record(event, {
      run, chamber: chamberIndex + 1, attempt, visit, navigation_mode: navigationMode, route: route?.title ?? null,
      chamber_elapsed_ms: Math.round(performance.now() - chamberStarted),
      chamber_action_count: actionCount, ...data
    });
  }
  function sound(kind) {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!soundContext) soundContext = new Audio();
      if (soundContext.state === 'suspended') soundContext.resume().catch(() => {});
      const oscillator = soundContext.createOscillator(), gain = soundContext.createGain();
      const now = soundContext.currentTime, success = kind === 'success';
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(success ? 600 : kind === 'Stretch' ? 230 : 300, now);
      oscillator.frequency.exponentialRampToValueAtTime(success ? 900 : 190, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (success ? 0.22 : 0.15));
      oscillator.connect(gain); gain.connect(soundContext.destination);
      oscillator.start(now); oscillator.stop(now + 0.24);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    } catch { /* Sound is supplemental; blocked audio never changes gameplay. */ }
  }
  function updateControls() {
    for (const [operator, button] of Object.entries(operatorButtons)) {
      button.disabled = phase !== 'idle' || !activeChamber().operators.includes(operator) || (!!preview && preview.operator !== operator);
      button.setAttribute('aria-pressed', String(preview?.operator === operator));
    }
    $('undo').disabled = phase !== 'idle' || !!preview || !state.history.length;
    $('reset').disabled = phase !== 'idle' || !!preview;
    $('leave-route').disabled = phase !== 'idle' || !!preview;
    $('chamber-select').disabled = phase === 'ended';
    $('jump').disabled = phase === 'ended';
  }
  function updateReadout() {
    const chamber = activeChamber();
    const hits = state.cores.filter((point, i) => C.hit(point, chamber.receivers[i], field.receiverRadius)).length;
    $('alignment').textContent = `對準 ${hits}/${chamber.cores.length}`;
    $('relay-progress').hidden = !route;
    if (route) $('relay-progress').textContent = `接力 ${state.relay}/${route.relays.length}`;
    const recent = state.history.slice(-8).map(entry => SHORT_OP[entry.operator]).join(' › ');
    $('trail').textContent = recent ? `路線 ${state.history.length > 8 ? '… › ' : ''}${recent}` : '路線 —';
  }
  function beginChamber(index, variant = null) {
    chamberIndex = index; route = variant;
    attempt = 1; actionCount = 0; visit++; chamberStarted = performance.now();
    $('chamber').textContent = route ? `Chamber ${index + 1} · ${route.title}` : `Chamber ${index + 1} / ${chambers.length}`;
    $('objective').textContent = route ? '依編號讓同形核心停在接力點，再將所有核心送進接收器。' :
      '用同一次變換，把所有實心核心送進同形的空心接收器。';
    $('chamber-select').value = String(index);
    $('finish').hidden = true; $('play').hidden = false; $('copy').hidden = true;
    $('controls').hidden = false; $('hint').hidden = false; $('route-choice').hidden = true;
    $('leave-route').hidden = !route;
    $('leave-route').textContent = returnToFinish ? '返回結算' : '略過支線';
    resetState();
    record(route ? 'route_start' : 'chamber_start', {
      cores: state.cores, receivers: activeChamber().receivers, ...(route ? { relays: route.relays } : {})
    });
  }
  function resetState() {
    state = C.createState(activeChamber().cores);
    phase = 'idle'; preview = null; motion = null; gridReturn = null; resolveAt = 0;
    gridOperator = null; gridAmount = 0; pulseAt = -Infinity;
    $('status').textContent = ''; $('hint').textContent = DEFAULT_HINT;
    updateControls(); updateReadout();
  }
  function beginPreview(operator, source) {
    if (phase !== 'idle' || preview || !activeChamber().operators.includes(operator)) return false;
    // A cancelled preview may still be returning visually. A fresh preview starts at the neutral grid.
    motion = null; gridReturn = null; gridOperator = operator; gridAmount = 0;
    preview = { operator, source, start: performance.now() };
    $('hint').textContent = OP_HINT[operator] + ' 放開執行。';
    record('preview_start', { operator }); updateControls();
    return true;
  }
  function endPreview(commit, reason) {
    if (!preview) return;
    const held = preview, now = performance.now();
    const amount = ease(clamp((now - held.start) / PREVIEW_MS));
    preview = null; $('hint').textContent = DEFAULT_HINT;
    record(commit ? 'preview_end' : 'preview_cancel', {
      operator: held.operator, preview_duration_ms: Math.round(now - held.start), reason
    });
    if (!commit) {
      gridReturn = { start: now, amount }; updateControls(); return;
    }
    const before = C.copy(state.cores);
    const previousRelay = state.relay;
    state = C.commit(state, held.operator, route?.relays, field); actionCount++;
    phase = 'moving';
    motion = { from: before, to: C.copy(state.cores), start: now, gridStart: amount, previousRelay, undo: false, checked: false };
    record('transform', { operator: held.operator, from: before, to: state.cores, preview_duration_ms: Math.round(now - held.start) });
    sound(held.operator); updateControls();
  }
  for (const [operator, button] of Object.entries(operatorButtons)) {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault(); button.focus();
      if (beginPreview(operator, 'pointer:' + event.pointerId)) button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointerup', event => {
      if (preview?.source !== 'pointer:' + event.pointerId) return;
      const rect = button.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      endPreview(inside, inside ? 'release' : 'release_outside');
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        if (preview?.source === 'pointer:' + event.pointerId) endPreview(false, type);
      });
    }
    button.addEventListener('keydown', event => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (!event.repeat) beginPreview(operator, 'key:' + event.key);
    });
    button.addEventListener('keyup', event => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (preview?.source === 'key:' + event.key) endPreview(true, 'key_release');
    });
    button.addEventListener('blur', () => { if (preview?.operator === operator) endPreview(false, 'focus_lost'); });
    // Assistive click activation has no hold interval; ordinary mouse/key releases already committed.
    button.addEventListener('click', event => {
      if (event.detail === 0 && beginPreview(operator, 'accessible_click')) endPreview(true, 'accessible_click');
    });
  }
  const shortcuts = { '1': 'Stretch', '2': 'Shear' };
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') { endPreview(false, 'escape'); return; }
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.matches?.('input, textarea, select')) return;
    const operator = shortcuts[event.key];
    if (operator && !event.repeat && beginPreview(operator, 'shortcut:' + event.key)) event.preventDefault();
  });
  window.addEventListener('keyup', event => {
    if (preview?.source === 'shortcut:' + event.key) { event.preventDefault(); endPreview(true, 'key_release'); }
  });
  window.addEventListener('blur', () => endPreview(false, 'window_blur'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) endPreview(false, 'page_hidden');
    if (phase !== 'ended') record(document.hidden ? 'page_hidden' : 'page_visible');
  });
  $('undo').addEventListener('click', () => {
    if (phase !== 'idle' || preview || !state.history.length) return;
    const before = rollback(performance.now()); actionCount++;
    $('status').textContent = '已復原上一步。';
    record('undo', { from: before, to: state.cores, relay_progress: state.relay });
  });
  $('reset').addEventListener('click', () => {
    if (phase !== 'idle' || preview) return;
    actionCount++;
    record('reset', { from: state.cores, to: activeChamber().cores, reason: 'manual' });
    attempt++; resetState();
  });
  function rollback(now) {
    const before = C.copy(state.cores); state = C.undo(state);
    motion = { from: before, to: C.copy(state.cores), start: now, undo: true, checked: false };
    phase = 'moving'; gridOperator = null; gridAmount = 0; gridReturn = null;
    pulseAt = -Infinity; updateControls();
    return before;
  }
  function advanceMain() {
    if (chamberIndex < chambers.length - 1) beginChamber(chamberIndex + 1);
    else {
      endingIndex = chamberIndex;
      record('run_complete', { completed_chambers: [...completedChambers].sort((a, b) => a - b), all_chambers_completed: completedChambers.size === chambers.length });
      showFinish();
    }
  }
  function showFinish() {
    chamberIndex = endingIndex; route = null; returnToFinish = false; phase = 'final';
    const allCompleted = completedChambers.size === chambers.length;
    $('chamber').textContent = allCompleted ? '主線完成' : '本段測試完成';
    $('finish-title').textContent = allCompleted ? 'Chambers complete' : 'Test complete';
    $('finish-message').textContent = allCompleted ? '已完成全部 11 關主線。' : '本段關卡測試已結束。';
    const unlocked = routes.filter(item => completedChambers.has(item.chamber + 1));
    $('route-library').hidden = !unlocked.length;
    $('route-summary').textContent = `接力支線 ${completedRoutes.size}/${unlocked.length} · 可重試已解鎖的支線`;
    $('route-links').replaceChildren(...unlocked.map(item => {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = item.title + (completedRoutes.has(item.chamber) ? ' ✓' : '');
      button.addEventListener('click', () => {
        if (phase !== 'final') return;
        $('copy-panel').hidden = true; $('copy-status').textContent = '';
        returnToFinish = true; beginChamber(item.chamber, item); operatorButtons.Stretch.focus();
      });
      return button;
    }));
    $('play').hidden = true; $('finish').hidden = false; $('copy').hidden = false;
    $('replay').focus(); updateControls();
  }
  function offerRoute(item) {
    phase = 'choice'; updateControls();
    $('controls').hidden = true; $('hint').hidden = true; $('route-choice').hidden = false;
    $('route-offer').textContent = '同一個起點，新的終點。先在接力點停一次，再試著抵達。';
    $('try-route').textContent = '挑戰：' + item.title;
    $('next-chamber').focus();
  }
  $('try-route').addEventListener('click', () => {
    if (phase !== 'choice') return;
    beginChamber(chamberIndex, routeAt(chamberIndex)); operatorButtons.Stretch.focus();
  });
  $('next-chamber').addEventListener('click', () => {
    if (phase !== 'choice') return;
    advanceMain(); operatorButtons.Stretch.focus();
  });
  function leaveRoute() {
    if (returnToFinish) showFinish();
    else { advanceMain(); operatorButtons.Stretch.focus(); }
  }
  $('leave-route').addEventListener('click', () => {
    if (!route || phase !== 'idle') return;
    endPreview(false, 'leave_route'); record('route_exit'); leaveRoute();
  });
  $('replay').addEventListener('click', () => {
    if (phase !== 'final') return;
    record('replay'); run++;
    navigationMode = 'sequential'; completedChambers.clear(); completedRoutes.clear();
    returnToFinish = false; endingIndex = null;
    $('copy').hidden = true; $('copy-panel').hidden = true; $('copy-status').textContent = '';
    $('finish').hidden = true; $('play').hidden = false;
    beginChamber(0); operatorButtons.Stretch.focus();
  });
  $('jump').addEventListener('click', () => {
    if (!debug || phase === 'ended') return;
    const index = selectedIndex($('chamber-select'));
    endPreview(false, 'chamber_select');
    record('chamber_select', { from_chamber: chamberIndex + 1, to_chamber: index + 1, from: state.cores, phase });
    // A selected route is a new run; prior events remain available for export.
    run++; navigationMode = 'selected'; completedChambers.clear(); completedRoutes.clear();
    returnToFinish = false; endingIndex = null;
    $('copy').hidden = true; $('copy-panel').hidden = true; $('copy-status').textContent = '';
    $('finish').hidden = true; $('play').hidden = false;
    beginChamber(index); operatorButtons.Stretch.focus();
  });
  $('exit').addEventListener('click', () => {
    if (phase !== 'final') return;
    record('exit'); phase = 'ended';
    updateControls();
    $('finish-title').textContent = 'Session ended';
    $('finish-message').textContent = '本次實驗已結束。可複製或匯出紀錄，再關閉分頁。';
    $('replay').hidden = true; $('exit').hidden = true; $('route-library').hidden = true;
    $('copy').focus();
    if (soundContext) soundContext.close().catch(() => {});
  });
  $('export').addEventListener('click', () => {
    endPreview(false, 'export');
    record('export', { session_ended: phase === 'ended' });
    try {
      log.download();
      $('export-status').textContent = '已要求下載 JSON；請查看瀏覽器下載清單。';
    } catch {
      $('export-status').textContent = '下載未成功，請保持此頁開啟後再試。';
    }
  });
  $('copy').addEventListener('click', async () => {
    if (phase !== 'final' && phase !== 'ended') return;
    const copyingRun = run;
    record('copy_results', { session_ended: phase === 'ended' });
    const json = log.json();
    $('copy').disabled = true;
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(json);
      if (run !== copyingRun) return;
      $('copy-panel').hidden = true;
      $('copy-status').textContent = '已複製完整結果，可直接貼給 Human。';
    } catch {
      if (run !== copyingRun) return;
      $('results-text').value = json;
      $('copy-panel').hidden = false;
      $('copy-status').textContent = '請複製下方已選取的完整文字。';
      $('results-text').focus(); $('results-text').select();
    } finally {
      $('copy').disabled = false;
    }
  });
  function checkResult(now) {
    motion.checked = true;
    if (motion.undo) { updateReadout(); return; }
    const chamber = activeChamber();
    if (state.cores.some(point => !C.inside(point, field))) {
      phase = 'failure'; resolveAt = now + BOUNDARY_MS;
      record('boundary_failure', { cores: state.cores });
      $('status').textContent = '核心越界；只退回這一步。'; updateControls(); return;
    }
    updateReadout();
    const hits = state.cores.map((point, i) => C.hit(point, chamber.receivers[i], field.receiverRadius));
    const gainedRelay = state.relay > motion.previousRelay;
    const newHit = hits.some((hit, i) => hit && !C.hit(motion.from[i], chamber.receivers[i], field.receiverRadius));
    if (gainedRelay) record('relay_hit', { relay_index: state.relay, cores: state.cores });
    if (hits.some(Boolean)) record('receiver_hit', { cores: hits.flatMap((hit, i) => hit ? [i + 1] : []) });
    if (gainedRelay || newHit) { pulseAt = now; sound('success'); }
    if (C.routeCleared(state, chamber, field)) {
      if (route) completedRoutes.add(chamberIndex);
      else completedChambers.add(chamberIndex + 1);
      phase = 'clear'; resolveAt = now + CLEAR_MS;
      record(route ? 'route_complete' : 'chamber_complete', { cores: state.cores, relay_progress: state.relay });
      $('status').textContent = route ? '接力完成！' : 'Chamber Cleared'; updateControls();
    } else {
      $('status').textContent = hits.every(Boolean) ? '核心已對準，但還缺接力點。試著復原改走另一條路。' :
        gainedRelay ? `接力點 ${state.relay} 已啟動。` : '';
    }
  }
  function update(now) {
    if (preview) gridAmount = ease(clamp((now - preview.start) / PREVIEW_MS));
    else if (motion) {
      const elapsed = now - motion.start;
      gridAmount = motion.undo ? 0 : elapsed < MOVE_MS ? mix(motion.gridStart, 1, ease(clamp(elapsed / MOVE_MS))) : 1 - ease(clamp((elapsed - MOVE_MS) / 170));
      if (phase === 'moving' && elapsed >= MOVE_MS && !motion.checked) checkResult(now);
      if (phase === 'moving' && elapsed >= SETTLE_MS) { phase = 'idle'; updateControls(); }
      if (elapsed > 1000) motion = null;
    } else if (gridReturn) {
      gridAmount = gridReturn.amount * (1 - ease(clamp((now - gridReturn.start) / PREVIEW_MS)));
      if (now - gridReturn.start >= PREVIEW_MS) { gridReturn = null; gridAmount = 0; }
    }
    if (phase === 'failure' && now >= resolveAt) {
      const before = rollback(now);
      record('boundary_rollback', { reason: 'boundary', from: before, to: state.cores, relay_progress: state.relay });
    } else if (phase === 'clear' && now >= resolveAt) {
      if (route) leaveRoute();
      else if (routeAt(chamberIndex)) offerRoute(routeAt(chamberIndex));
      else advanceMain();
    }
  }
  function line(a, b) {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  function shape(point, radius, index, fill) {
    ctx.beginPath();
    if (index === 1) {
      ctx.moveTo(point.x, point.y - radius); ctx.lineTo(point.x + radius, point.y);
      ctx.lineTo(point.x, point.y + radius); ctx.lineTo(point.x - radius, point.y); ctx.closePath();
    } else if (index === 2) {
      // Third pair: square inscribed in the same logical tolerance circle.
      const half = radius * Math.SQRT1_2;
      ctx.rect(point.x - half, point.y - half, 2 * half, 2 * half);
    } else ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    if (fill) ctx.fill(); else ctx.stroke();
  }
  function gridPoint(point) {
    const transformed = gridOperator ? C.transform(point, gridOperator) : point;
    return screen({ x: mix(point.x, transformed.x, gridAmount), y: point.y });
  }
  function draw(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#171717'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const corner = screen({ x: -field.halfWidth, y: field.halfHeight });
    const w = 2 * field.halfWidth * UNIT, h = 2 * field.halfHeight * UNIT;
    const gridExtent = Math.ceil((field.halfWidth + 0.75 * field.halfHeight) * 2) / 2;
    ctx.fillStyle = '#1d1d1d'; ctx.fillRect(corner.x, corner.y, w, h);
    ctx.save(); ctx.beginPath(); ctx.rect(corner.x, corner.y, w, h); ctx.clip();
    for (let x = -gridExtent; x <= gridExtent; x += 0.5) {
      ctx.strokeStyle = x === 0 ? '#707070' : Number.isInteger(x) ? '#414141' : '#303030';
      ctx.lineWidth = x === 0 ? 1.5 : 1;
      line(gridPoint({ x, y: -field.halfHeight }), gridPoint({ x, y: field.halfHeight }));
    }
    for (let y = -field.halfHeight; y <= field.halfHeight; y += 0.5) {
      ctx.strokeStyle = y === 0 ? '#707070' : Number.isInteger(y) ? '#414141' : '#303030';
      ctx.lineWidth = y === 0 ? 1.5 : 1;
      line(gridPoint({ x: -gridExtent, y }), gridPoint({ x: gridExtent, y }));
    }
    ctx.restore();
    ctx.lineWidth = phase === 'failure' ? 3 + 2 * Math.sin(now / 60) ** 2 : 1.5;
    ctx.strokeStyle = phase === 'failure' ? '#f49b7b' : '#777'; ctx.strokeRect(corner.x, corner.y, w, h);
    // The pivot, field boundary and receivers never use gridPoint().
    ctx.lineWidth = 1; ctx.strokeStyle = '#bbb';
    line({ x: CENTER.x - 7, y: CENTER.y }, { x: CENTER.x + 7, y: CENTER.y });
    line({ x: CENTER.x, y: CENTER.y - 7 }, { x: CENTER.x, y: CENTER.y + 7 });
    ctx.fillStyle = '#aaa'; ctx.font = '11px system-ui'; ctx.fillText('0', CENTER.x + 10, CENTER.y + 17);
    const movement = motion ? ease(clamp((now - motion.start) / MOVE_MS)) : 1;
    const shown = motion ? motion.from.map((from, i) => ({ x: mix(from.x, motion.to[i].x, movement), y: mix(from.y, motion.to[i].y, movement) })) : state.cores;
    const pulse = clamp((now - pulseAt) / 700);
    const chamber = activeChamber();
    if (route) {
      const progress = motion && !motion.checked && !motion.undo ? motion.previousRelay : state.relay;
      route.relays.forEach((relay, i) => {
        const p = screen(relay), done = i < progress;
        ctx.save();
        ctx.globalAlpha = i > progress ? 0.58 : 1;
        ctx.fillStyle = '#232421'; ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#f8c780'; ctx.lineWidth = 2;
        if (!done) ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = CORE_COLORS[relay.core]; shape(p, 8, relay.core, false);
        ctx.fillStyle = '#f8c780'; ctx.font = '700 21px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(done ? `${i + 1}✓` : String(i + 1), p.x, p.y - 23);
        ctx.restore();
      });
    }
    chamber.receivers.forEach((receiver, index) => {
      const p = screen(receiver), occupied = movement === 1 && phase !== 'failure' && C.hit(state.cores[index], receiver, field.receiverRadius);
      ctx.save(); ctx.strokeStyle = CORE_COLORS[index]; ctx.globalAlpha = occupied ? 1 : 0.72;
      ctx.lineWidth = occupied ? 3 : 2;
      shape(p, 11, index, false);
      if (occupied && pulse < 1) {
        ctx.globalAlpha = 1 - pulse;
        shape(p, 11 + 20 * pulse, index, false);
      }
      ctx.restore();
    });
    if (motion) {
      const fade = 1 - clamp((now - motion.start - MOVE_MS) / 600);
      ctx.save(); ctx.globalAlpha = fade * 0.7; ctx.strokeStyle = '#aaa'; ctx.lineWidth = 1.5;
      motion.from.forEach((from, index) => {
        const a = screen(from), b = screen(shown[index]);
        line(a, b); shape(a, 3.5, index, false);
        if (Math.hypot(b.x - a.x, b.y - a.y) > 20) {
          const direction = Math.atan2(b.y - a.y, b.x - a.x);
          line(b, { x: b.x - 9 * Math.cos(direction - 0.4), y: b.y - 9 * Math.sin(direction - 0.4) });
          line(b, { x: b.x - 9 * Math.cos(direction + 0.4), y: b.y - 9 * Math.sin(direction + 0.4) });
        }
      }); ctx.restore();
    }
    shown.forEach((point, index) => {
      const p = screen(point);
      ctx.fillStyle = CORE_COLORS[index]; shape(p, 6, index, true);
    });
  }
  function frame(now) {
    if (phase !== 'ended') {
      update(now);
      if (phase !== 'final') draw(now);
      requestAnimationFrame(frame);
    }
  }
  chamberStarted = performance.now();
  record('session_start', { start_chamber: initialChamber + 1 });
  if (initialChamber !== 0) record('chamber_select', { from_chamber: null, to_chamber: initialChamber + 1, reason: 'start' });
  if (query.get('ohmygamePlaytest') === '1') {
    globalThis.__OHMYGAME_PLAYTEST__ = { snapshot: () => ({
      chamber: chamberIndex + 1, route: route?.title ?? null, phase, preview: preview?.operator ?? null,
      cores: C.copy(state.cores), moves: state.history.map(entry => entry.operator), relays: state.relay,
      completed: [...completedChambers], routesCompleted: [...completedRoutes].map(index => index + 1)
    }) };
  }
  beginChamber(initialChamber); operatorButtons.Stretch.focus(); requestAnimationFrame(frame);
  });
})();
