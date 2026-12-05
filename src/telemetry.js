(function (root) {
  'use strict';
  class Telemetry {
    constructor(clock = () => performance.now(), wallClock = () => new Date().toISOString(), testerId = null) {
      this.clock = clock;
      this.wallClock = wallClock;
      this.started = clock();
      this.sessionId = wallClock();
      this.testerId = testerId;
      this.events = [];
    }
    record(event, data = {}) {
      const row = {
        ...JSON.parse(JSON.stringify(data)),
        sequence: this.events.length + 1,
        event,
        timestamp: this.wallClock(),
        elapsed_ms: Math.round(this.clock() - this.started)
      };
      this.events.push(row);
      return row;
    }
    json() {
      return JSON.stringify({
        prototype: 'Eigenforce P-002', schema_version: 1, session_id: this.sessionId,
        distribution: 'P-002 Extended + Relay Routes', tester_id: this.testerId,
        guide: {
          language: '事件使用英文固定名稱；以下為閱讀說明。',
          chamber: '關卡 1–11；run 從 1 起，Replay 或選關時增加；visit 識別每次進關。',
          navigation_mode: 'sequential=從第一關開始的流程；selected=指定關卡測試。chamber_select 記錄 from_chamber / to_chamber，不代表通關。',
          run_complete: '到達最後一關終點；all_chambers_completed 表示本輪是否真的完成全部關卡，completed_chambers 列出本輪完成的關卡。',
          elapsed_ms: '開啟頁面後的毫秒數；1000 ms = 1 秒。',
          chamber_elapsed_ms: '本輪進入此關後的時間，包含 Undo、Reset、越界及切換分頁時間。',
          chamber_action_count: '這次進關或支線已接受的變換、Undo、手動 Reset 次數；不含預覽和自動退回。',
          route: 'null 為主線；支線以名稱區分，完成不計入主線通關數。',
          preview_duration_ms: '按住預覽的時間；preview_cancel 不執行變換。',
          from_to: 'from / to 為實際執行前後座標；陣列順序對應同形 core 與 receiver。',
          events: 'transform=執行；undo=回上一步；reset=手動重置；boundary_failure=越界；boundary_rollback=越界後退回一步；chamber_complete=主線通關；route_start/relay_hit/route_complete/route_exit=支線開始/接力/完成/略過；replay=重玩；exit=結束；export=要求匯出。',
          caution: '操作紀錄不能單獨證明 prediction 或樂趣；請配合真人觀察。'
        },
        events: this.events
      }, null, 2);
    }
    download() {
      const blob = new Blob([this.json()], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'p002-telemetry-' + this.sessionId.replace(/[:.]/g, '-') + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  }
  if (typeof module === 'object' && module.exports) module.exports = Telemetry;
  else root.P001Telemetry = Telemetry;
})(globalThis);
