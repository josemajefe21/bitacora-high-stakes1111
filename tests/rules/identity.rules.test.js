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
    await db.doc('users/u1').set({ email: 'a@x.com', role: 'user', status: 'approved' });
    await db.doc('users/u2').set({ email: 'b@x.com', role: 'user', status: 'approved' });
    await db.doc('workspaces/cannavital').set({ name: 'CannaVital', createdBy: 'u1' });
    await db.doc('workspaces/cannavital/members/u1').set({ uid: 'u1', status: 'active', access: 'admin' });
  });
}

describe('identity and agenda rules', () => {
  it('approved user can claim username for self', async () => {
    await seed();
    const db = testEnv.authenticatedContext('u1').firestore();
    await assertSucceeds(db.doc('usernames/integrante1').set({
      uid: 'u1', username: 'integrante1', displayName: 'Uno'
    }));
  });

  it('cannot claim username for another uid', async () => {
    await seed();
    const db = testEnv.authenticatedContext('u1').firestore();
    await assertFails(db.doc('usernames/otro').set({
      uid: 'u2', username: 'otro'
    }));
  });

  it('user only reads own notifications', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('users/u2/notifications/n1').set({ title: 'x', read: false });
    });
    const db = testEnv.authenticatedContext('u1').firestore();
    await assertFails(db.doc('users/u2/notifications/n1').get());
  });

  it('observer cannot write institutional entries', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('workspaces/cannavital/members/u2').set({
        uid: 'u2', status: 'active', access: 'observer'
      });
    });
    const db = testEnv.authenticatedContext('u2').firestore();
    await assertSucceeds(db.doc('workspaces/cannavital').get());
    await assertFails(db.doc('workspaces/cannavital/bitacoras/b1/entries/e1').set({ date: '2026-12-01' }));
  });

  it('agenda history is immutable', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('workspaces/cannavital/events/e1').set({
        title: 'x', createdByUid: 'u1'
      });
      await ctx.firestore().doc('workspaces/cannavital/events/e1/history/h1').set({
        id: 'h1', actorUid: 'u1', type: 'creacion'
      });
    });
    const db = testEnv.authenticatedContext('u1').firestore();
    await assertFails(db.doc('workspaces/cannavital/events/e1/history/h1').update({ type: 'hack' }));
  });
});
