# Recipe data sources and licences

Catalogue version: `2026-12-02.1` (`lib/recipes/catalog.ts`, `CATALOG_VERSION`).

## 1. Recipe texts

All 40 recipes (names, descriptions, steps, tips, quantities) were written for
GymBuddy on 2026-12-02. No recipe text was copied from a website, book or app.
They are ordinary Turkish home-cooking dishes adapted for more protein:
extra egg white, strained yogurt, lean mince, legumes.

## 2. Images

No photos are bundled. Cards and the detail page use original cover art drawn
in code (`components/recipes/RecipeArt.tsx`): a gradient, a plate and a simple
motif for each category. Real photos need either our own photography or
images with a verified licence. Each image would be recorded here in one row
(file, author, licence, URL, date). Until then the card shows the
illustration.

## 3. Nutrient data: USDA FoodData Central

| Item | Value |
|---|---|
| Source | U.S. Department of Agriculture, Agricultural Research Service, FoodData Central, https://fdc.nal.usda.gov/ |
| Dataset | SR Legacy (April 2018 release). Every record used has the FDC publication date 2019-04-01. |
| Licence | CC0 1.0 Universal (public domain dedication). Attribution is requested, not required; we cite the source in the app and here. |
| Retrieved | 2026-12-02 through FDC API v1 (`/v1/foods?format=abridged` and `/v1/foods/search`) with the public `DEMO_KEY`. No account and no paid service. |
| Bundled file | `data/usda-sr-legacy-snapshot.json`: 64 records with 5 nutrients each. The app never calls the API at runtime. |

USDA nutrient numbers and the field each one fills:

| USDA nutrient | Unit | Field |
|---|---|---|
| 208 Energy | kcal | `kcal` |
| 203 Protein | g | `protein` |
| 205 Carbohydrate, by difference | g | `carbs` |
| 204 Total lipid (fat) | g | `fat` |
| 291 Fiber, total dietary | g | `fiber` |

To update the snapshot:
1. Fetch the same FDC IDs again and replace the JSON file.
2. Change `retrieved` and bump `CATALOG_VERSION`.
3. Run `npm test`. The tests check that every recipe still validates, every ingredient still maps to a record, and every recipe passes the Atwater plausibility check.

### Ingredient → USDA mapping (values per 100 g)

| Malzeme (id) | FDC ID | USDA açıklaması | Eşleşme | Durum | kcal | Protein | Karb. | Yağ | Lif | Alerjen | Markaya göre |
|---|---:|---|---|---|---:|---:|---:|---:|---:|---|---|
| Yumurta (`egg`) | 171287 | Egg, whole, raw, fresh | birebir | raw | 143 | 12.6 | 0.72 | 9.51 | 0 | Yumurta | — |
| Yumurta akı (`egg_white`) | 172183 | Egg, white, raw, fresh | birebir | raw | 52 | 10.9 | 0.73 | 0.17 | 0 | Yumurta | — |
| Tavuk göğsü (derisiz) (`chicken_breast`) | 171077 | Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw | birebir | raw | 120 | 22.5 | 0 | 2.62 | 0 | — | — |
| Dana kıyma (%10 yağlı) (`beef_mince`) | 174030 | Beef, ground, 90% lean meat / 10% fat, raw | birebir | raw | 176 | 20 | 0 | 10 | 0 | — | — |
| Ton balığı (suda, süzülmüş) (`tuna`) | 171986 | Fish, tuna, light, canned in water, without salt, drained solids | birebir | drained | 116 | 25.5 | 0 | 0.82 | 0 | Balık | Soya |
| Somon fileto (`salmon`) | 175167 | Fish, salmon, Atlantic, farmed, raw | birebir | raw | 208 | 20.4 | 0 | 13.4 | 0 | Balık | — |
| Hamsi (temizlenmiş) (`anchovy`) | 174182 | Fish, anchovy, european, raw | birebir | raw | 131 | 20.4 | 0 | 4.84 | 0 | Balık | — |
| Karides (ayıklanmış) (`shrimp`) | 175179 | Crustaceans, shrimp, raw | birebir | raw | 85 | 20.1 | 0 | 0.51 | yok | Kabuklular | — |
| Süzme yoğurt (yağsız) (`greek_yogurt`) | 170894 | Yogurt, Greek, plain, nonfat (Includes foods for USDA's Food Distribution Program) | birebir | as-sold | 59 | 10.2 | 3.6 | 0.39 | 0 | Süt | — |
| Yoğurt (tam yağlı) (`yogurt`) | 171284 | Yogurt, plain, whole milk | birebir | as-sold | 61 | 3.47 | 4.66 | 3.25 | 0 | Süt | — |
| Süt (%2 yağlı) (`milk`) | 171267 | Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D | birebir | as-sold | 50 | 3.3 | 4.8 | 1.98 | 0 | Süt | — |
| Beyaz peynir (`white_cheese`) | 173420 | Cheese, feta | yaklaşık | as-sold | 265 | 14.2 | 3.88 | 21.5 | 0 | Süt | — |
| Lor peyniri (`lor`) | 173417 | Cheese, cottage, lowfat, 1% milkfat | yaklaşık | as-sold | 72 | 12.4 | 2.72 | 1.02 | 0 | Süt | — |
| Mozzarella (yarım yağlı) (`mozzarella`) | 170847 | Cheese, mozzarella, part skim milk | birebir | as-sold | 254 | 24.3 | 2.77 | 15.9 | 0 | Süt | — |
| Tereyağı (`butter`) | 173410 | Butter, salted | birebir | as-sold | 717 | 0.85 | 0.06 | 81.1 | 0 | Süt | — |
| Kırmızı mercimek (kuru) (`red_lentil`) | 172420 | Lentils, raw | yaklaşık | dry | 352 | 24.6 | 63.4 | 1.06 | 10.7 | — | — |
| Nohut (kuru) (`chickpea`) | 173756 | Chickpeas (garbanzo beans, bengal gram), mature seeds, raw | birebir | dry | 378 | 20.5 | 63 | 6.04 | 12.2 | — | — |
| Kuru fasulye (kuru) (`white_bean`) | 175202 | Beans, white, mature seeds, raw | birebir | dry | 333 | 23.4 | 60.3 | 0.85 | 15.2 | — | — |
| Bulgur (kuru) (`bulgur`) | 170688 | Bulgur, dry | birebir | dry | 342 | 12.3 | 75.9 | 1.33 | 12.5 | Gluten içeren tahıllar | — |
| Pirinç (kuru) (`rice`) | 169756 | Rice, white, long-grain, regular, raw, unenriched | birebir | dry | 365 | 7.13 | 80 | 0.66 | 1.3 | — | — |
| Yulaf ezmesi (`oats`) | 173904 | Cereals, oats, regular and quick, not fortified, dry | birebir | dry | 379 | 13.2 | 67.7 | 6.52 | 10.1 | Gluten içeren tahıllar | — |
| Makarna (kuru) (`pasta`) | 169736 | Pasta, dry, enriched | birebir | dry | 371 | 13 | 74.7 | 1.51 | 3.2 | Gluten içeren tahıllar | Yumurta |
| Tam buğday ekmeği (`wholewheat_bread`) | 172688 | Bread, whole-wheat, commercially prepared | birebir | as-sold | 252 | 12.4 | 42.7 | 3.5 | 6 | Gluten içeren tahıllar | Süt, Soya, Susam |
| Lavaş (`lavash`) | 175037 | Tortillas, ready-to-bake or -fry, flour, refrigerated | yaklaşık | as-sold | 306 | 8.2 | 49.4 | 7.99 | 3.5 | Gluten içeren tahıllar | Süt, Soya, Susam |
| Kuru soğan (`onion`) | 170000 | Onions, raw | birebir | raw | 40 | 1.1 | 9.34 | 0.1 | 1.7 | — | — |
| Domates (`tomato`) | 170457 | Tomatoes, red, ripe, raw, year round average | birebir | raw | 18 | 0.88 | 3.89 | 0.2 | 1.2 | — | — |
| Yeşil biber (`green_pepper`) | 170427 | Peppers, sweet, green, raw | birebir | raw | 20 | 0.86 | 4.64 | 0.17 | 1.7 | — | — |
| Kırmızı dolmalık biber (`red_pepper`) | 170108 | Peppers, sweet, red, raw | birebir | raw | 26 | 0.99 | 6.03 | 0.3 | 2.1 | — | — |
| Sarımsak (`garlic`) | 169230 | Garlic, raw | birebir | raw | 149 | 6.36 | 33.1 | 0.5 | 2.1 | — | — |
| Ispanak (`spinach`) | 168462 | Spinach, raw | birebir | raw | 23 | 2.86 | 3.63 | 0.39 | 2.2 | — | — |
| Maydanoz (`parsley`) | 170416 | Parsley, fresh | birebir | raw | 36 | 2.97 | 6.33 | 0.79 | 3.3 | — | — |
| Dereotu (`dill`) | 172233 | Dill weed, fresh | birebir | raw | 43 | 3.46 | 7.02 | 1.12 | 2.1 | — | — |
| Taze nane (`mint`) | 173474 | Peppermint, fresh | yaklaşık | raw | 70 | 3.75 | 14.9 | 0.94 | 8 | — | — |
| Salatalık (`cucumber`) | 168409 | Cucumber, with peel, raw | birebir | raw | 15 | 0.65 | 3.63 | 0.11 | 0.5 | — | — |
| Marul (`lettuce`) | 169247 | Lettuce, cos or romaine, raw | birebir | raw | 17 | 1.23 | 3.29 | 0.3 | 2.1 | — | — |
| Kabak (`zucchini`) | 169291 | Squash, summer, zucchini, includes skin, raw | birebir | raw | 17 | 1.21 | 3.11 | 0.32 | 1 | — | — |
| Patlıcan (`eggplant`) | 169228 | Eggplant, raw | birebir | raw | 25 | 0.98 | 5.88 | 0.18 | 3 | — | — |
| Kültür mantarı (`mushroom`) | 169251 | Mushrooms, white, raw | birebir | raw | 22 | 3.09 | 3.26 | 0.34 | 1 | — | — |
| Havuç (`carrot`) | 170393 | Carrots, raw | birebir | raw | 41 | 0.93 | 9.58 | 0.24 | 2.8 | — | — |
| Brokoli (`broccoli`) | 170379 | Broccoli, raw | birebir | raw | 34 | 2.82 | 6.64 | 0.37 | 2.6 | — | — |
| Bezelye (`peas`) | 170419 | Peas, green, raw | birebir | raw | 81 | 5.42 | 14.4 | 0.4 | 5.7 | — | — |
| Sap kereviz (`celery`) | 169988 | Celery, raw | birebir | raw | 14 | 0.69 | 2.97 | 0.17 | 1.6 | Kereviz | — |
| Limon suyu (`lemon_juice`) | 167747 | Lemon juice, raw | birebir | raw | 22 | 0.35 | 6.9 | 0.24 | 0.3 | — | — |
| Domates salçası (`tomato_paste`) | 170459 | Tomato products, canned, paste, without salt added (Includes foods for USDA's Food Distribution Program) | birebir | as-sold | 82 | 4.32 | 18.9 | 0.47 | 4.1 | — | — |
| Muz (`banana`) | 173944 | Bananas, raw | birebir | raw | 89 | 1.09 | 22.8 | 0.33 | 2.6 | — | — |
| Elma (kabuklu) (`apple`) | 171688 | Apples, raw, with skin (Includes foods for USDA's Food Distribution Program) | birebir | raw | 52 | 0.26 | 13.8 | 0.17 | 2.4 | — | — |
| Çilek (`strawberry`) | 167762 | Strawberries, raw | birebir | raw | 32 | 0.67 | 7.68 | 0.3 | 2 | — | — |
| Kuru kayısı (kükürtlenmiş) (`dried_apricot`) | 173941 | Apricots, dried, sulfured, uncooked | birebir | as-sold | 241 | 3.39 | 62.6 | 0.51 | 7.3 | Kükürt dioksit ve sülfitler | — |
| Ceviz içi (`walnut`) | 170187 | Nuts, walnuts, english | birebir | as-sold | 654 | 15.2 | 13.7 | 65.2 | 6.7 | Sert kabuklu yemişler | — |
| Fındık içi (`hazelnut`) | 170581 | Nuts, hazelnuts or filberts | birebir | as-sold | 628 | 15 | 16.7 | 60.8 | 9.7 | Sert kabuklu yemişler | — |
| Badem içi (`almond`) | 170567 | Nuts, almonds | birebir | as-sold | 579 | 21.2 | 21.6 | 49.9 | 12.5 | Sert kabuklu yemişler | — |
| Fıstık ezmesi (şekersiz) (`peanut_butter`) | 172470 | Peanut butter, smooth style, without salt | birebir | as-sold | 598 | 22.2 | 22.3 | 51.4 | 5 | Yer fıstığı | Sert kabuklu yemişler |
| Tahin (`tahini`) | 168604 | Seeds, sesame butter, tahini, type of kernels unspecified | birebir | as-sold | 592 | 17.4 | 21.5 | 53 | 4.7 | Susam | Yer fıstığı, Sert kabuklu yemişler |
| Susam (`sesame`) | 170150 | Seeds, sesame seeds, whole, dried | birebir | as-sold | 573 | 17.7 | 23.4 | 49.7 | 11.8 | Susam | — |
| Bal (`honey`) | 169640 | Honey | birebir | as-sold | 304 | 0.3 | 82.4 | 0 | 0.2 | — | — |
| Zeytinyağı (`olive_oil`) | 171413 | Oil, olive, salad or cooking | birebir | as-sold | 884 | 0 | 0 | 100 | 0 | — | — |
| Hardal (`mustard`) | 172234 | Mustard, prepared, yellow | birebir | as-sold | 60 | 3.74 | 5.83 | 3.34 | 4 | Hardal | — |
| Pul biber (`chili_flakes`) | 170932 | Spices, pepper, red or cayenne | yaklaşık | as-sold | 318 | 12 | 56.6 | 17.3 | 27.2 | — | — |
| Toz tatlı kırmızı biber (`paprika`) | 171329 | Spices, paprika | birebir | as-sold | 282 | 14.1 | 54 | 12.9 | 34.9 | — | — |
| Kimyon (`cumin`) | 170923 | Spices, cumin seed | birebir | as-sold | 375 | 17.8 | 44.2 | 22.3 | 10.5 | — | — |
| Karabiber (`black_pepper`) | 170931 | Spices, pepper, black | birebir | as-sold | 251 | 10.4 | 64 | 3.26 | 25.3 | — | — |
| Tarçın (`cinnamon`) | 171320 | Spices, cinnamon, ground | birebir | as-sold | 247 | 3.99 | 80.6 | 1.24 | 53.1 | — | — |
| Tuz (`salt`) | 173468 | Salt, table | birebir | as-sold | 0 | 0 | 0 | 0 | 0 | — | — |
| Su (`water`) | 173647 | Beverages, water, tap, drinking | birebir | as-sold | 0 | 0 | 0 | 0 | 0 | — | — |

### Approximate matches (recipes that use them are labelled "Tahmini")

- **Beyaz peynir** (`white_cheese`, FDC 173420): USDA kaydı: feta. Türk beyaz peynirinin yağ ve tuz oranı markaya göre değişir.
- **Lor peyniri** (`lor`, FDC 173417): USDA kaydı: az yağlı cottage cheese (%1). Lor peyniri USDA veri setinde yok.
- **Kırmızı mercimek (kuru)** (`red_lentil`, FDC 172420): USDA kaydı: mercimek, çiğ (renk ayrımı yok). Kırmızı mercimek için ayrı kayıt yok.
- **Lavaş** (`lavash`, FDC 175037): USDA kaydı: buğday unu tortilla. Lavaş için ayrı kayıt yok.
- **Taze nane** (`mint`, FDC 173474): USDA kaydı: taze peppermint. Türkiye’de yaygın nane (spearmint) için SR Legacy’de taze kayıt yok.
- **Pul biber** (`chili_flakes`, FDC 170932): USDA kaydı: kırmızı/cayenne biber. Pul biberin yağ ve tuz içeriği üreticiye göre değişir; tarifteki miktar çok küçüktür.

### Nutrients missing from a record

- Karides (`shrimp`, FDC 175179) has no fibre value (291). The sum counts it
  as 0, and the recipe is labelled "Tahmini".

## 4. TürKomp (Turkish food composition database)

TürKomp (https://turkomp.tarimorman.gov.tr/) would be the better source for
Turkish foods such as lor, beyaz peynir, pul biber and lavaş. Its terms of use
(https://turkomp.tarimorman.gov.tr/useofdata) say that using the data in
commercial software and on websites may require a paid licence and an
agreement.

**Status: open.** No TürKomp data has been downloaded, copied or bundled.
Before TürKomp data is used, the owner must get written permission, or a
licence, that covers redistributing the data inside the app. Until then
USDA (CC0) is the only nutrient source, and foods that USDA does not list are
marked as approximate matches.

## 5. Allergen reference

EU Regulation (EU) No 1169/2011, Annex II (14 categories):
https://eur-lex.europa.eu/eli/reg/2011/1169/oj/eng. See
`docs/RECIPE_ALLERGEN_RULES.md`.

## 6. Protein claim thresholds

The tags use the nutrition-claim thresholds in the Annex of Regulation (EC)
No 1924/2006:
- "Yüksek protein": at least 20 % of energy comes from protein.
- "Protein kaynağı": at least 12 % of energy comes from protein.

The tags are there to help users compare recipes. They are not marketing
claims.
