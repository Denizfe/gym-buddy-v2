import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    MAX_SESSIONS,
    appendSession,
    canFinishWorkout,
    createSession,
    finishSession,
    mergeSessions,
    normalizeSessions,
    parseCompletedAt,
    recentSessions,
    sessionDays,
    sessionLocalDay,
} from '../lib/sessions';
import { workoutDays, workoutStreak } from '../lib/today';
import type { LoggedExercise, WorkoutSession } from '../types';

// All calendar maths uses the device time zone; pin it per test.
const ORIGINAL_TZ = process.env.TZ;
beforeEach(() => {
    process.env.TZ = 'Europe/Istanbul'; // UTC+3, no DST
});
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const bench: LoggedExercise[] = [{ id: 'e1', name: 'Bench Press', sets: [{ weight: '60', reps: '10', type: 'working' }] }];

/** A session finished at local time `hh:mm` on `day` (YYYY-MM-DD) in the current TZ. */
const at = (day: string, hhmm = '18:00', id = `${day}-${hhmm}`, category = 'Göğüs'): WorkoutSession => {
    const [y, m, d] = day.split('-').map(Number);
    const [h, min] = hhmm.split(':').map(Number);
    return { id, completedAt: new Date(y, m - 1, d, h, min).toISOString(), category, exercises: bench };
};

const today = (day = '2026-11-29', hh = 21) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, hh, 0);
};

const streakOf = (sessions: WorkoutSession[], now = today(), logs: Record<string, LoggedExercise[]> = {}) =>
    workoutStreak([...workoutDays(logs), ...sessionDays(sessions)], now);

describe('workout streak from completed sessions (table from the spec)', () => {
    it('1. first completed workout today → 1', () => {
        expect(streakOf([at('2026-11-29')])).toMatchObject({ days: 1, trainedToday: true, lastDay: '2026-11-29' });
    });
    it('2. two consecutive days → 2', () => {
        expect(streakOf([at('2026-11-28'), at('2026-11-29')]).days).toBe(2);
    });
    it('3. three consecutive days → 3', () => {
        expect(streakOf([at('2026-11-27'), at('2026-11-28'), at('2026-11-29')]).days).toBe(3);
    });
    it('4. a gap breaks the streak (26 and 29 → 1)', () => {
        expect(streakOf([at('2026-11-26'), at('2026-11-29')]).days).toBe(1);
    });
    it('5. not trained today, not yesterday → 0', () => {
        expect(streakOf([at('2026-11-26'), at('2026-11-27')])).toMatchObject({ days: 0, trainedToday: false, lastDay: '2026-11-27' });
    });
    it('6. last workout yesterday keeps the streak alive today', () => {
        expect(streakOf([at('2026-11-27'), at('2026-11-28')])).toMatchObject({ days: 2, trainedToday: false });
    });
    it('7. two workouts on the same day count as one day', () => {
        expect(streakOf([at('2026-11-29', '08:00'), at('2026-11-29', '19:00'), at('2026-11-28')]).days).toBe(2);
    });
    it('8. only undated legacy notebook entries → 0', () => {
        const legacy = { Göğüs: bench, Bacak: [{ id: 'x', name: 'Squat', sets: [] }] };
        expect(streakOf([], today(), legacy)).toMatchObject({ days: 0, lastDay: null });
    });
    it('9. corrupt dates are ignored', () => {
        const bad = ['', 'yesterday', '2026-11-29', '2026-02-30T10:00:00.000Z', '2026-11-29T25:00:00Z', 12345, null].map(
            (completedAt, i) => ({ id: `b${i}`, completedAt, category: 'Göğüs', exercises: [] }) as unknown as WorkoutSession,
        );
        expect(sessionDays(bad).size).toBe(0);
        expect(streakOf([...bad, at('2026-11-29')]).days).toBe(1);
    });
    it('10. future dates are ignored', () => {
        expect(streakOf([at('2026-11-30'), at('2026-12-05')])).toMatchObject({ days: 0, lastDay: null });
        expect(streakOf([at('2026-11-29'), at('2026-11-30')]).days).toBe(1);
    });
    it('legacy dated notebook entries (if any) still count, without double counting', () => {
        const logs = { Göğüs: [{ ...bench[0], date: '2026-11-28' }] };
        expect(streakOf([at('2026-11-28'), at('2026-11-29')], today(), logs).days).toBe(2);
    });
});

describe('local day vs UTC', () => {
    it('11. 01:30 in Istanbul is 22:30 UTC the day before: counts for the local day', () => {
        const s: WorkoutSession = { id: 'n', completedAt: '2026-11-28T22:30:00.000Z', category: 'Sırt', exercises: bench };
        expect(s.completedAt.slice(0, 10)).toBe('2026-11-28'); // the UTC date
        expect(sessionLocalDay(s)).toBe('2026-11-29'); // the user's day
        expect(streakOf([s]).trainedToday).toBe(true);
    });
    it('the same instant belongs to a different day in New York', () => {
        process.env.TZ = 'America/New_York';
        expect(sessionLocalDay({ completedAt: '2026-11-28T22:30:00.000Z' })).toBe('2026-11-28');
    });
    it('12. day boundary: 23:59:59.999 and 00:00:00.000 local fall on consecutive days', () => {
        const before = { completedAt: '2026-11-29T20:59:59.999Z' }; // 23:59:59.999 +03
        const after = { completedAt: '2026-11-29T21:00:00.000Z' }; // 00:00 on the 30th
        expect(sessionLocalDay(before)).toBe('2026-11-29');
        expect(sessionLocalDay(after)).toBe('2026-11-30');
    });
    it('DST spring forward (Berlin, 29 Mar 2026): consecutive days stay consecutive', () => {
        process.env.TZ = 'Europe/Berlin';
        const s = [at('2026-03-28', '23:30'), at('2026-03-29', '02:30'), at('2026-03-30', '00:15')];
        expect(s.map(sessionLocalDay)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
        expect(streakOf(s, today('2026-03-30', 20)).days).toBe(3);
    });
    it('DST fall back (Berlin, 25 Oct 2026): the repeated hour does not create or lose a day', () => {
        process.env.TZ = 'Europe/Berlin';
        const firstTwoThirty = { completedAt: '2026-10-25T00:30:00.000Z' }; // 02:30 CEST
        const secondTwoThirty = { completedAt: '2026-10-25T01:30:00.000Z' }; // 02:30 CET
        expect(sessionLocalDay(firstTwoThirty)).toBe('2026-10-25');
        expect(sessionLocalDay(secondTwoThirty)).toBe('2026-10-25');
        expect(streakOf([at('2026-10-24'), at('2026-10-25'), at('2026-10-26')], today('2026-10-26')).days).toBe(3);
    });
});

describe('finishing a workout', () => {
    const now = new Date('2026-11-29T17:30:00.000Z');

    it('stores the real completion instant as ISO 8601 UTC and a snapshot of the sets', () => {
        const s = createSession({ id: 's1', category: 'Göğüs', exercises: bench, now });
        expect(s.completedAt).toBe('2026-11-29T17:30:00.000Z');
        expect(parseCompletedAt(s.completedAt)?.getTime()).toBe(now.getTime());
        expect(s.exercises).toEqual(bench);
        expect(s.exercises).not.toBe(bench);
        expect(s.exercises[0].sets).not.toBe(bench[0].sets); // later notebook edits do not change history
    });

    it('13. an unfinished workout (exercises only in the notebook) is not a session', () => {
        expect(sessionDays([]).size).toBe(0);
        expect(streakOf([], today(), { Göğüs: bench }).days).toBe(0);
    });

    it('cannot finish without an exercise', () => {
        expect(canFinishWorkout([])).toBe(false);
        expect(canFinishWorkout(undefined)).toBe(false);
        expect(canFinishWorkout([{ id: 'x', name: '  ', sets: [] }])).toBe(false);
        expect(canFinishWorkout(bench)).toBe(true);
    });

    it('14. double tap / retried request / re-sync of the same attempt: one session', () => {
        const s = createSession({ id: 's1', category: 'Göğüs', exercises: bench, now });
        const once = appendSession([], s);
        expect(appendSession(once, s)).toHaveLength(1);
        const first = finishSession([], { Göğüs: bench }, 'Göğüs', 'attempt-1', now);
        if (first === 'empty') throw new Error('unexpected');
        expect(first.created).toBe(true);
        const again = finishSession(first.sessions, { Göğüs: bench }, 'Göğüs', 'attempt-1', new Date(now.getTime() + 5000));
        if (again === 'empty') throw new Error('unexpected');
        expect(again.created).toBe(false);
        expect(again.sessions).toEqual(first.sessions); // completedAt not rewritten by the retry
        expect(mergeSessions(first.sessions, first.sessions)).toHaveLength(1); // offline re-sync
    });

    it('a real second workout, same exercises, same day: both are kept', () => {
        const a = finishSession([], { Göğüs: bench }, 'Göğüs', 'morning', new Date('2026-11-29T06:00:00.000Z'));
        if (a === 'empty') throw new Error('unexpected');
        const b = finishSession(a.sessions, { Göğüs: bench }, 'Göğüs', 'evening', new Date('2026-11-29T17:00:00.000Z'));
        if (b === 'empty') throw new Error('unexpected');
        expect(b.created).toBe(true);
        expect(b.sessions.map((x) => x.id)).toEqual(['morning', 'evening']);
        expect(b.sessions[0].exercises).toEqual(b.sessions[1].exercises);
        expect(sessionDays(b.sessions).size).toBe(1); // still one streak day
    });

    it('finishing an empty category records nothing', () => {
        expect(finishSession([], { Göğüs: [] }, 'Göğüs', 'x', now)).toBe('empty');
        expect(finishSession([], {}, 'Sırt', 'x', now)).toBe('empty');
    });

    it('keeps the newest sessions when the cap is reached', () => {
        let list: WorkoutSession[] = [];
        for (let i = 0; i < 5; i++) list = appendSession(list, { ...at(`2026-11-2${i}`), id: `k${i}` }, 3);
        expect(list.map((s) => s.id)).toEqual(['k2', 'k3', 'k4']);
        expect(MAX_SESSIONS).toBeGreaterThanOrEqual(365);
    });
});

describe('reading stored sessions', () => {
    it('keeps stored values as they are, drops junk and duplicate ids', () => {
        const stored = [
            { id: 'a', completedAt: '2026-11-28T18:00:00.000Z', category: 'Bacak', exercises: bench, extra: 1 },
            { id: 'a', completedAt: '2026-11-29T18:00:00.000Z', category: 'Bacak', exercises: [] },
            { id: 'b', completedAt: 'bozuk', category: 'Sırt' },
            'junk',
            null,
            { completedAt: '2026-11-29T18:00:00.000Z' },
        ];
        const out = normalizeSessions(stored);
        expect(out.map((s) => s.id)).toEqual(['a', 'b']);
        expect(out[0]).toEqual(stored[0]); // never rewritten
        expect(out[1].completedAt).toBe('bozuk'); // kept, only excluded from dates
        expect(out[1].exercises).toEqual([]);
        expect(normalizeSessions(undefined)).toEqual([]);
        expect(normalizeSessions({})).toEqual([]);
    });

    it('merges device-only sessions without duplicates', () => {
        const a = at('2026-11-28');
        const b = at('2026-11-29');
        expect(mergeSessions([a], [a, b]).map((s) => s.id)).toEqual([a.id, b.id]);
    });

    it('history is newest first and skips invalid dates', () => {
        const bad = { id: 'z', completedAt: 'x', category: '', exercises: [] };
        expect(recentSessions([at('2026-11-27'), bad, at('2026-11-29'), at('2026-11-28')], 2).map(sessionLocalDay)).toEqual(['2026-11-29', '2026-11-28']);
    });
});
