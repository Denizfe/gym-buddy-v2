// End-to-end check of the logs.v2 trigger through the real Supabase stack
// (GoTrue sign-in, then PostgREST upserts exactly like supabase-js in the app,
// then RLS). It prints PASS/FAIL lines only, never row contents.
//
// Local stack:  SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<local anon> GB_SMOKE_LOCAL=1 node scripts/postgrest-smoke.mjs
// Production:   only with two QA accounts YOU created (Auth → Add user, auto-confirm),
//               e-mails containing "gbqa":
//   SUPABASE_URL=https://ksxjmzesbwaijiocwbwx.supabase.co SUPABASE_ANON_KEY=<publishable key> \
//   QA_A_EMAIL=… QA_A_PASSWORD=… QA_B_EMAIL=… QA_B_PASSWORD=… node scripts/postgrest-smoke.mjs
// It deletes the QA accounts' user_data rows at the end. Delete the two users in the dashboard afterwards.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_ANON_KEY;
const local = process.env.GB_SMOKE_LOCAL === '1';
if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required');
if (local && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error('GB_SMOKE_LOCAL is only for a local stack');

const accounts = local
    ? [
          { email: `gbqa-a-${Date.now()}@example.test`, password: 'local-only-Passw0rd!' },
          { email: `gbqa-b-${Date.now()}@example.test`, password: 'local-only-Passw0rd!' },
      ]
    : [
          { email: process.env.QA_A_EMAIL, password: process.env.QA_A_PASSWORD },
          { email: process.env.QA_B_EMAIL, password: process.env.QA_B_PASSWORD },
      ];
for (const a of accounts) {
    if (!a.email || !a.password) throw new Error('QA_A_/QA_B_ EMAIL and PASSWORD are required');
    if (!a.email.includes('gbqa')) throw new Error('Refusing: only accounts whose e-mail contains "gbqa" may be used');
}

let pass = 0;
let fail = 0;
const ok = (label, cond) => {
    if (cond) {
        pass++;
        console.log(`PASS: ${label}`);
    } else {
        fail++;
        console.log(`FAIL: ${label}`);
    }
};

async function client(acc) {
    const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    let res = await c.auth.signInWithPassword(acc);
    if (res.error && local) res = await c.auth.signUp(acc);
    if (res.error || !res.data.session) throw new Error(`sign-in failed for an QA account: ${res.error?.message ?? 'no session'}`);
    return { c, uid: res.data.session.user.id };
}

const s = (id, completedAt) => ({ id, completedAt, category: 'Göğüs', exercises: [{ id: 'e1', name: 'Bench Press', sets: [{ weight: '60', reps: '10' }] }] });
// Same call as services/userSync.ts saveUserData()
const upsert = (c, uid, logs) =>
    c.from('user_data').upsert({ id: uid, profile: {}, logs, water_data: {}, updated_at: new Date().toISOString() }, { onConflict: 'id' });
const read = async (c, uid) => (await c.from('user_data').select('logs').eq('id', uid).maybeSingle()).data?.logs ?? null;
const ids = (logs) => (Array.isArray(logs?.v2) ? logs.v2.map((x) => x?.id).join(',') : '');

const A = await client(accounts[0]);
const B = await client(accounts[1]);
ok('sign-in through Supabase Auth (A and B)', !!A.uid && !!B.uid && A.uid !== B.uid);

let r = await upsert(A.c, A.uid, { v1: { Göğüs: [] }, v2: [s('smoke-1', '2026-11-29T17:00:00.000Z')] });
ok('new app write accepted', !r.error);
ok('PostgREST read of own row', ids(await read(A.c, A.uid)) === 'smoke-1');

r = await upsert(A.c, A.uid, { Göğüs: [{ id: 'e1', name: 'Bench Press', sets: [] }] }); // beta.1–3 format
let logs = await read(A.c, A.uid);
ok('old-format (plain map) write keeps v2', !r.error && ids(logs) === 'smoke-1');
ok('old-format write becomes v1 unchanged', JSON.stringify(logs?.v1) === JSON.stringify({ Göğüs: [{ id: 'e1', name: 'Bench Press', sets: [] }] }));

await upsert(A.c, A.uid, { v1: {}, v2: [s('smoke-2', '2026-11-29T19:00:00.000Z')] });
ok('new session id added (second workout)', ids(await read(A.c, A.uid)) === 'smoke-1,smoke-2');

await upsert(A.c, A.uid, { v1: {}, v2: [s('smoke-1', '2030-01-01T00:00:00.000Z')] });
logs = await read(A.c, A.uid);
ok('same session id again: no duplicate, stored date kept', ids(logs) === 'smoke-1,smoke-2' && logs.v2[0].completedAt === '2026-11-29T17:00:00.000Z');

await upsert(A.c, A.uid, { v1: {}, v2: [], v2_deleted: ['smoke-2'] });
await upsert(A.c, A.uid, { v1: {}, v2: [s('smoke-2', '2026-11-29T19:00:00.000Z')] }); // stale device re-sends it
logs = await read(A.c, A.uid);
ok('deliberate delete (v2_deleted) sticks; a stale device cannot bring it back', ids(logs) === 'smoke-1' && logs.v2_deleted?.includes('smoke-2'));

await upsert(B.c, B.uid, { v1: {}, v2: [] });
const bReadsA = await B.c.from('user_data').select('id').eq('id', A.uid);
ok('RLS: B cannot read A’s row', !bReadsA.error && bReadsA.data.length === 0);
const bWritesA = await upsert(B.c, A.uid, { v1: {}, v2: [] });
ok('RLS: B cannot upsert A’s row', !!bWritesA.error);
const bUpdatesA = await B.c.from('user_data').update({ logs: { v1: {}, v2: [] } }).eq('id', A.uid).select('id');
ok('RLS: B cannot update A’s row', !bUpdatesA.error && bUpdatesA.data.length === 0);
ok('A’s sessions unchanged after B’s attempts', ids(await read(A.c, A.uid)) === 'smoke-1');
const anon = createClient(url, key, { auth: { persistSession: false } });
const anonRead = await anon.from('user_data').select('id');
ok('anonymous client gets no rows', !!anonRead.error || anonRead.data.length === 0);

// cleanup: the QA accounts' own rows (RLS allows owners to delete)
const delA = await A.c.from('user_data').delete().eq('id', A.uid);
const delB = await B.c.from('user_data').delete().eq('id', B.uid);
ok('cleanup: QA rows deleted', !delA.error && !delB.error && (await read(A.c, A.uid)) === null);

console.log(`== summary: passed=${pass} failed=${fail} skipped=0 (${local ? 'local Supabase stack' : 'production'})`);
process.exit(fail ? 1 : 0);
