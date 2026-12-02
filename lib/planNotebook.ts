import type { Exercise, LoggedExercise } from '../types';

/**
 * Adds a planned workout to the notebook under `category` (one notebook tab
 * per workout day). Exercises already in that tab are kept as they are, with
 * their sets; only new names are appended. Other tabs are never touched.
 */
export function addPlanToNotebook(
    logs: Record<string, LoggedExercise[]>,
    exercises: readonly Exercise[],
    category: string,
    newId: () => string = () => Date.now().toString() + Math.random(),
): Record<string, LoggedExercise[]> {
    const current = logs[category] || [];
    const existing = new Set(current.map((ex) => ex.name));
    const added: LoggedExercise[] = [];
    for (const ex of exercises) {
        if (!ex.name || existing.has(ex.name)) continue;
        existing.add(ex.name);
        added.push({ id: newId(), name: ex.name, sets: [{ weight: '', reps: '' }] });
    }
    return added.length ? { ...logs, [category]: [...current, ...added] } : logs;
}
