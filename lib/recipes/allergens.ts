// Deterministic allergen rules (EU Regulation 1169/2011, Annex II). A recipe's
// allergens are the union of its ingredients' codes. AI is never asked.
// See docs/RECIPE_ALLERGEN_RULES.md.

import { FOODS_BY_ID } from './foods';
import type { AllergenCode, Recipe } from './types';

export const ALLERGENS: { code: AllergenCode; labelTr: string }[] = [
    { code: 'gluten', labelTr: 'Gluten içeren tahıllar' },
    { code: 'crustaceans', labelTr: 'Kabuklular' },
    { code: 'egg', labelTr: 'Yumurta' },
    { code: 'fish', labelTr: 'Balık' },
    { code: 'peanut', labelTr: 'Yer fıstığı' },
    { code: 'soy', labelTr: 'Soya' },
    { code: 'milk', labelTr: 'Süt' },
    { code: 'nuts', labelTr: 'Sert kabuklu yemişler' },
    { code: 'celery', labelTr: 'Kereviz' },
    { code: 'mustard', labelTr: 'Hardal' },
    { code: 'sesame', labelTr: 'Susam' },
    { code: 'sulphites', labelTr: 'Kükürt dioksit ve sülfitler' },
    { code: 'lupin', labelTr: 'Acı bakla (lupin)' },
    { code: 'molluscs', labelTr: 'Yumuşakçalar' },
];

const ORDER = new Map(ALLERGENS.map((a, idx) => [a.code, idx]));
const LABEL = new Map(ALLERGENS.map((a) => [a.code, a.labelTr]));

export const allergenLabel = (code: AllergenCode): string => LABEL.get(code) ?? code;

export const ALLERGEN_NOTICE =
    'Alerjen bilgisi malzeme listesine dayanır. Paketli ürünlerin içeriği ve çapraz bulaşma ihtimali markaya göre değişir; ' +
    'alerjiniz varsa ürün etiketlerini kontrol edin. Bu liste bir tarifin alerjen içermediğini garanti etmez.';

export interface RecipeAllergens {
    /** Allergens the listed ingredients contain. */
    contains: AllergenCode[];
    /** Extra allergens some brands of a listed packaged ingredient contain or may contain. */
    mayVaryByBrand: AllergenCode[];
    /** Ingredient ids behind each code, for "neden?" explanations and tests. */
    sources: Partial<Record<AllergenCode, string[]>>;
}

const sorted = (codes: Iterable<AllergenCode>) => [...new Set(codes)].sort((a, b) => (ORDER.get(a) ?? 99) - (ORDER.get(b) ?? 99));

export function recipeAllergens(recipe: Recipe): RecipeAllergens {
    const contains = new Set<AllergenCode>();
    const brand = new Set<AllergenCode>();
    const sources: Partial<Record<AllergenCode, string[]>> = {};
    for (const ing of recipe.ingredients) {
        const food = FOODS_BY_ID.get(ing.food);
        if (!food) continue; // validateCatalog reports unknown foods
        for (const code of food.allergens) {
            contains.add(code);
            (sources[code] ??= []).includes(food.id) || sources[code]!.push(food.id);
        }
        for (const code of food.brandAllergens ?? []) brand.add(code);
    }
    return {
        contains: sorted(contains),
        mayVaryByBrand: sorted([...brand].filter((c) => !contains.has(c))),
        sources,
    };
}

/**
 * For the future preferences phase: recipes that contain none of the excluded
 * allergens, counting brand-dependent ones as present (the cautious choice).
 */
export function excludeAllergens(recipes: readonly Recipe[], excluded: readonly AllergenCode[]): Recipe[] {
    if (excluded.length === 0) return [...recipes];
    return recipes.filter((r) => {
        const a = recipeAllergens(r);
        return !excluded.some((code) => a.contains.includes(code) || a.mayVaryByBrand.includes(code));
    });
}
