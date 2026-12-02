# Recipes and personalised protein suggestions: product and technical plan

Status: **plan only**. Nothing in this document is implemented, wired into the
app menu, or connected to production. Every phase below needs an owner
decision before it starts. Written 2026-12-02 against `main` `89e842c`.

## 1. Goal

Help users eat enough protein in a way that fits the diet they already follow
and their goal (lose, maintain, gain), with recipes whose numbers they can
trust. It is not a medical or clinical diet tool.

Success means: a user who logs in, sets a few preferences once, and can find a
high-protein breakfast or dinner that avoids their allergens in under a minute,
with per-serving calories and macros that come from a stated source.

Non-goals for the first versions: meal delivery, shopping lists, barcode
scanning, clinical diets (kidney, diabetes), weight-loss promises, very
low-calorie plans.

## 2. What the app already has (checked in code)

| Data / feature | Where | Usable for recipes? |
|---|---|---|
| Profile: `name, age, weight, height, gender, neck, waist, hip` | `types.ts` `UserProfile`, stored in `user_data.profile` (JSONB, RLS owner-only) | Yes: current weight, sex, age, height |
| Calorie target and macro split | `lib/fitness.ts` `calculateCalories` (Mifflin-St Jeor + activity factor + goal adjustment; protein 1.6–2.0 g/kg) | Yes, deterministic and tested |
| Activity level and goal | Only form state in `CalorieCalculator`; **not saved** | Must be saved if we personalise |
| Target weight | **Not stored anywhere** | Needed only for display/goal direction |
| Diet type, allergies, disliked ingredients, meal preferences | **Not stored** | New, optional fields |
| Meal analysis (photo/text) | `ai-proxy` tasks `mealImage`, `mealText` (AI estimates, labelled as estimates) | Pattern for AI usage, not a data source |
| AI proxy | Edge Function `ai-proxy` v9, Gemini key server-side, per-user rate limit | Can host a future `recipeTweak` task |

## 3. Nutrition rules the feature must follow

1. **Current weight and target weight are different fields.** Calorie and
   protein targets are computed from current weight, height, age, sex,
   activity level and goal (`lib/fitness.ts`). Target weight never feeds the
   formula directly; it only sets the goal direction and the progress display.
2. **No invented targets.** If the inputs for `calculateCalories` are missing,
   the screen says so ("Kişisel hedef için profilini tamamla") and shows general
   high-protein recipes without a personal score.
3. **Floors.** Never suggest a day below the existing `MIN_TARGET_KCAL`
   (1500 kcal male, 1200 kcal female) and never promise a rate of weight loss.
4. **Medical conditions.** A one-line note on the recipes screen and in the
   preferences form: not a substitute for a dietitian; clinical diets are out
   of scope.
5. Protein suggestions stay inside the existing 1.6–2.0 g/kg range.

## 4. User scenarios

| # | User | Wants | Expected result |
|---|---|---|---|
| S1 | Logged-in, profile complete, goal "lose", eats chicken and eggs, no fish | High-protein dinner | Dinners with chicken/egg first, no fish recipes, score shows protein per serving vs. daily target |
| S2 | Logged-in, no activity level saved | Any recipe | General high-protein list; banner to complete profile; no personal numbers |
| S3 | Peanut allergy | Breakfast ideas | Recipes containing peanut (or "may contain") are **never shown**, also not in search |
| S4 | Student, 15 minutes, small budget | Quick lunch | "Hızlı" filter: total time ≤ 15 min, ≤ 6 ingredients, budget tag |
| S5 | Vegetarian | Snack | Only recipes tagged vegetarian; legumes/dairy protein sources |
| S6 | Logged-out | Browse | Read-only catalogue, no personal score, no favourites |
| S7 | Offline | Open a favourite | Favourite and its numbers available from local copy |

## 5. Screens and flows (design only)

No navigation change is made now. Placement is a later menu decision; options:
(a) a "Tarifler" card under the existing "Daha" (more) menu, (b) a tab inside
the calorie calculator, (c) a shortcut on the Today panel. Recommendation: (a)
for the first release because it does not change the bottom navigation.

**A. Recipes home** — search field; meal-type chips (Kahvaltı, Öğle, Akşam,
Ara öğün, Hızlı); "Sana uygun" row (only when the profile allows a personal
score); "En çok protein" row. Each card: photo, name, time, protein g/serving,
kcal/serving, "doğrulanmış" or "tahmini" badge.

**B. Recipe detail** — photo, servings stepper (scales quantities and macros),
ingredient list with amounts, steps, per-serving kcal/protein/carbs/fat/fibre,
allergen and diet tags, data source line ("Besin değerleri: TürKomp + USDA,
malzeme miktarlarından hesaplandı"), favourite button.

**C. Preferences (one short form, all optional)** — diet type (none,
vegetarian, vegan, pescatarian), allergens (fixed list, see §8), disliked
ingredients (from the ingredient list, not free text), meals per day, target
weight. Explicit consent line before saving; "delete my preferences" button.

**D. Favourites** — save/remove; list per user; works offline.

**E. Meal plan (later phase)** — breakfast/lunch/dinner/snack slots for a day,
sum of kcal/protein vs. target; no automatic generation in the first version.

## 6. Data model

### Recipe (catalogue, same for everyone)

```ts
interface Recipe {
  id: string;                 // stable slug, e.g. "yumurtali-ispanak"
  version: number;            // bumped when ingredients/numbers change
  name: string; description: string;
  imagePath: string | null;   // bundled asset or storage path
  servings: number;
  prepMin: number; cookMin: number;
  difficulty: 'easy' | 'medium' | 'hard';
  mealTypes: ('breakfast' | 'lunch' | 'dinner' | 'snack')[];
  ingredients: { foodId: string; grams: number; display: string; optional?: boolean }[];
  steps: string[];
  dietTags: ('vegetarian' | 'vegan' | 'pescatarian' | 'lactose_free' | 'gluten_free')[];
  allergens: AllergenCode[];  // derived from ingredients, see §8; stored for audit
  budget: 'low' | 'medium' | 'high';
  source: string;             // where the recipe text comes from (own / licensed)
  nutrition: {                // per serving, computed (§7), never typed in by hand
    kcal: number; proteinG: number; carbsG: number; fatG: number; fibreG: number;
    status: 'verified' | 'estimated';
    computedAt: string; foodDbVersion: string;
  };
}
```

### Food (nutrient reference, per 100 g)

`{ id, nameTr, source: 'turkomp' | 'usda', sourceId, kcal, proteinG, carbsG, fatG, fibreG, allergens: AllergenCode[] }`

### Per-user data

Stored in the existing `user_data` row (`profile`, `logs`, `water_data` are
the only JSONB columns), owner-only RLS, **no migration**: the new fields go
inside the `profile` object.

```jsonc
"profile": {
  ...existing fields,
  "targetWeight": "70", "activityLevel": "moderate", "goal": "lose",
  "nutritionPrefs": { "v": 1, "diet": "none", "allergens": ["peanut"], "dislikes": ["food:fish"], "mealsPerDay": 3, "consentAt": "2026-…Z" },
  "recipeFavourites": ["yumurtali-ispanak"]
}
```

Why `profile`: every released version (beta.1 to beta.3) normalises it as
`{ ...defaults, ...storedProfile }`, so keys it does not know survive a save
by an older app (checked in `services/userData.ts` at `v0.1.0-beta.1` and
`main`). A new top-level column would need a migration and is not needed. Before phase 3, add a sync test that an
older-shape save keeps `nutritionPrefs`.

## 7. Nutrition values: how they are computed

- Values are **computed**, not written by hand and not produced by Gemini:
  `per serving = Σ(ingredient grams × food per-100 g values / 100) / servings`.
  This is a pure function in `lib/` with unit tests (rounding: kcal to 1,
  grams to 0.1).
- Food data: **TürKomp** (Turkish national food composition database) for
  Turkish foods, **USDA FoodData Central** (public domain) as fallback. Both
  are free; TürKomp licence terms must be checked before shipping its numbers.
- `status: 'verified'` only when every non-optional ingredient maps to a food
  record; otherwise `'estimated'` with a visible badge.
- Cooking losses are ignored in v1 and stated in the source line.
- Numbers are recomputed by a script at build time (catalogue is versioned);
  the app never recomputes from network data.

## 8. Allergen safety

- Fixed allergen codes based on the EU 14 major allergens (gluten, crustaceans,
  egg, fish, peanut, soy, milk, tree nuts, celery, mustard, sesame, sulphites,
  lupin, molluscs).
- Each food record carries its allergen codes; a recipe's allergens are the
  union over its ingredients (computed, stored, and checked in CI: stored ≠
  computed fails the build).
- Filtering is a deterministic function on the client **and** on any server
  endpoint: a recipe containing any of the user's allergens is excluded
  everywhere (lists, search, favourites view shows it greyed with a warning).
- AI is never asked to decide whether something contains an allergen. If an
  AI feature suggests a substitution, the result is re-checked by the same
  function and dropped if it fails.
- Wording: "Alerjen bilgisi malzeme listesine dayanır; paketli ürünlerin
  etiketini kontrol edin."

## 9. Recommendation algorithm (v1, deterministic)

1. **Hard filters** (exclude): allergens, diet type, disliked ingredients,
   meal type when one is selected, max time for "Hızlı".
2. **Score** (0–100) for the remaining recipes:
   - protein density: protein g per 100 kcal (40 %);
   - fit to the meal's share of the daily target, when a personal target
     exists: closeness of the serving's kcal to `target / mealsPerDay` and of
     protein to `proteinTarget / mealsPerDay` (30 %);
   - goal: "lose" favours lower kcal per serving, "gain" higher (15 %);
   - time and budget (10 %); preferred ingredients the user marked (5 %).
3. Ties broken by name; same inputs always give the same order (tested).
4. Without a personal target, step 2 uses only protein density, time and budget.

No ingredient the user did not choose is made mandatory; substitutions are
shown as options.

## 10. Architecture options

| Option | Cost | Speed | Accuracy | Maintenance | Notes |
|---|---|---|---|---|---|
| 1. Static curated catalogue bundled in the app | 0 | instant, offline | high (computed) | needs an app release per catalogue change | best start |
| 2. Catalogue in Supabase (`recipes`, `foods` tables, public read, no write) | free tier | network, cacheable | high | update without release | needs migration + RLS review |
| 3. External nutrition API (Edamam, Spoonacular, Nutritionix) | paid tiers, quotas | network | varies, licence limits on storage | vendor lock-in | **not without owner approval** |
| 4. Gemini-generated recipes and numbers | per call | 2–15 s | low for numbers | prompt drift | not acceptable for numbers/allergens |
| 5. Hybrid: curated catalogue + computed numbers + optional AI text help | ~0 + small AI use | fast | high | moderate | **recommended** |

**Recommendation:** start with option 1 (40–60 curated recipes, JSON in the
repo, numbers computed by script), move the catalogue to Supabase (option 2)
when it grows past what a release cycle can handle. Use Gemini only for
optional text tasks (e.g. "bu tarifi 15 dakikaya uyarla" as advice), through a
new task in the existing proxy, after the catalogue works. No paid API.

AI usage, when added: a new `recipeTweak` task in `ai-proxy` (separate deploy,
approval needed); input is the recipe id and a preset question, **not** the
user's profile or health data; output is text only; numbers shown stay the
computed ones. Existing tasks and the v9 timeout/fallback behaviour are not
changed.

## 11. Cost and caching

- Catalogue and food data: bundled (phase 1) or public-read table with
  `Cache-Control` and a local copy keyed by catalogue version (phase 3).
- Images: compressed WebP ≤ 60 KB each, bundled for the first set (≈ 3 MB for
  50 recipes); later Supabase Storage (free tier 1 GB).
- AI: per-user rate limit already in the proxy; cache tweak answers per
  (recipeId, version, question) on the device. Expected Gemini cost: zero for
  phases 1–3.

## 12. Privacy

- Preferences are optional and stored only in the user's own row (RLS
  owner-only). Allergies can reveal health information: explicit consent line,
  data minimisation (fixed codes, no free-text medical notes), delete button
  that removes `nutritionPrefs` and `targetWeight`.
- Nothing about the user's profile, weight or allergies is sent to Gemini.
- No analytics on preferences.

## 13. Acceptance criteria and test plan

| Area | Criterion | Test |
|---|---|---|
| Macro calculation | Per-serving values equal the formula over the food table, ±0.1 g | unit tests with hand-computed fixtures; CI fails if stored ≠ computed |
| Verified vs. estimated | Any unmapped ingredient ⇒ `estimated` badge | unit + UI test |
| Allergen filter | A recipe containing a selected allergen never appears in list, search or suggestions | property-style test over the whole catalogue × every allergen |
| Diet filter | Vegetarian/vegan tags consistent with ingredients | catalogue lint in CI |
| Personal target | No personal score when inputs are missing; never below `MIN_TARGET_KCAL` | unit tests on `lib/fitness` integration |
| Target weight | Changing target weight does not change kcal/protein targets | unit test |
| Ranking | Same inputs ⇒ same order; "lose" ranks lower-kcal ahead at equal protein density | unit tests |
| Privacy | Prefs saved only in the owner's row; second user cannot read them | RLS test (existing SQL test suite) |
| Old app versions | An old version saving the row does not delete new keys | sync test (see §6 decision) |
| UI | 360 dp width, dark mode, 44 px touch targets, long names wrap | screenshots + component tests |
| Offline | Favourites and the bundled catalogue work without network | component test with offline flag |

## 14. Phases

| Phase | Scope | Production impact | Needs approval |
|---|---|---|---|
| 0 | This document; owner picks menu placement | none | — |
| 1 | `lib/nutritionCalc.ts`, `lib/allergens.ts`, food table subset, 40–60 recipes JSON, CI lint; no UI | none | catalogue sources/licence |
| 2 | Recipes home + detail screens behind a hidden entry, read-only, no personalisation | app release | menu placement |
| 3 | Preferences, favourites, personal score; storage in `profile` (§6) | new keys inside `user_data.profile`, no migration | yes (personal data form) |
| 4 | Meal plan view (manual slots, totals) | app release | yes |
| 5 | Optional AI text help (`recipeTweak` task) | Edge Function deploy | **yes** |
| 6 | Catalogue to Supabase tables if needed | migration + RLS | **yes** |

## 15. Open decisions for the owner

1. Menu placement for recipes (§5).
2. Whether allergy/diet preferences should sync to the cloud at all or stay on the device (§6, §12).
3. Recipe content source: own recipes vs. licensed set; TürKomp licence check.
4. Whether a later AI helper is wanted at all (§10).
