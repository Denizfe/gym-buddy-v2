// Catalogue checks run by the test suite (and usable by a future content
// script). A broken recipe must fail CI, never reach the app silently.

import { FOODS_BY_ID } from './foods';
import { usdaRecord } from './nutrition';
import { QUICK_MAX_MINUTES } from './search';
import type { Food, Recipe } from './types';

const MEAL_TYPES = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
const CATEGORIES = new Set(['breakfast', 'lunch', 'dinner', 'snack', 'quick']);

export function validateFoods(foods: ReadonlyMap<string, Food> = FOODS_BY_ID): string[] {
    const errors: string[] = [];
    for (const food of foods.values()) {
        if (!usdaRecord(food.fdcId)) errors.push(`${food.id}: USDA ${food.fdcId} pakette yok`);
        if (food.match === 'approximate' && !food.matchNote) errors.push(`${food.id}: yaklaşık eşleşmenin açıklaması yok`);
    }
    return errors;
}

export function validateRecipe(r: Recipe, foods: ReadonlyMap<string, Food> = FOODS_BY_ID): string[] {
    const e: string[] = [];
    const at = (msg: string) => e.push(`${r.id || '(id yok)'}: ${msg}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id)) at('geçersiz id');
    if (!r.name?.trim()) at('ad yok');
    if (!r.description?.trim()) at('açıklama yok');
    if (!CATEGORIES.has(r.category)) at(`bilinmeyen kategori ${r.category}`);
    if (!Array.isArray(r.mealTypes) || r.mealTypes.length === 0 || !r.mealTypes.every((m) => MEAL_TYPES.has(m))) at('öğün türleri geçersiz');
    if (!Number.isInteger(r.servings) || r.servings < 1 || r.servings > 12) at('porsiyon sayısı geçersiz');
    if (!(r.prepMin >= 0) || !(r.cookMin >= 0)) at('süre geçersiz');
    if (r.category === 'quick' && r.prepMin + r.cookMin > QUICK_MAX_MINUTES) at(`hızlı tarif ${QUICK_MAX_MINUTES} dakikayı aşıyor`);
    if (!Array.isArray(r.steps) || r.steps.length === 0 || r.steps.some((s) => !s.trim())) at('adımlar eksik');
    if (!Array.isArray(r.ingredients) || r.ingredients.length === 0) at('malzeme yok');
    const seen = new Set<string>();
    for (const ing of r.ingredients ?? []) {
        if (!foods.has(ing.food)) at(`bilinmeyen malzeme ${ing.food}`);
        if (!(typeof ing.grams === 'number' && Number.isFinite(ing.grams) && ing.grams > 0)) at(`${ing.food}: gramaj geçersiz`);
        if (ing.count !== undefined && !(ing.count > 0 && ing.countUnit)) at(`${ing.food}: adet bilgisi eksik`);
        if (seen.has(ing.food)) at(`${ing.food} iki kez yazılmış`);
        seen.add(ing.food);
    }
    return e;
}

export function validateCatalog(recipes: readonly Recipe[], foods: ReadonlyMap<string, Food> = FOODS_BY_ID): string[] {
    const errors = [...validateFoods(foods)];
    const ids = new Set<string>();
    for (const r of recipes) {
        if (ids.has(r.id)) errors.push(`${r.id}: id tekrar ediyor`);
        ids.add(r.id);
        errors.push(...validateRecipe(r, foods));
    }
    return errors;
}
