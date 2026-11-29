// Supabase I/O for the user's row in public.user_data. Kept separate from
// userData.ts so the decision logic can be unit-tested without a network.

import { supabase } from './supabase';
import { mergeSessions, normalizeDeletedIds, normalizeSessions, serializeLogs, withoutDeleted } from '../lib/sessions';
import {
    decideInitialData,
    isLocalDirty,
    readLocalBackup,
    setLocalDirty,
    writeLocalBackup,
    type LoadDecision,
    type UserData,
} from './userData';

const TABLE = 'user_data';
const TIMEOUT_MS = 10_000;

function withTimeout<T>(p: PromiseLike<T>): Promise<T> {
    return Promise.race([
        Promise.resolve(p),
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)),
    ]);
}

export async function loadUserData(uid: string): Promise<LoadDecision> {
    const backup = readLocalBackup(uid);
    let decision: LoadDecision;
    try {
        const { data, error } = await withTimeout(
            supabase.from(TABLE).select('profile, logs, water_data').eq('id', uid).maybeSingle(),
        );
        if (error) throw error;
        decision = decideInitialData(
            { reachable: true, exists: !!data, data: data ? { profile: data.profile, logs: data.logs, waterData: data.water_data } : undefined },
            backup,
            isLocalDirty(uid),
        );
    } catch (error) {
        console.warn('Cloud load failed, using local backup:', (error as { code?: string; message?: string })?.code ?? (error as Error)?.message);
        decision = decideInitialData({ reachable: false }, backup);
    }
    writeLocalBackup(uid, decision.data);
    if (decision.writeToCloud) saveUserData(uid, decision.writeToCloud).catch(() => undefined);
    return decision;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Upserts the whole row. `logs` is written as { v1: notebook, v2: sessions }.
 * The local mirror is written first and marked "unsynced" until the server
 * confirms, so edits made offline survive app restarts and are uploaded on
 * the next successful save/load.
 *
 * Finished workouts are append-only, so before writing, the sessions already
 * in the cloud row are read and merged in (union by id). A whole-row write
 * from this device therefore never drops a workout another device saved, and
 * re-uploads any workout an older app version (beta.1–beta.3) dropped. The
 * read and the write are two requests, not a transaction: see
 * docs/DATED_WORKOUTS.md for the remaining race and the server-side fix.
 *
 * Resolves with what was written (sessions possibly extended).
 */
// Saves can overlap (debounced autosave, "Antrenmanı Bitir", retry). Only the
// newest save per user may update the mirror / clear the unsynced flag after
// the network round trip, otherwise an older save could hide newer edits.
const saveSeq = new Map<string, number>();

export async function saveUserData(uid: string, data: UserData): Promise<UserData> {
    const seq = (saveSeq.get(uid) ?? 0) + 1;
    saveSeq.set(uid, seq);
    writeLocalBackup(uid, data);
    setLocalDirty(uid, true);
    const current = await withTimeout(supabase.from(TABLE).select('logs').eq('id', uid).maybeSingle());
    if (current.error) throw current.error;
    const cloudLogs = (current.data as { logs?: unknown } | null)?.logs;
    const cloudSessions = normalizeSessions(isObj(cloudLogs) ? cloudLogs.v2 : undefined);
    const deleted = [...new Set([...(data.deletedSessionIds ?? []), ...normalizeDeletedIds(isObj(cloudLogs) ? cloudLogs.v2_deleted : undefined)])];
    const merged: UserData = {
        ...data,
        sessions: withoutDeleted(mergeSessions(data.sessions ?? [], cloudSessions), deleted),
        ...(deleted.length ? { deletedSessionIds: deleted } : {}),
    };
    const { error } = await withTimeout(
        supabase.from(TABLE).upsert(
            { id: uid, profile: merged.profile, logs: serializeLogs(merged.logs, merged.sessions, merged.deletedSessionIds), water_data: merged.waterData, updated_at: new Date().toISOString() },
            { onConflict: 'id' },
        ),
    );
    if (error) throw error;
    if (saveSeq.get(uid) === seq) {
        writeLocalBackup(uid, merged);
        setLocalDirty(uid, false);
    }
    return merged;
}

/** Uploads pending offline changes, if any. */
export async function flushPending(uid: string): Promise<void> {
    if (!isLocalDirty(uid)) return;
    const backup = readLocalBackup(uid);
    if (backup) await saveUserData(uid, decideInitialData({ reachable: false }, backup).data);
}
