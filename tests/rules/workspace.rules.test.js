import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8');

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'bitacora-high-stakes',
    firestore: { rules, host: '127.0.0.1', port: 8080 }
  });
});

after(async () => {
  await testEnv?.cleanup();
});

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/admin1').set({ email: 'a@x.com', role: 'user', status: 'approved' });
    await db.doc('users/member1').set({ email: 'm@x.com', role: 'user', status: 'approved' });
    await db.doc('users/pending1').set({ email: 'p@x.com', role: 'user', status: 'pending' });
    await db.doc('users/outsider').set({ email: 'o@x.com', role: 'user', status: 'approved' });
    await db.doc('workspaces/cannavital').set({ name: 'CannaVital', createdBy: 'admin1' });
    await db.doc('workspaces/cannavital/members/admin1').set({ uid: 'admin1', status: 'active', access: 'admin' });
    await db.doc('workspaces/cannavital/members/member1').set({ uid: 'member1', status: 'active', access: 'member' });
  });
}

describe('workspace security rules', () => {
  it('outsider cannot read workspace', async () => {
    await seed();
    const db = testEnv.authenticatedContext('outsider').firestore();
    await assertFails(db.doc('workspaces/cannavital').get());
  });

  it('pending user cannot read workspace even if somehow listed', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('workspaces/cannavital/members/pending1').set({
        uid: 'pending1', status: 'active', access: 'member'
      });
    });
    const db = testEnv.authenticatedContext('pending1').firestore();
    await assertFails(db.doc('workspaces/cannavital').get());
  });

  it('member can read workspace', async () => {
    await seed();
    const db = testEnv.authenticatedContext('member1').firestore();
    await assertSucceeds(db.doc('workspaces/cannavital').get());
  });

  it('member cannot escalate own access', async () => {
    await seed();
    const db = testEnv.authenticatedContext('member1').firestore();
    await assertFails(
      db.doc('workspaces/cannavital/members/member1').update({ access: 'admin' })
    );
  });

  it('events are immutable after create', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('workspaces/cannavital/tickets/t1').set({
        title: 'x', createdByUid: 'member1', workspaceId: 'cannavital'
      });
      await ctx.firestore().doc('workspaces/cannavital/tickets/t1/events/e1').set({
        id: 'e1', actorUid: 'member1', type: 'creacion'
      });
    });
    const db = testEnv.authenticatedContext('member1').firestore();
    await assertFails(
      db.doc('workspaces/cannavital/tickets/t1/events/e1').update({ type: 'hack' })
    );
    await assertFails(
      db.doc('workspaces/cannavital/tickets/t1/events/e1').delete()
    );
  });

  it('ticket create must use own createdByUid', async () => {
    await seed();
    const db = testEnv.authenticatedContext('member1').firestore();
    await assertFails(
      db.doc('workspaces/cannavital/tickets/fake').set({
        title: 'x',
        createdByUid: 'admin1',
        workspaceId: 'cannavital'
      })
    );
  });
});
