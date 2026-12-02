import { describe, expect, it } from 'vitest';
import snapshot from '../data/usda-sr-legacy-snapshot.json';
import { CATALOG_VERSION, RECIPES } from '../lib/recipes/catalog';
import { FOODS, FOODS_BY_ID } from '../lib/recipes/foods';
import {
    USDA_SOURCE,
    ingredientNutrients,
    proteinDensity,
    recipeNutrition,
    scaleRecipe,
    totalMinutes,
    usdaRecord,
} from '../lib/recipes/nutrition';
import { ALLERGENS, excludeAllergens, recipeAllergens } from '../lib/recipes/allergens';
import { FILTERS, isQuick, matchesQuery, normalizeText, searchRecipes, sortByProtein, sortFeatured } from '../lib/recipes/search';
import { recipeTags } from '../lib/recipes/tags';
import { validateCatalog, validateRecipe } from '../lib/recipes/validate';
import type { Recipe } from '../lib/recipes/types';

const byId = (id: string) => RECIPES.find((r) => r.id === id)!;
const usda = (fdcId: number) => usdaRecord(fdcId)!.per100g;

const base: Recipe = {
    id: 'test-tarif',
    name: 'Test',
    description: 'd',
    category: 'lunch',
    mealTypes: ['lunch'],
    servings: 2,
    prepMin: 5,
    cookMin: 5,
    difficulty: 'easy',
    ingredients: [
        { food: 'chicken_breast', grams: 200 },
        { food: 'rice', grams: 100 },
    ],
    steps: ['Pişir.'],
};

describe('recipe catalogue', () => {
    it('has 40 recipes in the agreed split, and passes every schema check', () => {
        expect(RECIPES).toHaveLength(40);
        const count = (c: string) => RECIPES.filter((r) => r.category === c).length;
        expect([count('breakfast'), count('lunch'), count('dinner'), count('snack'), count('quick')]).toEqual([8, 10, 10, 6, 6]);
        expect(validateCatalog(RECIPES)).toEqual([]);
    });

    it('every "Hızlı" recipe takes 15 minutes or less', () => {
        for (const r of RECIPES.filter((x) => x.category === 'quick')) expect(totalMinutes(r), r.id).toBeLessThanOrEqual(15);
    });

    it('every ingredient maps to a USDA record in the bundled snapshot', () => {
        for (const food of FOODS) expect(usdaRecord(food.fdcId), food.id).toBeDefined();
        for (const r of RECIPES) for (const ing of r.ingredients) expect(FOODS_BY_ID.has(ing.food), `${r.id}/${ing.food}`).toBe(true);
    });

    it('rejects broken recipe data', () => {
        expect(validateRecipe({ ...base, ingredients: [{ food: 'unicorn', grams: 10 }] })).toEqual([expect.stringContaining('bilinmeyen malzeme unicorn')]);
        expect(validateRecipe({ ...base, ingredients: [{ food: 'rice', grams: 0 }] }).join()).toContain('gramaj');
        expect(validateRecipe({ ...base, ingredients: [{ food: 'rice', grams: Number.NaN }] }).join()).toContain('gramaj');
        expect(validateRecipe({ ...base, servings: 0 }).join()).toContain('porsiyon');
        expect(validateRecipe({ ...base, steps: [] }).join()).toContain('adım');
        expect(validateRecipe({ ...base, category: 'quick', cookMin: 30 }).join()).toContain('15 dakika');
        expect(validateRecipe({ ...base, id: 'Bad Id' }).join()).toContain('id');
        expect(validateCatalog([base, base]).join()).toContain('tekrar');
    });

    it('records source, licence, version and retrieval date', () => {
        expect(USDA_SOURCE.license).toMatch(/CC0/);
        expect(USDA_SOURCE.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(snapshot.dataset).toMatch(/SR Legacy/);
        expect(CATALOG_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
        for (const f of snapshot.foods) expect(f.publicationDate).toBeTruthy();
    });

    it('works offline: catalogue and nutrient data are bundled modules (no fetch)', () => {
        const realFetch = globalThis.fetch;
        globalThis.fetch = (() => {
            throw new Error('offline');
        }) as typeof fetch;
        try {
            expect(searchRecipes(RECIPES, 'tavuk', null).length).toBeGreaterThan(0);
            expect(recipeNutrition(RECIPES[0]).perServing.kcal).toBeGreaterThan(0);
        } finally {
            globalThis.fetch = realFetch;
        }
    });
});

describe('nutrition engine', () => {
    it('ingredient value = per-100 g value × grams / 100', () => {
        const chicken = FOODS_BY_ID.get('chicken_breast')!;
        const n = ingredientNutrients(chicken, 150);
        const p = usda(171077);
        expect(n.protein).toBeCloseTo((p.protein! * 150) / 100, 6);
        expect(n.kcal).toBeCloseTo((p.kcal! * 150) / 100, 6);
    });

    it('recipe total is the sum of ingredients; per serving is total / servings', () => {
        const c = usda(171077);
        const r = usda(169756);
        const res = recipeNutrition(base);
        const total = (k: 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber') => (c[k]! * 200) / 100 + (r[k]! * 100) / 100;
        expect(res.total.protein).toBeCloseTo(total('protein'), 1);
        expect(res.total.kcal).toBe(Math.round(total('kcal')));
        expect(res.perServing.protein).toBeCloseTo(total('protein') / 2, 1);
        expect(res.perServing.carbs).toBeCloseTo(total('carbs') / 2, 1);
        expect(res.perServing.fat).toBeCloseTo(total('fat') / 2, 1);
        expect(res.perServing.fiber).toBeCloseTo(total('fiber') / 2, 1);
        expect(res.status).toBe('calculated');
    });

    it('scaling servings changes grams, counts and totals but not per-serving values', () => {
        const r = byId('protein-menemen'); // 2 servings, 4 eggs
        const one = scaleRecipe(r, 1);
        const four = scaleRecipe(r, 4);
        const egg = (s: typeof one) => s.ingredients.find((x) => x.food === 'egg')!;
        expect(egg(one).count).toBe(2);
        expect(egg(four).count).toBe(8);
        expect(egg(four).grams).toBe(400);
        expect(four.perServing).toEqual(one.perServing);
        expect(four.total.protein).toBeCloseTo(one.perServing.protein * 4, 0);
        expect(scaleRecipe(r, 2).perServing).toEqual(recipeNutrition(r).perServing);
        expect(() => scaleRecipe(r, 0)).toThrow();
    });

    it('large serving counts stay exact', () => {
        const s = scaleRecipe(byId('etli-nohut'), 12);
        expect(s.ingredients.find((x) => x.food === 'chickpea')!.grams).toBe(900);
        expect(Math.abs(s.total.kcal - recipeNutrition(byId('etli-nohut')).perServing.kcal * 12)).toBeLessThanOrEqual(6);
    });

    it('an approximate USDA match makes the recipe "estimated" and says why', () => {
        const res = recipeNutrition(byId('lor-peynirli-omlet'));
        expect(res.status).toBe('estimated');
        expect(res.issues.map((x) => x.food)).toContain('lor');
        expect(res.issues.find((x) => x.food === 'lor')!.detail).toMatch(/cottage cheese/);
    });

    it('a nutrient missing from the USDA record is reported, not silently filled', () => {
        const res = recipeNutrition({ ...base, ingredients: [{ food: 'shrimp', grams: 100 }] });
        expect(res.status).toBe('estimated');
        expect(res.issues).toEqual([expect.objectContaining({ food: 'shrimp', kind: 'missing-nutrient' })]);
    });

    it('an unknown ingredient is reported and makes the recipe estimated', () => {
        const res = recipeNutrition({ ...base, ingredients: [...base.ingredients, { food: 'unicorn', grams: 5 }] });
        expect(res.status).toBe('estimated');
        expect(res.issues[0].kind).toBe('unknown-food');
    });

    it('every recipe has plausible, positive values', () => {
        for (const r of RECIPES) {
            const { perServing } = recipeNutrition(r);
            expect(perServing.kcal, r.id).toBeGreaterThan(80);
            expect(perServing.kcal, r.id).toBeLessThan(900);
            expect(perServing.protein, r.id).toBeGreaterThan(5);
            // Atwater check: macros explain the energy within ±20 %.
            const atwater = perServing.protein * 4 + perServing.carbs * 4 + perServing.fat * 9;
            expect(Math.abs(atwater - perServing.kcal) / perServing.kcal, r.id).toBeLessThan(0.2);
        }
    });
});

describe('allergen engine', () => {
    it('uses exactly the 14 EU Annex II categories', () => {
        expect(ALLERGENS).toHaveLength(14);
    });

    it('derives allergens from ingredients', () => {
        expect(recipeAllergens(byId('lor-peynirli-omlet')).contains).toEqual(['egg', 'milk']);
        expect(recipeAllergens(byId('tereyagli-karides-sote')).contains).toEqual(['crustaceans', 'milk']);
        expect(recipeAllergens(byId('zeytinyagli-fasulye-pilaki')).contains).toEqual(['celery']);
    });

    it('collects several allergens and keeps brand-dependent ones separate', () => {
        const a = recipeAllergens(byId('kayisili-badem-toplari'));
        expect(a.contains).toEqual(['gluten', 'peanut', 'nuts', 'sulphites']);
        expect(a.sources.nuts).toEqual(['almond']);
        const durum = recipeAllergens(byId('ton-balikli-durum'));
        expect(durum.contains).toEqual(['gluten', 'fish', 'milk']);
        expect(durum.mayVaryByBrand).toEqual(['soy', 'sesame']);
    });

    it('every food carries known codes only', () => {
        const codes = new Set(ALLERGENS.map((a) => a.code));
        for (const f of FOODS) for (const c of [...f.allergens, ...(f.brandAllergens ?? [])]) expect(codes.has(c), f.id).toBe(true);
        expect(recipeAllergens(byId('etli-kuru-fasulye')).contains).toEqual([]);
    });

    it('future preference filter removes recipes with an excluded allergen, brand-dependent included', () => {
        const noFish = excludeAllergens(RECIPES, ['fish']);
        expect(noFish.some((r) => recipeAllergens(r).contains.includes('fish'))).toBe(false);
        expect(excludeAllergens(RECIPES, ['soy']).find((r) => r.id === 'ton-balikli-durum')).toBeUndefined();
        expect(excludeAllergens(RECIPES, [])).toHaveLength(40);
    });
});

describe('search, filters and ordering', () => {
    it('normalises Turkish text', () => {
        expect(normalizeText('  Öğle  YEMEĞİ ')).toBe('ogle yemegi');
        expect(normalizeText('IŞIK')).toBe('isik');
    });

    it('finds by name, main ingredient and category; all words required', () => {
        expect(matchesQuery(byId('lor-peynirli-omlet'), 'omlet')).toBe(true);
        expect(matchesQuery(byId('yogurtlu-tavuk-kasesi'), 'tavuk yogurt')).toBe(true);
        expect(matchesQuery(byId('firinda-hamsi'), 'hamsi')).toBe(true);
        expect(matchesQuery(byId('firinda-hamsi'), 'kahvalti')).toBe(false);
        expect(searchRecipes(RECIPES, 'kahvaltı', null).every((r) => r.mealTypes.includes('breakfast'))).toBe(true);
        expect(searchRecipes(RECIPES, 'nohut', null).map((r) => r.id)).toEqual(
            expect.arrayContaining(['etli-nohut', 'tahinli-humus-sebze', 'ton-balikli-nohut-salatasi']),
        );
        expect(searchRecipes(RECIPES, 'zzz', null)).toEqual([]);
    });

    it('filters by meal and by preparation time', () => {
        expect(FILTERS.map((f) => f.id)).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'quick']);
        const quick = searchRecipes(RECIPES, '', 'quick');
        expect(quick.length).toBeGreaterThanOrEqual(6);
        expect(quick.every((r) => isQuick(r))).toBe(true);
        expect(searchRecipes(RECIPES, '', 'dinner').every((r) => r.mealTypes.includes('dinner'))).toBe(true);
    });

    it('sorts by protein per serving, deterministically', () => {
        const sorted = sortByProtein(RECIPES);
        const proteins = sorted.map((r) => recipeNutrition(r).perServing.protein);
        expect(proteins).toEqual([...proteins].sort((a, b) => b - a));
        expect(sortByProtein([...RECIPES].reverse()).map((r) => r.id)).toEqual(sorted.map((r) => r.id));
    });

    it('featured list starts with the featured recipes', () => {
        const featured = RECIPES.filter((r) => r.featured).map((r) => r.id);
        expect(featured.length).toBeGreaterThanOrEqual(4);
        expect(sortFeatured(RECIPES).slice(0, featured.length).map((r) => r.id)).toEqual(featured);
    });
});

describe('tags', () => {
    it('vegetarian/vegan come from ingredients; protein claims use EU energy thresholds', () => {
        const tag = (id: string) => recipeTags(byId(id), recipeNutrition(byId(id)).perServing);
        expect(tag('zeytinyagli-fasulye-pilaki')).toEqual(['vegetarian', 'vegan', 'high-protein']);
        expect(tag('lor-peynirli-omlet')).toContain('vegetarian');
        expect(tag('lor-peynirli-omlet')).not.toContain('vegan');
        expect(tag('etli-nohut')).not.toContain('vegetarian');
        expect(tag('kayisili-badem-toplari')).toContain('protein-source');
        expect(proteinDensity({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })).toBe(0);
    });
});
