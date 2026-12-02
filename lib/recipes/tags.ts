// Diet and nutrition tags, derived from ingredients and computed values only.

import { FOODS_BY_ID } from './foods';
import type { Nutrients, Recipe } from './types';

export type RecipeTag = 'vegetarian' | 'vegan' | 'high-protein' | 'protein-source';

export const TAG_LABELS: Record<RecipeTag, string> = {
    vegetarian: 'Vejetaryen',
    vegan: 'Vegan',
    'high-protein': 'Yüksek protein',
    'protein-source': 'Protein kaynağı',
};

/** Share of energy from protein (4 kcal per gram), 0–1. */
export const proteinEnergyShare = (n: Nutrients): number => (n.kcal > 0 ? (n.protein * 4) / n.kcal : 0);

/**
 * Tags follow the EU nutrition-claim thresholds (Regulation 1924/2006):
 * "high protein" ≥ 20 % of energy from protein, "source of protein" ≥ 12 %.
 * Vegetarian = no meat, fish or shellfish; vegan = no animal ingredient at all.
 */
export function recipeTags(recipe: Recipe, perServing: Nutrients): RecipeTag[] {
    const animals = recipe.ingredients.map((i) => FOODS_BY_ID.get(i.food)?.animal).filter(Boolean);
    const tags: RecipeTag[] = [];
    if (!animals.some((a) => a === 'meat' || a === 'fish' || a === 'shellfish')) tags.push('vegetarian');
    if (animals.length === 0) tags.push('vegan');
    const share = proteinEnergyShare(perServing);
    if (share >= 0.2) tags.push('high-protein');
    else if (share >= 0.12) tags.push('protein-source');
    return tags;
}
