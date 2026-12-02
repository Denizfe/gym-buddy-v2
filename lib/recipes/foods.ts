// Ingredient catalogue. Each food points at one USDA FoodData Central record
// (SR Legacy, CC0) whose per-100 g values live in data/usda-sr-legacy-snapshot.json.
// Nutrient numbers are never typed in here. Allergen codes follow EU
// Regulation 1169/2011 Annex II (see docs/RECIPE_ALLERGEN_RULES.md).

import type { Food } from './types';

const f = (food: Food): Food => food;

export const FOODS: Food[] = [
    // Eggs, meat, fish
    f({ id: 'egg', nameTr: 'Yumurta', fdcId: 171287, match: 'exact', state: 'raw', allergens: ['egg'], animal: 'egg' }),
    f({ id: 'egg_white', nameTr: 'Yumurta akı', fdcId: 172183, match: 'exact', state: 'raw', allergens: ['egg'], animal: 'egg' }),
    f({ id: 'chicken_breast', nameTr: 'Tavuk göğsü (derisiz)', fdcId: 171077, match: 'exact', state: 'raw', allergens: [], animal: 'meat' }),
    f({ id: 'beef_mince', nameTr: 'Dana kıyma (%10 yağlı)', fdcId: 174030, match: 'exact', state: 'raw', allergens: [], animal: 'meat' }),
    f({
        id: 'tuna',
        nameTr: 'Ton balığı (suda, süzülmüş)',
        fdcId: 171986,
        match: 'exact',
        state: 'drained',
        allergens: ['fish'],
        brandAllergens: ['soy'],
        animal: 'fish',
    }),
    f({ id: 'salmon', nameTr: 'Somon fileto', fdcId: 175167, match: 'exact', state: 'raw', allergens: ['fish'], animal: 'fish' }),
    f({ id: 'anchovy', nameTr: 'Hamsi (temizlenmiş)', fdcId: 174182, match: 'exact', state: 'raw', allergens: ['fish'], animal: 'fish' }),
    f({ id: 'shrimp', nameTr: 'Karides (ayıklanmış)', fdcId: 175179, match: 'exact', state: 'raw', allergens: ['crustaceans'], animal: 'shellfish' }),

    // Dairy
    f({ id: 'greek_yogurt', nameTr: 'Süzme yoğurt (yağsız)', fdcId: 170894, match: 'exact', state: 'as-sold', allergens: ['milk'], animal: 'dairy' }),
    f({ id: 'yogurt', nameTr: 'Yoğurt (tam yağlı)', fdcId: 171284, match: 'exact', state: 'as-sold', allergens: ['milk'], animal: 'dairy' }),
    f({ id: 'milk', nameTr: 'Süt (%2 yağlı)', fdcId: 171267, match: 'exact', state: 'as-sold', allergens: ['milk'], animal: 'dairy' }),
    f({
        id: 'white_cheese',
        nameTr: 'Beyaz peynir',
        fdcId: 173420,
        match: 'approximate',
        matchNote: 'USDA kaydı: feta. Türk beyaz peynirinin yağ ve tuz oranı markaya göre değişir.',
        state: 'as-sold',
        allergens: ['milk'],
        animal: 'dairy',
    }),
    f({
        id: 'lor',
        nameTr: 'Lor peyniri',
        fdcId: 173417,
        match: 'approximate',
        matchNote: 'USDA kaydı: az yağlı cottage cheese (%1). Lor peyniri USDA veri setinde yok.',
        state: 'as-sold',
        allergens: ['milk'],
        animal: 'dairy',
    }),
    f({ id: 'mozzarella', nameTr: 'Mozzarella (yarım yağlı)', fdcId: 170847, match: 'exact', state: 'as-sold', allergens: ['milk'], animal: 'dairy' }),
    f({ id: 'butter', nameTr: 'Tereyağı', fdcId: 173410, match: 'exact', state: 'as-sold', allergens: ['milk'], animal: 'dairy' }),

    // Legumes, grains, bread
    f({
        id: 'red_lentil',
        nameTr: 'Kırmızı mercimek (kuru)',
        fdcId: 172420,
        match: 'approximate',
        matchNote: 'USDA kaydı: mercimek, çiğ (renk ayrımı yok). Kırmızı mercimek için ayrı kayıt yok.',
        state: 'dry',
        allergens: [],
    }),
    f({ id: 'chickpea', nameTr: 'Nohut (kuru)', fdcId: 173756, match: 'exact', state: 'dry', allergens: [] }),
    f({ id: 'white_bean', nameTr: 'Kuru fasulye (kuru)', fdcId: 175202, match: 'exact', state: 'dry', allergens: [] }),
    f({ id: 'bulgur', nameTr: 'Bulgur (kuru)', fdcId: 170688, match: 'exact', state: 'dry', allergens: ['gluten'] }),
    f({ id: 'rice', nameTr: 'Pirinç (kuru)', fdcId: 169756, match: 'exact', state: 'dry', allergens: [] }),
    f({ id: 'oats', nameTr: 'Yulaf ezmesi', fdcId: 173904, match: 'exact', state: 'dry', allergens: ['gluten'] }),
    f({ id: 'pasta', nameTr: 'Makarna (kuru)', fdcId: 169736, match: 'exact', state: 'dry', allergens: ['gluten'], brandAllergens: ['egg'] }),
    f({
        id: 'wholewheat_bread',
        nameTr: 'Tam buğday ekmeği',
        fdcId: 172688,
        match: 'exact',
        state: 'as-sold',
        allergens: ['gluten'],
        brandAllergens: ['milk', 'soy', 'sesame'],
    }),
    f({
        id: 'lavash',
        nameTr: 'Lavaş',
        fdcId: 175037,
        match: 'approximate',
        matchNote: 'USDA kaydı: buğday unu tortilla. Lavaş için ayrı kayıt yok.',
        state: 'as-sold',
        allergens: ['gluten'],
        brandAllergens: ['milk', 'soy', 'sesame'],
    }),

    // Vegetables, herbs
    f({ id: 'onion', nameTr: 'Kuru soğan', fdcId: 170000, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'tomato', nameTr: 'Domates', fdcId: 170457, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'green_pepper', nameTr: 'Yeşil biber', fdcId: 170427, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'red_pepper', nameTr: 'Kırmızı dolmalık biber', fdcId: 170108, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'garlic', nameTr: 'Sarımsak', fdcId: 169230, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'spinach', nameTr: 'Ispanak', fdcId: 168462, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'parsley', nameTr: 'Maydanoz', fdcId: 170416, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'dill', nameTr: 'Dereotu', fdcId: 172233, match: 'exact', state: 'raw', allergens: [] }),
    f({
        id: 'mint',
        nameTr: 'Taze nane',
        fdcId: 173474,
        match: 'approximate',
        matchNote: 'USDA kaydı: taze peppermint. Türkiye’de yaygın nane (spearmint) için SR Legacy’de taze kayıt yok.',
        state: 'raw',
        allergens: [],
    }),
    f({ id: 'cucumber', nameTr: 'Salatalık', fdcId: 168409, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'lettuce', nameTr: 'Marul', fdcId: 169247, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'zucchini', nameTr: 'Kabak', fdcId: 169291, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'eggplant', nameTr: 'Patlıcan', fdcId: 169228, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'mushroom', nameTr: 'Kültür mantarı', fdcId: 169251, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'carrot', nameTr: 'Havuç', fdcId: 170393, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'broccoli', nameTr: 'Brokoli', fdcId: 170379, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'peas', nameTr: 'Bezelye', fdcId: 170419, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'celery', nameTr: 'Sap kereviz', fdcId: 169988, match: 'exact', state: 'raw', allergens: ['celery'] }),
    f({ id: 'lemon_juice', nameTr: 'Limon suyu', fdcId: 167747, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'tomato_paste', nameTr: 'Domates salçası', fdcId: 170459, match: 'exact', state: 'as-sold', allergens: [] }),

    // Fruit, nuts, seeds, sweet
    f({ id: 'banana', nameTr: 'Muz', fdcId: 173944, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'apple', nameTr: 'Elma (kabuklu)', fdcId: 171688, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'strawberry', nameTr: 'Çilek', fdcId: 167762, match: 'exact', state: 'raw', allergens: [] }),
    f({ id: 'dried_apricot', nameTr: 'Kuru kayısı (kükürtlenmiş)', fdcId: 173941, match: 'exact', state: 'as-sold', allergens: ['sulphites'] }),
    f({ id: 'walnut', nameTr: 'Ceviz içi', fdcId: 170187, match: 'exact', state: 'as-sold', allergens: ['nuts'] }),
    f({ id: 'hazelnut', nameTr: 'Fındık içi', fdcId: 170581, match: 'exact', state: 'as-sold', allergens: ['nuts'] }),
    f({ id: 'almond', nameTr: 'Badem içi', fdcId: 170567, match: 'exact', state: 'as-sold', allergens: ['nuts'] }),
    f({
        id: 'peanut_butter',
        nameTr: 'Fıstık ezmesi (şekersiz)',
        fdcId: 172470,
        match: 'exact',
        state: 'as-sold',
        allergens: ['peanut'],
        brandAllergens: ['nuts'],
    }),
    f({ id: 'tahini', nameTr: 'Tahin', fdcId: 168604, match: 'exact', state: 'as-sold', allergens: ['sesame'], brandAllergens: ['peanut', 'nuts'] }),
    f({ id: 'sesame', nameTr: 'Susam', fdcId: 170150, match: 'exact', state: 'as-sold', allergens: ['sesame'] }),
    f({ id: 'honey', nameTr: 'Bal', fdcId: 169640, match: 'exact', state: 'as-sold', allergens: [], animal: 'honey' }),

    // Fats, condiments, spices, water
    f({ id: 'olive_oil', nameTr: 'Zeytinyağı', fdcId: 171413, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'mustard', nameTr: 'Hardal', fdcId: 172234, match: 'exact', state: 'as-sold', allergens: ['mustard'] }),
    f({
        id: 'chili_flakes',
        nameTr: 'Pul biber',
        fdcId: 170932,
        match: 'approximate',
        matchNote: 'USDA kaydı: kırmızı/cayenne biber. Pul biberin yağ ve tuz içeriği üreticiye göre değişir; tarifteki miktar çok küçüktür.',
        state: 'as-sold',
        allergens: [],
    }),
    f({ id: 'paprika', nameTr: 'Toz tatlı kırmızı biber', fdcId: 171329, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'cumin', nameTr: 'Kimyon', fdcId: 170923, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'black_pepper', nameTr: 'Karabiber', fdcId: 170931, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'cinnamon', nameTr: 'Tarçın', fdcId: 171320, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'salt', nameTr: 'Tuz', fdcId: 173468, match: 'exact', state: 'as-sold', allergens: [] }),
    f({ id: 'water', nameTr: 'Su', fdcId: 173647, match: 'exact', state: 'as-sold', allergens: [] }),
];

export const FOODS_BY_ID: ReadonlyMap<string, Food> = new Map(FOODS.map((food) => [food.id, food]));
