// Search, filters and ordering for the recipe catalogue. Pure and
// deterministic: the same query always gives the same order.

import { FOODS_BY_ID } from './foods';
import { proteinDensity, recipeNutrition, totalMinutes } from './nutrition';
import type { MealType, Recipe } from './types';

export const QUICK_MAX_MINUTES = 15;

export type RecipeFilter = MealType | 'quick';

export const FILTERS: { id: RecipeFilter; label: string }[] = [
    { id: 'breakfast', label: 'Kahvaltı' },
    { id: 'lunch', label: 'Öğle' },
    { id: 'dinner', label: 'Akşam' },
    { id: 'snack', label: 'Ara öğün' },
    { id: 'quick', label: 'Hızlı (≤15 dk)' },
];

const CATEGORY_WORDS: Record<RecipeFilter, string> = {
    breakfast: 'kahvaltı',
    lunch: 'öğle yemeği',
    dinner: 'akşam yemeği',
    snack: 'ara öğün atıştırmalık',
    quick: 'hızlı pratik',
};

/** Lower-case, Turkish-aware, accent-free text for matching ("Öğle" ~ "ogle", "IŞIK" ~ "isik"). */
export function normalizeText(s: string): string {
    return s
        .toLocaleLowerCase('tr-TR')
        .replace(/ı/g, 'i')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export const isQuick = (r: Recipe): boolean => totalMinutes(r) <= QUICK_MAX_MINUTES;

export function matchesFilter(r: Recipe, filter: RecipeFilter | null): boolean {
    if (!filter) return true;
    if (filter === 'quick') return isQuick(r);
    return r.mealTypes.includes(filter);
}

const haystackCache = new WeakMap<Recipe, string>();
function haystack(r: Recipe): string {
    let h = haystackCache.get(r);
    if (h === undefined) {
        const foods = r.ingredients.map((ing) => FOODS_BY_ID.get(ing.food)?.nameTr ?? '');
        const cats = r.mealTypes.map((m) => CATEGORY_WORDS[m]);
        if (isQuick(r)) cats.push(CATEGORY_WORDS.quick);
        h = normalizeText([r.name, r.description, ...foods, ...cats].join(' '));
        haystackCache.set(r, h);
    }
    return h;
}

/** Every word of the query must appear in the name, description, ingredients or category. */
export function matchesQuery(r: Recipe, query: string): boolean {
    const words = normalizeText(query).split(' ').filter(Boolean);
    if (words.length === 0) return true;
    const h = haystack(r);
    return words.every((w) => h.includes(w));
}

const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name, 'tr');

/** Highest protein per serving first; ties by protein density, then name. */
export function sortByProtein(recipes: readonly Recipe[]): Recipe[] {
    const key = new Map(recipes.map((r) => [r, recipeNutrition(r).perServing]));
    return [...recipes].sort((a, b) => {
        const na = key.get(a)!;
        const nb = key.get(b)!;
        return nb.protein - na.protein || proteinDensity(nb) - proteinDensity(na) || byName(a, b);
    });
}

/** Featured recipes first (in catalogue order), the rest by protein density. */
export function sortFeatured(recipes: readonly Recipe[]): Recipe[] {
    const featured = recipes.filter((r) => r.featured);
    const rest = recipes.filter((r) => !r.featured);
    const density = new Map(rest.map((r) => [r, proteinDensity(recipeNutrition(r).perServing)]));
    return [...featured, ...rest.sort((a, b) => density.get(b)! - density.get(a)! || byName(a, b))];
}

export function searchRecipes(recipes: readonly Recipe[], query: string, filter: RecipeFilter | null): Recipe[] {
    return sortByProtein(recipes.filter((r) => matchesFilter(r, filter) && matchesQuery(r, query)));
}
