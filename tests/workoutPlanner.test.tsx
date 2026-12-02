// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const ai = vi.hoisted(() => ({ generateWorkoutPlan: vi.fn(), generateExerciseImage: vi.fn() }));
vi.mock('../services/geminiService', () => ({
    aiConfigured: true,
    generateWorkoutPlan: ai.generateWorkoutPlan,
    generateExerciseImage: ai.generateExerciseImage,
    getErrorMessage: (e: unknown) => String(e),
}));
vi.mock('../services/native', () => ({ openExternal: vi.fn() }));

import { WorkoutPlanner } from '../components/WorkoutPlanner';

const chip = (name: string) => screen.getByRole('button', { name: new RegExp(`^(✓)?${name}$`) });
const pressed = () =>
    screen
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent?.replace('✓', ''));

beforeEach(() => {
    ai.generateExerciseImage.mockRejectedValue(new Error('no image quota'));
    ai.generateWorkoutPlan.mockResolvedValue([
        { name: 'Bench Press', description: 'd', keyPoints: ['k'], muscleGroup: 'Göğüs' },
        { name: 'Overhead Press', description: 'd', keyPoints: [], muscleGroup: 'Omuz' },
    ]);
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('WorkoutPlanner multi-muscle selection', () => {
    it('selects several groups, shows the day summary, and generates one plan for all of them', async () => {
        const onSavePlan = vi.fn();
        render(<WorkoutPlanner isLoggedIn onSavePlan={onSavePlan} onLoginRedirect={vi.fn()} />);
        expect(pressed()).toEqual(['Tüm Vücut']);

        fireEvent.click(chip('Göğüs'));
        fireEvent.click(chip('Triceps'));
        fireEvent.click(chip('Omuz'));
        expect(pressed()).toEqual(['Göğüs', 'Omuz', 'Triceps']);
        expect(screen.getByTestId('selected-groups').textContent).toContain('Göğüs + Omuz + Triceps');

        fireEvent.click(screen.getByRole('button', { name: 'Antrenman Planı Oluştur' }));
        await screen.findByText('Bench Press');
        expect(ai.generateWorkoutPlan).toHaveBeenCalledWith(['Göğüs', 'Omuz', 'Triceps'], 'any', '3 gün', '45 dakika');
        // Triceps got no exercise: the user is told, nothing is changed silently.
        expect(screen.getByText(/egzersiz içermiyor: Triceps/)).toBeTruthy();

        // Changing chips after generating does not change what the shown plan is saved as.
        fireEvent.click(chip('Bacak'));
        fireEvent.click(screen.getByRole('button', { name: 'Bu Planı Kaydet' }));
        expect(onSavePlan).toHaveBeenCalledWith(expect.any(Array), 'Göğüs + Omuz + Triceps');
    });

    it('leaves out exercises the AI assigned to a group that was not selected', async () => {
        ai.generateWorkoutPlan.mockResolvedValueOnce([
            { name: 'Bench Press', description: 'd', keyPoints: [], muscleGroup: 'Göğüs' },
            { name: 'Squat', description: 'd', keyPoints: [], muscleGroup: 'Bacak' },
            { name: 'Overhead Press', description: 'd', keyPoints: [], muscleGroup: 'Omuz' },
        ]);
        const onSavePlan = vi.fn();
        render(<WorkoutPlanner isLoggedIn onSavePlan={onSavePlan} onLoginRedirect={vi.fn()} />);
        fireEvent.click(chip('Göğüs'));
        fireEvent.click(chip('Omuz'));
        fireEvent.click(screen.getByRole('button', { name: 'Antrenman Planı Oluştur' }));
        await screen.findByText('Bench Press');
        expect(screen.queryByText('Squat')).toBeNull();
        expect(screen.getByTestId('dropped-note').textContent).toContain('1 egzersiz');
        fireEvent.click(screen.getByRole('button', { name: 'Bu Planı Kaydet' }));
        expect(onSavePlan.mock.calls[0][0].map((e: { name: string }) => e.name)).toEqual(['Bench Press', 'Overhead Press']);
    });

    it('deselecting every group disables generation; "Tüm Vücut" is exclusive', () => {
        render(<WorkoutPlanner isLoggedIn onSavePlan={vi.fn()} onLoginRedirect={vi.fn()} />);
        fireEvent.click(chip('Tüm Vücut'));
        expect(pressed()).toEqual([]);
        expect(screen.getByText('Plan oluşturmak için en az bir kas grubu seçin.')).toBeTruthy();
        expect((screen.getByRole('button', { name: 'Antrenman Planı Oluştur' }) as HTMLButtonElement).disabled).toBe(true);

        fireEvent.click(chip('Sırt'));
        fireEvent.click(chip('Tüm Vücut'));
        expect(pressed()).toEqual(['Tüm Vücut']);
    });

    it('warns about volume when the duration is short for many groups, without blocking', () => {
        render(<WorkoutPlanner isLoggedIn onSavePlan={vi.fn()} onLoginRedirect={vi.fn()} />);
        for (const g of ['Göğüs', 'Omuz', 'Biceps', 'Triceps', 'Karın']) fireEvent.click(chip(g));
        expect(screen.getByRole('note').textContent).toMatch(/5 kas grubu yoğun olabilir/);
        expect((screen.getByRole('button', { name: 'Antrenman Planı Oluştur' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('a single group is saved under its legacy notebook name', async () => {
        const onSavePlan = vi.fn();
        render(<WorkoutPlanner isLoggedIn onSavePlan={onSavePlan} onLoginRedirect={vi.fn()} />);
        fireEvent.click(chip('Bacak'));
        fireEvent.click(screen.getByRole('button', { name: 'Antrenman Planı Oluştur' }));
        await screen.findByText('Bench Press');
        expect(ai.generateWorkoutPlan).toHaveBeenCalledWith(['Bacak'], 'any', '3 gün', '45 dakika');
        fireEvent.click(screen.getByRole('button', { name: 'Bu Planı Kaydet' }));
        await waitFor(() => expect(onSavePlan).toHaveBeenCalledWith(expect.any(Array), 'Bacak'));
    });
});
