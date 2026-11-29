import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { LoggedExercise, WorkoutSession } from '../types';
import { canFinishWorkout, newSessionId, parseCompletedAt, recentSessions } from '../lib/sessions';

/**
 * saved: in the cloud row. local: on the device only (cloud save failed; it is
 * uploaded on the next save / reconnect). empty: no exercise.
 * unavailable: not logged in / data not loaded.
 */
export type FinishResult = 'saved' | 'local' | 'empty' | 'unavailable';

type Status = 'idle' | 'saving' | FinishResult;

interface FinishProps {
    category: string;
    exercises: LoggedExercise[];
    sessions: WorkoutSession[];
    canFinish: boolean;
    /** `sessionId` identifies this finish attempt; reused on double tap / retry. */
    onFinish: (category: string, sessionId: string) => Promise<FinishResult>;
    onRetrySync: () => Promise<FinishResult>;
}

const timeFmt = (iso: string) => parseCompletedAt(iso)?.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) ?? '';

/**
 * One finish attempt = one session id. After a workout is finished the button
 * stays "kaydedildi" until the user explicitly starts the next workout, so a
 * stray second tap cannot record it twice; a real second workout (even with
 * the same exercises on the same day) gets its own id and is kept.
 */
export const FinishWorkoutButton: React.FC<FinishProps> = ({ category, exercises, sessions, canFinish, onFinish, onRetrySync }) => {
    const [status, setStatus] = useState<Status>('idle');
    const busy = useRef(false);
    const attemptId = useRef<string | null>(null);

    const startNew = () => {
        attemptId.current = null;
        setStatus('idle');
    };

    // Switching category starts a new attempt there.
    useEffect(() => {
        if (!busy.current) startNew();
    }, [category]);

    const hasExercises = canFinishWorkout(exercises);
    const finished = useMemo(
        () => (attemptId.current ? sessions.find((s) => s.id === attemptId.current) ?? null : null),
        [sessions, status],
    );

    const run = async (fn: () => Promise<FinishResult>) => {
        if (busy.current) return; // double tap while saving
        busy.current = true;
        setStatus('saving');
        try {
            setStatus(await fn());
        } catch {
            setStatus('local');
        } finally {
            busy.current = false;
        }
    };

    const finish = () => {
        if (status === 'saved' || status === 'local') return; // already recorded
        attemptId.current ??= newSessionId();
        const id = attemptId.current;
        return run(() => onFinish(category, id));
    };

    if (!canFinish) {
        return <p className="text-xs text-slate-500">Antrenmanı tamamlanmış olarak kaydetmek için giriş yapın.</p>;
    }

    const saving = status === 'saving';
    const recorded = status === 'saved' || status === 'local';
    const disabled = saving || recorded || !hasExercises;
    const label = saving ? 'Kaydediliyor…' : recorded ? 'Antrenman kaydedildi ✓' : 'Antrenmanı Bitir';

    return (
        <div className="space-y-2" data-testid="finish-workout">
            <button
                type="button"
                onClick={finish}
                disabled={disabled}
                aria-busy={saving}
                className={`w-full min-h-[44px] rounded-lg px-4 text-sm font-bold transition-colors disabled:cursor-not-allowed ${
                    recorded ? 'bg-emerald-700/40 text-emerald-200' : 'bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50'
                }`}
            >
                {label}
            </button>
            {!hasExercises && !recorded && <p className="text-xs text-slate-500">Bitirmek için önce en az bir egzersiz ekleyin.</p>}
            {status === 'saved' && (
                <p className="text-xs text-emerald-300" role="status">
                    Antrenman kaydedildi{finished ? ` (${timeFmt(finished.completedAt)})` : ''}. Not defterindeki kayıtlar korunuyor.
                </p>
            )}
            {status === 'local' && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5" role="status">
                    <p className="min-w-0 text-xs text-amber-200">Cihaza kaydedildi, buluta yüklenemedi. Bağlantı gelince otomatik yüklenecek.</p>
                    <button
                        type="button"
                        onClick={() => run(onRetrySync)}
                        className="shrink-0 min-h-[36px] rounded-lg bg-slate-800 px-3 text-xs font-semibold text-amber-100"
                    >
                        Tekrar dene
                    </button>
                </div>
            )}
            {recorded && (
                <button type="button" onClick={startNew} className="min-h-[40px] text-xs font-semibold text-blue-300 underline underline-offset-2">
                    Yeni antrenmana başla
                </button>
            )}
        </div>
    );
};

const dateFmt = (iso: string) =>
    parseCompletedAt(iso)?.toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) ?? '';

const setText = (s: { weight: string; reps: string }) => {
    const w = s.weight?.trim();
    const r = s.reps?.trim();
    if (w && r) return `${w} kg × ${r}`;
    if (r) return `${r} tekrar`;
    return w ? `${w} kg` : '—';
};

/** "Son antrenmanlar": finished sessions, newest first. Read-only. */
export const RecentSessions: React.FC<{ sessions: WorkoutSession[]; limit?: number }> = ({ sessions, limit = 10 }) => {
    const list = useMemo(() => recentSessions(sessions, limit), [sessions, limit]);
    return (
        <section aria-labelledby="recent-sessions-title" data-testid="recent-sessions">
            <h3 id="recent-sessions-title" className="text-lg font-bold text-white">
                Son antrenmanlar
            </h3>
            <p className="mt-1 text-[11px] text-slate-500">
                Eski uygulama sürümleri (beta.1–beta.3) bu listeyi buluttan silebilir. Bu hesabı kullandığınız tüm cihazları güncelleyin.
            </p>
            {list.length === 0 ? (
                <p className="mt-2 text-sm text-slate-400">Henüz tamamlanmış antrenman yok. Bir kas grubunda "Antrenmanı Bitir"e dokunduğunuzda burada görünür.</p>
            ) : (
                <ul className="mt-3 space-y-2">
                    {list.map((s) => {
                        const setCount = s.exercises.reduce((n, ex) => n + (ex.sets?.length ?? 0), 0);
                        return (
                            <li key={s.id} className="rounded-lg bg-slate-800/60">
                                <details>
                                    <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3 py-2">
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm font-semibold text-white">{s.category || 'Antrenman'}</span>
                                            <span className="block text-xs text-slate-400">{dateFmt(s.completedAt)}</span>
                                        </span>
                                        <span className="shrink-0 text-xs text-slate-400 tabular-nums">
                                            {s.exercises.length} egzersiz · {setCount} set
                                        </span>
                                    </summary>
                                    <ul className="space-y-1 px-3 pb-3 text-xs text-slate-300">
                                        {s.exercises.map((ex) => (
                                            <li key={ex.id} className="break-words">
                                                <span className="font-medium text-slate-200">{ex.name}</span>
                                                {ex.sets?.length ? `: ${ex.sets.map(setText).join(', ')}` : ''}
                                            </li>
                                        ))}
                                    </ul>
                                </details>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
};
