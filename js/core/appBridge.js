/**
 * Narrow bridge between ES modules and the legacy inline script state.
 */

const state = {
  getCurrentUser: () => null,
  getSelectedBitacora: () => null,
  getUserBitacoras: () => [],
  getSelectedStage: () => 'vege',
  getWorkspace: () => null,
  getMembers: () => [],
  showToast: (msg) => console.log('[toast]', msg),
  refreshUI: () => {},
  setSyncStatus: () => {}
};

export function registerBridge(partial) {
  Object.assign(state, partial || {});
}

export function bridge() {
  return state;
}

export function getCurrentUser() {
  return state.getCurrentUser();
}

export function getSelectedBitacora() {
  return state.getSelectedBitacora();
}

export function getWorkspace() {
  return state.getWorkspace();
}

export function showToast(message, type) {
  return state.showToast(message, type);
}

export function setSyncStatus(status) {
  return state.setSyncStatus(status);
}
