// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import WorkoutLog from '../components/WorkoutLog';
import TodayPanel from '../components/TodayPanel';
import type { FinishResult } from '../components/WorkoutSessions';
import { finishSession } from '../lib/sessions';
import { localDateKey } from '../lib/date';
import type { LoggedExercise, UserProfile, WorkoutSession } from '../types';

afterEach(cleanup);

const profile: UserProfile = { name: '', age: '', weight: '', height: '', gender: 'male' };
const bench: LoggedExercise[] = [{ id: 'e1', name: 'Bench Press', sets: [{ weight: '60', reps: '10', type: 'working' }] }];
const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
};

/**
 * Notebook + Today panel wired like App does it: finishing goes through the
 * same finishSession() App.finishWorkout uses, then "saves" with `save`.
 */
function Harness({ initialLogs, save }: { initialLogs: Record<string, LoggedExercise[]>; save: () => Promise<FinishResult> }) {
    const [logs, setLogs] = useState(initialLogs);
    const [sessions, setSessions] = useState<WorkoutSession[]>([]);
    const latest = React.useRef(sessions);
    const onFinish = async (category: string, sessionId: string): Promise<FinishResult> => {
        const result = finishSession(latest.current, logs, category, sessionId, new Date());
        if (result === 'empty') return 'empty';
        if (result.created) {
            latest.current = result.sessions;
            setSessions(latest.current);
        }
        return save();
    };
    return (
        <>
            <TodayPanel
                isLoggedIn
                waterData={{ goal: 2500, log: {}, reminderEnabled: false, reminderInterval: 60 }}
                logs={logs}
                sessions={sessions}
                todayKey={localDateKey()}
                dataStatus="ok"
                onRetry={vi.fn()}
                onShortcut={vi.fn()}
                onLogin={vi.fn()}
            />
            <WorkoutLog
                logs={logs}
                setLogs={setLogs}
                userProfile={profile}
                setUserProfile={vi.fn()}
                sessions={sessions}
                canFinish
                onFinishWorkout={onFinish}
                onRetrySync={save}
            />
            <output data-testid="notebook">{JSON.stringify(logs)}</output>
        </>
    );
}

const finishButton = () => within(screen.getByTestId('finish-workout')).getAllByRole('button')[0];

describe('Antrenmanı Bitir', () => {
    it('is disabled without an exercise in the category', () => {
        render(<Harness initialLogs={{}} save={async () => 'saved'} />);
        expect((finishButton() as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getByText('Bitirmek için önce en az bir egzersiz ekleyin.')).toBeTruthy();
    });

    it('saves once on a double tap, shows success, keeps the notebook, and updates the Today streak', async () => {
        const pending = deferred<FinishResult>();
        const save = vi.fn(() => pending.promise);
        // MUSCLE_GROUPS[1] is the category the notebook opens with.
        const { MUSCLE_GROUPS } = await import('../constants');
        const logs = { [MUSCLE_GROUPS[1]]: bench };
        render(<Harness initialLogs={logs} save={save} />);
        expect(screen.getByTestId('today-streak').textContent).toMatch(/0\s*gün/);

        fireEvent.click(finishButton());
        fireEvent.click(finishButton());
        expect(finishButton().textContent).toBe('Kaydediliyor…');
        expect((finishButton() as HTMLButtonElement).disabled).toBe(true);
        await act(async () => pending.resolve('saved'));

        expect(save).toHaveBeenCalledTimes(1);
        expect(await screen.findByText(/Not defterindeki kayıtlar korunuyor/)).toBeTruthy();
        expect(finishButton().textContent).toBe('Antrenman kaydedildi ✓');
        expect((finishButton() as HTMLButtonElement).disabled).toBe(true);
        expect(JSON.parse(screen.getByTestId('notebook').textContent!)).toEqual(logs);
        expect(screen.getByTestId('today-streak').textContent).toMatch(/1\s*gün/);
        expect(within(screen.getByTestId('today-streak')).getByText('Bugün antrenman yapıldı.')).toBeTruthy();

        const history = screen.getByTestId('recent-sessions');
        expect(within(history).getByText(MUSCLE_GROUPS[1])).toBeTruthy();
        expect(history.textContent).toContain('1 egzersiz · 1 set');
        expect(history.textContent).toContain('Bench Press: 60 kg × 10');
    });

    it('a real second workout with the same exercises is recorded after "Yeni antrenmana başla"', async () => {
        const { MUSCLE_GROUPS } = await import('../constants');
        const save = vi.fn(async (): Promise<FinishResult> => 'saved');
        render(<Harness initialLogs={{ [MUSCLE_GROUPS[1]]: bench }} save={save} />);

        await act(async () => fireEvent.click(finishButton()));
        // A stray extra tap after success does nothing.
        await act(async () => fireEvent.click(finishButton()));
        expect(screen.getByTestId('recent-sessions').querySelectorAll('details')).toHaveLength(1);

        fireEvent.click(screen.getByRole('button', { name: 'Yeni antrenmana başla' }));
        expect(finishButton().textContent).toBe('Antrenmanı Bitir');
        await act(async () => fireEvent.click(finishButton()));

        expect(save).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('recent-sessions').querySelectorAll('details')).toHaveLength(2);
        expect(screen.getByTestId('today-streak').textContent).toMatch(/1\s*gün/); // same day, one streak day
    });

    it('save fails: kept on the device, explains it, and retries without adding a second session', async () => {
        const { MUSCLE_GROUPS } = await import('../constants');
        const results: FinishResult[] = ['local', 'saved'];
        const save = vi.fn(async () => results.shift()!);
        render(<Harness initialLogs={{ [MUSCLE_GROUPS[1]]: bench }} save={save} />);

        await act(async () => fireEvent.click(finishButton()));
        expect(screen.getByText(/Cihaza kaydedildi, buluta yüklenemedi/)).toBeTruthy();
        expect(within(screen.getByTestId('recent-sessions')).getAllByRole('listitem').length).toBeGreaterThan(0);

        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' })));
        expect(save).toHaveBeenCalledTimes(2);
        expect(screen.getByText(/Not defterindeki kayıtlar korunuyor/)).toBeTruthy();
        expect(screen.getByTestId('recent-sessions').querySelectorAll('details')).toHaveLength(1);
    });

    it('logged out: no button, an explanation instead', () => {
        render(<WorkoutLog logs={{}} setLogs={vi.fn()} userProfile={profile} setUserProfile={vi.fn()} />);
        expect(screen.getByText('Antrenmanı tamamlanmış olarak kaydetmek için giriş yapın.')).toBeTruthy();
        expect(screen.getByText(/Henüz tamamlanmış antrenman yok/)).toBeTruthy();
    });
});
