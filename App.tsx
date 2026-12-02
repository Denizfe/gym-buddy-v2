import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { NavigationTab, LoggedExercise, UserProfile, Exercise, WaterData, WorkoutSession } from './types';
import { WorkoutPlanner } from './components/WorkoutPlanner';
import WorkoutLog from './components/WorkoutLog';
import CalorieCalculator from './components/CalorieCalculator';
import AiBuddyChat from './components/NutritionTips';
import MealAnalyzer from './components/MealAnalyzer';
import Profile from './components/Profile';
import Login from './components/Login';
import BodyFatCalculator from './components/BodyFatCalculator';
import WaterTracker from './components/WaterTracker';
import Spinner from './components/shared/Spinner';
import PasswordRecovery from './components/PasswordRecovery';
import TodayPanel, { type TodayDataStatus, type TodayShortcut } from './components/TodayPanel';
import Recipes from './components/Recipes';
import RecipeDiscovery from './components/RecipeDiscovery';
import {
    DumbbellIcon,
    CalculatorIcon,
    ChatIcon,
    CameraIcon,
    NotebookIcon,
    UserIcon,
    LoginIcon,
    BodyFatIcon,
    WaterDropIcon,
    RecipeIcon,
    MoreIcon,
    OfflineIcon,
} from './constants';
import { parseWorkoutFromText } from './services/geminiService';
import { addPlanToNotebook } from './lib/planNotebook';
import { auth } from './services/supabase';
import { emptyUserData, type LoadSource, type UserData } from './services/userData';
import { loadUserData, saveUserData, flushPending } from './services/userSync';
import { isNative, scheduleWaterReminders, cancelWaterReminders, hapticTap, askNotificationPermissionOnce } from './services/native';
import { localDateKey } from './lib/date';
import { finishSession, mergeSessions, missingSessions, withoutDeleted } from './lib/sessions';
import type { FinishResult } from './components/WorkoutSessions';
import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { Keyboard } from '@capacitor/keyboard';

const SAVE_DEBOUNCE_MS = 800;

const restoredNotice = (n: number) =>
    `${n} tamamlanmış antrenman buluttan silinmişti (muhtemelen eski bir uygulama sürümü). Bu cihazdaki kopyadan geri yüklendi. Lütfen tüm cihazlarınızda uygulamayı güncelleyin.`;

const statusFromSource = (source: LoadSource): TodayDataStatus =>
    source === 'offline-local' || source === 'offline-empty' ? 'offline' : 'ok';

interface NavItem {
    id: NavigationTab;
    label: string;
    /** Shorter label for the phone bottom bar (360 dp). */
    shortLabel?: string;
    icon: React.ReactNode;
}

const App: React.FC = () => {
    const [currentUser, setCurrentUser] = useState<string | null>(null);
    const [userEmail, setUserEmail] = useState<string | null>(null);
    const [activeTab, setActiveTabState] = useState<NavigationTab>(NavigationTab.WORKOUTS);
    const [authLoading, setAuthLoading] = useState(true);
    const [hasLoadedFromDb, setHasLoadedFromDb] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const [online, setOnline] = useState(true);
    const [todayKey, setTodayKey] = useState(() => localDateKey());
    const [recoveryMode, setRecoveryMode] = useState(false);
    const [authNotice, setAuthNotice] = useState<string | null>(null);
    const [dataStatus, setDataStatus] = useState<TodayDataStatus>('ok');
    const [focusAddExercise, setFocusAddExercise] = useState(false);
    /** Notebook tab to open after saving a plan (e.g. "Göğüs + Omuz + Triceps"). */
    const [notebookCategory, setNotebookCategory] = useState<string | null>(null);
    const [recipeId, setRecipeId] = useState<string | null>(null);

    const [userProfile, setUserProfile] = useState<UserProfile>(() => emptyUserData().profile);
    const [logs, setLogs] = useState<Record<string, LoggedExercise[]>>({});
    const [sessions, setSessions] = useState<WorkoutSession[]>([]);
    const [waterData, setWaterData] = useState<WaterData>(() => emptyUserData().waterData);

    // Tab history for the Android back button.
    const tabHistory = useRef<NavigationTab[]>([]);
    const setActiveTab = useCallback((tab: NavigationTab) => {
        setActiveTabState((prev) => {
            if (prev !== tab) tabHistory.current = [...tabHistory.current.slice(-19), prev];
            return tab;
        });
        setMoreOpen(false);
        setFocusAddExercise(false);
        setNotebookCategory(null);
        setRecipeId(null);
        window.scrollTo({ top: 0 });
    }, []);

    const openRecipe = useCallback(
        (id: string | null) => {
            setActiveTab(NavigationTab.RECIPES);
            setRecipeId(id);
            window.scrollTo({ top: 0 });
        },
        [setActiveTab],
    );

    // ---------- auth + initial data ----------
    useEffect(() => {
        let loadedFor: string | null = null;
        const applyUser = async (user: { id: string; email?: string | null } | null) => {
            if (user) {
                setCurrentUser(user.id);
                setUserEmail(user.email ?? null);
                if (loadedFor !== user.id) {
                    loadedFor = user.id;
                    const { data, source, restoredSessions } = await loadUserData(user.id);
                    // Logged out or switched account while loading: drop the result.
                    if (loadedFor !== user.id) return;
                    if (restoredSessions > 0) setAuthNotice(restoredNotice(restoredSessions));
                    setDataStatus(statusFromSource(source));
                    setUserProfile(data.profile);
                    setLogs(data.logs);
                    setSessions(data.sessions);
                    setWaterData(data.waterData);
                    setHasLoadedFromDb(true);
                    setActiveTabState((prev) => (prev === NavigationTab.LOGIN ? NavigationTab.PROFILE : prev));
                }
            } else {
                loadedFor = null;
                const empty = emptyUserData();
                setCurrentUser(null);
                setUserEmail(null);
                setUserProfile(empty.profile);
                setLogs(empty.logs);
                setSessions(empty.sessions);
                setWaterData(empty.waterData);
                setHasLoadedFromDb(false);
                setDataStatus('ok');
            }
            setAuthLoading(false);
        };
        // The callback must not await Supabase calls directly (it runs inside the
        // auth lock), so the data load is deferred.
        const { data: sub } = auth.onAuthStateChange((event, session) => {
            if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
            setTimeout(() => applyUser(session?.user ?? null), 0);
        });
        return () => sub.subscription.unsubscribe();
    }, []);

    // E-mail links (sign-up confirmation, password reset) open the app through
    // io.github.denizefekaracakaya.gymbuddy://auth-callback?code=… (PKCE).
    useEffect(() => {
        if (!isNative) return;
        let remove: (() => void) | undefined;
        CapApp.addListener('appUrlOpen', async ({ url }) => {
            if (!url.startsWith('io.github.denizefekaracakaya.gymbuddy://auth-callback')) return;
            const params = new URL(url.replace('#', '?')).searchParams;
            const code = params.get('code');
            const errorDescription = params.get('error_description');
            if (errorDescription) {
                setAuthNotice('Bağlantı geçersiz veya süresi dolmuş. Lütfen tekrar deneyin.');
                return;
            }
            if (code) {
                const { error } = await auth.exchangeCodeForSession(code);
                setAuthNotice(error ? 'Bağlantı geçersiz veya süresi dolmuş. Lütfen tekrar deneyin.' : 'E-posta adresiniz doğrulandı.');
            }
        }).then((h) => (remove = () => h.remove()));
        return () => remove?.();
    }, []);

    // ---------- persistence ----------
    const latest = useRef({ userProfile, logs, sessions, waterData });
    latest.current = { userProfile, logs, sessions, waterData };

    // Saving merges in sessions finished on another device; show them too.
    const userRef = useRef(currentUser);
    userRef.current = currentUser;
    const mergeIntoState = useCallback((uid: string, written: Pick<UserData, 'sessions' | 'deletedSessionIds'>) => {
        if (userRef.current !== uid) return;
        const extra = missingSessions(written.sessions, latest.current.sessions);
        const deleted = written.deletedSessionIds ?? [];
        const hasDeleted = deleted.length > 0 && latest.current.sessions.some((s) => deleted.includes(s.id));
        if (extra.length === 0 && !hasDeleted) return;
        const next = withoutDeleted(mergeSessions(latest.current.sessions, extra), deleted);
        latest.current = { ...latest.current, sessions: next };
        setSessions(next);
    }, []);

    const flushSave = useCallback(() => {
        if (!currentUser || !hasLoadedFromDb) return;
        const { userProfile: profile, logs: l, sessions: s, waterData: w } = latest.current;
        const uid = currentUser;
        saveUserData(uid, { profile, logs: l, sessions: s, waterData: w })
            .then((written) => mergeIntoState(uid, written))
            .catch((error) => {
            console.warn('Cloud save failed; data kept locally:', (error as { code?: string })?.code ?? 'unknown');
        });
    }, [currentUser, hasLoadedFromDb, mergeIntoState]);

    useEffect(() => {
        if (!currentUser || !hasLoadedFromDb) return;
        const id = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
        return () => clearTimeout(id);
    }, [userProfile, logs, sessions, waterData, currentUser, hasLoadedFromDb, flushSave]);

    // Today panel "Tekrar dene": the cloud row could not be read at login.
    // Current edits go to the local mirror (marked unsynced) first, so the
    // reload keeps them and uploads them instead of overwriting them.
    const retryCloudLoad = useCallback(async () => {
        if (!currentUser || !hasLoadedFromDb) return;
        const uid = currentUser;
        setDataStatus('retrying');
        const { userProfile: profile, logs: l, sessions: s, waterData: w } = latest.current;
        await saveUserData(uid, { profile, logs: l, sessions: s, waterData: w }).catch(() => undefined);
        const { data, source } = await loadUserData(uid);
        if (userRef.current !== uid) return; // logged out / switched account meanwhile
        setUserProfile(data.profile);
        setLogs(data.logs);
        setSessions(data.sessions);
        setWaterData(data.waterData);
        setDataStatus(statusFromSource(source));
    }, [currentUser, hasLoadedFromDb]);

    // "Antrenmanı Bitir": an explicit, separate event. It snapshots the
    // category's exercises with the real completion time and saves at once
    // (not debounced). The notebook itself is left unchanged.
    // `sessionId` is created once per finish attempt by the button: a double
    // tap or a retry of the same attempt reuses it and never adds a second
    // session; a new workout (even identical) gets a new id and is kept.
    const finishWorkout = useCallback(
        async (category: string, sessionId: string): Promise<FinishResult> => {
            if (!currentUser || !hasLoadedFromDb) return 'unavailable';
            const uid = currentUser;
            const current = latest.current;
            const result = finishSession(current.sessions, current.logs, category, sessionId, new Date());
            if (result === 'empty') return 'empty';
            const next = result.sessions;
            if (result.created) {
                // Updated synchronously so a second call before the re-render sees it.
                latest.current = { ...current, sessions: next };
                setSessions(next);
            }
            try {
                // Writes the device copy first (marked unsynced), then the cloud row.
                const written = await saveUserData(uid, { profile: current.userProfile, logs: current.logs, sessions: next, waterData: current.waterData });
                mergeIntoState(uid, written);
                return 'saved';
            } catch {
                return 'local';
            }
        },
        [currentUser, hasLoadedFromDb, mergeIntoState],
    );

    /** Retry after 'local': uploads the device copy (which already holds the session). */
    const retryWorkoutSync = useCallback(async (): Promise<FinishResult> => {
        if (!currentUser || !hasLoadedFromDb) return 'unavailable';
        const uid = currentUser;
        const { userProfile: profile, logs: l, sessions: s, waterData: w } = latest.current;
        try {
            const written = await saveUserData(uid, { profile, logs: l, sessions: s, waterData: w });
            mergeIntoState(uid, written);
            return 'saved';
        } catch {
            return 'local';
        }
    }, [currentUser, hasLoadedFromDb, mergeIntoState]);

    // ---------- app lifecycle, back button, network ----------
    // Upload changes made while offline as soon as the connection is back. If the
    // cloud row could not be read at login (Today panel shows the offline notice),
    // run the same reload as "Tekrar dene", so the notice clears by itself.
    const dataStatusRef = useRef(dataStatus);
    dataStatusRef.current = dataStatus;
    useEffect(() => {
        if (!online || !currentUser || !hasLoadedFromDb) return;
        if (dataStatusRef.current === 'offline') retryCloudLoad().catch(() => undefined);
        else flushPending(currentUser).catch(() => undefined);
    }, [online, currentUser, hasLoadedFromDb, retryCloudLoad]);

    const flushRef = useRef(flushSave);
    flushRef.current = flushSave;
    const backRef = useRef<() => void>(() => undefined);
    backRef.current = () => {
        if (moreOpen) {
            setMoreOpen(false);
            return;
        }
        if (activeTab === NavigationTab.RECIPES && recipeId) {
            setRecipeId(null);
            return;
        }
        const prev = tabHistory.current.pop();
        if (prev !== undefined) setActiveTabState(prev);
        else CapApp.minimizeApp().catch(() => undefined);
    };

    useEffect(() => {
        const refreshDay = () => setTodayKey(localDateKey());
        const timer = window.setInterval(refreshDay, 60_000);
        const onVisibility = () => document.visibilityState === 'visible' && refreshDay();
        document.addEventListener('visibilitychange', onVisibility);

        const removers: Array<() => void> = [];
        if (isNative) {
            CapApp.addListener('appStateChange', ({ isActive }) => {
                if (isActive) refreshDay();
                else flushRef.current();
            }).then((h) => removers.push(() => h.remove()));
            CapApp.addListener('backButton', () => backRef.current()).then((h) => removers.push(() => h.remove()));
            // Hide the bottom navigation while the on-screen keyboard is open.
            Keyboard.addListener('keyboardWillShow', () => document.body.classList.add('keyboard-open')).then((h) =>
                removers.push(() => h.remove()),
            );
            Keyboard.addListener('keyboardWillHide', () => document.body.classList.remove('keyboard-open')).then((h) =>
                removers.push(() => h.remove()),
            );
            Network.getStatus().then((s) => setOnline(s.connected));
            Network.addListener('networkStatusChange', (s) => setOnline(s.connected)).then((h) =>
                removers.push(() => h.remove()),
            );
        } else {
            const on = () => setOnline(true);
            const off = () => setOnline(false);
            setOnline(navigator.onLine);
            window.addEventListener('online', on);
            window.addEventListener('offline', off);
            removers.push(() => {
                window.removeEventListener('online', on);
                window.removeEventListener('offline', off);
            });
        }
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
            removers.forEach((r) => r());
        };
    }, []);

    // First launch on Android: ask for notification permission once, after the
    // app has finished loading (not on top of the splash screen).
    useEffect(() => {
        if (!authLoading) askNotificationPermissionOnce().catch(() => undefined);
    }, [authLoading]);

    // ---------- water reminders ----------
    useEffect(() => {
        if (isNative) {
            const run = waterData.reminderEnabled && currentUser
                ? scheduleWaterReminders(waterData.reminderInterval)
                : cancelWaterReminders();
            run.catch((e) => console.warn('Reminder scheduling failed:', e instanceof Error ? e.message : e));
            return;
        }
        // Web: notify while the page is open (original behaviour).
        if (!waterData.reminderEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
        const id = window.setInterval(() => {
            new Notification('Gym Buddy: Su İçme Zamanı! 💧', {
                body: 'Hedefine ulaşmak için bir bardak su içmeyi unutma.',
            });
        }, waterData.reminderInterval * 60_000);
        return () => window.clearInterval(id);
        // todayKey: reschedule the next 24 h when the day changes / app resumes.
    }, [waterData.reminderEnabled, waterData.reminderInterval, currentUser, todayKey]);

    // ---------- actions ----------
    const handleLoginSuccess = useCallback(() => setActiveTab(NavigationTab.PROFILE), [setActiveTab]);

    const handleLogout = useCallback(async () => {
        try {
            flushSave();
            await cancelWaterReminders().catch(() => undefined);
            await auth.signOut();
            tabHistory.current = [];
            setActiveTabState(NavigationTab.WORKOUTS);
        } catch (error) {
            console.error('Logout failed:', error instanceof Error ? error.message : error);
        }
    }, [flushSave]);

    const handleSaveWorkout = useCallback(
        async (text: string) => {
            const parsedData = await parseWorkoutFromText(text);
            if (!parsedData) throw new Error('Mesajda kaydedilebilir bir antrenman bulunamadı.');
            setLogs((prevLogs) => {
                const categoryLogs = prevLogs[parsedData.category] || [];
                const newExercises = parsedData.exercises.map((ex) => ({
                    ...ex,
                    sets: ex.sets.length ? ex.sets : [{ weight: '', reps: '' }],
                    id: Date.now().toString() + Math.random(),
                }));
                return { ...prevLogs, [parsedData.category]: [...categoryLogs, ...newExercises] };
            });
            setActiveTab(NavigationTab.WORKOUT_LOG);
        },
        [setActiveTab],
    );

    const handleSavePlanFromPlanner = useCallback(
        (exercisesToSave: Exercise[], category: string) => {
            setLogs((prevLogs) => addPlanToNotebook(prevLogs, exercisesToSave, category));
            setActiveTab(NavigationTab.WORKOUT_LOG);
            setNotebookCategory(category);
        },
        [setActiveTab],
    );

    const goLogin = useCallback(() => setActiveTab(NavigationTab.LOGIN), [setActiveTab]);

    // Today panel shortcuts open the existing screens (no second implementation).
    const handleTodayShortcut = useCallback(
        (target: TodayShortcut) => {
            hapticTap();
            switch (target) {
                case 'water':
                    setActiveTab(NavigationTab.WATER_TRACKER);
                    break;
                case 'logWorkout':
                    setActiveTab(NavigationTab.WORKOUT_LOG);
                    setFocusAddExercise(true);
                    break;
                case 'notebook':
                    setActiveTab(NavigationTab.WORKOUT_LOG);
                    break;
                case 'chat':
                    setActiveTab(NavigationTab.AI_COACH);
                    break;
            }
        },
        [setActiveTab],
    );
    const isLoggedIn = currentUser !== null;

    const renderContent = () => {
        if (authLoading) {
            return (
                <div className="flex flex-col justify-center items-center py-20">
                    <Spinner />
                    <p className="text-slate-400 mt-4 text-sm animate-pulse">Verileriniz yükleniyor...</p>
                </div>
            );
        }

        switch (activeTab) {
            case NavigationTab.WORKOUT_LOG:
                return (
                    <WorkoutLog
                        logs={logs}
                        setLogs={setLogs}
                        userProfile={userProfile}
                        setUserProfile={setUserProfile}
                        focusAddExercise={focusAddExercise}
                        initialCategory={notebookCategory ?? undefined}
                        sessions={sessions}
                        canFinish={isLoggedIn && hasLoadedFromDb}
                        onFinishWorkout={finishWorkout}
                        onRetrySync={retryWorkoutSync}
                    />
                );
            case NavigationTab.WATER_TRACKER:
                return (
                    <WaterTracker
                        waterData={waterData}
                        setWaterData={setWaterData}
                        todayKey={todayKey}
                        isLoggedIn={isLoggedIn}
                        onLoginRedirect={goLogin}
                    />
                );
            case NavigationTab.CALORIE_CALCULATOR:
                return <CalorieCalculator userProfile={userProfile} isLoggedIn={isLoggedIn} onLoginRedirect={goLogin} />;
            case NavigationTab.BODY_FAT_CALCULATOR:
                return (
                    <BodyFatCalculator
                        userProfile={userProfile}
                        isLoggedIn={isLoggedIn}
                        onLoginRedirect={goLogin}
                        onProfileRedirect={() => setActiveTab(isLoggedIn ? NavigationTab.PROFILE : NavigationTab.LOGIN)}
                    />
                );
            case NavigationTab.AI_COACH:
                return (
                    <AiBuddyChat
                        onSaveWorkout={handleSaveWorkout}
                        userProfile={userProfile}
                        isLoggedIn={isLoggedIn}
                        onLoginRedirect={goLogin}
                    />
                );
            case NavigationTab.RECIPES:
                return <Recipes selectedId={recipeId} onSelect={(id) => (id ? openRecipe(id) : setRecipeId(null))} />;
            case NavigationTab.MEAL_ANALYZER:
                return <MealAnalyzer isLoggedIn={isLoggedIn} onLoginRedirect={goLogin} />;
            case NavigationTab.PROFILE:
                if (!isLoggedIn) return <Login onLoginSuccess={handleLoginSuccess} />;
                return (
                    <Profile
                        userProfile={userProfile}
                        setUserProfile={setUserProfile}
                        savedWorkouts={logs}
                        setSavedWorkouts={setLogs}
                        onLogout={handleLogout}
                        currentUserEmail={userEmail || ''}
                    />
                );
            case NavigationTab.LOGIN:
                return isLoggedIn ? null : <Login onLoginSuccess={handleLoginSuccess} />;
            case NavigationTab.WORKOUTS:
            default:
                return (
                    <>
                        <TodayPanel
                            isLoggedIn={isLoggedIn}
                            waterData={waterData}
                            logs={logs}
                            sessions={sessions}
                            todayKey={todayKey}
                            dataStatus={dataStatus}
                            onRetry={retryCloudLoad}
                            onShortcut={handleTodayShortcut}
                            onLogin={goLogin}
                        />
                        <RecipeDiscovery onOpenRecipe={openRecipe} onOpenAll={() => openRecipe(null)} />
                        <WorkoutPlanner isLoggedIn={isLoggedIn} onSavePlan={handleSavePlanFromPlanner} onLoginRedirect={goLogin} />
                    </>
                );
        }
    };

    const accountItem: NavItem = isLoggedIn
        ? { id: NavigationTab.PROFILE, label: 'Profil', icon: <UserIcon /> }
        : { id: NavigationTab.LOGIN, label: 'Giriş Yap', icon: <LoginIcon /> };

    const navItems = useMemo<NavItem[]>(
        () => [
            { id: NavigationTab.WORKOUTS, label: 'Egzersizler', shortLabel: 'Egzersiz', icon: <DumbbellIcon /> },
            { id: NavigationTab.RECIPES, label: 'Tarifler', icon: <RecipeIcon /> },
            { id: NavigationTab.WORKOUT_LOG, label: 'Not Defteri', shortLabel: 'Notlar', icon: <NotebookIcon /> },
            { id: NavigationTab.WATER_TRACKER, label: 'Su Takibi', shortLabel: 'Su', icon: <WaterDropIcon /> },
            { id: NavigationTab.CALORIE_CALCULATOR, label: 'Kalori', icon: <CalculatorIcon /> },
            { id: NavigationTab.BODY_FAT_CALCULATOR, label: 'Vücut Yağı', icon: <BodyFatIcon /> },
            { id: NavigationTab.MEAL_ANALYZER, label: 'Yemek Analizi', icon: <CameraIcon /> },
            { id: NavigationTab.AI_COACH, label: 'AI Buddy', icon: <ChatIcon /> },
            accountItem,
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isLoggedIn],
    );

    // Phone layout: 5 primary tabs (Tarifler is one of them) + "Daha" sheet with the rest.
    const primaryIds = [NavigationTab.WORKOUTS, NavigationTab.RECIPES, NavigationTab.WORKOUT_LOG, NavigationTab.WATER_TRACKER, NavigationTab.AI_COACH];
    const primaryItems = navItems.filter((i) => primaryIds.includes(i.id));
    const moreItems = navItems.filter((i) => !primaryIds.includes(i.id));
    const moreActive = moreItems.some((i) => i.id === activeTab);

    return (
        <div className="min-h-screen bg-gray-950 flex flex-col items-center app-shell">
            <header className="app-header w-full sticky top-0 z-30 bg-gray-950/90 backdrop-blur border-b border-slate-900 sm:static sm:border-0 sm:bg-transparent">
                <div className="max-w-6xl mx-auto flex items-center justify-between px-4 py-3 sm:py-6 sm:justify-center">
                    <div className="sm:text-center">
                        <h1 className="text-xl sm:text-4xl font-bold text-white tracking-tight">Gym Buddy</h1>
                        <p className="hidden sm:block mt-1 text-lg text-blue-400">AI Fitness & Beslenme Asistanı</p>
                    </div>
                    <button
                        onClick={() => setActiveTab(accountItem.id)}
                        className="sm:hidden tap-target flex items-center justify-center rounded-full text-slate-300 active:bg-slate-800"
                        aria-label={accountItem.label}
                    >
                        {accountItem.icon}
                    </button>
                </div>
                {!online && (
                    <div className="flex items-center justify-center gap-2 bg-amber-500/15 text-amber-300 text-xs py-1.5" role="status">
                        <OfflineIcon /> Çevrimdışı — değişiklikler bağlantı gelince senkronize edilecek.
                    </div>
                )}
            </header>

            {/* Desktop / tablet navigation (original top bar) */}
            <nav className="hidden sm:flex w-full max-w-4xl bg-slate-900/60 backdrop-blur-sm p-2 rounded-xl mb-8 justify-center items-center gap-2 shadow-lg">
                {navItems.map((item) => (
                    <button
                        key={item.id}
                        onClick={() => setActiveTab(item.id)}
                        disabled={authLoading}
                        className={`flex-1 flex flex-col lg:flex-row justify-center items-center gap-2 px-2 py-2.5 text-xs font-medium rounded-lg transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${
                            activeTab === item.id ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                        }`}
                        title={item.label}
                    >
                        {item.icon}
                        <span>{item.label}</span>
                    </button>
                ))}
            </nav>

            <main className="w-full max-w-6xl flex-grow px-3 pt-4 sm:px-6 sm:pt-0 lg:px-8 app-main">
                {authNotice && (
                    <div className="max-w-md mx-auto mb-4 p-3 rounded-lg bg-blue-900/40 border border-blue-800 text-blue-100 text-sm flex justify-between gap-3" role="status">
                        <span>{authNotice}</span>
                        <button onClick={() => setAuthNotice(null)} aria-label="Kapat" className="min-w-[32px]">✕</button>
                    </div>
                )}
                {recoveryMode && isLoggedIn ? (
                    <PasswordRecovery
                        onDone={(msg) => {
                            setRecoveryMode(false);
                            setAuthNotice(msg);
                        }}
                    />
                ) : (
                    renderContent()
                )}
            </main>

            <footer className="hidden sm:block w-full max-w-6xl text-center mt-12 py-4 border-t border-slate-800">
                <p className="text-slate-500 text-sm">Gym Buddy © 2024 - Tüm Hakları Saklıdır.</p>
            </footer>

            {/* Phone bottom navigation */}
            <nav className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur border-t border-slate-800 bottom-nav">
                <div className="grid grid-cols-6">
                    {primaryItems.map((item) => (
                        <button
                            key={item.id}
                            onClick={() => {
                                hapticTap();
                                setActiveTab(item.id);
                            }}
                            disabled={authLoading}
                            className={`relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-[56px] min-w-0 text-[11px] leading-tight font-medium ${
                                activeTab === item.id ? 'text-blue-400' : 'text-slate-400'
                            }`}
                            aria-current={activeTab === item.id ? 'page' : undefined}
                            aria-label={item.label}
                        >
                            {activeTab === item.id && <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-blue-400" aria-hidden="true" />}
                            {item.icon}
                            <span className="whitespace-nowrap">{item.shortLabel ?? item.label}</span>
                        </button>
                    ))}
                    <button
                        onClick={() => {
                            hapticTap();
                            setMoreOpen((o) => !o);
                        }}
                        disabled={authLoading}
                        className={`flex flex-col items-center justify-center gap-0.5 py-2 min-h-[56px] text-[11px] font-medium ${
                            moreActive || moreOpen ? 'text-blue-400' : 'text-slate-400'
                        }`}
                        aria-expanded={moreOpen}
                    >
                        <MoreIcon />
                        <span>Daha</span>
                    </button>
                </div>
            </nav>

            {moreOpen && (
                <div className="sm:hidden fixed inset-0 z-30" onClick={() => setMoreOpen(false)}>
                    <div className="absolute inset-0 bg-black/50" />
                    <div
                        className="absolute inset-x-0 bottom-0 bg-slate-900 rounded-t-2xl border-t border-slate-700 p-4 more-sheet animate-fade-in-up"
                        onClick={(e) => e.stopPropagation()}
                        role="menu"
                    >
                        <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto mb-4" />
                        <div className="grid grid-cols-2 gap-3">
                            {moreItems.map((item) => (
                                <button
                                    key={item.id}
                                    role="menuitem"
                                    onClick={() => setActiveTab(item.id)}
                                    className={`flex items-center gap-3 p-4 rounded-xl text-sm font-semibold min-h-[56px] ${
                                        activeTab === item.id ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-200 active:bg-slate-700'
                                    }`}
                                >
                                    {item.icon}
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default App;
