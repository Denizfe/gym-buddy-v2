import React, { useMemo } from 'react';
import { RECIPES } from '../lib/recipes/catalog';
import { sortFeatured } from '../lib/recipes/search';
import { RecipeCard } from './Recipes';

// Home-screen entry point to the recipe catalogue: a few featured recipes and
// a link to the full section. Static data, no network.

interface Props {
    onOpenRecipe: (id: string) => void;
    onOpenAll: () => void;
}

const RecipeDiscovery: React.FC<Props> = ({ onOpenRecipe, onOpenAll }) => {
    const picks = useMemo(() => sortFeatured(RECIPES).slice(0, 4), []);
    return (
        <section aria-labelledby="discover-recipes" className="max-w-3xl mx-auto mb-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2 id="discover-recipes" className="text-lg font-bold text-white">
                        Protein Tariflerini Keşfet
                    </h2>
                    <p className="text-xs text-slate-400">{RECIPES.length} tarif · besin değerleri malzemelerden hesaplanır</p>
                </div>
                <button
                    type="button"
                    onClick={onOpenAll}
                    className="shrink-0 min-h-[40px] px-3 rounded-lg bg-blue-600 text-white text-sm font-semibold active:bg-blue-500 hover:bg-blue-500"
                >
                    Tümü
                </button>
            </div>
            <div className="scroll-row mt-3 flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 snap-x">
                {picks.map((r) => (
                    <RecipeCard key={r.id} recipe={r} onOpen={onOpenRecipe} className="w-40 sm:w-44 shrink-0 snap-start" />
                ))}
            </div>
        </section>
    );
};

export default RecipeDiscovery;
