import { describe, expect, it } from 'vitest';
import { isDateKey, waterProgress, workoutDays, workoutStreak } from '../lib/today';
import type { LoggedExercise } from '../types';

const ex = (date?: string): LoggedExercise => ({ id: Math.random().toString(), name: 'Squat', sets: [], ...(date ? { date } : {}) });

describe('waterProgress', () => {
    it("uses only today's entry and computes the exact percentage", () => {
        const p = waterProgress({ goal: 2500, log: { '2026-11-29': 1250, '2026-11-28': 3000 } }, '2026-11-29');
        expect(p).toEqual({ intake: 1250, goal: 2500, percent: 50, barPercent: 50, remaining: 1250, reached: false });
    });

    it('rounds the percentage and caps only the bar', () => {
        expect(waterProgress({ goal: 3000, log: { d: 1000 } }, 'd').percent).toBe(33);
        const over = waterProgress({ goal: 2000, log: { d: 2600 } }, 'd');
        expect(over.percent).toBe(130);
        expect(over.barPercent).toBe(100);
        expect(over.remaining).toBe(0);
        expect(over.reached).toBe(true);
    });

    it('shows zero (not invented data) when nothing is logged today', () => {
        const p = waterProgress({ goal: 2500, log: {} }, '2026-11-29');
        expect(p.intake).toBe(0);
        expect(p.percent).toBe(0);
        expect(p.reached).toBe(false);
    });

    it('has no percentage without a goal and ignores corrupt values', () => {
        expect(waterProgress({ goal: 0, log: { d: 500 } }, 'd')).toMatchObject({ intake: 500, percent: null, barPercent: 0 });
        expect(waterProgress({ goal: NaN, log: { d: -5 } }, 'd')).toMatchObject({ intake: 0, percent: null });
        expect(waterProgress({ goal: 2000, log: { d: 'x' as unknown as number } }, 'd').intake).toBe(0);
    });
});

describe('isDateKey', () => {
    it('accepts real calendar days only', () => {
        expect(isDateKey('2028-02-29')).toBe(true);
        expect(isDateKey('2026-02-29')).toBe(false);
        expect(isDateKey('2026-13-01')).toBe(false);
        expect(isDateKey('2026-1-01')).toBe(false);
        expect(isDateKey(undefined)).toBe(false);
    });
});

describe('workoutDays', () => {
    it('counts only exercises that carry a valid date (the current undated notebook gives none)', () => {
        expect(workoutDays({ Göğüs: [ex(), ex()], Bacak: [ex()] }).size).toBe(0);
        const days = workoutDays({ Göğüs: [ex('2026-11-28'), ex('2026-11-28')], Bacak: [ex('2026-11-29'), ex('bad')] });
        expect([...days].sort()).toEqual(['2026-11-28', '2026-11-29']);
    });

    it('tolerates malformed categories', () => {
        expect(workoutDays({ x: null as unknown as LoggedExercise[] }).size).toBe(0);
    });
});

describe('workoutStreak', () => {
    const today = new Date(2026, 10, 29, 9, 30); // 29 Nov 2026, local time

    it('is 0 with no dated workouts', () => {
        expect(workoutStreak([], today)).toEqual({ days: 0, trainedToday: false, lastDay: null });
    });

    it('counts consecutive days ending today', () => {
        expect(workoutStreak(['2026-11-27', '2026-11-28', '2026-11-29'], today)).toEqual({ days: 3, trainedToday: true, lastDay: '2026-11-29' });
    });

    it('keeps the streak alive until today is over (ends yesterday)', () => {
        expect(workoutStreak(['2026-11-27', '2026-11-28'], today)).toMatchObject({ days: 2, trainedToday: false });
    });

    it('breaks on a missed day', () => {
        expect(workoutStreak(['2026-11-25', '2026-11-26', '2026-11-28', '2026-11-29'], today).days).toBe(2);
        expect(workoutStreak(['2026-11-26', '2026-11-27'], today)).toEqual({ days: 0, trainedToday: false, lastDay: '2026-11-27' });
    });

    it('crosses month and leap-year boundaries in local time', () => {
        expect(workoutStreak(['2026-10-31', '2026-11-01'], new Date(2026, 10, 1, 0, 5)).days).toBe(2);
        expect(workoutStreak(['2028-02-28', '2028-02-29', '2028-03-01'], new Date(2028, 2, 1, 23, 59)).days).toBe(3);
    });

    it('uses the local day, not UTC (00:30 local is already the new day)', () => {
        const justAfterMidnight = new Date(2026, 10, 29, 0, 30);
        expect(workoutStreak(['2026-11-29'], justAfterMidnight)).toMatchObject({ days: 1, trainedToday: true });
    });

    it('ignores duplicates, invalid and future dates', () => {
        expect(workoutStreak(['2026-11-29', '2026-11-29', '2026-11-30', 'nope'], today)).toEqual({ days: 1, trainedToday: true, lastDay: '2026-11-29' });
    });
});
