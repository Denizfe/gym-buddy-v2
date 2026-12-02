// Muscle-group taxonomy and multi-group workout-day helpers. Shared by the app
// and the AI proxy (no imports, so Deno can bundle it).
//
// Storage is unchanged: a planned workout day is still one notebook category
// (user_data.logs.v1[category]) and a finished workout still has one
// `category` string. A multi-group day uses the readable name
// "Göğüs + Omuz + Triceps"; a single group keeps its old name ("Göğüs"), so
// existing data and older app versions read it as before.

export const ALL_BODY = 'Tüm Vücut';

/** The app's muscle groups, in display order. Values are stored as-is; do not rename. */
export const MUSCLE_GROUPS = [ALL_BODY, 'Göğüs', 'Sırt', 'Bacak', 'Omuz', 'Biceps', 'Triceps', 'Karın', 'Kardiyo'];

export const GROUP_SEPARATOR = ' + ';

const order = (g: string) => MUSCLE_GROUPS.indexOf(g);

/** Known groups only, without duplicates, in display order. "Tüm Vücut" excludes every other group. */
export function normalizeMuscleGroups(groups: readonly unknown[]): string[] {
    const known = [...new Set(groups.filter((g): g is string => typeof g === 'string' && order(g) >= 0))];
    if (known.includes(ALL_BODY)) return [ALL_BODY];
    return known.sort((a, b) => order(a) - order(b));
}

/**
 * Selecting or deselecting a group. "Tüm Vücut" already covers every region,
 * so choosing it clears the others and choosing another group clears it.
 */
export function toggleMuscleGroup(selected: readonly string[], group: string): string[] {
    if (order(group) < 0) return normalizeMuscleGroups(selected);
    if (selected.includes(group)) return selected.filter((g) => g !== group);
    if (group === ALL_BODY) return [ALL_BODY];
    return normalizeMuscleGroups([...selected.filter((g) => g !== ALL_BODY), group]);
}

/** Notebook category for a workout day. One group keeps its legacy name. */
export function planCategoryName(groups: readonly string[]): string {
    return normalizeMuscleGroups(groups).join(GROUP_SEPARATOR);
}

/** Groups a stored category stands for. Legacy/custom categories are returned as they are. */
export function muscleGroupsOfCategory(category: string): string[] {
    if (!category.includes(GROUP_SEPARATOR)) return [category];
    const parts = category.split(GROUP_SEPARATOR).map((p) => p.trim());
    const groups = normalizeMuscleGroups(parts);
    return groups.length === parts.length ? groups : [category];
}

/** Selected groups that no planned exercise is tagged with ("Tüm Vücut" needs no tag). */
export function uncoveredGroups(groups: readonly string[], exercises: readonly { muscleGroup?: string }[]): string[] {
    const wanted = normalizeMuscleGroups(groups);
    if (wanted.length <= 1) return [];
    const covered = new Set(exercises.map((e) => e.muscleGroup));
    return wanted.filter((g) => !covered.has(g));
}

/** Rough guide: groups that fit in one session of the given length ("45 dakika", "1.5 saat"). */
export function maxGroupsForDuration(duration: string): number {
    const m = duration.trim().match(/^(\d+(?:\.\d+)?)\s*(dakika|saat)$/);
    if (!m) return 3;
    const minutes = parseFloat(m[1]) * (m[2] === 'saat' ? 60 : 1);
    if (minutes <= 15) return 1;
    if (minutes <= 30) return 2;
    if (minutes <= 45) return 3;
    if (minutes <= 60) return 4;
    return 5;
}

/** Advisory text when a day has more groups than its duration comfortably fits. Never blocks the choice. */
export function volumeWarning(groups: readonly string[], duration: string): string | null {
    const n = normalizeMuscleGroups(groups).filter((g) => g !== ALL_BODY).length;
    const max = maxGroupsForDuration(duration);
    if (n <= max) return null;
    return `${duration} için ${n} kas grubu yoğun olabilir. Her bölgeye az hareket düşer; süreyi uzatmayı veya grupları farklı günlere bölmeyi düşünün.`;
}

/**
 * Removes exercises the AI tagged with a known group the user did not select
 * (multi-group plans only). Untagged or unknown tags are kept: the model only
 * tags multi-group plans, and an unknown tag is not evidence of a wrong group.
 */
export function dropUnselectedGroups<T extends { muscleGroup?: string }>(
    groups: readonly string[],
    exercises: readonly T[],
): { kept: T[]; dropped: T[] } {
    const wanted = normalizeMuscleGroups(groups);
    if (wanted.length <= 1) return { kept: [...exercises], dropped: [] };
    const kept: T[] = [];
    const dropped: T[] = [];
    for (const ex of exercises) {
        const tag = ex.muscleGroup;
        if (tag && order(tag) >= 0 && !wanted.includes(tag)) dropped.push(ex);
        else kept.push(ex);
    }
    return { kept, dropped };
}
