export const WORKSPACE_ID_CANNAVITAL = 'cannavital';

export const MEMBER_ACCESS = {
  ADMIN: 'admin',
  MEMBER: 'member',
  OBSERVER: 'observer'
};

export const MEMBER_STATUS = {
  ACTIVE: 'active',
  INVITED: 'invited',
  DISABLED: 'disabled'
};

export function canWrite(access) {
  return access === MEMBER_ACCESS.ADMIN || access === MEMBER_ACCESS.MEMBER;
}

export function canAdmin(access) {
  return access === MEMBER_ACCESS.ADMIN;
}
