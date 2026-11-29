// Completed workout sessions ("Antrenmanı Bitir"). Pure functions: no I/O,
// no clock unless one is passed in.
//
// Storage: the existing `public.user_data.logs` JSONB column holds
//   { v1: <notebook map: category → exercises>, v2: WorkoutSession[] }
// That wrapper was already in the schema's data (both production rows contain
// `logs.v2 = []` from the early prototype) and `normalizeLogs` has read it
// since beta.1, so no SQL migration is needed. See docs/DATED_WORKOUTS.md.

import type { LoggedExercise, SetLog, WorkoutSession } from '../types';
import { localDateKey } from './date';

/** Newest sessions kept in the row (the row must stay under ~1 MB). */
export const MAX_SESSIONS = 365;

// ISO 8601 with an explicit offset (Z or ±hh:mm); what Date#toISOString writes.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The completion instant, or null when missing / malformed / not a real date. */
export function parseCompletedAt(value: unknown): Date | null {
    if (typeof value !== 'string' || !ISO_INSTANT.test(value)) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    // Reject roll-overs such as 2026-02-30T…: the date part must survive parsing
    // in UTC when the offset is Z (other offsets are checked by the regex/Date).
    if (value.endsWith('Z') && date.toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
    return date;
}

/**
 * Calendar day of the session in the device's *current* time zone. The stored
 * value is an instant (UTC); the day is derived when it is shown, so a workout
 * finished at 01:30 in Istanbul (22:30 UTC) belongs to the local day.
 */
export function sessionLocalDay(session: Pick<WorkoutSession, 'completedAt'>): string | null {
    const date = parseCompletedAt(session.completedAt);
    return date ? localDateKey(date) : null;
}

/** Distinct local days with a completed session. Invalid dates are skipped. */
export function sessionDays(sessions: readonly Pick<WorkoutSession, 'completedAt'>[] | undefined): Set<string> {
    const days = new Set<string>();
    for (const s of sessions ?? []) {
        const day = s ? sessionLocalDay(s) : null;
        if (day) days.add(day);
    }
    return days;
}

/**
 * Reads stored sessions without rewriting them. Entries that are not session
 * objects are dropped; a session with a bad date is kept as stored (it is only
 * left out of date calculations). Duplicate ids keep the first entry.
 */
export function normalizeSessions(raw: unknown): WorkoutSession[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: WorkoutSession[] = [];
    for (const item of raw) {
        if (!isObj(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        out.push({
            ...(item as unknown as WorkoutSession),
            category: typeof item.category === 'string' ? item.category : '',
            exercises: Array.isArray(item.exercises) ? (item.exercises as LoggedExercise[]) : [],
        });
    }
    return out;
}

/**
 * Ids of deliberately deleted sessions (`logs.v2_deleted`). The database
 * trigger (migration 20261130120000) keeps them and removes these ids from v2
 * for good; the app filters them too so a device copy never brings one back.
 */
export function normalizeDeletedIds(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((x): x is string => typeof x === 'string' && x !== ''))];
}

export function withoutDeleted(sessions: readonly WorkoutSession[], deletedIds: readonly string[] | undefined): WorkoutSession[] {
    if (!deletedIds || deletedIds.length === 0) return [...sessions];
    const gone = new Set(deletedIds);
    return sessions.filter((s) => !gone.has(s.id));
}

/** Wire format of the `logs` column. Tombstones are passed through unchanged. */
export function serializeLogs(notebook: Record<string, LoggedExercise[]>, sessions: WorkoutSession[], deletedIds: readonly string[] = []) {
    return deletedIds.length ? { v1: notebook, v2: sessions, v2_deleted: [...deletedIds] } : { v1: notebook, v2: sessions };
}

const cleanSet = (s: SetLog): SetLog => ({ weight: String(s?.weight ?? ''), reps: String(s?.reps ?? ''), ...(s?.type ? { type: s.type } : {}) });

/** Deep copy of the notebook exercises at the moment of finishing. */
export function snapshotExercises(list: readonly LoggedExercise[]): LoggedExercise[] {
    return list.map((ex) => ({ id: ex.id, name: ex.name, sets: (ex.sets ?? []).map(cleanSet) }));
}

/** A workout can only be finished when the category has at least one exercise. */
export function canFinishWorkout(exercises: readonly LoggedExercise[] | undefined): boolean {
    return Array.isArray(exercises) && exercises.some((ex) => ex && typeof ex.name === 'string' && ex.name.trim() !== '');
}

export function createSession(input: { id: string; category: string; exercises: readonly LoggedExercise[]; now: Date }): WorkoutSession {
    return {
        id: input.id,
        completedAt: input.now.toISOString(),
        category: input.category,
        exercises: snapshotExercises(input.exercises),
    };
}

/**
 * The "Antrenmanı Bitir" step on the data: records the attempt `sessionId`
 * once. Returns the (possibly unchanged) list, or 'empty' when the category
 * has no exercise. Calling it again with the same id changes nothing.
 */
export function finishSession(
    sessions: readonly WorkoutSession[],
    notebook: Record<string, LoggedExercise[]>,
    category: string,
    sessionId: string,
    now: Date,
): { sessions: WorkoutSession[]; created: boolean } | 'empty' {
    if (sessions.some((s) => s.id === sessionId)) return { sessions: [...sessions], created: false };
    const exercises = notebook[category] ?? [];
    if (!canFinishWorkout(exercises)) return 'empty';
    return { sessions: appendSession(sessions, createSession({ id: sessionId, category, exercises, now })), created: true };
}

const sessionTime = (s: WorkoutSession) => parseCompletedAt(s.completedAt)?.getTime() ?? -Infinity;

/**
 * Keeps the newest `max` sessions by completion time (original order kept);
 * sessions with an invalid date are the first to go.
 */
export function capSessions(sessions: readonly WorkoutSession[], max = MAX_SESSIONS): WorkoutSession[] {
    if (sessions.length <= max) return [...sessions];
    const keep = new Set([...sessions].sort((a, b) => sessionTime(b) - sessionTime(a)).slice(0, max));
    return sessions.filter((s) => keep.has(s));
}

/**
 * Adds a session. Idempotent by id: the id is created once per "Antrenmanı
 * Bitir" attempt, so a double tap, a retried request or a re-sync of the same
 * attempt never adds it twice. Two separate workouts have different ids and
 * are both kept, even with identical exercises on the same day.
 */
export function appendSession(sessions: readonly WorkoutSession[], session: WorkoutSession, max = MAX_SESSIONS): WorkoutSession[] {
    if (sessions.some((s) => s.id === session.id)) return [...sessions];
    return capSessions([...sessions, session], max);
}

/**
 * Union by id (first list wins on conflicts). Sessions are append-only, so a
 * session present on either side is kept: this protects a session that is in
 * the device copy but missing from the cloud row (e.g. an older app version
 * rewrote the row without logs.v2).
 */
export function mergeSessions(primary: readonly WorkoutSession[], secondary: readonly WorkoutSession[], max = MAX_SESSIONS): WorkoutSession[] {
    const ids = new Set(primary.map((s) => s.id));
    return capSessions([...primary, ...secondary.filter((s) => !ids.has(s.id))], max);
}

/** Ids in `a` that are not in `b`. */
export function missingSessions(a: readonly WorkoutSession[], b: readonly WorkoutSession[]): WorkoutSession[] {
    const ids = new Set(b.map((s) => s.id));
    return a.filter((s) => !ids.has(s.id));
}

/** Newest first, valid dates only; for the history list. */
export function recentSessions(sessions: readonly WorkoutSession[], limit = 10): WorkoutSession[] {
    return sessions
        .filter((s) => parseCompletedAt(s.completedAt))
        .sort((a, b) => parseCompletedAt(b.completedAt)!.getTime() - parseCompletedAt(a.completedAt)!.getTime())
        .slice(0, limit);
}

export function newSessionId(): string {
    const c = (globalThis as { crypto?: Crypto }).crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
