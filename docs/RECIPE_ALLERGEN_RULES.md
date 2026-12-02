# Recipe allergen rules

Code: `lib/recipes/allergens.ts`. The allergen codes of each food are in
`lib/recipes/foods.ts`.
Reference: EU Regulation (EU) No 1169/2011, Annex II.

## 1. Categories (14)

| Code | Shown as |
|---|---|
| `gluten` | Gluten içeren tahıllar (wheat, bulgur, oats, barley, rye…) |
| `crustaceans` | Kabuklular |
| `egg` | Yumurta |
| `fish` | Balık |
| `peanut` | Yer fıstığı |
| `soy` | Soya |
| `milk` | Süt |
| `nuts` | Sert kabuklu yemişler (almond, hazelnut, walnut…) |
| `celery` | Kereviz |
| `mustard` | Hardal |
| `sesame` | Susam |
| `sulphites` | Kükürt dioksit ve sülfitler |
| `lupin` | Acı bakla (lupin) |
| `molluscs` | Yumuşakçalar |

## 2. Rules

1. **Deterministic, never AI.** Every food has an explicit `allergens` list,
   and a recipe's allergens are the combined list of its ingredients'
   allergens. Gemini is not asked and cannot change the result.
2. **Two levels, shown separately.**
   - *İçerir*: the ingredient itself is or contains the allergen. Examples:
     lor → milk, bulgur → gluten, kuru kayısı (kükürtlenmiş) → sulphites.
   - *Markaya göre bulunabilir* (`brandAllergens`): packaged products whose
     contents differ by brand:
     - bread and lavaş: milk, soy, sesame;
     - dry pasta: egg;
     - canned tuna: soy;
     - peanut butter: tree nuts;
     - tahini: peanut, tree nuts.
3. **Cross-contact is unknown, and the app says so.** The detail screen always
   shows:
   > "Alerjen bilgisi malzeme listesine dayanır. Paketli ürünlerin içeriği ve
   > çapraz bulaşma ihtimali markaya göre değişir; alerjiniz varsa ürün
   > etiketlerini kontrol edin. Bu liste bir tarifin alerjen içermediğini
   > garanti etmez."
4. **No "allergen-free" claim.** A recipe with no listed allergen shows
   "Malzeme listesinde 14 ana alerjen grubundan biri bulunmuyor." together
   with the notice above. A test checks that the phrase "alerjen içermez"
   never appears.
5. **No recipe is hidden in v1.** There is no allergy profile yet, so every
   recipe is visible to everyone, and its allergens are shown on the detail
   screen.
6. **Future filter for the preferences phase.** `excludeAllergens()` already
   removes a recipe if an excluded allergen appears under *İçerir* **or**
   *Markaya göre*. This is the cautious choice. Lists, search and the home card
   must all use this one function. A test runs it over the whole catalogue.

## 3. Allergens per recipe

| # | Tarif | Bölüm | Porsiyon | Süre | Protein/porsiyon | kcal/porsiyon | Durum | Alerjenler (içerir) | Markaya göre |
|---|---|---|---:|---:|---:|---:|---|---|---|
| 1 | Lor Peynirli Omlet | Kahvaltı | 1 | 11 dk | 26.8 g | 265 | Tahmini | Yumurta, Süt | — |
| 2 | Protein Menemen | Kahvaltı | 2 | 25 dk | 21.2 g | 267 | Tahmini | Yumurta | — |
| 3 | Süzme Yoğurtlu Yulaf Kasesi | Kahvaltı | 1 | 5 dk | 28.5 g | 424 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Süt, Sert kabuklu yemişler | — |
| 4 | Sarımsaklı Yoğurtlu Ispanaklı Yumurta | Kahvaltı | 2 | 22 dk | 18.4 g | 262 | Tahmini | Yumurta, Süt | — |
| 5 | Beyaz Peynirli Yumurta Dürüm | Kahvaltı | 1 | 10 dk | 24.2 g | 479 | Tahmini | Gluten içeren tahıllar, Yumurta, Süt | Soya, Susam |
| 6 | Mantarlı Mozzarellalı Omlet | Kahvaltı | 1 | 13 dk | 29 g | 305 | Kaynak verilerle hesaplandı | Yumurta, Süt | — |
| 7 | Sütlü Yulaf, Muz ve Tahin | Kahvaltı | 1 | 8 dk | 18.6 g | 495 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Süt, Susam | Yer fıstığı, Sert kabuklu yemişler |
| 8 | Haşlanmış Yumurta ve Peynir Tabağı | Kahvaltı | 1 | 15 dk | 30.2 g | 525 | Tahmini | Gluten içeren tahıllar, Yumurta, Süt, Sert kabuklu yemişler | Soya, Susam |
| 9 | Tavuklu Bulgur Tabağı | Öğle | 2 | 35 dk | 42.2 g | 479 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar | — |
| 10 | Yoğurtlu Tavuk Kasesi | Öğle | 2 | 40 dk | 49.1 g | 523 | Kaynak verilerle hesaplandı | Süt | — |
| 11 | Mercimek Köftesi | Öğle | 4 | 45 dk | 18.4 g | 378 | Tahmini | Gluten içeren tahıllar | — |
| 12 | Ton Balıklı Nohut Salatası | Öğle | 2 | 60 dk | 32.3 g | 387 | Kaynak verilerle hesaplandı | Balık | Soya |
| 13 | Etli Kuru Fasulye | Öğle | 4 | 90 dk | 28.4 g | 393 | Tahmini | — | — |
| 14 | Izgara Tavuk Dürüm | Öğle | 2 | 30 dk | 35.3 g | 421 | Tahmini | Gluten içeren tahıllar, Süt | Soya, Susam |
| 15 | Izgara Köfte ve Közlenmiş Sebze | Öğle | 3 | 35 dk | 30.4 g | 296 | Kaynak verilerle hesaplandı | Yumurta | — |
| 16 | Tavuklu Yoğurtlu Makarna Salatası | Öğle | 3 | 35 dk | 33.8 g | 422 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Süt | Yumurta |
| 17 | Ton Balıklı Kısır | Öğle | 2 | 20 dk | 28.6 g | 372 | Tahmini | Gluten içeren tahıllar, Balık | Soya |
| 18 | Süzme Yoğurtlu Mercimek Çorbası | Öğle | 4 | 40 dk | 21.4 g | 329 | Tahmini | Süt | — |
| 19 | Tavuklu Brokoli, Cevizli Yoğurt | Akşam | 2 | 30 dk | 44 g | 365 | Kaynak verilerle hesaplandı | Süt, Sert kabuklu yemişler | — |
| 20 | Fırında Sebzeli Somon | Akşam | 2 | 30 dk | 32.5 g | 399 | Kaynak verilerle hesaplandı | Balık | — |
| 21 | Fırında Hamsi | Akşam | 3 | 30 dk | 31.6 g | 263 | Kaynak verilerle hesaplandı | Balık | — |
| 22 | Etli Nohut | Akşam | 4 | 85 dk | 28.7 g | 441 | Kaynak verilerle hesaplandı | Süt | — |
| 23 | Yoğurtlu Tavuk Şiş | Akşam | 3 | 40 dk | 40.6 g | 310 | Kaynak verilerle hesaplandı | Süt | — |
| 24 | Karides Güveç | Akşam | 2 | 35 dk | 41.4 g | 308 | Tahmini | Kabuklular, Süt | — |
| 25 | Patlıcanlı Fırın Köfte | Akşam | 4 | 65 dk | 29 g | 318 | Kaynak verilerle hesaplandı | Yumurta | — |
| 26 | Kıymalı Ispanak, Yoğurtla | Akşam | 3 | 45 dk | 25.5 g | 308 | Kaynak verilerle hesaplandı | Süt | — |
| 27 | Tavuklu Mantar Sote | Akşam | 2 | 30 dk | 40.5 g | 326 | Kaynak verilerle hesaplandı | Süt | — |
| 28 | Kuru Fasulye Pilaki | Akşam | 4 | 85 dk | 19 g | 357 | Kaynak verilerle hesaplandı | Kereviz | — |
| 29 | Süzme Yoğurt, Fındık ve Bal | Ara öğün | 1 | 3 dk | 19.6 g | 219 | Kaynak verilerle hesaplandı | Süt, Sert kabuklu yemişler | — |
| 30 | Tahinli Humus ve Sebze Çubukları | Ara öğün | 4 | 60 dk | 10.6 g | 263 | Kaynak verilerle hesaplandı | Susam | Yer fıstığı, Sert kabuklu yemişler |
| 31 | Tarçınlı Lor, Elma ve Ceviz | Ara öğün | 1 | 4 dk | 17.5 g | 249 | Tahmini | Süt, Sert kabuklu yemişler | — |
| 32 | Kayısılı Badem Topları | Ara öğün | 4 | 15 dk | 8.7 g | 283 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Yer fıstığı, Sert kabuklu yemişler, Kükürt dioksit ve sülfitler | — |
| 33 | Yoğurtlu Yumurta Salatası | Ara öğün | 2 | 15 dk | 20.7 g | 246 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Yumurta, Süt, Hardal | Soya, Susam |
| 34 | Ton Balıklı Salatalık Kayıkları | Ara öğün | 2 | 10 dk | 24.4 g | 132 | Kaynak verilerle hesaplandı | Balık, Süt | Soya |
| 35 | Ton Balıklı Dürüm | Hızlı | 1 | 5 dk | 30.4 g | 319 | Tahmini | Gluten içeren tahıllar, Balık, Süt | Soya, Susam |
| 36 | Lorlu Domatesli Tost | Hızlı | 1 | 8 dk | 19.3 g | 273 | Tahmini | Gluten içeren tahıllar, Süt | Soya, Susam |
| 37 | Muzlu Yulaflı Süt Smoothie | Hızlı | 1 | 5 dk | 28.5 g | 501 | Kaynak verilerle hesaplandı | Gluten içeren tahıllar, Yer fıstığı, Süt | Sert kabuklu yemişler |
| 38 | Beyaz Peynirli Sahanda Yumurta | Hızlı | 1 | 9 dk | 24 g | 346 | Tahmini | Yumurta, Süt | — |
| 39 | Ton Balıklı Domatesli Makarna | Hızlı | 2 | 15 dk | 32 g | 458 | Tahmini | Gluten içeren tahıllar, Balık | Yumurta, Soya |
| 40 | Tereyağlı Sarımsaklı Karides | Hızlı | 2 | 13 dk | 30.7 g | 192 | Tahmini | Kabuklular, Süt | — |

## 4. Adding a food

1. Give the food an explicit `allergens` list. An empty list means the
   ingredient itself contains none of the 14 allergens.
2. For a packaged product, also add `brandAllergens`.

The test suite rejects unknown allergen codes.
