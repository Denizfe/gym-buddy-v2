


import React, { useState, useCallback, useEffect, useRef } from 'react';
import { generateWorkoutPlan, generateExerciseImage, getErrorMessage } from '../services/geminiService';
import type { Exercise } from '../types';
import { MUSCLE_GROUPS, CheckCircleIcon, PlayIcon, DumbbellIcon } from '../constants';
import { ALL_BODY, GROUP_SEPARATOR, dropUnselectedGroups, planCategoryName, toggleMuscleGroup, uncoveredGroups, volumeWarning } from '../lib/muscleGroups';
import Spinner from './shared/Spinner';
import Card from './shared/Card';
import AiNotice, { aiAvailable } from './shared/AiNotice';
import { openExternal } from '../services/native';

/** Shown while an illustration loads or when image generation is unavailable. */
const ExerciseImagePlaceholder: React.FC<{ loading: boolean }> = ({ loading }) => (
    <div className="w-full h-48 rounded-lg mb-4 bg-gradient-to-br from-slate-800 to-blue-950 flex flex-col items-center justify-center text-blue-400/70">
        <div className={loading ? 'animate-pulse' : ''}>
            <DumbbellIcon />
        </div>
        {loading && <span className="text-xs text-slate-400 mt-2">Görsel hazırlanıyor…</span>}
    </div>
);

const EQUIPMENT_OPTIONS = ['Tümü', 'Makine', 'Serbest Ağırlık', 'Vücut Ağırlığı'];
const equipmentMapping: { [key: string]: string } = {
    'Tümü': 'any',
    'Makine': 'machine',
    'Serbest Ağırlık': 'free_weights',
    'Vücut Ağırlığı': 'bodyweight'
};

const FREQUENCY_OPTIONS = [
    { label: '1 Gün', value: '1 gün' },
    { label: '2 Gün', value: '2 gün' },
    { label: '3 Gün', value: '3 gün' },
    { label: '4 Gün', value: '4 gün' },
    { label: '5 Gün', value: '5 gün' },
    { label: '6 Gün', value: '6 gün' },
    { label: '7 Gün', value: '7 gün' },
];

const DURATION_OPTIONS = [
    { label: '15 Dakika (Hızlı)', value: '15 dakika' },
    { label: '30 Dakika', value: '30 dakika' },
    { label: '45 Dakika', value: '45 dakika' },
    { label: '1 Saat', value: '1 saat' },
    { label: '1.5 Saat', value: '1.5 saat' },
    { label: '2 Saat', value: '2 saat' },
];

interface WorkoutPlannerProps {
    isLoggedIn: boolean;
    onSavePlan: (exercises: Exercise[], muscleGroup: string) => void;
    onLoginRedirect: () => void;
}

export const WorkoutPlanner: React.FC<WorkoutPlannerProps> = ({ isLoggedIn, onSavePlan, onLoginRedirect }) => {
    // One workout day can target several muscle groups ("Göğüs + Omuz + Triceps").
    const [selectedMuscles, setSelectedMuscles] = useState<string[]>([MUSCLE_GROUPS[0]]);
    /** Groups the shown plan was generated for (the chips may change afterwards). */
    const [planGroups, setPlanGroups] = useState<string[]>([]);
    const [selectedEquipment, setSelectedEquipment] = useState<string>(EQUIPMENT_OPTIONS[0]);
    
    // New state for Step 3
    const [selectedFrequency, setSelectedFrequency] = useState<string>(FREQUENCY_OPTIONS[2].value); // Default 3 days
    const [selectedDuration, setSelectedDuration] = useState<string>(DURATION_OPTIONS[2].value); // Default 45 mins

    const [exercises, setExercises] = useState<Exercise[] | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [isSaved, setIsSaved] = useState<boolean>(false);
    const [droppedCount, setDroppedCount] = useState<number>(0);
    const [images, setImages] = useState<Record<number, string | 'loading' | 'failed'>>({});
    const planId = useRef(0);
    const canUseAi = aiAvailable(isLoggedIn);

    // Illustrations are generated one by one after the plan is shown (the
    // original fired one image request per exercise in parallel before showing
    // anything). If the image model is unavailable, we stop after the first failure.
    useEffect(() => {
        if (!exercises || exercises.length === 0) return;
        const id = ++planId.current;
        let cancelled = false;
        (async () => {
            for (let i = 0; i < exercises.length; i++) {
                const prompt = exercises[i].imagePromptEn || `A fit person performing ${exercises[i].name} in a gym, photo`;
                if (cancelled || planId.current !== id) return;
                setImages((prev) => ({ ...prev, [i]: 'loading' }));
                try {
                    const url = await generateExerciseImage(prompt);
                    if (cancelled || planId.current !== id) return;
                    setImages((prev) => ({ ...prev, [i]: url }));
                } catch {
                    if (cancelled || planId.current !== id) return;
                    setImages((prev) => {
                        const next = { ...prev };
                        for (let j = i; j < exercises.length; j++) next[j] = 'failed';
                        return next;
                    });
                    return;
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [exercises]);
    
    const handleGeneratePlan = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        setExercises(null);
        setImages({});
        setIsSaved(false); // Reset save state for new plan
        setDroppedCount(0);
        try {
            const equipmentKey = equipmentMapping[selectedEquipment];
            // Pass new parameters to the service
            const groups = [...selectedMuscles];
            const plan = await generateWorkoutPlan(groups, equipmentKey, selectedFrequency, selectedDuration);
            // An exercise tagged with a group the user did not pick is a model slip: leave it out.
            const { kept, dropped } = dropUnselectedGroups(groups, plan);
            if (kept.length === 0) throw new Error('Plan seçilen kas gruplarına uymadı. Lütfen tekrar deneyin.');
            setPlanGroups(groups);
            setDroppedCount(dropped.length);
            setExercises(kept);
        } catch (err: any) {
            setError(getErrorMessage(err));
        } finally {
            setIsLoading(false);
        }
    }, [selectedMuscles, selectedEquipment, selectedFrequency, selectedDuration]);

    const handleSaveClick = useCallback(() => {
        if (!exercises) return;

        if (isLoggedIn) {
            onSavePlan(exercises, planCategoryName(planGroups));
            setIsSaved(true);
        } else {
            onLoginRedirect();
        }
    }, [isLoggedIn, exercises, planGroups, onSavePlan, onLoginRedirect]);

    const warning = volumeWarning(selectedMuscles, selectedDuration);
    const missing = exercises ? uncoveredGroups(planGroups, exercises) : [];
    const multiPlan = planGroups.length > 1;
    
    return (
        <div className="animate-fade-in">
            <Card className="mb-8">
                <h2 className="text-2xl font-bold text-white mb-2">Antrenman Planlayıcı</h2>
                <p className="text-slate-400 mb-6">Hedeflerinizi seçin ve yapay zekanın sizin için bir antrenman oluşturmasını izleyin.</p>
                
                <h3 className="text-lg font-semibold text-slate-300 mb-1">1. Kas Gruplarını Seçin</h3>
                <p className="text-xs text-slate-400 mb-3">
                    Aynı gün çalıştırmak istediğiniz bölgelerin hepsini seçin. "{ALL_BODY}" tek başına seçilir.
                </p>
                <div className="grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label="Kas grupları">
                    {MUSCLE_GROUPS.map((muscle) => {
                        const selected = selectedMuscles.includes(muscle);
                        return (
                            <button
                                key={muscle}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setSelectedMuscles((prev) => toggleMuscleGroup(prev, muscle))}
                                className={`flex items-center justify-center gap-1 px-2 sm:px-4 py-2.5 min-h-[44px] text-sm font-semibold rounded-lg break-words transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-900 focus:ring-blue-500 ${
                                    selected
                                        ? 'bg-blue-600 text-white shadow ring-1 ring-blue-300/60'
                                        : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                                }`}
                            >
                                {selected && <span aria-hidden="true">✓</span>}
                                <span className="min-w-0">{muscle}</span>
                            </button>
                        );
                    })}
                </div>
                <div className="mt-3 mb-6 space-y-2" aria-live="polite">
                    {selectedMuscles.length === 0 ? (
                        <p className="text-sm text-amber-300">Plan oluşturmak için en az bir kas grubu seçin.</p>
                    ) : (
                        <p className="text-sm text-slate-300 break-words" data-testid="selected-groups">
                            Bu antrenman günü: <span className="font-semibold text-white">{selectedMuscles.join(GROUP_SEPARATOR)}</span>
                        </p>
                    )}
                    {selectedMuscles.length > 1 && (
                        <p className="text-xs text-slate-400">
                            Seçtiğiniz bölgeler tek bir antrenmanda birlikte çalışılır ve Not Defteri'nde tek sekme olarak kaydedilir. Farklı günler için ayrı planlar oluşturup kaydedin.
                        </p>
                    )}
                    {warning && (
                        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200" role="note">
                            {warning}
                        </p>
                    )}
                </div>

                <h3 className="text-lg font-semibold text-slate-300 mb-3 mt-6">2. Ekipman Türü Seçin</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                     {EQUIPMENT_OPTIONS.map((equip) => (
                        <button
                            key={equip}
                            onClick={() => setSelectedEquipment(equip)}
                            className={`px-2 sm:px-4 py-2.5 min-h-[44px] text-sm font-semibold rounded-lg transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-900 focus:ring-blue-500 ${
                                selectedEquipment === equip
                                    ? 'bg-indigo-600 text-white shadow'
                                    : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                            }`}
                        >
                            {equip}
                        </button>
                    ))}
                </div>

                <h3 className="text-lg font-semibold text-slate-300 mb-3 mt-6">3. Program Detayları</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
                    <div>
                        <label className="block text-sm font-medium text-slate-400 mb-2">Haftalık Antrenman Sıklığı</label>
                        <select
                            value={selectedFrequency}
                            onChange={(e) => setSelectedFrequency(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg p-3 text-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition cursor-pointer"
                        >
                            {FREQUENCY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                         <label className="block text-sm font-medium text-slate-400 mb-2">Günlük Ortalama Süre</label>
                         <select
                            value={selectedDuration}
                            onChange={(e) => setSelectedDuration(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg p-3 text-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition cursor-pointer"
                        >
                            {DURATION_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <AiNotice isLoggedIn={isLoggedIn} onLoginRedirect={onLoginRedirect} className="mt-6" />

                <button
                    onClick={handleGeneratePlan}
                    disabled={isLoading || !canUseAi || selectedMuscles.length === 0}
                    className="mt-6 w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg hover:bg-blue-500 disabled:bg-blue-400/50 disabled:cursor-not-allowed transition-colors duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20"
                >
                    {isLoading ? 'Plan Oluşturuluyor...' : 'Antrenman Planı Oluştur'}
                </button>
            </Card>

            {isLoading && <Spinner />}
            {error && <Card><p className="text-red-400 text-center">{error}</p></Card>}

            {exercises && (
                <div className="animate-fade-in-up mt-8">
                     <div className="flex justify-between items-center mb-6 px-2 flex-wrap gap-4">
                        <div>
                             <h2 className="text-2xl font-bold text-white">Sizin İçin Oluşturulan Plan</h2>
                             <p className="text-slate-300 text-sm mt-1 break-words">{planGroups.join(GROUP_SEPARATOR)}</p>
                             <p className="text-slate-400 text-sm mt-1">{selectedFrequency} / hafta • {selectedDuration} / antrenman</p>
                        </div>
                        <button
                            onClick={handleSaveClick}
                            disabled={isLoggedIn && isSaved}
                             className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-900 focus:ring-blue-500 disabled:cursor-not-allowed ${
                                isLoggedIn 
                                    ? (isSaved ? 'bg-green-600 text-white' : 'bg-blue-600 text-white hover:bg-blue-500')
                                    : 'bg-yellow-500 text-slate-900 hover:bg-yellow-400'
                            } ${isLoggedIn && isSaved ? 'opacity-70' : ''}`}
                        >
                            {isLoggedIn 
                                ? (isSaved ? 'Plana Eklendi ✔' : 'Bu Planı Kaydet') 
                                : 'Kaydetmek için Giriş Yap'}
                        </button>
                    </div>
                    {missing.length > 0 && (
                        <p className="mx-2 mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200" role="note">
                            Plan şu bölgeler için egzersiz içermiyor: {missing.join(', ')}. Planı yeniden oluşturabilir veya eksik hareketi Not Defteri'nde ekleyebilirsiniz.
                        </p>
                    )}
                    {droppedCount > 0 && (
                        <p className="mx-2 mb-4 rounded-lg border border-slate-600/40 bg-slate-800/60 p-3 text-sm text-slate-300" role="note" data-testid="dropped-note">
                            Seçmediğiniz bir kas grubuna ait {droppedCount} egzersiz plandan çıkarıldı.
                        </p>
                    )}
                    <p className="mx-2 mb-4 text-xs text-slate-500">Öneriler genel bilgilendirme amaçlıdır, tıbbi tavsiye değildir. Ağrı veya sağlık sorununuz varsa bir uzmana danışın.</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {exercises.map((exercise, index) => (
                            <Card key={index} className="flex flex-col">
                                {typeof images[index] === 'string' && images[index]!.startsWith('data:') ? (
                                    <img
                                        src={images[index]}
                                        alt={`${exercise.name} egzersizi`}
                                        className="w-full h-48 object-cover rounded-lg mb-4 bg-slate-700"
                                        loading="lazy"
                                    />
                                ) : (
                                    <ExerciseImagePlaceholder loading={images[index] === 'loading'} />
                                )}
                                {multiPlan && exercise.muscleGroup && planGroups.includes(exercise.muscleGroup) && (
                                    <span className="mb-2 w-fit rounded-full bg-blue-500/15 px-2.5 py-0.5 text-xs font-semibold text-blue-200">{exercise.muscleGroup}</span>
                                )}
                                <h3 className="text-xl font-bold text-blue-400 mb-2 break-words">{exercise.name}</h3>
                                
                                <button
                                    type="button"
                                    onClick={() => openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(exercise.name + ' nasıl yapılır')}`)}
                                    className="inline-flex items-center gap-2 text-white bg-red-600 hover:bg-red-500 active:bg-red-500 px-4 py-2 min-h-[44px] rounded-lg text-sm font-medium transition-colors mb-4 w-fit shadow-md shadow-red-900/20"
                                >
                                    <PlayIcon />
                                    Video Anlatımı İzle
                                </button>

                                <p className="text-slate-300 mb-4 flex-grow">{exercise.description}</p>
                                
                                <div className="border-t border-slate-700 pt-4 mt-auto">
                                    <h4 className="font-semibold text-white mb-3">Püf Noktaları</h4>
                                    <ul className="space-y-2">
                                        {exercise.keyPoints.map((point, i) => (
                                            <li key={i} className="flex items-start gap-2">
                                                <CheckCircleIcon />
                                                <span className="text-slate-400 text-sm">{point}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </Card>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};