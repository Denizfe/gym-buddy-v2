import React, { useMemo, useState } from 'react';
import { RECIPES } from '../lib/recipes/catalog';
import { FOODS_BY_ID } from '../lib/recipes/foods';
import { recipeNutrition, scaleRecipe, totalMinutes, USDA_SOURCE, type RecipeNutrition } from '../lib/recipes/nutrition';
import { ALLERGEN_NOTICE, allergenLabel, recipeAllergens } from '../lib/recipes/allergens';
import { FILTERS, searchRecipes, sortByProtein, sortFeatured, type RecipeFilter } from '../lib/recipes/search';
import { TAG_LABELS, recipeTags } from '../lib/recipes/tags';
import type { Recipe } from '../lib/recipes/types';
import RecipeArt from './recipes/RecipeArt';

// Read-only recipe catalogue (MVP). Everything is bundled and computed on the
// device: no network, no AI, no personal data.

const NUTRITION = new Map<string, RecipeNutrition>(RECIPES.map((r) => [r.id, recipeNutrition(r)]));
export const nutritionOf = (r: Recipe): RecipeNutrition => NUTRITION.get(r.id) ?? recipeNutrition(r);

const fmt = (n: number, digits = 1) => n.toLocaleString('tr-TR', { maximumFractionDigits: digits });
const gramsText = (g: number) => `${fmt(g, g < 10 ? 1 : 0)} g`;

export const STATUS_LABEL = {
    calculated: 'Kaynak verilerle hesaplandı',
    estimated: 'Tahmini',
} as const;

const StatusBadge: React.FC<{ status: keyof typeof STATUS_LABEL; compact?: boolean }> = ({ status, compact }) => (
    <span
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            status === 'calculated' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
        }`}
        title={STATUS_LABEL[status]}
    >
        {compact && status === 'calculated' ? 'Hesaplandı' : STATUS_LABEL[status]}
    </span>
);

export const RecipeCard: React.FC<{ recipe: Recipe; onOpen: (id: string) => void; className?: string }> = ({ recipe, onOpen, className = '' }) => {
    const n = nutritionOf(recipe);
    return (
        <button
            type="button"
            onClick={() => onOpen(recipe.id)}
            className={`group text-left rounded-xl overflow-hidden bg-slate-900 border border-slate-800 hover:border-slate-600 active:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 flex flex-col ${className}`}
            data-testid="recipe-card"
        >
            <RecipeArt id={recipe.id} category={recipe.category} className="w-full h-24 sm:h-28 block" />
            <div className="p-3 flex flex-col gap-1.5 flex-1">
                <h3 className="text-sm font-semibold text-white leading-snug break-words line-clamp-2">{recipe.name}</h3>
                <p className="text-xs text-slate-400">
                    <span className="font-semibold text-blue-300">{fmt(n.perServing.protein, 0)} g protein</span>
                    <span aria-hidden="true"> · </span>
                    {n.perServing.kcal} kcal
                    <span aria-hidden="true"> · </span>
                    {totalMinutes(recipe)} dk
                </p>
                <div className="mt-auto pt-1">
                    <StatusBadge status={n.status} compact />
                </div>
            </div>
        </button>
    );
};

const FilterChips: React.FC<{ value: RecipeFilter | null; onChange: (f: RecipeFilter | null) => void }> = ({ value, onChange }) => (
    <div className="scroll-row flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Öğün filtresi">
        {FILTERS.map((f) => {
            const active = value === f.id;
            return (
                <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(active ? null : f.id)}
                    className={`shrink-0 min-h-[40px] px-3.5 rounded-full text-sm font-medium border transition-colors ${
                        active ? 'bg-blue-600 border-blue-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                >
                    {f.label}
                </button>
            );
        })}
    </div>
);

const RecipeHome: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<RecipeFilter | null>(null);
    const searching = query.trim() !== '' || filter !== null;
    const results = useMemo(() => (searching ? searchRecipes(RECIPES, query, filter) : []), [searching, query, filter]);
    const topProtein = useMemo(() => sortByProtein(RECIPES).slice(0, 8), []);
    const featured = useMemo(() => sortFeatured(RECIPES), []);

    return (
        <div className="max-w-5xl mx-auto pb-6">
            <header className="mb-4">
                <h2 className="text-2xl font-bold text-white">Tarifler</h2>
                <p className="text-slate-400 text-sm mt-1">Protein odaklı, dengeli ve pratik tarifleri keşfet.</p>
            </header>
            <div className="space-y-2">
                <label className="block">
                    <span className="sr-only">Tarif ara</span>
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Tarif veya malzeme ara"
                        className="w-full min-h-[44px] rounded-xl bg-slate-800 border border-slate-700 px-4 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        enterKeyHint="search"
                    />
                </label>
                <FilterChips value={filter} onChange={setFilter} />
            </div>

            {searching ? (
                <section aria-live="polite" className="mt-3">
                    <p className="text-sm text-slate-400 mb-3" data-testid="result-count">
                        {results.length} tarif · protein miktarına göre sıralı
                    </p>
                    {results.length === 0 ? (
                        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
                            <p className="text-slate-300">Aramana uygun tarif bulunamadı.</p>
                            <button
                                type="button"
                                onClick={() => {
                                    setQuery('');
                                    setFilter(null);
                                }}
                                className="mt-3 min-h-[40px] px-4 rounded-lg bg-slate-800 text-slate-200 text-sm font-medium hover:bg-slate-700"
                            >
                                Aramayı temizle
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                            {results.map((r) => (
                                <RecipeCard key={r.id} recipe={r} onOpen={onOpen} />
                            ))}
                        </div>
                    )}
                </section>
            ) : (
                <>
                    <section className="mt-4" aria-labelledby="top-protein">
                        <h3 id="top-protein" className="text-lg font-semibold text-white mb-2">
                            En çok protein
                        </h3>
                        <div className="scroll-row flex gap-3 overflow-x-auto pb-2 -mx-3 px-3 sm:mx-0 sm:px-0 snap-x">
                            {topProtein.map((r) => (
                                <RecipeCard key={r.id} recipe={r} onOpen={onOpen} className="w-40 sm:w-48 shrink-0 snap-start" />
                            ))}
                        </div>
                    </section>
                    <section className="mt-5" aria-labelledby="featured">
                        <h3 id="featured" className="text-lg font-semibold text-white mb-2">
                            Öne çıkan tarifler
                        </h3>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                            {featured.map((r) => (
                                <RecipeCard key={r.id} recipe={r} onOpen={onOpen} />
                            ))}
                        </div>
                    </section>
                </>
            )}
            <p className="mt-6 text-xs text-slate-500">
                Besin değerleri {USDA_SOURCE.name} verileriyle malzeme gramajlarından hesaplanır; tıbbi veya diyetisyen tavsiyesi değildir.
            </p>
        </div>
    );
};

const MAX_SERVINGS = 12;

const Macro: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
    <div className={`rounded-lg p-2.5 text-center ${strong ? 'bg-blue-600/20 border border-blue-500/40' : 'bg-slate-800/70'}`}>
        <div className={`text-base font-bold ${strong ? 'text-blue-200' : 'text-white'}`}>{value}</div>
        <div className="text-[11px] text-slate-400">{label}</div>
    </div>
);

export const RecipeDetail: React.FC<{ recipe: Recipe; onBack: () => void }> = ({ recipe, onBack }) => {
    const [servings, setServings] = useState(recipe.servings);
    const scaled = useMemo(() => scaleRecipe(recipe, servings), [recipe, servings]);
    const n = nutritionOf(recipe);
    const allergens = useMemo(() => recipeAllergens(recipe), [recipe]);
    const tags = recipeTags(recipe, n.perServing);
    const p = scaled.perServing;
    const t = scaled.total;

    return (
        <article className="max-w-3xl mx-auto pb-8" aria-labelledby="recipe-title">
            <button
                type="button"
                onClick={onBack}
                className="mb-3 min-h-[44px] inline-flex items-center gap-1 px-2 -ml-2 rounded-lg text-blue-300 hover:bg-slate-800 text-sm font-medium"
            >
                ‹ Tarifler
            </button>
            <div className="rounded-2xl overflow-hidden border border-slate-800">
                <RecipeArt id={recipe.id} category={recipe.category} className="w-full h-40 sm:h-56 block" />
            </div>
            <h2 id="recipe-title" className="mt-4 text-2xl font-bold text-white break-words">
                {recipe.name}
            </h2>
            <p className="mt-1 text-slate-300">{recipe.description}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">Hazırlık {recipe.prepMin} dk</span>
                {recipe.cookMin > 0 && <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">Pişirme {recipe.cookMin} dk</span>}
                <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">Toplam {totalMinutes(recipe)} dk</span>
                {tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-blue-500/15 px-2.5 py-1 text-blue-200">
                        {TAG_LABELS[tag]}
                    </span>
                ))}
            </div>

            <section className="mt-5 rounded-xl bg-slate-900 border border-slate-800 p-4" aria-labelledby="nutrition-title">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id="nutrition-title" className="font-semibold text-white">
                        Besin değerleri (1 porsiyon)
                    </h3>
                    <StatusBadge status={n.status} />
                </div>
                <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2" data-testid="per-serving">
                    <Macro label="Protein" value={`${fmt(p.protein)} g`} strong />
                    <Macro label="Kalori" value={`${p.kcal} kcal`} />
                    <Macro label="Karbonhidrat" value={`${fmt(p.carbs)} g`} />
                    <Macro label="Yağ" value={`${fmt(p.fat)} g`} />
                    <Macro label="Lif" value={`${fmt(p.fiber)} g`} />
                </div>
                <p className="mt-3 text-sm text-slate-300" data-testid="total-nutrition">
                    Toplam ({servings} porsiyon): {t.kcal} kcal · {fmt(t.protein)} g protein · {fmt(t.carbs)} g karbonhidrat · {fmt(t.fat)} g yağ ·{' '}
                    {fmt(t.fiber)} g lif
                </p>
                {n.status === 'estimated' && (
                    <ul className="mt-3 list-disc pl-5 text-xs text-amber-200/90 space-y-1" aria-label="Tahmini olma nedenleri">
                        {n.issues.map((x) => (
                            <li key={`${x.food}-${x.kind}-${x.detail}`}>{x.detail}</li>
                        ))}
                    </ul>
                )}
                <p className="mt-3 text-xs text-slate-500">
                    Kaynak: {USDA_SOURCE.name} ({USDA_SOURCE.dataset}, {USDA_SOURCE.license}). Değerler malzemelerin çiğ/kuru gramajlarından
                    hesaplanır; pişirme kayıpları ve yağ emilimi hesaba katılmaz. Gerçek değerler markaya, çeşide ve hazırlama biçimine göre
                    değişebilir.
                </p>
            </section>

            <section className="mt-5" aria-labelledby="ingredients-title">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 id="ingredients-title" className="text-lg font-semibold text-white">
                        Malzemeler
                    </h3>
                    <div className="flex items-center gap-2" role="group" aria-label="Porsiyon sayısı">
                        <button
                            type="button"
                            onClick={() => setServings((s) => Math.max(1, s - 1))}
                            disabled={servings <= 1}
                            className="h-11 w-11 rounded-full bg-slate-800 text-white text-xl disabled:opacity-40"
                            aria-label="Porsiyonu azalt"
                        >
                            −
                        </button>
                        <span className="min-w-[88px] text-center text-white font-semibold" aria-live="polite" data-testid="servings">
                            {servings} porsiyon
                        </span>
                        <button
                            type="button"
                            onClick={() => setServings((s) => Math.min(MAX_SERVINGS, s + 1))}
                            disabled={servings >= MAX_SERVINGS}
                            className="h-11 w-11 rounded-full bg-slate-800 text-white text-xl disabled:opacity-40"
                            aria-label="Porsiyonu artır"
                        >
                            +
                        </button>
                    </div>
                </div>
                <ul className="mt-3 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900" data-testid="ingredients">
                    {scaled.ingredients.map((ing) => {
                        const food = FOODS_BY_ID.get(ing.food);
                        return (
                            <li key={ing.food} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                                <span className="text-slate-200 min-w-0 break-words">
                                    {food?.nameTr ?? ing.food}
                                    {ing.note && <span className="text-slate-500"> ({ing.note})</span>}
                                </span>
                                <span className="shrink-0 text-right text-slate-300 tabular-nums">
                                    {ing.count !== undefined && (
                                        <span className="text-white">
                                            {fmt(ing.count)} {ing.countUnit}{' '}
                                        </span>
                                    )}
                                    {gramsText(ing.grams)}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </section>

            <section className="mt-5" aria-labelledby="steps-title">
                <h3 id="steps-title" className="text-lg font-semibold text-white">
                    Hazırlanışı
                </h3>
                <ol className="mt-2 space-y-2">
                    {recipe.steps.map((s, idx) => (
                        <li key={idx} className="flex gap-3 text-slate-200 text-sm leading-relaxed">
                            <span className="shrink-0 h-6 w-6 rounded-full bg-blue-600/30 text-blue-200 text-xs font-bold flex items-center justify-center">
                                {idx + 1}
                            </span>
                            <span>{s}</span>
                        </li>
                    ))}
                </ol>
                {recipe.tips?.map((tip) => (
                    <p key={tip} className="mt-3 text-sm text-slate-400 rounded-lg bg-slate-900 border border-slate-800 p-3">
                        {tip}
                    </p>
                ))}
            </section>

            <section className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4" aria-labelledby="allergen-title">
                <h3 id="allergen-title" className="font-semibold text-amber-200">
                    Alerjen bilgisi
                </h3>
                {allergens.contains.length > 0 ? (
                    <>
                        <p className="mt-1 text-sm text-slate-300">Bu tarifin malzemeleri şunları içerir:</p>
                        <div className="mt-2 flex flex-wrap gap-2" data-testid="allergens">
                            {allergens.contains.map((c) => (
                                <span key={c} className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-100">
                                    {allergenLabel(c)}
                                </span>
                            ))}
                        </div>
                    </>
                ) : (
                    <p className="mt-1 text-sm text-slate-300" data-testid="allergens">
                        Malzeme listesinde 14 ana alerjen grubundan biri bulunmuyor.
                    </p>
                )}
                {allergens.mayVaryByBrand.length > 0 && (
                    <p className="mt-2 text-sm text-slate-300">
                        Markaya göre bulunabilir: {allergens.mayVaryByBrand.map(allergenLabel).join(', ')}.
                    </p>
                )}
                <p className="mt-2 text-xs text-slate-400">{ALLERGEN_NOTICE}</p>
            </section>
            <p className="mt-4 text-xs text-slate-500">Genel bilgilendirme amaçlıdır; tıbbi veya diyetisyen tavsiyesi değildir.</p>
        </article>
    );
};

interface RecipesProps {
    selectedId: string | null;
    onSelect: (id: string | null) => void;
}

const Recipes: React.FC<RecipesProps> = ({ selectedId, onSelect }) => {
    const selected = selectedId ? RECIPES.find((r) => r.id === selectedId) : undefined;
    if (selected) return <RecipeDetail key={selected.id} recipe={selected} onBack={() => onSelect(null)} />;
    return <RecipeHome onOpen={(id) => onSelect(id)} />;
};

export default Recipes;
