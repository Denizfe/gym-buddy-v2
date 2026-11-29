// Pure selectors for the "Bugün" (Today) panel. They only read the user's
// data; nothing here creates or changes records.

import type { LoggedExercise, WaterData } from '../types';
import { addDays, localDateKey } from './date';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isDateKey(value: unknown): value is string {
    if (typeof value !== 'string' || !DATE_KEY.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export interface WaterProgress {
    /** ml logged for today (0 when nothing logged). */
    intake: number;
    /** daily goal in ml (0 = no goal set). */
    goal: number;
    /** Math.round(intake / goal * 100); null without a goal. May exceed 100. */
    percent: number | null;
    /** Width of the progress bar, 0–100. */
    barPercent: number;
    /** ml left to reach the goal (0 once reached). */
    remaining: number;
    reached: boolean;
}

const safeMl = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function waterProgress(water: Pick<WaterData, 'goal' | 'log'>, todayKey: string): WaterProgress {
    const intake = safeMl(water.log?.[todayKey]);
    const goal = safeMl(water.goal);
    if (goal === 0) return { intake, goal, percent: null, barPercent: 0, remaining: 0, reached: false };
    const percent = Math.round((intake / goal) * 100);
    return {
        intake,
        goal,
        percent,
        barPercent: Math.min(100, Math.max(0, (intake / goal) * 100)),
        remaining: Math.max(0, goal - intake),
        reached: intake >= goal,
    };
}

/** Distinct, valid workout days found in the notebook (only dated exercises). */
export function workoutDays(logs: Record<string, LoggedExercise[]>): Set<string> {
    const days = new Set<string>();
    for (const list of Object.values(logs ?? {})) {
        if (!Array.isArray(list)) continue;
        for (const ex of list) if (ex && isDateKey(ex.date)) days.add(ex.date);
    }
    return days;
}

export interface WorkoutStreak {
    /** Consecutive days with a workout, ending today (or yesterday if today has none yet). */
    days: number;
    trainedToday: boolean;
    /** Most recent workout day, or null when there is no dated workout. */
    lastDay: string | null;
}

/**
 * Daily workout streak in the device's local time zone. A missed day breaks
 * the streak; today not trained yet does not (the day is not over). Future
 * dates (clock changes, other devices) are ignored.
 */
export function workoutStreak(days: Iterable<string>, today: Date = new Date()): WorkoutStreak {
    const todayKey = localDateKey(today);
    const set = new Set<string>();
    let lastDay: string | null = null;
    for (const d of days) {
        if (!isDateKey(d) || d > todayKey) continue;
        set.add(d);
        if (lastDay === null || d > lastDay) lastDay = d;
    }
    const trainedToday = set.has(todayKey);
    let cursor = trainedToday ? today : addDays(today, -1);
    let count = 0;
    while (count < 3660 && set.has(localDateKey(cursor))) {
        count++;
        cursor = addDays(cursor, -1);
    }
    return { days: count, trainedToday, lastDay };
}
