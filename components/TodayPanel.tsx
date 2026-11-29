import React, { useMemo } from 'react';
import type { LoggedExercise, WaterData, WorkoutSession } from '../types';
import { waterProgress, workoutDays, workoutStreak } from '../lib/today';
import { sessionDays } from '../lib/sessions';
import { ChatIcon, DumbbellIcon, NotebookIcon, WaterDropIcon } from '../constants';

export type TodayShortcut = 'water' | 'logWorkout' | 'notebook' | 'chat';
export type TodayDataStatus = 'ok' | 'offline' | 'retrying';

interface Props {
    isLoggedIn: boolean;
    waterData: WaterData;
    logs: Record<string, LoggedExercise[]>;
    /** Finished workouts ("Antrenmanı Bitir"); their completion day feeds the streak. */
    sessions?: WorkoutSession[];
    /** Local YYYY-MM-DD, kept current by App (midnight / resume). */
    todayKey: string;
    /** 'offline': the cloud row could not be read; the device copy is shown. */
    dataStatus: TodayDataStatus;
    onRetry: () => void;
    onShortcut: (target: TodayShortcut) => void;
    onLogin: () => void;
}

const nf = new Intl.NumberFormat('tr-TR');

function formatDay(key: string, opts: Intl.DateTimeFormatOptions): string {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('tr-TR', opts);
}

const SHORTCUTS: { id: TodayShortcut; label: string; icon: React.ReactNode }[] = [
    { id: 'water', label: 'Su ekle', icon: <WaterDropIcon /> },
    { id: 'logWorkout', label: 'Antrenman kaydet', icon: <DumbbellIcon /> },
    { id: 'notebook', label: 'Not defteri', icon: <NotebookIcon /> },
    { id: 'chat', label: 'AI sohbet', icon: <ChatIcon /> },
];

/**
 * "Bugün" summary at the top of the home screen. Read-only: it derives
 * everything from data already loaded by App and never writes records.
 */
const TodayPanel: React.FC<Props> = ({ isLoggedIn, waterData, logs, sessions, todayKey, dataStatus, onRetry, onShortcut, onLogin }) => {
    const water = useMemo(() => waterProgress(waterData, todayKey), [waterData, todayKey]);
    const streak = useMemo(() => {
        const [y, m, d] = todayKey.split('-').map(Number);
        return workoutStreak([...workoutDays(logs), ...sessionDays(sessions)], new Date(y, m - 1, d));
    }, [logs, sessions, todayKey]);

    return (
        <section aria-labelledby="today-title" className="max-w-3xl mx-auto mb-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-3">
                <h2 id="today-title" className="text-lg font-bold text-white">
                    Bugün
                </h2>
                <span className="text-xs text-slate-400 truncate">{formatDay(todayKey, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            </div>

            {!isLoggedIn ? (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-800/60 p-3">
                    <p className="text-sm text-slate-300 min-w-0">Su ve antrenman özetini görmek için giriş yapın.</p>
                    <button
                        type="button"
                        onClick={onLogin}
                        className="shrink-0 min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-sm font-semibold active:bg-blue-500"
                    >
                        Giriş Yap
                    </button>
                </div>
            ) : (
                <>
                    {dataStatus !== 'ok' && (
                        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3" role="status">
                            <p className="text-xs text-amber-200 min-w-0">Buluttaki veriler alınamadı; cihazdaki son kayıtlar gösteriliyor.</p>
                            <button
                                type="button"
                                onClick={onRetry}
                                disabled={dataStatus === 'retrying'}
                                className="shrink-0 min-h-[36px] px-3 rounded-lg bg-slate-800 text-amber-100 text-xs font-semibold disabled:opacity-60"
                            >
                                {dataStatus === 'retrying' ? 'Deneniyor…' : 'Tekrar dene'}
                            </button>
                        </div>
                    )}

                    <div className="mt-3 grid grid-cols-2 gap-3">
                        {/* A. Water */}
                        <div className="min-w-0 rounded-xl bg-slate-800/60 p-3" data-testid="today-water">
                            <p className="text-xs font-medium text-slate-400">Su</p>
                            {water.percent === null ? (
                                <>
                                    <p className="mt-1 text-2xl font-bold text-white tabular-nums truncate">{nf.format(water.intake)} ml</p>
                                    <p className="mt-1 text-xs text-slate-400">Günlük hedef belirlenmemiş.</p>
                                </>
                            ) : (
                                <>
                                    <p className="mt-1 text-2xl font-bold text-white tabular-nums truncate">%{nf.format(water.percent)}</p>
                                    <p className="mt-0.5 text-xs text-slate-300 tabular-nums truncate">
                                        {nf.format(water.intake)} / {nf.format(water.goal)} ml
                                    </p>
                                    <div
                                        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-700"
                                        role="progressbar"
                                        aria-label="Günlük su hedefi"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={Math.round(water.barPercent)}
                                    >
                                        <div
                                            className={`h-full rounded-full ${water.reached ? 'bg-emerald-400' : 'bg-blue-500'}`}
                                            style={{ width: `${water.barPercent}%` }}
                                        />
                                    </div>
                                    <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                                        {water.intake === 0
                                            ? 'Bugün henüz su kaydı yok.'
                                            : water.reached
                                              ? 'Hedefe ulaşıldı.'
                                              : `${nf.format(water.remaining)} ml kaldı`}
                                    </p>
                                </>
                            )}
                        </div>

                        {/* B. Workout streak */}
                        <div className="min-w-0 rounded-xl bg-slate-800/60 p-3" data-testid="today-streak">
                            <p className="text-xs font-medium text-slate-400 truncate">Antrenman serisi</p>
                            <p className="mt-1 text-2xl font-bold text-white tabular-nums truncate">
                                {nf.format(streak.days)} <span className="text-base font-semibold text-slate-300">gün</span>
                            </p>
                            <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                                {streak.lastDay === null
                                    ? 'Henüz tarihli antrenman kaydı yok.'
                                    : streak.trainedToday
                                      ? 'Bugün antrenman yapıldı.'
                                      : `Son antrenman: ${formatDay(streak.lastDay, { day: 'numeric', month: 'short' })}`}
                            </p>
                        </div>
                    </div>
                </>
            )}

            {/* C. Shortcuts: open the existing screens, no duplicate logic */}
            <div className="mt-3 grid grid-cols-4 gap-2">
                {SHORTCUTS.map((s) => (
                    <button
                        key={s.id}
                        type="button"
                        onClick={() => onShortcut(s.id)}
                        className="flex min-w-0 flex-col items-center justify-start gap-1 rounded-xl bg-slate-800/60 px-1 py-2.5 min-h-[64px] text-slate-200 active:bg-slate-700"
                    >
                        <span className="text-blue-400">{s.icon}</span>
                        <span className="text-[11px] leading-tight text-center break-words">{s.label}</span>
                    </button>
                ))}
            </div>
        </section>
    );
};

export default TodayPanel;
