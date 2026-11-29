// @vitest-environment jsdom
// Old-version / multi-device scenarios for finished workouts (logs.v2), run
// against a fake user_data table with owner-only RLS. Each "device" has its
// own localStorage. No network, no real accounts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; profile: unknown; logs: unknown; water_data: unknown; updated_at?: string };

const db = vi.hoisted(() => ({ rows: new Map<string, Row>(), online: true, authUid: null as string | null }));

vi.mock('../services/supabase', () => {
    const from = () => ({
        select: () => ({
            eq: (_col: string, id: string) => ({
                maybeSingle: async () => {
                    if (!db.online) throw new Error('Failed to fetch');
                    const row = db.rows.get(id);
                    return { data: row && row.id === db.authUid ? structuredClone(row) : null, error: null };
                },
            }),
        }),
        upsert: async (row: Row) => {
            if (!db.online) throw new Error('Failed to fetch');
            if (row.id !== db.authUid) return { error: { code: '42501', message: 'row-level security' } };
            db.rows.set(row.id, structuredClone(row));
            return { error: null };
        },
    });
    return { supabase: { from } };
});

import { flushPending, loadUserData, saveUserData } from '../services/userSync';
import { emptyUserData, normalizeLogs, normalizeUserData, type UserData } from '../services/userData';
import { createSession, finishSession } from '../lib/sessions';
import type { LoggedExercise, WorkoutSession } from '../types';

const UID = 'user-a';
const bench: LoggedExercise[] = [{ id: 'e1', name: 'Bench Press', sets: [{ weight: '60', reps: '10' }] }];
const session = (id: string, iso: string): WorkoutSession => createSession({ id, category: 'Göğüs', exercises: bench, now: new Date(iso) });

// ---- per-device localStorage ----
const devices = new Map<string, Record<string, string>>();
let current: string | null = null;
function useDevice(name: string) {
    if (current) {
        const snap: Record<string, string> = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i)!;
            snap[k] = localStorage.getItem(k)!;
        }
        devices.set(current, snap);
    }
    localStorage.clear();
    for (const [k, v] of Object.entries(devices.get(name) ?? {})) localStorage.setItem(k, v);
    current = name;
}

/**
 * What beta.1, beta.2 and beta.3 do on every app start after login: load the
 * row, keep only the notebook (normalizeLogs, unchanged since beta.1), and the
 * debounced autosave then upserts `logs` as the plain notebook map.
 * (services/userSync.ts at v0.1.0-beta.1 / v0.1.0-beta.2 / main cb1de1b.)
 */
async function oldAppOpens(uid: string) {
    const row = db.rows.get(uid);
    const notebook = normalizeLogs(row?.logs);
    db.rows.set(uid, { id: uid, profile: row?.profile ?? {}, logs: notebook, water_data: row?.water_data ?? {}, updated_at: new Date().toISOString() });
}

const cloudSessionIds = () => {
    const logs = db.rows.get(UID)?.logs as { v2?: WorkoutSession[] } | undefined;
    return (logs?.v2 ?? []).map((s) => s.id);
};

/** New-version device finishes a workout and saves. */
async function finishOn(data: UserData, id: string, iso: string): Promise<UserData> {
    const r = finishSession(data.sessions, data.logs, 'Göğüs', id, new Date(iso));
    if (r === 'empty') throw new Error('empty');
    const next = { ...data, sessions: r.sessions };
    return saveUserData(UID, next).catch(() => next);
}

beforeEach(() => {
    db.rows.clear();
    db.online = true;
    db.authUid = UID;
    devices.clear();
    current = null;
    localStorage.clear();
    const base = emptyUserData();
    base.logs = { Göğüs: bench };
    db.rows.set(UID, { id: UID, profile: base.profile, logs: { v1: base.logs, v2: [] }, water_data: base.waterData });
});

describe('older app versions (beta.1–beta.3)', () => {
    it('root cause: an old version opening the account rewrites logs without v2', async () => {
        useDevice('A');
        const { data } = await loadUserData(UID);
        await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        expect(cloudSessionIds()).toEqual(['s1']);
        await oldAppOpens(UID);
        expect(db.rows.get(UID)!.logs).toEqual({ Göğüs: bench }); // v2 gone from the cloud row
    });

    it('1+3. new version saves, old version wipes v2: the device that has it restores it on next open and tells the user', async () => {
        useDevice('A');
        let { data } = await loadUserData(UID);
        data = await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        await oldAppOpens(UID);

        const reopened = await loadUserData(UID);
        expect(reopened.restoredSessions).toBe(1);
        expect(reopened.data.sessions.map((s) => s.id)).toEqual(['s1']);
        await vi.waitFor(() => expect(cloudSessionIds()).toEqual(['s1'])); // re-uploaded
    });

    it('… and without reopening: the next ordinary save of the new version puts it back', async () => {
        useDevice('A');
        let { data } = await loadUserData(UID);
        data = await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        await oldAppOpens(UID);
        await saveUserData(UID, { ...data, waterData: { ...data.waterData, log: { '2026-11-29': 500 } } });
        expect(cloudSessionIds()).toEqual(['s1']);
    });

    it('2. finished offline, uploaded on reconnect, then wiped by an old version: still restored', async () => {
        useDevice('A');
        const { data } = await loadUserData(UID);
        db.online = false;
        await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        expect(cloudSessionIds()).toEqual([]);
        db.online = true;
        await flushPending(UID);
        expect(cloudSessionIds()).toEqual(['s1']);
        await oldAppOpens(UID);
        expect((await loadUserData(UID)).data.sessions.map((s) => s.id)).toEqual(['s1']);
    });

    it('4. new version on another device sees sessions that are in the cloud', async () => {
        useDevice('A');
        const { data } = await loadUserData(UID);
        await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        useDevice('B');
        const b = await loadUserData(UID);
        expect(b.data.sessions.map((s) => s.id)).toEqual(['s1']);
        expect(b.restoredSessions).toBe(0);
    });

    it('5. LIMIT: wiped by an old version and no new-version device still has a copy → cannot be recovered', async () => {
        useDevice('A');
        const { data } = await loadUserData(UID);
        await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        await oldAppOpens(UID);
        useDevice('fresh-phone'); // no local copy
        const c = await loadUserData(UID);
        expect(c.data.sessions).toEqual([]);
        expect(c.restoredSessions).toBe(0);
        // Device A still has it and brings it back as soon as it opens.
        useDevice('A');
        expect((await loadUserData(UID)).restoredSessions).toBe(1);
        await vi.waitFor(() => expect(cloudSessionIds()).toEqual(['s1']));
        useDevice('fresh-phone');
        expect((await loadUserData(UID)).data.sessions.map((s) => s.id)).toEqual(['s1']);
    });
});

describe('6. two new-version devices', () => {
    it('a whole-row write from a device that never saw a session does not drop it (read-merge-write)', async () => {
        useDevice('A');
        const a = (await loadUserData(UID)).data;
        useDevice('B');
        const b = (await loadUserData(UID)).data; // loaded before A finishes
        useDevice('A');
        await finishOn(a, 's1', '2026-11-29T17:00:00.000Z');
        useDevice('B');
        const written = await finishOn(b, 's2', '2026-11-29T18:00:00.000Z');
        expect(cloudSessionIds().sort()).toEqual(['s1', 's2']);
        expect(written.sessions.map((s) => s.id).sort()).toEqual(['s1', 's2']); // B learns about s1
    });

    it('lost race (both read before either writes) heals on the next save of the losing device', async () => {
        useDevice('A');
        const a = await finishOn((await loadUserData(UID)).data, 's1', '2026-11-29T17:00:00.000Z');
        // B read the row before A's write and writes only its own session:
        const row = db.rows.get(UID)!;
        db.rows.set(UID, { ...row, logs: { v1: { Göğüs: bench }, v2: [session('s2', '2026-11-29T17:00:01.000Z')] } });
        expect(cloudSessionIds()).toEqual(['s2']);
        useDevice('A');
        await saveUserData(UID, a);
        expect(cloudSessionIds().sort()).toEqual(['s1', 's2']);
    });
});

describe('offline queue and account isolation', () => {
    it('pending workouts stay with their account; another account on the same phone never uploads or sees them', async () => {
        useDevice('phone');
        const a = (await loadUserData(UID)).data;
        db.online = false;
        await finishOn(a, 'a-1', '2026-11-29T17:00:00.000Z');

        // user-a logs out, user-b logs in on the same phone and goes online
        db.online = true;
        db.authUid = 'user-b';
        const b = await loadUserData('user-b');
        expect(b.data.sessions).toEqual([]);
        await flushPending('user-b');
        expect(db.rows.get('user-b')!.logs).toEqual({ v1: {}, v2: [] });
        expect(cloudSessionIds()).toEqual([]); // nothing went to user-a's row under user-b's session either

        // user-a comes back: the pending workout is uploaded to user-a's row
        db.authUid = UID;
        const back = await loadUserData(UID);
        expect(back.source).toBe('local-unsynced');
        expect(back.data.sessions.map((s) => s.id)).toEqual(['a-1']);
        await vi.waitFor(() => expect(cloudSessionIds()).toEqual(['a-1']));
    });

    it('a save that runs after logout (no session) fails and stays queued for the same account', async () => {
        useDevice('phone');
        const a = (await loadUserData(UID)).data;
        db.authUid = null; // signed out while the save was in flight
        await finishOn(a, 'a-1', '2026-11-29T17:00:00.000Z');
        expect(cloudSessionIds()).toEqual([]);
        db.authUid = UID;
        await flushPending(UID);
        expect(cloudSessionIds()).toEqual(['a-1']);
    });

    it('unsynced local edits win, but sessions only in the cloud (other device) are kept', async () => {
        useDevice('A');
        const a = (await loadUserData(UID)).data;
        db.online = false;
        await finishOn(a, 'a-1', '2026-11-29T17:00:00.000Z');
        // meanwhile device B uploaded b-1
        const row = db.rows.get(UID)!;
        db.rows.set(UID, { ...row, logs: { v1: { Göğüs: bench }, v2: [session('b-1', '2026-11-29T16:00:00.000Z')] } });
        db.online = true;
        const back = await loadUserData(UID);
        expect(back.data.sessions.map((s) => s.id).sort()).toEqual(['a-1', 'b-1']);
    });

    it('overlapping saves: an older save finishing last does not hide newer unsynced edits', async () => {
        useDevice('A');
        const base = (await loadUserData(UID)).data;
        const older = saveUserData(UID, base);
        db.online = false;
        const newer = { ...base, waterData: { ...base.waterData, log: { '2026-11-29': 750 } } };
        const newerSave = saveUserData(UID, newer).catch(() => undefined); // newer edit: its request fails
        db.online = true; // synchronously, so only the newer request saw the outage
        await newerSave;
        await older; // older request completes afterwards (successfully)
        expect(db.rows.get(UID)!.water_data).toEqual(base.waterData);
        const mirror = normalizeUserData(JSON.parse(localStorage.getItem(`gym_buddy_backup_${UID}`)!));
        expect(mirror.waterData.log['2026-11-29']).toBe(750);
        expect(localStorage.getItem(`gym_buddy_unsynced_${UID}`)).toBe('1');
    });
});

describe('compatibility with the database trigger (migration 20261130120000)', () => {
    it('deliberately deleted sessions (logs.v2_deleted) are not restored, shown or re-sent', async () => {
        useDevice('A');
        let { data } = await loadUserData(UID);
        data = await finishOn(data, 's1', '2026-11-29T17:00:00.000Z');
        data = await finishOn(data, 's2', '2026-11-29T18:00:00.000Z');
        // s2 deleted elsewhere: the trigger keeps a tombstone and removes it from v2
        const row = db.rows.get(UID)!;
        db.rows.set(UID, { ...row, logs: { v1: { Göğüs: bench }, v2: [session('s1', '2026-11-29T17:00:00.000Z')], v2_deleted: ['s2'] } });

        const reopened = await loadUserData(UID); // device A still has s2 in its mirror
        expect(reopened.restoredSessions).toBe(0);
        expect(reopened.data.sessions.map((s) => s.id)).toEqual(['s1']);
        expect(reopened.data.deletedSessionIds).toEqual(['s2']);

        await saveUserData(UID, data); // stale in-memory copy that still has s2
        const logs = db.rows.get(UID)!.logs as { v2: WorkoutSession[]; v2_deleted: string[] };
        expect(logs.v2.map((s) => s.id)).toEqual(['s1']);
        expect(logs.v2_deleted).toEqual(['s2']); // passed through, not dropped
    });

    it('a device-only session older than the newest 365 is not "restored" on every start', async () => {
        const newest = Array.from({ length: 365 }, (_, i) => session(`n${i}`, new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString()));
        const row = db.rows.get(UID)!;
        db.rows.set(UID, { ...row, logs: { v1: { Göğüs: bench }, v2: newest } });
        useDevice('A');
        const mirror = { ...emptyUserData(), sessions: [session('ancient', '2020-01-01T00:00:00.000Z')] };
        localStorage.setItem(`gym_buddy_backup_${UID}`, JSON.stringify(mirror));
        const first = await loadUserData(UID);
        expect(first.restoredSessions).toBe(0);
        expect(first.writeToCloud).toBeNull();
        expect(first.data.sessions).toHaveLength(365);
    });
});
