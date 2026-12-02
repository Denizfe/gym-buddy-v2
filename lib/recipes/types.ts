// Recipe catalogue types. The catalogue is static, versioned and bundled with
// the app (no network, no database). Nutrition values are never stored in a
// recipe: they are computed from ingredient grams and the USDA snapshot
// (see lib/recipes/nutrition.ts and docs/RECIPE_NUTRITION_METHODOLOGY.md).

/** EU Regulation 1169/2011 Annex II, the 14 allergen categories. */
export type AllergenCode =
    | 'gluten'
    | 'crustaceans'
    | 'egg'
    | 'fish'
    | 'peanut'
    | 'soy'
    | 'milk'
    | 'nuts'
    | 'celery'
    | 'mustard'
    | 'sesame'
    | 'sulphites'
    | 'lupin'
    | 'molluscs';

/** Animal origin, used to derive vegetarian / vegan tags (never typed in by hand). */
export type AnimalOrigin = 'meat' | 'fish' | 'shellfish' | 'egg' | 'dairy' | 'honey';

export interface Food {
    id: string;
    nameTr: string;
    /** USDA FoodData Central id; its values come from data/usda-sr-legacy-snapshot.json. */
    fdcId: number;
    /**
     * 'exact': the USDA record describes this ingredient.
     * 'approximate': closest USDA record for a food USDA does not list (e.g. lor
     * peyniri → cottage cheese). Any recipe using it is marked "Tahmini".
     */
    match: 'exact' | 'approximate';
    /** Why the match is approximate (shown in the docs and on the detail screen). */
    matchNote?: string;
    /** State the grams refer to (always the state of the USDA record). */
    state: 'raw' | 'dry' | 'drained' | 'as-sold';
    /** Allergens the ingredient itself contains. */
    allergens: AllergenCode[];
    /** Allergens some brands/products contain or may contain (packaged foods, cross-contact). */
    brandAllergens?: AllergenCode[];
    animal?: AnimalOrigin;
}

export type RecipeCategory = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'quick';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface RecipeIngredient {
    food: string;
    /** Grams for the whole recipe (all servings), in the food's `state`. */
    grams: number;
    /** Household count for countable items ("2 adet"). Scales with servings. */
    count?: number;
    countUnit?: string;
    /** Extra text shown after the name ("ince doğranmış"). */
    note?: string;
}

export interface Recipe {
    id: string;
    name: string;
    description: string;
    /** Catalogue section; the counts per category are part of the catalogue contract. */
    category: RecipeCategory;
    /** Meals the recipe suits, for filtering. */
    mealTypes: MealType[];
    servings: number;
    prepMin: number;
    cookMin: number;
    difficulty: 'easy' | 'medium';
    ingredients: RecipeIngredient[];
    steps: string[];
    /** Step-independent notes (soaking time, serving suggestion). */
    tips?: string[];
    featured?: boolean;
}

export interface Nutrients {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
}
