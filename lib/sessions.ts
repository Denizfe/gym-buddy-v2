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

/** Wire format of the `logs` column. */
export function serializeLogs(notebook: Record<string, LoggedExercise[]>, sessions: WorkoutSession[]) {
    return { v1: notebook, v2: sessions };
}

const cleanSet = (s: SetLog): SetLog => ({ weight: String(s?.weight ?? ''), reps: String(s?.reps ?? ''), ...(s?.type ? { type: s.type } : {}) });

/** Deep copy of the notebook exercises at the moment of finishing. */
export function snapshotExercises(list: readonly LoggedExercise[]): LoggedExercise[] {
    return list.map((ex) => ({ id: ex.id, name: ex.name, sets: (ex.sets ?? []).map(cleanSet) }));
}

const fingerprint = (list: readonly LoggedExercise[]) =>
    JSON.stringify(snapshotExercises(list).map((ex) => [ex.name, ex.sets.map((s) => [s.weight, s.reps, s.type ?? ''])]));

/** A workout can only be finished when the category has at least one exercise. */
export function canFinishWorkout(exercises: readonly LoggedExercise[] | undefined): boolean {
    return Array.isArray(exercises) && exercises.some((ex) => ex && typeof ex.name === 'string' && ex.name.trim() !== '');
}

/**
 * True when the same workout was already finished today: same category, same
 * local day and identical exercises/sets as the latest session of that
 * category. Stops a double tap or a second tap on an unchanged notebook from
 * counting twice; a changed notebook can be finished again.
 */
export function isDuplicateFinish(
    sessions: readonly WorkoutSession[],
    category: string,
    exercises: readonly LoggedExercise[],
    now: Date,
): boolean {
    let latest: WorkoutSession | null = null;
    let latestTime = -Infinity;
    for (const s of sessions) {
        if (s.category !== category) continue;
        const t = parseCompletedAt(s.completedAt)?.getTime();
        if (t !== undefined && t > latestTime) {
            latest = s;
            latestTime = t;
        }
    }
    if (!latest || sessionLocalDay(latest) !== localDateKey(now)) return false;
    return fingerprint(latest.exercises) === fingerprint(exercises);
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
 * Adds a session. Idempotent by id (a retried save never adds it twice).
 * Keeps the newest MAX_SESSIONS by completion time; sessions with an invalid
 * date are the first to go when the cap is reached.
 */
export function appendSession(sessions: readonly WorkoutSession[], session: WorkoutSession, max = MAX_SESSIONS): WorkoutSession[] {
    if (sessions.some((s) => s.id === session.id)) return [...sessions];
    const next = [...sessions, session];
    if (next.length <= max) return next;
    const time = (s: WorkoutSession) => parseCompletedAt(s.completedAt)?.getTime() ?? -Infinity;
    const keep = new Set([...next].sort((a, b) => time(b) - time(a)).slice(0, max));
    return next.filter((s) => keep.has(s));
}

/**
 * Union by id (first list wins on conflicts). Sessions are append-only, so a
 * session present on either side is kept: this protects a session that is in
 * the device copy but missing from the cloud row (e.g. an older app version
 * rewrote the row without logs.v2).
 */
export function mergeSessions(primary: readonly WorkoutSession[], secondary: readonly WorkoutSession[]): WorkoutSession[] {
    const ids = new Set(primary.map((s) => s.id));
    return [...primary, ...secondary.filter((s) => !ids.has(s.id))];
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
