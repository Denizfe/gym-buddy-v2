// @vitest-environment jsdom
// Proves the completion date survives the real save → load path (cloud row
// and local mirror), with a fake Supabase table. No network, no real accounts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; profile: unknown; logs: unknown; water_data: unknown; updated_at?: string };

const db = vi.hoisted(() => ({
    rows: new Map<string, Row>(),
    online: true,
    /** auth.uid() of the session making the request (RLS: id = auth.uid()). */
    authUid: null as string | null,
}));

vi.mock('../services/supabase', () => {
    const from = () => ({
        select: () => ({
            eq: (_col: string, id: string) => ({
                maybeSingle: async () => {
                    if (!db.online) throw new Error('Failed to fetch');
                    const row = db.rows.get(id);
                    // Owner-only RLS: other users' rows are invisible.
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
import { emptyUserData, isLocalDirty, normalizeLogs, normalizeUserData, type UserData } from '../services/userData';
import { appendSession, createSession, sessionDays } from '../lib/sessions';
import type { LoggedExercise } from '../types';

const bench: LoggedExercise[] = [{ id: 'e1', name: 'Bench Press', sets: [{ weight: '60', reps: '10', type: 'working' }] }];
const finished = (id: string, iso: string) => createSession({ id, category: 'Göğüs', exercises: bench, now: new Date(iso) });

const withSession = (iso = '2026-11-29T17:30:00.000Z', id = 's1'): UserData => {
    const d = emptyUserData();
    d.logs = { Göğüs: bench };
    d.sessions = appendSession([], finished(id, iso));
    return d;
};

beforeEach(() => {
    db.rows.clear();
    db.online = true;
    db.authUid = 'user-a';
    localStorage.clear();
});

describe('completedAt persistence', () => {
    it('is written to user_data.logs.v2 and the notebook to logs.v1 (no new column)', async () => {
        await saveUserData('user-a', withSession());
        const row = db.rows.get('user-a')!;
        expect(Object.keys(row).sort()).toEqual(['id', 'logs', 'profile', 'updated_at', 'water_data']);
        expect(row.logs).toEqual({
            v1: { Göğüs: bench },
            v2: [{ id: 's1', completedAt: '2026-11-29T17:30:00.000Z', category: 'Göğüs', exercises: bench }],
        });
    });

    it('16. survives an app restart: a fresh load returns the same completedAt', async () => {
        await saveUserData('user-a', withSession());
        localStorage.clear(); // new install / cleared cache: only the cloud row is left
        const { data, source } = await loadUserData('user-a');
        expect(source).toBe('cloud');
        expect(data.sessions).toHaveLength(1);
        expect(data.sessions[0].completedAt).toBe('2026-11-29T17:30:00.000Z');
        expect(data.logs).toEqual({ Göğüs: bench });
    });

    it('15. connection lost while saving: kept on the device, marked unsynced, uploaded later', async () => {
        db.online = false;
        await expect(saveUserData('user-a', withSession())).rejects.toThrow();
        expect(isLocalDirty('user-a')).toBe(true);
        expect(db.rows.has('user-a')).toBe(false);

        // App restarted while still offline: the device copy is shown.
        const offline = await loadUserData('user-a');
        expect(offline.source).toBe('offline-local');
        expect(offline.data.sessions[0].completedAt).toBe('2026-11-29T17:30:00.000Z');

        // Back online: pending changes are uploaded without changing the date.
        db.online = true;
        await flushPending('user-a');
        expect(isLocalDirty('user-a')).toBe(false);
        expect((db.rows.get('user-a')!.logs as { v2: { completedAt: string }[] }).v2[0].completedAt).toBe('2026-11-29T17:30:00.000Z');
    });

    it('a retried save with the same session does not duplicate it', async () => {
        const data = withSession();
        db.online = false;
        await saveUserData('user-a', data).catch(() => undefined);
        db.online = true;
        await saveUserData('user-a', { ...data, sessions: appendSession(data.sessions, data.sessions[0]) });
        expect((db.rows.get('user-a')!.logs as { v2: unknown[] }).v2).toHaveLength(1);
    });

    it('a session only on this device is kept when the cloud row lacks it (older app overwrote logs.v2)', async () => {
        await saveUserData('user-a', withSession());
        // An older app version rewrites logs as the plain notebook map.
        db.rows.set('user-a', { ...db.rows.get('user-a')!, logs: { Göğüs: bench } });
        const { data, writeToCloud } = await loadUserData('user-a');
        expect(data.sessions.map((s) => s.id)).toEqual(['s1']);
        expect(writeToCloud?.sessions).toHaveLength(1);
    });
});

describe('17. users never see each other’s workouts', () => {
    it('RLS + per-user local mirror', async () => {
        await saveUserData('user-a', withSession('2026-11-29T17:30:00.000Z', 'a-1'));

        // user-b logs in on the same phone
        db.authUid = 'user-b';
        const b = await loadUserData('user-b');
        expect(b.source).toBe('new');
        expect(b.data.sessions).toEqual([]);
        expect(sessionDays(b.data.sessions).size).toBe(0);

        // user-b finishes a workout of their own
        await saveUserData('user-b', withSession('2026-11-30T10:00:00.000Z', 'b-1'));

        db.authUid = 'user-a';
        const a = await loadUserData('user-a');
        expect(a.data.sessions.map((s) => s.id)).toEqual(['a-1']);
        db.authUid = 'user-b';
        const b2 = await loadUserData('user-b');
        expect(b2.data.sessions.map((s) => s.id)).toEqual(['b-1']);
    });
});

describe('18. existing notebook rows still read', () => {
    it('plain map written by beta.1–beta.3', () => {
        const d = normalizeUserData({ profile: {}, logs: { Göğüs: bench, Bacak: [] }, waterData: {} });
        expect(d.logs).toEqual({ Göğüs: bench, Bacak: [] });
        expect(d.sessions).toEqual([]);
    });
    it('prototype wrapper with an empty v2 (the shape of both production rows)', () => {
        const d = normalizeUserData({ logs: { v1: { Göğüs: bench }, v2: [] } });
        expect(d.logs).toEqual({ Göğüs: bench });
        expect(d.sessions).toEqual([]);
    });
    it('older app versions still read the new wrapper as their notebook', () => {
        // beta.3 reads logs with normalizeLogs only.
        expect(normalizeLogs({ v1: { Göğüs: bench }, v2: [finished('s', '2026-11-29T17:30:00.000Z')] })).toEqual({ Göğüs: bench });
    });
});
