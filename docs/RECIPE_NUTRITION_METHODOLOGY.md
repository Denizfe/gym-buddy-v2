# Recipe nutrition: how the numbers are computed

Code: `lib/recipes/nutrition.ts`. Tests: `tests/recipes.test.ts`.

## 1. Formula

Each ingredient line gives grams for the whole recipe. The engine computes:

```
ingredientNutrient = nutrientPer100g × ingredientWeightGrams / 100
recipeTotal        = Σ ingredientNutrient
perServing         = recipeTotal / servingCount
```

- `nutrientPer100g` comes only from `data/usda-sr-legacy-snapshot.json`
  (see `docs/RECIPE_DATA_SOURCES.md`). No value is typed by hand. No AI
  (Gemini or any other model) produces or adjusts a number.
- Values are rounded once, for display: kcal to a whole number, grams to 0.1 g.
- On the detail screen, the servings can be set from 1 to 12. Changing them
  multiplies every ingredient's grams by `servings / recipe.servings`. It also
  multiplies household counts, for example "4 adet" becomes "8 adet".
  Per-serving values stay the same, and totals are `perServing × servings`.

## 2. Weights, states and yields

- **State:** each food has a `state` that matches its USDA record. Recipe
  grams are written in that same state.
  - `raw`: meat, fish, vegetables.
  - `dry`: bulgur, rice, pasta, lentils, chickpeas, beans, oats.
  - `drained`: canned tuna.
  - `as-sold`: dairy, oil, spices, bread.

  For example, "100 g kuru nohut (yaklaşık 220 g haşlanmış)" is calculated
  from the 100 g dry weight.
- **Edible portion:** grams are for the edible part only (peeled shrimp,
  cleaned anchovy, skinless chicken). Bones, shells and peels are not counted.
- **Cooking losses and yield:** not modelled in v1. Water lost or absorbed
  during cooking changes the weight of the dish, not the nutrients of the
  ingredients, so the total for the whole recipe is still correct. Losses of
  heat-sensitive nutrients are ignored; for macros they are small.
- **Fat absorption:** all oil and butter in the ingredient list is counted as
  eaten. When oil stays behind in the pan, fat is slightly overestimated.
- **Water:** cooking water maps to USDA tap water (0 kcal), so that every line
  in the ingredient list maps to a record.

The detail screen sums this up in one line: values are computed from raw or
dry weights, cooking losses and fat absorption are not included, and real
values vary by brand, variety and preparation.

## 3. Labels

| Label | Meaning |
|---|---|
| **Kaynak verilerle hesaplandı** | Every ingredient maps to the USDA record that describes it (`match: 'exact'`), and each record has all five nutrients. The values are a deterministic calculation from source data, **not** a laboratory analysis. |
| **Tahmini** | At least one of these applies: an ingredient uses the closest USDA record for a food USDA does not list (`match: 'approximate'`), a nutrient is missing from a record, or an ingredient id is unknown. The detail screen lists the reasons. |

The word "doğrulanmış" is not used anywhere.

## 4. Recipes labelled "Tahmini", and why

- Lor Peynirli Omlet: lor
- Protein Menemen: chili_flakes
- Sarımsaklı Yoğurtlu Ispanaklı Yumurta: chili_flakes
- Beyaz Peynirli Yumurta Dürüm: lavash, white_cheese
- Haşlanmış Yumurta ve Peynir Tabağı: white_cheese
- Mercimek Köftesi: red_lentil, chili_flakes
- Etli Kuru Fasulye: chili_flakes
- Izgara Tavuk Dürüm: lavash
- Ton Balıklı Kısır: mint, chili_flakes
- Süzme Yoğurtlu Mercimek Çorbası: red_lentil
- Karides Güveç: shrimp, chili_flakes
- Tarçınlı Lor, Elma ve Ceviz: lor
- Ton Balıklı Dürüm: lavash
- Lorlu Domatesli Tost: lor
- Beyaz Peynirli Sahanda Yumurta: white_cheese, chili_flakes
- Ton Balıklı Domatesli Makarna: chili_flakes
- Tereyağlı Sarımsaklı Karides: shrimp, chili_flakes

The other 23 recipes are labelled "Kaynak verilerle hesaplandı".

## 5. Checks in the test suite

- For a two-ingredient recipe, totals computed by hand match the engine to
  within 0.1 g.
- Changing the servings scales grams, counts and totals, but not
  per-serving values.
- Every catalogue recipe has 80–900 kcal and more than 5 g of protein per
  serving.
- For every catalogue recipe, the Atwater energy (4·P + 4·C + 9·F) is within
  ±20 % of the USDA energy value.
- An unknown ingredient, a missing nutrient or an approximate match always
  gives "Tahmini" with a stated reason. Nothing is filled in silently.
- The engine works with `fetch` disabled, so it works offline.

## 6. Not covered in v1

- Micronutrients: vitamins, minerals, sodium.
- Sugar and saturated fat.
- Glycaemic index.
- Portions measured by cooked weight.
- Brand-specific products.
