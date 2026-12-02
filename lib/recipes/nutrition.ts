// Deterministic nutrition for recipes. Values come only from ingredient grams
// and the bundled USDA snapshot:
//   ingredient = per100g × grams / 100
//   recipe total = Σ ingredients
//   per serving = total / servings
// No AI, no network. See docs/RECIPE_NUTRITION_METHODOLOGY.md.

import snapshot from '../../data/usda-sr-legacy-snapshot.json';
import { FOODS_BY_ID } from './foods';
import type { Food, Nutrients, Recipe, RecipeIngredient } from './types';

export type NutrientKey = keyof Nutrients;
export const NUTRIENT_KEYS: NutrientKey[] = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];

interface UsdaRecord {
    fdcId: number;
    description: string;
    ndbNumber?: string | null;
    publicationDate?: string | null;
    per100g: Record<NutrientKey, number | null>;
}

export const USDA_SOURCE = {
    name: snapshot.source,
    dataset: snapshot.dataset,
    license: snapshot.license,
    retrieved: snapshot.retrieved,
    citation: snapshot.citation,
};

const USDA_BY_ID: ReadonlyMap<number, UsdaRecord> = new Map((snapshot.foods as UsdaRecord[]).map((r) => [r.fdcId, r]));

export const usdaRecord = (fdcId: number): UsdaRecord | undefined => USDA_BY_ID.get(fdcId);

export type NutritionStatus = 'calculated' | 'estimated';

export interface NutritionIssue {
    food: string;
    kind: 'unknown-food' | 'missing-usda-record' | 'approximate-match' | 'missing-nutrient';
    detail: string;
}

export interface RecipeNutrition {
    total: Nutrients;
    perServing: Nutrients;
    /** 'calculated': every ingredient maps exactly to a complete USDA record. */
    status: NutritionStatus;
    issues: NutritionIssue[];
}

const zero = (): Nutrients => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });

/** kcal to whole numbers, grams to one decimal. */
export const roundNutrients = (n: Nutrients): Nutrients => ({
    kcal: Math.round(n.kcal),
    protein: Math.round(n.protein * 10) / 10,
    carbs: Math.round(n.carbs * 10) / 10,
    fat: Math.round(n.fat * 10) / 10,
    fiber: Math.round(n.fiber * 10) / 10,
});

/** Nutrients of `grams` of one food (unrounded). Missing nutrients count as 0 and are reported. */
export function ingredientNutrients(food: Food, grams: number, issues?: NutritionIssue[]): Nutrients {
    const rec = USDA_BY_ID.get(food.fdcId);
    const out = zero();
    if (!rec) {
        issues?.push({ food: food.id, kind: 'missing-usda-record', detail: `USDA ${food.fdcId} pakette yok` });
        return out;
    }
    for (const key of NUTRIENT_KEYS) {
        const per100 = rec.per100g[key];
        if (per100 === null || per100 === undefined) {
            issues?.push({ food: food.id, kind: 'missing-nutrient', detail: `${food.nameTr}: ${key} USDA kaydında yok` });
            continue;
        }
        out[key] = (per100 * grams) / 100;
    }
    return out;
}

function sumIngredients(ingredients: readonly RecipeIngredient[], issues: NutritionIssue[]): Nutrients {
    const total = zero();
    for (const ing of ingredients) {
        const food = FOODS_BY_ID.get(ing.food);
        if (!food) {
            issues.push({ food: ing.food, kind: 'unknown-food', detail: `Bilinmeyen malzeme: ${ing.food}` });
            continue;
        }
        if (food.match === 'approximate') {
            issues.push({ food: food.id, kind: 'approximate-match', detail: `${food.nameTr}: ${food.matchNote ?? 'yaklaşık eşleşme'}` });
        }
        const n = ingredientNutrients(food, ing.grams, issues);
        for (const key of NUTRIENT_KEYS) total[key] += n[key];
    }
    return total;
}

/** Nutrition of a recipe as written (its own serving count). */
export function recipeNutrition(recipe: Recipe): RecipeNutrition {
    const issues: NutritionIssue[] = [];
    const total = sumIngredients(recipe.ingredients, issues);
    const perServing = zero();
    for (const key of NUTRIENT_KEYS) perServing[key] = total[key] / recipe.servings;
    // The same note can come from an ingredient used twice; report it once.
    const unique = issues.filter((x, idx) => issues.findIndex((y) => y.food === x.food && y.kind === x.kind && y.detail === x.detail) === idx);
    return {
        total: roundNutrients(total),
        perServing: roundNutrients(perServing),
        status: unique.length === 0 ? 'calculated' : 'estimated',
        issues: unique,
    };
}

export interface ScaledRecipe {
    servings: number;
    ingredients: (RecipeIngredient & { food: string })[];
    /** Totals for the chosen number of servings. */
    total: Nutrients;
    perServing: Nutrients;
}

/** Quantities and totals for `servings` portions. Per-serving values do not change. */
export function scaleRecipe(recipe: Recipe, servings: number): ScaledRecipe {
    if (!Number.isFinite(servings) || servings <= 0) throw new RangeError('Porsiyon sayısı pozitif olmalı.');
    const factor = servings / recipe.servings;
    const ingredients = recipe.ingredients.map((ing) => ({
        ...ing,
        grams: Math.round(ing.grams * factor * 10) / 10,
        ...(ing.count !== undefined ? { count: Math.round(ing.count * factor * 100) / 100 } : {}),
    }));
    const issues: NutritionIssue[] = [];
    const exactTotal = sumIngredients(recipe.ingredients, issues);
    const total = zero();
    const perServing = zero();
    for (const key of NUTRIENT_KEYS) {
        perServing[key] = exactTotal[key] / recipe.servings;
        total[key] = perServing[key] * servings;
    }
    return { servings, ingredients, total: roundNutrients(total), perServing: roundNutrients(perServing) };
}

/** Protein grams per 100 kcal: higher means a more protein-dense recipe. */
export const proteinDensity = (n: Nutrients): number => (n.kcal > 0 ? (n.protein * 100) / n.kcal : 0);

export const totalMinutes = (r: Recipe): number => r.prepMin + r.cookMin;
