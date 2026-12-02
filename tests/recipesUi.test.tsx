// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Recipes from '../components/Recipes';
import RecipeDiscovery from '../components/RecipeDiscovery';
import { RECIPES } from '../lib/recipes/catalog';
import { recipeNutrition } from '../lib/recipes/nutrition';

afterEach(cleanup);

const Harness: React.FC<{ initial?: string | null }> = ({ initial = null }) => {
    const [id, setId] = React.useState<string | null>(initial);
    return <Recipes selectedId={id} onSelect={setId} />;
};

describe('Recipes home', () => {
    it('shows the title, both lists and every recipe once in "Öne çıkan"', () => {
        render(<Harness />);
        expect(screen.getByRole('heading', { name: 'Tarifler' })).toBeTruthy();
        expect(screen.getByText('Protein odaklı, dengeli ve pratik tarifleri keşfet.')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'En çok protein' })).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Öne çıkan tarifler' })).toBeTruthy();
        expect(screen.queryByText(/Sana uygun/)).toBeNull();
        expect(screen.getAllByTestId('recipe-card').length).toBe(8 + RECIPES.length);
    });

    it('searches by ingredient and shows an empty state that can be cleared', () => {
        render(<Harness />);
        const box = screen.getByRole('searchbox', { name: 'Tarif ara' });
        fireEvent.change(box, { target: { value: 'hamsi' } });
        expect(screen.getByTestId('result-count').textContent).toMatch(/^1 tarif/);
        fireEvent.change(box, { target: { value: 'pizza' } });
        expect(screen.getByText('Aramana uygun tarif bulunamadı.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Aramayı temizle' }));
        expect(screen.getByRole('heading', { name: 'En çok protein' })).toBeTruthy();
    });

    it('meal filter is a toggle; "Hızlı" lists only ≤15 minute recipes', () => {
        render(<Harness />);
        const quick = screen.getByRole('button', { name: 'Hızlı (≤15 dk)' });
        fireEvent.click(quick);
        expect(quick.getAttribute('aria-pressed')).toBe('true');
        const cards = screen.getAllByTestId('recipe-card');
        expect(cards.length).toBeGreaterThanOrEqual(6);
        for (const c of cards) expect(Number(c.textContent!.match(/(\d+) dk/)![1])).toBeLessThanOrEqual(15);
        fireEvent.click(quick);
        expect(quick.getAttribute('aria-pressed')).toBe('false');
    });
});

describe('Recipe detail', () => {
    it('opens from a card and goes back', () => {
        render(<Harness />);
        fireEvent.change(screen.getByRole('searchbox', { name: 'Tarif ara' }), { target: { value: 'menemen' } });
        fireEvent.click(screen.getByTestId('recipe-card'));
        expect(screen.getByRole('heading', { level: 2, name: 'Protein Menemen' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '‹ Tarifler' }));
        expect(screen.getByRole('heading', { name: 'Tarifler' })).toBeTruthy();
    });

    it('servings stepper scales ingredients and totals; per-serving values stay the same', () => {
        render(<Harness initial="protein-menemen" />);
        const recipe = RECIPES.find((r) => r.id === 'protein-menemen')!;
        const per = recipeNutrition(recipe).perServing;
        const eggs = () => within(screen.getByTestId('ingredients')).getByText('Yumurta').closest('li')!.textContent!;
        expect(screen.getByTestId('servings').textContent).toBe('2 porsiyon');
        expect(eggs()).toContain('4 adet');
        expect(eggs()).toContain('200 g');

        fireEvent.click(screen.getByRole('button', { name: 'Porsiyonu artır' }));
        fireEvent.click(screen.getByRole('button', { name: 'Porsiyonu artır' }));
        expect(screen.getByTestId('servings').textContent).toBe('4 porsiyon');
        expect(eggs()).toContain('8 adet');
        expect(eggs()).toContain('400 g');
        expect(screen.getByTestId('total-nutrition').textContent).toContain(`Toplam (4 porsiyon): ${Math.round(per.kcal * 4)}`);
        expect(screen.getByTestId('per-serving').textContent).toContain(`${per.kcal} kcal`);

        for (let k = 0; k < 20; k++) fireEvent.click(screen.getByRole('button', { name: 'Porsiyonu artır' }));
        expect(screen.getByTestId('servings').textContent).toBe('12 porsiyon');
        expect((screen.getByRole('button', { name: 'Porsiyonu artır' }) as HTMLButtonElement).disabled).toBe(true);
        for (let k = 0; k < 20; k++) fireEvent.click(screen.getByRole('button', { name: 'Porsiyonu azalt' }));
        expect(screen.getByTestId('servings').textContent).toBe('1 porsiyon');
    });

    it('shows the computed status, the reason for an estimate, source and allergens', () => {
        render(<Harness initial="lor-peynirli-omlet" />);
        expect(screen.getAllByText('Tahmini').length).toBeGreaterThan(0);
        expect(screen.getByText(/cottage cheese/)).toBeTruthy();
        expect(screen.getByText(/USDA FoodData Central/, { selector: 'p' })).toBeTruthy();
        const allergens = screen.getByTestId('allergens');
        expect(allergens.textContent).toContain('Yumurta');
        expect(allergens.textContent).toContain('Süt');
        expect(screen.getByText(/garanti etmez/)).toBeTruthy();
    });

    it('a fully mapped recipe is labelled "Kaynak verilerle hesaplandı"; brand-dependent allergens are listed separately', () => {
        render(<Harness initial="ton-balikli-salatalik-kayiklari" />);
        expect(screen.getByText('Kaynak verilerle hesaplandı')).toBeTruthy();
        expect(screen.getByText(/Markaya göre bulunabilir: Soya/)).toBeTruthy();
    });

    it('a recipe without listed allergens never claims to be allergen-free', () => {
        render(<Harness initial="etli-kuru-fasulye" />);
        expect(screen.getByTestId('allergens').textContent).toContain('bulunmuyor');
        expect(document.body.textContent).not.toMatch(/alerjen içermez/i);
    });
});

describe('Home discovery card', () => {
    it('shows featured recipes and opens one or the whole section', () => {
        const onOpenRecipe = vi.fn();
        const onOpenAll = vi.fn();
        render(<RecipeDiscovery onOpenRecipe={onOpenRecipe} onOpenAll={onOpenAll} />);
        expect(screen.getByRole('heading', { name: 'Protein Tariflerini Keşfet' })).toBeTruthy();
        const cards = screen.getAllByTestId('recipe-card');
        expect(cards.length).toBe(4);
        expect(cards[0].textContent).toMatch(/g protein/);
        expect(cards[0].textContent).toMatch(/\d+ dk/);
        fireEvent.click(cards[0]);
        expect(onOpenRecipe).toHaveBeenCalledWith(RECIPES.find((r) => r.featured)!.id);
        fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
        expect(onOpenAll).toHaveBeenCalled();
    });
});
