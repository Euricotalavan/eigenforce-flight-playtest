/* Pure coordinate rules. No rendering, clock, physics, or browser dependency. */
(function (root) {
  'use strict';
  const copy = points => points.map(({ x, y }) => ({ x, y }));
  function transform(point, operator) {
    if (operator === 'Stretch') return { x: 1.5 * point.x, y: point.y };
    if (operator === 'Shear') return { x: point.x + 0.75 * point.y, y: point.y };
    throw new Error('Unknown operator: ' + operator);
  }
  const createState = points => ({ cores: copy(points), history: [], relay: 0 });
  function commit(state, operator, relays = [], field) {
    const cores = state.cores.map(point => transform(point, operator));
    const next = relays[state.relay];
    // Only the next mark can register, and only on a new landing of its assigned core.
    const stamped = next && cores.every(point => inside(point, field)) &&
      !hit(state.cores[next.core], next, field.receiverRadius) && hit(cores[next.core], next, field.receiverRadius);
    return {
      cores, relay: state.relay + (stamped ? 1 : 0),
      history: [...state.history, { cores: copy(state.cores), relay: state.relay, operator }]
    };
  }
  function undo(state) {
    if (!state.history.length) return state;
    const previous = state.history[state.history.length - 1];
    return { cores: copy(previous.cores), relay: previous.relay, history: state.history.slice(0, -1) };
  }
  const inside = (point, field) => Number.isFinite(point.x) && Number.isFinite(point.y) &&
    Math.abs(point.x) <= field.halfWidth && Math.abs(point.y) <= field.halfHeight;
  const hit = (point, receiver, radius) =>
    (point.x - receiver.x) ** 2 + (point.y - receiver.y) ** 2 <= radius ** 2;
  const cleared = (points, receivers, radius) => points.length === receivers.length &&
    points.length > 0 && points.every((point, index) => hit(point, receivers[index], radius));
  const routeCleared = (state, chamber, field) => state.relay === (chamber.relays?.length ?? 0) &&
    state.cores.every(point => inside(point, field)) && cleared(state.cores, chamber.receivers, field.receiverRadius);
  const api = { copy, transform, createState, commit, undo, inside, hit, cleared, routeCleared };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.P001Core = api;
})(globalThis);
