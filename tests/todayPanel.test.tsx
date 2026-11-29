// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import TodayPanel from '../components/TodayPanel';
import type { LoggedExercise, WaterData } from '../types';

afterEach(cleanup);

const water = (log: Record<string, number>, goal = 2500): WaterData => ({ goal, log, reminderEnabled: false, reminderInterval: 60 });
const TODAY = '2026-11-29';

function renderPanel(over: Partial<React.ComponentProps<typeof TodayPanel>> = {}) {
    const props: React.ComponentProps<typeof TodayPanel> = {
        isLoggedIn: true,
        waterData: water({}),
        logs: {},
        todayKey: TODAY,
        dataStatus: 'ok',
        onRetry: vi.fn(),
        onShortcut: vi.fn(),
        onLogin: vi.fn(),
        ...over,
    };
    return { props, ...render(<TodayPanel {...props} />) };
}

describe('TodayPanel', () => {
    it('new account: empty states, zero values, no invented streak', () => {
        renderPanel({ logs: { Göğüs: [{ id: '1', name: 'Bench', sets: [] }] } });
        const w = screen.getByTestId('today-water');
        expect(within(w).getByText('%0')).toBeTruthy();
        expect(within(w).getByText('Bugün henüz su kaydı yok.')).toBeTruthy();
        const s = screen.getByTestId('today-streak');
        expect(s.textContent).toContain('0');
        expect(within(s).getByText('Henüz tarihli antrenman kaydı yok.')).toBeTruthy();
    });

    it("shows today's real water total, goal and percentage", () => {
        renderPanel({ waterData: water({ [TODAY]: 1750, '2026-11-28': 2500 }, 2500) });
        const w = screen.getByTestId('today-water');
        expect(within(w).getByText('%70')).toBeTruthy();
        expect(w.textContent).toContain('1.750 / 2.500 ml');
        expect(w.textContent).toContain('750 ml kaldı');
        expect(within(w).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('70');
    });

    it('shows a dated streak when dated workouts exist', () => {
        const logs: Record<string, LoggedExercise[]> = {
            Bacak: [
                { id: 'a', name: 'Squat', sets: [], date: '2026-11-28' },
                { id: 'b', name: 'Squat', sets: [], date: '2026-11-29' },
            ],
        };
        renderPanel({ logs });
        const s = screen.getByTestId('today-streak');
        expect(s.textContent).toMatch(/2\s*gün/);
        expect(within(s).getByText('Bugün antrenman yapıldı.')).toBeTruthy();
    });

    it("never mixes users: re-rendering with another account's data shows only that data", () => {
        const { rerender, props } = renderPanel({ waterData: water({ [TODAY]: 2000 }, 2000) });
        expect(screen.getByTestId('today-water').textContent).toContain('2.000 / 2.000 ml');
        rerender(<TodayPanel {...props} waterData={water({}, 3000)} logs={{}} />);
        const w = screen.getByTestId('today-water');
        expect(w.textContent).toContain('0 / 3.000 ml');
        expect(w.textContent).not.toContain('2.000');
    });

    it('logged out: no numbers, a login button instead', () => {
        const { props } = renderPanel({ isLoggedIn: false, waterData: water({ [TODAY]: 900 }) });
        expect(screen.queryByTestId('today-water')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Giriş Yap' }));
        expect(props.onLogin).toHaveBeenCalledTimes(1);
    });

    it('offline load: explains and offers a retry', () => {
        const { props } = renderPanel({ dataStatus: 'offline' });
        fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
        expect(props.onRetry).toHaveBeenCalledTimes(1);
    });

    it('retrying: button disabled', () => {
        renderPanel({ dataStatus: 'retrying' });
        expect((screen.getByRole('button', { name: 'Deneniyor…' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('every shortcut reports its target', () => {
        const { props } = renderPanel();
        for (const [label, id] of [
            ['Su ekle', 'water'],
            ['Antrenman kaydet', 'logWorkout'],
            ['Not defteri', 'notebook'],
            ['AI sohbet', 'chat'],
        ] as const) {
            fireEvent.click(screen.getByRole('button', { name: label }));
            expect(props.onShortcut).toHaveBeenLastCalledWith(id);
        }
        expect(props.onShortcut).toHaveBeenCalledTimes(4);
    });
});
