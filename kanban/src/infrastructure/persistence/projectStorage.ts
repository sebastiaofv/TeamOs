// Deep project persistence module: owns handle I/O (folder projects and legacy
// *.board.json files), baseline tracking, conditional save/reconciliation,
// deferred history hydration, recovery drafts, and cross-tab watch notifications.

import { validateBoardData, nextPortfolioProjectId } from '@/domain/board';
import { cloneBoardForMutation } from '@/domain/boardMutation';
import { parseConversations } from '@/domain/comments';
import { BOARD_FILE_EXTENSION, PROJECT_FILE_EXTERNAL_BADGE_MS } from '@/domain/constants';
import { parseProjectText } from '@/domain/projectFormat';
import { mergeProject, type MergeDecisions } from '@/domain/projectMerge';
import { cloneSerializable } from '@/domain/serializable';
import { createBoardStateSnapshot, hashTextContent, serializeBoardDataFromObject } from '@/domain/serialize';
import { inheritLegacyTaskIdentities } from '@/domain/taskIdentity';
import { appendTimelineEvent } from '@/domain/timeline';
import type { BoardData, LooseBoardData } from '@/domain/types';
import { assertRequiredExtension, formatErrorMessage, nowIso } from '@/domain/util';
import type { BoardRecord } from '@/features/portfolio/types';
import { useAppStore, type AppStore } from '@/features/portfolio/state/store';
import { isProjectReaderBinding } from '@/features/portfolio/projects/projectIdentityModel';
import { validateConversationPixels } from '@/infrastructure/browser/commentImages';
import type { BoardFile, BoardFileHandle, ProjectDirectoryHandle } from '@/infrastructure/browser/types';
import { Logger } from '@/infrastructure/logging/logger';
import {
    activateDirectoryProject,
    attachDirectoryHistory,
    attachHistoryArchives,
    createProjectDirectory,
    findProjectDirectories,
    getDirectoryProject,
    isDirectoryHistoryLoaded,
    markDirectoryHistoryLoaded,
    mergeDirectoryTimeline,
    ProjectFolderExistsError,
    readDirectoryHistory,
    refreshDirectoryHistory,
    resolveAttachmentBlob,
    writeDirectoryProject
} from './projectDirectory';
import { tryWithTransferLock, withProjectIdentityLock } from './projectLock';
import {
    listProjectRecovery,
    recoveryId,
    removeProjectRecovery,
    saveProjectRecovery,
    type ProjectRecovery
} from './projectRecovery';
import {
    canRetrySave,
    createProjectSaveState,
    hasUnsavedChanges,
    isInConflict,
    transitionProjectSave,
    type ProjectSaveEvent,
    type ProjectSaveState
} from './projectSaveLifecycle';

export { createProjectSaveState, ProjectFolderExistsError, resolveAttachmentBlob, tryWithTransferLock };
export type { ProjectRecovery };

export type BoardFileMeta = { lastModified: number; size: number; textHash: string };
export type BoardSnapshot = { parsed: BoardData; fileMeta: BoardFileMeta };
export type ImportResult = { loaded: BoardRecord[]; errors: string[] };
export type ConflictCallbacks = { onReload: (boardId: string) => void };
export type SaveOptions = { checkOnly?: boolean; decisions?: MergeDecisions; onReload?: (id: string) => void };

export type ProjectFileState = {
    base: BoardData | null;
    external: BoardSnapshot | null;
    recovery: Promise<void>;
    inFlight: Promise<boolean> | null;
    historyInFlight?: Promise<void>;
    lastModified: number;
    size: number;
    lastTextHash: string;
};

export type ProjectRecoveryAdapter = {
    recoveryId: (projectId: string) => string;
    save: (draft: Omit<ProjectRecovery, 'id' | 'at'>) => Promise<void>;
    remove: (id: string) => Promise<void>;
    list: (projectId: string) => Promise<ProjectRecovery[]>;
};

export type ProjectStorageAdapters = {
    store?: AppStore;
    recovery?: ProjectRecoveryAdapter;
    withLock?: <T>(identity: string, operation: () => Promise<T>) => Promise<T>;
};

function getLooseFileSourceKey(file: BoardFile): string {
    return JSON.stringify([
        String(file?.name || ''),
        Number(file?.size) || 0,
        Number(file?.lastModified) || 0
    ]);
}

export function createPortfolioRecord({ handle = null, sourceKey = '', fileName = '', data }: {
    handle?: BoardFileHandle | null;
    sourceKey?: string;
    fileName?: string;
    data: unknown;
}): BoardRecord {
    const payload = serializeBoardDataFromObject(data);
    const importedAt = (data as LooseBoardData)?.meta?.updatedAt;
    if (typeof importedAt === 'string') payload.meta.updatedAt = importedAt;
    return {
        id: nextPortfolioProjectId(),
        // The store assigns the colour seed when the record is added.
        colorSeed: null,
        handle,
        ...(sourceKey ? { sourceKey } : {}),
        fileName,
        title: payload.board.settings.title,
        data: payload
    };
}

/** Normalize legacy input without making its import time a content change. */
export function normalizeProjectVersion(parsed: BoardData, current?: BoardData): BoardData {
    const data = serializeBoardDataFromObject(parsed, { reuseTimeline: true });
    data.meta.updatedAt = parsed.meta.updatedAt;
    if (!parsed.extensions.project && current?.extensions.project) data.extensions.project!.id = current.extensions.project.id;
    inheritLegacyTaskIdentities(data, parsed, current);
    return data;
}

const defaultRecoveryAdapter: ProjectRecoveryAdapter = {
    recoveryId,
    save: saveProjectRecovery,
    remove: removeProjectRecovery,
    list: listProjectRecovery
};

export function createProjectStorage({
    store = useAppStore,
    recovery = defaultRecoveryAdapter,
    withLock = withProjectIdentityLock
}: ProjectStorageAdapters = {}) {
    // All per-session persistence state stays encapsulated inside this instance.
    const fileStateById = new Map<string, ProjectFileState>();
    const importedSnapshots = new WeakMap<BoardFileHandle, BoardSnapshot>();
    let watchRunning = false;
    let notifications: BroadcastChannel | undefined;

    function getBoardRecord(boardId: string | null | undefined): BoardRecord | null {
        if (!boardId) return null;
        return store.getState().portfolioBoards.find((board) => board.id === boardId) || null;
    }

    function serialize(boardData: unknown): BoardData {
        return serializeBoardDataFromObject(boardData, { reuseTimeline: true });
    }

    async function readHandleFileMeta(handle: BoardFileHandle | null | undefined): Promise<{ file: BoardFile; lastModified: number; size: number }> {
        if (!handle || typeof handle.getFile !== 'function') {
            throw new Error('Project file handle is not readable.');
        }
        const file = await handle.getFile();
        return {
            file,
            lastModified: Number(file?.lastModified) || 0,
            size: Number(file?.size) || 0
        };
    }

    async function readFileSnapshot(file: BoardFile, textOverride?: string): Promise<BoardSnapshot> {
        const text = textOverride === undefined ? await file.text() : textOverride;
        const parsed = parseProjectText(text);
        validateBoardData(parsed);
        await validateConversationPixels(parsed as BoardData);
        return {
            parsed: parsed as BoardData,
            fileMeta: {
                lastModified: Number(file?.lastModified) || 0,
                size: Number(file?.size) || 0,
                textHash: hashTextContent(text)
            }
        };
    }

    async function readHandleSnapshot(handle: BoardFileHandle): Promise<BoardSnapshot> {
        const { file } = await readHandleFileMeta(handle);
        const snapshot = await readFileSnapshot(file);
        if (getDirectoryProject(handle)) {
            await refreshDirectoryHistory(handle, snapshot.fileMeta.textHash, snapshot.parsed);
            attachDirectoryHistory(handle, snapshot.parsed);
        }
        if (isDirectoryHistoryLoaded(handle)) {
            validateBoardData(snapshot.parsed);
            parseConversations(snapshot.parsed.extensions.conversations, snapshot.parsed.extensions.timeline?.events);
        }
        return snapshot;
    }

    async function writeHandle(fileHandle: BoardFileHandle, data: unknown): Promise<{ text: string; data: BoardData } | undefined> {
        if (getDirectoryProject(fileHandle)) return writeDirectoryProject(fileHandle, data as BoardData);
        const writable = await fileHandle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        return undefined;
    }

    async function createRecordFromFile({ file, handle = null }: { file: BoardFile; handle?: BoardFileHandle | null }): Promise<BoardRecord> {
        const directory = getDirectoryProject(handle);
        if (file.name === 'project.json' && !directory) throw new Error('Open the project folder to validate history.json and attachments/.');
        if (!directory) assertRequiredExtension(file?.name || '', BOARD_FILE_EXTENSION, 'Project file');
        const text = await file.text();
        const parsed = parseProjectText(text);
        validateBoardData(parsed);
        await validateConversationPixels(parsed as BoardData);
        if (handle) {
            attachDirectoryHistory(handle, parsed as BoardData);
            importedSnapshots.set(handle, {
                parsed: parsed as BoardData,
                fileMeta: { lastModified: Number(file.lastModified) || 0, size: Number(file.size) || 0, textHash: hashTextContent(text) }
            });
        }
        return createPortfolioRecord({
            handle,
            ...(!handle ? { sourceKey: getLooseFileSourceKey(file) } : {}),
            fileName: directory?.directory.name || file.name,
            data: parsed
        });
    }

    async function createRecordFromHandle(handle: BoardFileHandle): Promise<BoardRecord> {
        const file = await handle.getFile();
        return createRecordFromFile({ file, handle });
    }

    async function importFromHandles(handles: BoardFileHandle[]): Promise<ImportResult> {
        const loaded: BoardRecord[] = [];
        const errors: string[] = [];
        for (const handle of handles) {
            try {
                loaded.push(await createRecordFromHandle(handle));
            } catch (error) {
                errors.push(`${handle.name || 'Unknown file'}: ${formatErrorMessage(error)}`);
            }
        }
        return { loaded, errors };
    }

    async function importFromLooseFiles(files: BoardFile[]): Promise<ImportResult> {
        const loaded: BoardRecord[] = [];
        const errors: string[] = [];
        for (const file of files) {
            try {
                loaded.push(await createRecordFromFile({ file, handle: null }));
            } catch (error) {
                errors.push(`${file.name || 'Unknown file'}: ${formatErrorMessage(error)}`);
            }
        }
        return { loaded, errors };
    }

    function applySnapshotToBoardRecord(boardRecord: BoardRecord | null | undefined, parsed: unknown): boolean {
        if (!boardRecord || !parsed) return false;
        const boardId = boardRecord.id;
        const payload = serializeBoardDataFromObject(parsed);
        const raw = parsed as LooseBoardData;
        if (!raw.extensions?.project && boardRecord.data.extensions.project) payload.extensions.project!.id = boardRecord.data.extensions.project.id;
        inheritLegacyTaskIdentities(payload, raw, payload.extensions.project?.id === boardRecord.data.extensions.project?.id ? boardRecord.data : undefined);
        store.setState((state) => ({
            portfolioBoards: state.portfolioBoards.map((board) => board.id === boardId
                ? { ...board, data: payload, title: payload.board.settings.title } : board)
        }));
        return true;
    }

    function publishSaveState(boardId: string, next: ProjectSaveState): void {
        store.setState((state) => ({
            projectSaveStateById: new Map(state.projectSaveStateById).set(boardId, next)
        }));
    }

    function getSaveState(boardId: string | null | undefined, options: { create?: boolean } = {}): ProjectSaveState | null {
        if (!boardId) return null;
        const current = store.getState().projectSaveStateById.get(boardId);
        if (current || options.create === false) return current || null;
        const created = createProjectSaveState();
        publishSaveState(boardId, created);
        return created;
    }

    function dispatchSave(boardId: string, event: ProjectSaveEvent): ProjectSaveState | null {
        const current = getSaveState(boardId, { create: false });
        if (!current) return null;
        const result = transitionProjectSave(current, event);
        if ('refused' in result) {
            Logger.warn('Project save event refused', { boardId, event: event.type, phase: current.phase.kind, reason: result.refused });
            return current;
        }
        publishSaveState(boardId, result.state);
        const notice = result.state.notice;
        if (notice?.badge && notice !== current.notice) {
            setTimeout(() => {
                if (getSaveState(boardId, { create: false })?.notice === notice) dispatchSave(boardId, { type: 'noticeExpired' });
            }, PROJECT_FILE_EXTERNAL_BADGE_MS);
        }
        return result.state;
    }

    function getFileState(boardId: string | null | undefined, options: { create?: boolean } = {}): ProjectFileState | null {
        if (!boardId) return null;
        const createIfMissing = options.create !== false;
        let state = fileStateById.get(boardId) || null;
        if (!state && createIfMissing) {
            state = {
                base: null,
                external: null,
                recovery: Promise.resolve(),
                inFlight: null,
                lastModified: 0,
                size: 0,
                lastTextHash: ''
            };
            fileStateById.set(boardId, state);
        }
        return state;
    }

    function forgetFileState(boardId: string): void {
        fileStateById.delete(boardId);
    }

    function syncSaveStates(targetStore: AppStore = store): void {
        const current = targetStore.getState();
        const saveStates = new Map(current.projectSaveStateById);
        const activeIds = new Set(current.portfolioBoards.map((board) => board.id));
        let changed = false;
        activeIds.forEach((id) => {
            if (!saveStates.has(id)) {
                saveStates.set(id, createProjectSaveState());
                changed = true;
            }
        });
        saveStates.forEach((_, id) => {
            if (!activeIds.has(id)) {
                saveStates.delete(id);
                changed = true;
            }
        });
        fileStateById.forEach((_, id) => {
            if (!activeIds.has(id)) fileStateById.delete(id);
        });
        if (changed) targetStore.setState({ projectSaveStateById: saveStates });
    }

    function setBaseline(runtime: ProjectFileState, snapshot: BoardSnapshot, current?: BoardData): void {
        runtime.base = normalizeProjectVersion(snapshot.parsed, current);
        runtime.lastTextHash = snapshot.fileMeta.textHash;
        runtime.lastModified = snapshot.fileMeta.lastModified;
        runtime.size = snapshot.fileMeta.size;
    }

    function persistLocalRecovery(boardId: string): void {
        const current = getBoardRecord(boardId);
        const runtime = getFileState(boardId, { create: false });
        if (!current || !runtime?.base) return;
        const draft = {
            projectId: current.data.extensions.project!.id,
            fileName: current.fileName,
            base: cloneBoardForMutation(runtime.base),
            baseHash: runtime.lastTextHash,
            local: cloneBoardForMutation(current.data)
        };
        runtime.recovery = runtime.recovery.then(() => recovery.save(draft)).then(() => {
            dispatchSave(boardId, { type: 'recoveryStored' });
        }).catch((error: unknown) => {
            dispatchSave(boardId, { type: 'recoveryFailed', error: formatErrorMessage(error, 'Local recovery failed.') });
        });
    }

    function markDirty(boardId: string): ProjectSaveState | null {
        if (!getSaveState(boardId)) return null;
        const next = dispatchSave(boardId, { type: 'edited' });
        persistLocalRecovery(boardId);
        return next;
    }

    async function refreshBaseline(boardRecord: BoardRecord | null | undefined, options: { markError?: boolean } = {}): Promise<BoardSnapshot | null> {
        if (!boardRecord?.handle) return null;
        const runtime = getFileState(boardRecord.id)!;
        if (runtime.base) return null;
        const imported = importedSnapshots.get(boardRecord.handle);
        if (imported) setBaseline(runtime, imported, boardRecord.data);
        try {
            const snapshot = await readHandleSnapshot(boardRecord.handle);
            if (!runtime.base) setBaseline(runtime, snapshot, boardRecord.data);
            return imported || snapshot;
        } catch (error) {
            if (options.markError !== false) dispatchSave(boardRecord.id, { type: 'diskUnreadable', error: formatErrorMessage(error) });
            return null;
        }
    }

    async function primeBaselines(records: readonly (BoardRecord | null | undefined)[] | null | undefined): Promise<void> {
        for (const record of records || []) {
            if (record?.handle) await refreshBaseline(record, { markError: true });
        }
    }

    function attachRecord(record: BoardRecord): void {
        if (record.handle) activateDirectoryProject(record.handle);
    }

    function isValidRecoveryVersion(value: unknown): boolean {
        try { validateBoardData(serialize(value)); return true; }
        catch (error) { Logger.error('Project recovery draft is invalid', { error }); return false; }
    }

    function projectHasUnsavedChanges(boardId: string): boolean {
        return hasUnsavedChanges(getSaveState(boardId, { create: false }));
    }

    function restoreRecovery(boardId: string, draft: ProjectRecovery): boolean {
        const board = getBoardRecord(boardId);
        if (!board?.handle || board.data.extensions.project?.id !== draft.projectId) return false;
        const runtime = getFileState(boardId)!;
        if (runtime.inFlight || projectHasUnsavedChanges(boardId)) return false;
        if (!isValidRecoveryVersion(draft.base) || !isValidRecoveryVersion(draft.local)) return false;
        runtime.base = cloneSerializable(draft.base);
        const directory = getDirectoryProject(board.handle);
        const metadata = board.data.extensions.projectStorage;
        runtime.lastTextHash = directory?.projectHash && metadata?.convertedFromHash === draft.baseHash ? directory.projectHash : draft.baseHash;
        applySnapshotToBoardRecord(board, draft.local);
        dispatchSave(boardId, { type: 'draftRestored' });
        persistLocalRecovery(boardId);
        runtime.recovery = runtime.recovery.then(async () => {
            if (!getSaveState(boardId)?.recoveryError) await recovery.remove(draft.id);
        }).catch((error: unknown) => {
            dispatchSave(boardId, { type: 'recoveryFailed', error: formatErrorMessage(error) });
        }).then(() => {});
        return true;
    }

    function publishData(boardId: string, data: BoardData): void {
        store.setState((state) => {
            const selection = state.portfolioTimelineSelection;
            const previous = state.portfolioBoards.find((board) => board.id === boardId)?.data.extensions.timeline?.events || [];
            const events = data.extensions.timeline?.events || [];
            const selectedId = selection.eventIndex === null ? undefined : previous[selection.eventIndex]?.id;
            const preview = selection.boardId === boardId && selection.eventIndex !== null && selection.eventIndex < previous.length - 1;
            const selectedIndex = preview ? events.findIndex((event) => event.id === selectedId) : -1;
            return {
                portfolioBoards: state.portfolioBoards.map((board) => board.id === boardId ? { ...board, data, title: data.board.settings.title } : board),
                ...(selection.boardId === boardId ? { portfolioTimelineSelection: { boardId, eventIndex: selectedIndex >= 0 ? selectedIndex : Math.max(0, events.length - 1) } } : {})
            };
        });
    }

    function withProjectLock<T>(board: BoardRecord, operation: () => Promise<T>): Promise<T> {
        const id = board.data.extensions.project?.id || board.id;
        return withLock(id, operation);
    }

    function subscribeUpdates(check: () => void): () => void {
        if (typeof BroadcastChannel === 'undefined') return () => {};
        const channel = new BroadcastChannel('teamos-project-files');
        notifications = channel;
        channel.onmessage = () => check();
        return () => { channel.close(); if (notifications === channel) notifications = undefined; };
    }

    function reconcile(boardId: string, snapshot: BoardSnapshot, decisions?: MergeDecisions): boolean {
        const runtime = getFileState(boardId)!;
        const current = getBoardRecord(boardId)!;
        if (!runtime.base) throw new Error('Project file baseline is not ready. Retry the save.');
        const external = normalizeProjectVersion(snapshot.parsed, runtime.base);
        const result = mergeProject(runtime.base, current.data, external, {
            decisions,
            regression: (external.meta.revision || 0) <= (runtime.base.meta.revision || 0)
        });
        runtime.external = snapshot;
        if (result.conflicts.length) {
            dispatchSave(boardId, { type: 'conflicted', merge: result });
            persistLocalRecovery(boardId);
            return false;
        }
        appendTimelineEvent(result.merged, {
            kind: 'board.reconciled',
            entityType: 'board',
            entityId: 'board',
            summary: 'Concurrent project changes reconciled',
            snapshot: createBoardStateSnapshot(result.merged)
        });
        publishData(boardId, result.merged);
        setBaseline(runtime, snapshot, current.data);
        runtime.external = null;
        dispatchSave(boardId, { type: 'merged', merge: result });
        persistLocalRecovery(boardId);
        return true;
    }

    async function enqueueSave(boardRecord: BoardRecord | null | undefined, options: SaveOptions = {}): Promise<boolean> {
        if (!boardRecord?.handle) return false;
        const boardId = boardRecord.id;
        const reader = () => isProjectReaderBinding(store.getState().projectIdentityByBoardId, boardId);
        if (reader() && !options.checkOnly) return false;
        const runtime = getFileState(boardId)!;
        if (runtime.inFlight) return runtime.inFlight;
        if (!options.checkOnly && !options.decisions && isInConflict(getSaveState(boardId))) {
            persistLocalRecovery(boardId);
            return false;
        }
        runtime.inFlight = Promise.resolve().then(() => withProjectLock(boardRecord, async () => {
            try {
                for (let attempt = 0; attempt < 8; attempt += 1) {
                    let current = getBoardRecord(boardId);
                    if (!current?.handle) return false;
                    if (!runtime.base) throw new Error('Project file baseline is not ready. Retry the save.');
                    const disk = await readHandleSnapshot(current.handle);
                    current = getBoardRecord(boardId);
                    if (!current?.handle) return false;
                    if (disk.fileMeta.textHash !== runtime.lastTextHash) {
                        if (!projectHasUnsavedChanges(boardId) && !isInConflict(getSaveState(boardId))
                            && (disk.parsed.meta.revision || 0) > (runtime.base.meta.revision || 0)) {
                            options.onReload?.(boardId);
                            publishData(boardId, normalizeProjectVersion(disk.parsed, current.data));
                            setBaseline(runtime, disk, current.data);
                            dispatchSave(boardId, { type: 'reloaded' });
                            return true;
                        }
                        if (reader() || !reconcile(boardId, disk, options.decisions)) return false;
                        continue;
                    }
                    if (isInConflict(getSaveState(boardId))) runtime.external = null;
                    dispatchSave(boardId, { type: 'diskInSync' });
                    if (!projectHasUnsavedChanges(boardId)) return true;
                    if (reader()) return false;
                    await runtime.recovery;
                    current = getBoardRecord(boardId);
                    if (!current?.handle) return false;
                    const targetRevision = getSaveState(boardId)!.revision;
                    const source = current.data;
                    const payload = serialize(source);
                    payload.meta.revision = Math.max(runtime.base.meta.revision || 0, source.meta.revision || 0) + 1;
                    validateBoardData(payload);
                    await validateConversationPixels(payload);
                    const before = await readHandleSnapshot(current.handle);
                    if (before.fileMeta.textHash !== runtime.lastTextHash) continue;
                    if (reader()) return false;
                    dispatchSave(boardId, { type: 'writeStarted' });
                    const written = await writeHandle(current.handle, payload);
                    const savedPayload = written?.data || payload;
                    const text = written?.text || JSON.stringify(payload, null, 2);
                    setBaseline(runtime, { parsed: savedPayload, fileMeta: { textHash: hashTextContent(text), lastModified: 0, size: text.length } });
                    const latest = getBoardRecord(boardId);
                    if (!latest) return false;
                    publishData(boardId, latest.data === source ? savedPayload : { ...latest.data, meta: { ...latest.data.meta, revision: payload.meta.revision } });
                    dispatchSave(boardId, { type: 'written', revision: targetRevision, at: nowIso() });
                    notifications?.postMessage({ projectId: payload.extensions.project?.id });
                    const verification = await readHandleSnapshot(current.handle);
                    if (verification.fileMeta.textHash !== runtime.lastTextHash) {
                        if (!reconcile(boardId, verification, options.decisions)) return false;
                        continue;
                    }
                    if (projectHasUnsavedChanges(boardId)) continue;
                    await runtime.recovery;
                    const saved = getSaveState(boardId)!;
                    if (saved.revision !== targetRevision) continue;
                    const projectId = payload.extensions.project!.id;
                    runtime.recovery = runtime.recovery.then(() => recovery.remove(recovery.recoveryId(projectId))).catch((error: unknown) => {
                        dispatchSave(boardId, { type: 'recoveryFailed', error: formatErrorMessage(error) });
                    });
                    dispatchSave(boardId, { type: 'settled' });
                    return true;
                }
                dispatchSave(boardId, { type: 'settled' });
                return false;
            } catch (error) {
                Logger.error('Project file check/save failed', { boardId, error });
                dispatchSave(boardId, options.checkOnly && !projectHasUnsavedChanges(boardId)
                    ? { type: 'diskUnreadable', error: formatErrorMessage(error) }
                    : { type: 'saveFailed', error: formatErrorMessage(error, 'Save failed.') });
                return false;
            }
        })).finally(() => { runtime.inFlight = null; });
        return runtime.inFlight;
    }

    async function checkAllNow({ onReload = () => {} }: Partial<ConflictCallbacks> = {}): Promise<boolean> {
        if (watchRunning) return false;
        watchRunning = true;
        try {
            for (const board of store.getState().portfolioBoards) {
                if (board.handle) await enqueueSave(board, { checkOnly: true, onReload });
            }
            return true;
        } finally { watchRunning = false; }
    }

    async function resolveConflicts(boardId: string, decisions: MergeDecisions): Promise<boolean> {
        const board = getBoardRecord(boardId);
        if (!board) return false;
        const inFlight = getFileState(boardId)!.inFlight;
        if (inFlight) await inFlight;
        return enqueueSave(board, { decisions });
    }

    function retrySave(boardId: string): boolean {
        const boardRecord = getBoardRecord(boardId);
        if (!boardRecord?.handle) return false;
        if (!canRetrySave(getSaveState(boardId))) return false;
        void enqueueSave(boardRecord);
        return true;
    }

    function hasDeferredHistory(handle: BoardFileHandle | null | undefined): boolean {
        return Boolean(getDirectoryProject(handle) && !isDirectoryHistoryLoaded(handle));
    }

    /** Cached history requires no pending I/O stage in report loading indicators. */
    function isHistoryLoaded(boardId: string): boolean {
        return !hasDeferredHistory(getBoardRecord(boardId)?.handle);
    }

    async function ensureHistoryLoaded(boardId: string): Promise<void> {
        const board = getBoardRecord(boardId);
        if (!board?.handle || !getDirectoryProject(board.handle) || isDirectoryHistoryLoaded(board.handle)) return;
        const handle = board.handle;
        const runtime = getFileState(boardId)!;
        if (runtime.historyInFlight) return runtime.historyInFlight;
        runtime.historyInFlight = (async () => {
            if (runtime.inFlight) await runtime.inFlight;
            if (getBoardRecord(boardId)?.handle !== handle) return;
            const persisted = await readDirectoryHistory(handle);
            const current = getBoardRecord(boardId);
            if (!persisted || current?.handle !== handle) return;
            const timeline = mergeDirectoryTimeline(persisted.timeline, current.data.extensions.timeline, false);
            parseConversations(current.data.extensions.conversations, timeline.events);
            const hydrated = cloneBoardForMutation(current.data);
            hydrated.extensions.timeline = timeline;
            attachHistoryArchives(hydrated, persisted.archives);
            validateBoardData(hydrated);
            const loaded = markDirectoryHistoryLoaded(handle, persisted)!;
            if (runtime.base) {
                runtime.base = { ...runtime.base, extensions: { ...runtime.base.extensions, timeline: loaded.timeline } };
                attachHistoryArchives(runtime.base, loaded.archives);
            }
            publishData(boardId, hydrated);
            store.setState({ portfolioTimelineSelection: { boardId, eventIndex: Math.max(0, timeline.events.length - 1) } });
        })().finally(() => { runtime.historyInFlight = undefined; });
        return runtime.historyInFlight;
    }

    return {
        serialize,
        readHandleFileMeta,
        readFileSnapshot,
        readHandleSnapshot,
        writeHandle,
        createRecordFromFile,
        createRecordFromHandle,
        importFromHandles,
        importFromLooseFiles,
        createFolder: (parent: ProjectDirectoryHandle, name: string, data: BoardData) => createProjectDirectory(parent, name, data),
        findFolders: (directory: ProjectDirectoryHandle) => findProjectDirectories(directory),
        attachRecord,
        getSaveState,
        getFileState,
        forgetFileState,
        syncSaveStates,
        markDirty,
        refreshBaseline,
        primeBaselines,
        enqueueSave,
        checkAllNow,
        resolveConflicts,
        retrySave,
        hasUnsavedChanges: projectHasUnsavedChanges,
        hasDeferredHistory,
        isHistoryLoaded,
        ensureHistoryLoaded,
        listRecovery: (projectId: string) => recovery.list(projectId),
        restoreRecovery,
        discardRecovery: (id: string) => recovery.remove(id),
        subscribeUpdates,
        withProjectLock,
        applySnapshotToBoardRecord
    };
}

export type ProjectStorage = ReturnType<typeof createProjectStorage>;
export const projectStorage = createProjectStorage();
