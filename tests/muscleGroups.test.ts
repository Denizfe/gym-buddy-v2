import { describe, expect, it } from 'vitest';
import {
    ALL_BODY,
    MUSCLE_GROUPS,
    dropUnselectedGroups,
    maxGroupsForDuration,
    muscleGroupsOfCategory,
    normalizeMuscleGroups,
    planCategoryName,
    toggleMuscleGroup,
    uncoveredGroups,
    volumeWarning,
} from '../lib/muscleGroups';
import { MUSCLE_GROUPS as FROM_CONSTANTS } from '../constants';
import { addPlanToNotebook } from '../lib/planNotebook';
import { normalizeUserData } from '../services/userData';
import type { Exercise, LoggedExercise } from '../types';

describe('muscle group taxonomy', () => {
    it('keeps the existing names and order (stored values must not change)', () => {
        expect(MUSCLE_GROUPS).toEqual(['Tüm Vücut', 'Göğüs', 'Sırt', 'Bacak', 'Omuz', 'Biceps', 'Triceps', 'Karın', 'Kardiyo']);
        expect(FROM_CONSTANTS).toBe(MUSCLE_GROUPS);
    });
});

describe('toggleMuscleGroup', () => {
    it('selects one group', () => {
        expect(toggleMuscleGroup([], 'Göğüs')).toEqual(['Göğüs']);
    });
    it('selects two and five groups, kept in display order', () => {
        expect(toggleMuscleGroup(['Omuz'], 'Göğüs')).toEqual(['Göğüs', 'Omuz']);
        let sel: string[] = [];
        for (const g of ['Triceps', 'Omuz', 'Göğüs', 'Biceps', 'Karın']) sel = toggleMuscleGroup(sel, g);
        expect(sel).toEqual(['Göğüs', 'Omuz', 'Biceps', 'Triceps', 'Karın']);
    });
    it('tapping a selected group removes it; it cannot be selected twice', () => {
        expect(toggleMuscleGroup(['Göğüs', 'Omuz'], 'Göğüs')).toEqual(['Omuz']);
        expect(normalizeMuscleGroups(['Göğüs', 'Göğüs', 'Omuz'])).toEqual(['Göğüs', 'Omuz']);
    });
    it('"Tüm Vücut" is exclusive', () => {
        expect(toggleMuscleGroup(['Göğüs', 'Omuz'], ALL_BODY)).toEqual([ALL_BODY]);
        expect(toggleMuscleGroup([ALL_BODY], 'Bacak')).toEqual(['Bacak']);
        expect(normalizeMuscleGroups([ALL_BODY, 'Bacak'])).toEqual([ALL_BODY]);
    });
    it('ignores unknown groups', () => {
        expect(toggleMuscleGroup(['Göğüs'], 'Ön Kol')).toEqual(['Göğüs']);
        expect(normalizeMuscleGroups(['x', 3, null, 'Sırt'])).toEqual(['Sırt']);
    });
});

describe('planCategoryName / muscleGroupsOfCategory', () => {
    it('one group keeps the legacy category name', () => {
        expect(planCategoryName(['Göğüs'])).toBe('Göğüs');
        expect(muscleGroupsOfCategory('Göğüs')).toEqual(['Göğüs']);
    });
    it('several groups make one readable day name, independent of tap order', () => {
        expect(planCategoryName(['Triceps', 'Göğüs', 'Omuz'])).toBe('Göğüs + Omuz + Triceps');
        expect(muscleGroupsOfCategory('Göğüs + Omuz + Triceps')).toEqual(['Göğüs', 'Omuz', 'Triceps']);
    });
    it('custom categories (e.g. from AI Buddy) are left as they are', () => {
        expect(muscleGroupsOfCategory('Push Day')).toEqual(['Push Day']);
        expect(muscleGroupsOfCategory('Push + Pull')).toEqual(['Push + Pull']);
    });
});

describe('plan coverage and volume', () => {
    it('reports selected groups that the AI plan left out', () => {
        const ex = [{ muscleGroup: 'Göğüs' }, { muscleGroup: 'Göğüs' }, { muscleGroup: 'Omuz' }];
        expect(uncoveredGroups(['Göğüs', 'Omuz', 'Triceps'], ex)).toEqual(['Triceps']);
        expect(uncoveredGroups(['Göğüs', 'Omuz'], ex)).toEqual([]);
        // single-group plans need no tags
        expect(uncoveredGroups(['Göğüs'], [{}])).toEqual([]);
    });
    it('warns (without blocking) when a day has more groups than its duration fits', () => {
        expect(maxGroupsForDuration('15 dakika')).toBe(1);
        expect(maxGroupsForDuration('45 dakika')).toBe(3);
        expect(maxGroupsForDuration('1.5 saat')).toBe(5);
        expect(volumeWarning(['Göğüs', 'Omuz', 'Triceps'], '45 dakika')).toBeNull();
        expect(volumeWarning(['Göğüs', 'Omuz', 'Triceps', 'Biceps', 'Karın'], '45 dakika')).toMatch(/5 kas grubu/);
        expect(volumeWarning([ALL_BODY], '15 dakika')).toBeNull();
    });
});

const plan = (...names: string[]): Exercise[] => names.map((name) => ({ name, description: '', keyPoints: [] }));
let n = 0;
const id = () => `id-${++n}`;

describe('addPlanToNotebook', () => {
    it('saves a multi-group day as one notebook tab and leaves other tabs untouched', () => {
        const chest: LoggedExercise[] = [{ id: 'a', name: 'Bench Press', sets: [{ weight: '60', reps: '10' }] }];
        const logs = { Göğüs: chest };
        const out = addPlanToNotebook(logs, plan('Bench Press', 'Overhead Press', 'Dips'), 'Göğüs + Omuz + Triceps', id);
        expect(out['Göğüs']).toBe(chest);
        expect(out['Göğüs + Omuz + Triceps'].map((e) => e.name)).toEqual(['Bench Press', 'Overhead Press', 'Dips']);
    });
    it('different days get different tabs; saving again keeps logged sets and adds only new names', () => {
        let logs = addPlanToNotebook({}, plan('Bench Press', 'Dips'), 'Göğüs + Triceps', id);
        logs = addPlanToNotebook(logs, plan('Row', 'Curl'), 'Sırt + Biceps', id);
        logs['Göğüs + Triceps'][0].sets = [{ weight: '70', reps: '8' }];
        const again = addPlanToNotebook(logs, plan('Bench Press', 'Dips', 'Fly', 'Fly'), 'Göğüs + Triceps', id);
        expect(Object.keys(again)).toEqual(['Göğüs + Triceps', 'Sırt + Biceps']);
        expect(again['Göğüs + Triceps'].map((e) => e.name)).toEqual(['Bench Press', 'Dips', 'Fly']);
        expect(again['Göğüs + Triceps'][0].sets).toEqual([{ weight: '70', reps: '8' }]);
        expect(addPlanToNotebook(again, plan('Row'), 'Sırt + Biceps', id)).toBe(again);
    });
    it('a multi-group tab survives the cloud/local round trip unchanged, next to legacy single tabs', () => {
        const logs = addPlanToNotebook({ Bacak: [{ id: 'l', name: 'Squat', sets: [] }] }, plan('Bench Press'), 'Göğüs + Omuz', id);
        const cloudRow = { profile: {}, logs: { v1: logs, v2: [] }, waterData: {} };
        const back = normalizeUserData(JSON.parse(JSON.stringify(cloudRow)));
        expect(back.logs).toEqual(logs);
    });
});

describe('multi-group regression (beta.4)', () => {
    const ex = (name: string, muscleGroup?: string) => ({ name, muscleGroup });

    it('chest + back + legs: each group named once, in display order', () => {
        expect(planCategoryName(['Bacak', 'Göğüs', 'Sırt'])).toBe('Göğüs + Sırt + Bacak');
    });

    it('a repeated group in a request counts once', () => {
        expect(normalizeMuscleGroups(['Göğüs', 'Omuz', 'Göğüs', 'Omuz'])).toEqual(['Göğüs', 'Omuz']);
    });

    it('drops exercises tagged with a group the user did not select', () => {
        const { kept, dropped } = dropUnselectedGroups(
            ['Göğüs', 'Omuz'],
            [ex('Bench Press', 'Göğüs'), ex('Squat', 'Bacak'), ex('Lateral Raise', 'Omuz')],
        );
        expect(kept.map((e) => e.name)).toEqual(['Bench Press', 'Lateral Raise']);
        expect(dropped.map((e) => e.name)).toEqual(['Squat']);
    });

    it('keeps untagged or unknown-tag exercises, and never filters single-group plans', () => {
        expect(dropUnselectedGroups(['Göğüs', 'Omuz'], [ex('A'), ex('B', 'Ön kol')]).dropped).toEqual([]);
        expect(dropUnselectedGroups(['Göğüs'], [ex('Squat', 'Bacak')]).kept).toHaveLength(1);
        expect(dropUnselectedGroups([ALL_BODY], [ex('Squat', 'Bacak')]).kept).toHaveLength(1);
    });

    it('five groups: missing ones are reported', () => {
        const five = ['Göğüs', 'Sırt', 'Bacak', 'Omuz', 'Karın'];
        expect(uncoveredGroups(five, [ex('a', 'Göğüs'), ex('b', 'Sırt'), ex('c', 'Bacak')])).toEqual(['Omuz', 'Karın']);
    });
});
