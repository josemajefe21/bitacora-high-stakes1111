/** Injectable clock for deterministic tests. */

let nowFn = () => new Date();

export function now() {
  return nowFn();
}

export function setClock(fn) {
  nowFn = typeof fn === 'function' ? fn : () => new Date();
}

export function resetClock() {
  nowFn = () => new Date();
}

export function serverTimestamp(firebaseNs) {
  return firebaseNs.firestore.FieldValue.serverTimestamp();
}
