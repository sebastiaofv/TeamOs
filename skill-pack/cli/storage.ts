import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { BoardData, ProjectData, TimelineEvent, TimelineEventInput, TimelineExtension } from '@/domain/types';
import { createEmptyProjectData, validateBoardData } from '@/domain/board';
import { parseConversations } from '@/domain/comments';
import { controlReferencesThrough, retainControlContext } from '@/domain/controlHistory';
import { reserveHistoricalControlNumber } from '@/domain/legacySequences';
import { controlRecords } from '@/domain/projectControl';
import { assertUniqueProjectAcronym, defaultProjectAcronym, isValidProjectAcronym, projectNameKey } from '@/domain/projectData';
import {
    attachmentsFromHashes,
    attachmentsToHashes,
    fromProjectFile,
    isLegacyProjectFile,
    isProjectFileV1,
    toProjectFile,
    type ProjectStorageMetadata
} from '@/domain/projectFormat';
import {
    archivesFromRecordHistory,
    archivesToRecordHistory,
    createHistoryWriter,
    eventFromFile,
    eventToFile,
    isHistoryFileV1,
    serializeHistoryFile,
    type Archives
} from '@/domain/projectHistoryFormat';
import { cloneSerializable } from '@/domain/serializable';
import { hashTextContent, serializeBoardDataFromObject } from '@/domain/serialize';
import { ensurePermanentTaskIdentities, reserveTaskIdentities } from '@/domain/taskIdentity';
import { appendTimelineEvent, ensureBoardTimelineBaseline } from '@/domain/timeline';
import { normalizeTimelineExtension, rememberNormalizedTimeline } from '@/domain/timelineSchema';
import { formatErrorMessage, isRecord, nowIso } from '@/domain/util';
import { assertWorkitems, assertWorkitemTransition, syncWorkitemPlanning } from '@/domain/workitems';
import { syncProjectAssignments } from '@/domain/projectData';
import { recordSprintCredits } from '@/domain/sprintResults';
import { getSprintStatus } from '@/domain/roadmap';

const HISTORY_ROOT_KEYS = ['schemaVersion', 'projectId', 'baselineEventId', 'events', 'recordHistory', 'transactions'] as const;
const HEADER_RE = /^\s*\{\s*"schemaVersion"\s*:\s*1\s*,\s*"projectId"\s*:\s*("(?:[^"\\]|\\.)*")\s*,\s*"baselineEventId"\s*:\s*("(?:[^"\\]|\\.)*")\s*,\s*"events"\s*:\s*\[/;

type RawEvent = Record<string, unknown> & { id: string };
type HistoryStage = { kind: 'stage'; id: string; projectHash: string; events: RawEvent[]; archives: Archives };

export type DiscoveredProject = {
    folder: string;
    path: string;
    id: string;
    title: string;
    acronym: string;
    productName: string | null;
    status: ProjectData['status'];
    revision: number;
    members: { id: string; name: string }[];
    tags: string[];
    workitemCount: number;
    openSprintCount: number;
};

export type DiscoveryResult = {
    root: string;
    mode: 'project' | 'portfolio';
    projects: DiscoveredProject[];
    legacyFiles: string[];
    errors: { folder: string; error: string }[];
};

export type LoadedProject = {
    dir: string;
    folder: string;
    projectFile: string;
    historyFile: string;
    attachmentsDir: string;
    projectId: string;
    projectHash: string;
    baseRevision: number;
    storageMeta: ProjectStorageMetadata;
    data: BoardData;
    historyLoaded: boolean;
    archives: Archives;
    knownEventIds: Set<string>;
    knownArchiveIds: Set<string>;
};

export class CliError extends Error {
    constructor(
        public readonly code: string,
        message: string,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
    }
}

const jsonPretty = (value: unknown) => JSON.stringify(value, null, 2);

function assertStorageMetadata(value: unknown): ProjectStorageMetadata {
    const optionalText = (field: unknown) => field === undefined || (typeof field === 'string' && field !== '');
    const optionalCount = (field: unknown) => field === undefined || (typeof field === 'number' && Number.isSafeInteger(field) && field >= 0);
    if (
        !isRecord(value)
        || value.version !== 1
        || typeof value.baselineEventId !== 'string'
        || !optionalText(value.historyTransactionId)
        || !optionalText(value.legacyFileName)
        || !optionalText(value.convertedFromHash)
        || !optionalCount(value.checkpointBytes)
        || !optionalCount(value.patchBytes)
    ) {
        throw new CliError('INVALID_STORAGE', 'project.json has invalid projectStorage metadata.');
    }
    return value as ProjectStorageMetadata;
}

function checkHistoryEnvelopeIdentity(historyPath: string, projectId: string, baselineEventId: string): void {
    const fd = fs.openSync(historyPath, 'r');
    try {
        const stat = fs.fstatSync(fd);
        const headSize = Math.min(stat.size, 16 * 1024);
        const headBuf = Buffer.alloc(headSize);
        fs.readSync(fd, headBuf, 0, headSize, 0);
        const header = HEADER_RE.exec(headBuf.toString('utf8'));
        if (!header) throw new CliError('INVALID_HISTORY', 'history.json does not have a valid v1 envelope header.');
        const fileProjectId = JSON.parse(header[1]) as string;
        const fileBaselineId = JSON.parse(header[2]) as string;
        if (fileProjectId !== projectId) throw new CliError('INVALID_HISTORY', 'history.json belongs to a different project.');
        if (fileBaselineId !== baselineEventId) throw new CliError('INVALID_HISTORY', 'history.json baseline does not match project.json.');
        const tailSize = Math.min(stat.size, 64);
        const tailBuf = Buffer.alloc(tailSize);
        fs.readSync(fd, tailBuf, 0, tailSize, Math.max(0, stat.size - tailSize));
        if (!/\]\s*}\s*$/.test(tailBuf.toString('utf8'))) {
            throw new CliError('INVALID_HISTORY', 'history.json has an invalid journal ending.');
        }
    } finally {
        fs.closeSync(fd);
    }
}

function verifyHistoryStructureFull(historyPath: string, projectId: string, baselineEventId: string): void {
    const text = fs.readFileSync(historyPath, 'utf8');
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (error) {
        throw new CliError('INVALID_HISTORY', `history.json is not valid JSON: ${formatErrorMessage(error)}`);
    }
    if (!isHistoryFileV1(raw)) throw new CliError('INVALID_HISTORY', 'Unsupported history.json format (expected v1).');
    const keys = Object.keys(raw);
    if (keys.length !== HISTORY_ROOT_KEYS.length || keys.some((key, index) => key !== HISTORY_ROOT_KEYS[index])) {
        throw new CliError('INVALID_HISTORY', 'history.json root keys must match the v1 envelope with transactions last.');
    }
    if (raw.projectId !== projectId) throw new CliError('INVALID_HISTORY', 'history.json belongs to a different project.');
    if (raw.baselineEventId !== baselineEventId) throw new CliError('INVALID_HISTORY', 'history.json baseline does not match project.json.');
}

function mergeArchives(persisted: Archives, incoming: Archives): Archives {
    const result = cloneSerializable(persisted);
    for (const [key, entry] of Object.entries(incoming)) {
        const existing = result[key];
        const combined = [...(existing?.history || []), ...entry.history];
        result[key] = { history: [...new Map(combined.map((item) => [item.id, item])).values()] };
    }
    return result;
}

function mergeJournal(
    baseEvents: RawEvent[],
    baseArchives: Archives,
    transactions: unknown,
    projectHash: string
): { events: RawEvent[]; archives: Archives } {
    if (transactions !== undefined && !Array.isArray(transactions)) {
        throw new CliError('INVALID_HISTORY', 'Invalid history transactions.');
    }
    let archives = baseArchives;
    const stages: HistoryStage[] = [];
    const committed = new Set<string>();
    const transactionIds = new Set<string>();
    for (const entry of (transactions || []) as unknown[]) {
        if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) {
            throw new CliError('INVALID_HISTORY', 'Invalid history transaction entry.');
        }
        if (entry.kind === 'commit') {
            if (!transactionIds.has(entry.id)) throw new CliError('INVALID_HISTORY', 'History commit has no matching stage.');
            committed.add(entry.id);
            continue;
        }
        if (transactionIds.has(entry.id)) throw new CliError('INVALID_HISTORY', 'Duplicate history transaction.');
        transactionIds.add(entry.id);
        if (entry.kind !== 'stage' || typeof entry.projectHash !== 'string' || !Array.isArray(entry.events)) {
            throw new CliError('INVALID_HISTORY', 'Invalid history stage entry.');
        }
        for (const event of entry.events) {
            if (!isRecord(event) || typeof event.id !== 'string') throw new CliError('INVALID_HISTORY', 'Invalid history event.');
        }
        stages.push({
            kind: 'stage',
            id: entry.id,
            projectHash: entry.projectHash,
            events: entry.events as RawEvent[],
            archives: archivesFromRecordHistory(entry.recordHistory)
        });
    }
    const known = new Map(baseEvents.map((event) => [event.id, event]));
    if (known.size !== baseEvents.length) throw new CliError('INVALID_HISTORY', 'Duplicate history event.');
    for (const stage of stages) {
        if (!committed.has(stage.id) && stage.projectHash !== projectHash) continue;
        for (const event of stage.events) {
            const previous = known.get(event.id);
            if (previous && jsonPretty(previous) !== jsonPretty(event)) {
                throw new CliError('INVALID_HISTORY', `Conflicting history event ${event.id}.`);
            }
            known.set(event.id, event);
        }
        archives = mergeArchives(archives, stage.archives);
    }
    return { events: [...known.values()], archives };
}

function detachHistoryArchives(data: BoardData): Archives {
    const archives: Archives = {};
    for (const [id, history] of Object.entries(data.extensions.controlRecordHistory || {})) {
        archives[`control:${id}`] = { history };
    }
    delete data.extensions.controlRecordHistory;
    for (const record of controlRecords(data)) {
        const key = `control:${record.id}`;
        archives[key] = {
            history: [...new Map([...(archives[key]?.history || []), ...record.history].map((entry) => [entry.id, entry])).values()]
        };
        record.history = [];
    }
    for (const operation of data.extensions.projectTransfers?.operations || []) {
        archives[`transfer:${operation.id}`] = { history: operation.history };
        operation.history = [];
    }
    return archives;
}

function attachHistoryArchives(data: BoardData, archives: Archives = {}, events = data.extensions.timeline?.events): void {
    const histories = { ...data.extensions.controlRecordHistory };
    for (const [key, archive] of Object.entries(archives)) {
        if (key.startsWith('control:')) {
            histories[key.slice(8)] = archive.history as NonNullable<BoardData['extensions']['controlRecordHistory']>[string];
        }
    }
    if (Object.keys(histories).length) data.extensions.controlRecordHistory = histories;
    const visible = events ? controlReferencesThrough(events, events.length - 1) : undefined;
    for (const record of controlRecords(data)) {
        const membership = visible?.get(record.id)?.history || (!events && record.history.length ? new Set(record.history.map((entry) => entry.id)) : undefined);
        const history = archives[`control:${record.id}`]?.history.filter((entry) => !membership || membership.has(entry.id));
        if (history) {
            record.history = [...new Map([...history, ...record.history].map((entry) => [entry.id, entry])).values()] as typeof record.history;
        }
    }
    for (const operation of data.extensions.projectTransfers?.operations || []) {
        const archive = archives[`transfer:${operation.id}`];
        if (archive) {
            operation.history = [...new Map([...archive.history, ...operation.history].map((entry) => [entry.id, entry])).values()] as typeof operation.history;
        }
    }
}

function appendHistoryEntry(historyPath: string, entry: Record<string, unknown>): void {
    const stat = fs.statSync(historyPath);
    const tailLen = Math.min(stat.size, 64);
    const fd = fs.openSync(historyPath, 'r+');
    try {
        const tailBuf = Buffer.alloc(tailLen);
        fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
        const tail = tailBuf.toString('utf8');
        const ending = /\]\s*}\s*$/.exec(tail);
        if (!ending) throw new CliError('INVALID_HISTORY', 'history.json: invalid journal ending.');
        const trailingBytes = Buffer.byteLength(tail.slice(ending.index), 'utf8');
        const offset = stat.size - trailingBytes;
        const prefix = tail.slice(0, ending.index).trimEnd();
        const suffix = `${prefix.endsWith('[') ? '' : ','}\n${JSON.stringify(entry)}\n]}\n`;
        const suffixBuf = Buffer.from(suffix, 'utf8');
        fs.writeSync(fd, suffixBuf, 0, suffixBuf.length, offset);
        fs.ftruncateSync(fd, offset + suffixBuf.length);
    } finally {
        fs.closeSync(fd);
    }
}

function ensurePreviousCommitConfirmed(historyPath: string, transactionId: string | undefined): void {
    if (!transactionId) return;
    const stat = fs.statSync(historyPath);
    const tailLen = Math.min(stat.size, 512);
    const fd = fs.openSync(historyPath, 'r');
    let tail = '';
    try {
        const tailBuf = Buffer.alloc(tailLen);
        fs.readSync(fd, tailBuf, 0, tailLen, Math.max(0, stat.size - tailLen));
        tail = tailBuf.toString('utf8');
    } finally {
        fs.closeSync(fd);
    }
    const expected = JSON.stringify({ kind: 'commit', id: transactionId });
    if (!tail.endsWith(`${expected}\n]}\n`) && !tail.includes(expected)) {
        appendHistoryEntry(historyPath, { kind: 'commit', id: transactionId });
    }
}

export function loadProject(dir: string, options: { withHistory?: boolean } = {}): LoadedProject {
    const resolvedDir = path.resolve(dir);
    const projectFile = path.join(resolvedDir, 'project.json');
    const historyFile = path.join(resolvedDir, 'history.json');
    const attachmentsDir = path.join(resolvedDir, 'attachments');

    if (!fs.existsSync(projectFile) || !fs.statSync(projectFile).isFile()) {
        throw new CliError('NOT_A_PROJECT', `${resolvedDir}: missing project.json.`);
    }
    if (!fs.existsSync(historyFile) || !fs.statSync(historyFile).isFile()) {
        throw new CliError('INVALID_PROJECT', `${resolvedDir}: missing history.json.`);
    }
    if (!fs.existsSync(attachmentsDir) || !fs.statSync(attachmentsDir).isDirectory()) {
        throw new CliError('INVALID_PROJECT', `${resolvedDir}: missing attachments/ directory.`);
    }

    const projectText = fs.readFileSync(projectFile, 'utf8');
    let raw: unknown;
    try {
        raw = JSON.parse(projectText);
    } catch (error) {
        throw new CliError('INVALID_PROJECT', `${projectFile}: invalid JSON (${formatErrorMessage(error)}).`);
    }
    if (isLegacyProjectFile(raw)) {
        throw new CliError(
            'LEGACY_FORMAT',
            `${resolvedDir}: legacy project format detected. Open this folder in TeamOS once to convert it to v1 before using the CLI.`
        );
    }
    if (!isProjectFileV1(raw)) {
        throw new CliError('INVALID_PROJECT', `${projectFile}: unsupported project.json format (expected v1).`);
    }

    const projectId = String(raw.project.id);
    const data = fromProjectFile(attachmentsFromHashes(raw, projectId));
    validateBoardData(data);
    const storageMeta = assertStorageMetadata(data.extensions.projectStorage);
    const projectHash = hashTextContent(projectText);
    checkHistoryEnvelopeIdentity(historyFile, projectId, storageMeta.baselineEventId);

    const loaded: LoadedProject = {
        dir: resolvedDir,
        folder: path.basename(resolvedDir),
        projectFile,
        historyFile,
        attachmentsDir,
        projectId,
        projectHash,
        baseRevision: data.meta.revision || 0,
        storageMeta,
        data,
        historyLoaded: false,
        archives: {},
        knownEventIds: new Set(),
        knownArchiveIds: new Set()
    };

    if (options.withHistory) {
        hydrateProjectHistory(loaded);
    }
    return loaded;
}

export function hydrateProjectHistory(loaded: LoadedProject): TimelineExtension {
    if (loaded.historyLoaded && loaded.data.extensions.timeline) {
        return loaded.data.extensions.timeline;
    }
    verifyHistoryStructureFull(loaded.historyFile, loaded.projectId, loaded.storageMeta.baselineEventId);
    const raw = JSON.parse(fs.readFileSync(loaded.historyFile, 'utf8')) as Record<string, unknown>;
    const merged = mergeJournal(
        raw.events as RawEvent[],
        archivesFromRecordHistory(raw.recordHistory),
        raw.transactions,
        loaded.projectHash
    );
    const timeline = normalizeTimelineExtension({
        version: 1,
        baselineEventId: merged.events[0]?.id || '',
        events: merged.events.map((event) => eventFromFile(attachmentsFromHashes(event, loaded.projectId)))
    });
    if (!timeline || (timeline.events.length && timeline.events[0].kind !== 'board.baseline')) {
        throw new CliError('INVALID_HISTORY', 'history.json has an invalid timeline.');
    }
    if (loaded.storageMeta.baselineEventId && timeline.baselineEventId !== loaded.storageMeta.baselineEventId) {
        throw new CliError('INVALID_HISTORY', 'history.json baseline does not match project.json.');
    }
    const archives = attachmentsFromHashes(merged.archives, loaded.projectId);
    loaded.archives = archives;
    loaded.data.extensions.timeline = rememberNormalizedTimeline(cloneSerializable(timeline));
    attachHistoryArchives(loaded.data, archives, timeline.events);
    validateBoardData(loaded.data);
    parseConversations(loaded.data.extensions.conversations, timeline.events);
    for (const event of timeline.events) loaded.knownEventIds.add(event.id);
    for (const [key, entry] of Object.entries(archives)) {
        for (const item of entry.history) loaded.knownArchiveIds.add(`${key}:${item.id}`);
    }
    loaded.historyLoaded = true;
    return loaded.data.extensions.timeline;
}

export function discoverProjects(rootDir: string): DiscoveryResult {
    const resolvedRoot = path.resolve(rootDir);
    if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
        throw new CliError('INVALID_ROOT', `${resolvedRoot}: directory does not exist.`);
    }

    const entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
    const hasRootProject = entries.some((entry) => entry.isFile() && entry.name === 'project.json');
    const legacyFiles: string[] = [];
    const candidates: string[] = [];
    const errors: { folder: string; error: string }[] = [];

    if (hasRootProject) {
        candidates.push(resolvedRoot);
    } else {
        for (const entry of entries) {
            if (entry.isFile() && /\.board\.json$/i.test(entry.name)) {
                legacyFiles.push(entry.name);
                continue;
            }
            if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
            const childDir = path.join(resolvedRoot, entry.name);
            if (fs.existsSync(path.join(childDir, 'project.json'))) {
                candidates.push(childDir);
            }
        }
    }

    const projects: DiscoveredProject[] = [];
    for (const dir of candidates.sort((a, b) => a.localeCompare(b))) {
        try {
            const loaded = loadProject(dir);
            const project = loaded.data.extensions.project!;
            const sprints = loaded.data.extensions.roadmap?.sprints || [];
            projects.push({
                folder: loaded.folder,
                path: loaded.dir,
                id: project.id,
                title: loaded.data.board.settings.title,
                acronym: project.acronym || '',
                productName: project.productName || null,
                status: project.status,
                revision: loaded.data.meta.revision || 0,
                members: project.members,
                tags: project.tags,
                workitemCount: loaded.data.board.tasks.length,
                openSprintCount: sprints.filter((sprint) => getSprintStatus(sprint) !== 'done').length
            });
        } catch (error) {
            errors.push({ folder: path.basename(dir), error: formatErrorMessage(error) });
        }
    }

    return {
        root: resolvedRoot,
        mode: hasRootProject ? 'project' : 'portfolio',
        projects,
        legacyFiles: legacyFiles.sort(),
        errors
    };
}

export type MutationResult<T> = {
    result: T;
    events: TimelineEventInput[];
    warnings?: string[];
    proposals?: unknown[];
    /** Set true when no state changed and disk should not be written. */
    unchanged?: boolean;
};

export type CommitOutput<T> = {
    dryRun: boolean;
    changed: boolean;
    project: { folder: string; title: string; acronym: string; revision: number };
    result: T;
    events: { kind: string; entityType: string; entityId: string; summary: string }[];
    proposals?: unknown[];
    warnings?: string[];
};

export function commitMutation<T>(
    loaded: LoadedProject,
    mutate: (draft: BoardData, before: BoardData) => MutationResult<T>,
    options: { dryRun?: boolean } = {}
): CommitOutput<T> {
    const before = cloneSerializable(loaded.data);
    const draft = cloneSerializable(loaded.data);
    if (!draft.extensions.timeline) {
        draft.extensions.timeline = {
            version: 1,
            baselineEventId: loaded.storageMeta.baselineEventId,
            events: []
        };
    }

    const beforeEventCount = draft.extensions.timeline?.events.length || 0;
    const outcome = mutate(draft, before);

    if (outcome.unchanged) {
        return {
            dryRun: Boolean(options.dryRun),
            changed: false,
            project: {
                folder: loaded.folder,
                title: loaded.data.board.settings.title,
                acronym: loaded.data.extensions.project?.acronym || '',
                revision: loaded.data.meta.revision || 0
            },
            result: outcome.result,
            events: [],
            ...(outcome.proposals?.length ? { proposals: outcome.proposals } : {}),
            ...(outcome.warnings?.length ? { warnings: outcome.warnings } : {})
        };
    }

    // Apply standard TeamOS post-mutation invariants before validating.
    syncProjectAssignments(draft);
    reserveTaskIdentities(draft, before);
    ensurePermanentTaskIdentities(draft);
    syncWorkitemPlanning(draft, before);
    recordSprintCredits(draft, before);

    for (const input of outcome.events) {
        appendTimelineEvent(draft, input);
    }

    // Also record sprintParticipation / sprintResults deltas like workitemChanges.ts does.
    if (JSON.stringify(before.extensions.sprintParticipation) !== JSON.stringify(draft.extensions.sprintParticipation)) {
        appendTimelineEvent(draft, {
            kind: 'sprint.participation.updated',
            entityType: 'board',
            entityId: 'board',
            summary: 'Sprint participation recorded',
            changes: {
                sprintParticipation: {
                    before: before.extensions.sprintParticipation ?? null,
                    after: cloneSerializable(draft.extensions.sprintParticipation ?? null)
                }
            }
        });
    }
    if (JSON.stringify(before.extensions.sprintResults) !== JSON.stringify(draft.extensions.sprintResults)) {
        appendTimelineEvent(draft, {
            kind: 'sprint.results.updated',
            entityType: 'board',
            entityId: 'board',
            summary: 'Sprint results recorded',
            changes: {
                sprintResults: {
                    before: before.extensions.sprintResults ?? null,
                    after: cloneSerializable(draft.extensions.sprintResults ?? null)
                }
            }
        });
    }

    const newEvents: TimelineEvent[] = (draft.extensions.timeline?.events || []).slice(beforeEventCount);
    retainControlContext(draft, before, newEvents);

    draft.meta.revision = loaded.baseRevision + 1;
    draft.meta.updatedAt = nowIso();

    assertWorkitems(draft, before);
    assertWorkitemTransition(draft, before);

    const validationClone = cloneSerializable(draft);
    if (!loaded.historyLoaded) {
        delete validationClone.extensions.timeline;
    }
    validateBoardData(validationClone);
    if (loaded.historyLoaded) {
        parseConversations(draft.extensions.conversations, draft.extensions.timeline?.events);
    }

    const eventSummaries = newEvents.map((event) => ({
        kind: event.kind,
        entityType: event.entityType,
        entityId: event.entityId,
        summary: event.summary
    }));

    // Commands share a private draft. Only the coordinator can publish a validated plan.
    loaded.data = draft;
    return {
        dryRun: Boolean(options.dryRun), changed: true,
        project: { folder: loaded.folder, title: draft.board.settings.title,
            acronym: draft.extensions.project?.acronym || '', revision: draft.meta.revision },
        result: outcome.result, events: eventSummaries,
        ...(outcome.proposals?.length ? { proposals: outcome.proposals } : {}),
        ...(outcome.warnings?.length ? { warnings: outcome.warnings } : {})
    };
}

export function publishPlan(loaded: LoadedProject) {
    const lock = path.join(loaded.dir, '.teamos-cli.lock');
    try { fs.mkdirSync(lock); } catch {
        throw new CliError('LOCKED', 'Cannot acquire the project write lock. Check permissions and other CLI sessions.');
    }
    try { writePlan(loaded); } finally { fs.rmdirSync(lock); }
}

function writePlan(loaded: LoadedProject) {
    const draft = loaded.data;
    const newEvents = (draft.extensions.timeline?.events || []).filter(event => !loaded.knownEventIds.has(event.id));

    // Optimistic concurrency check: refuse to overwrite if disk changed since read.
    const currentDiskText = fs.readFileSync(loaded.projectFile, 'utf8');
    if (hashTextContent(currentDiskText) !== loaded.projectHash) {
        throw new CliError(
            'CONFLICT',
            `${loaded.folder}/project.json changed on disk while preparing this write. Retry the command to reload the latest state.`
        );
    }

    verifyHistoryStructureFull(loaded.historyFile, loaded.projectId, loaded.storageMeta.baselineEventId);
    ensurePreviousCommitConfirmed(loaded.historyFile, loaded.storageMeta.historyTransactionId);

    const persistedDraft = cloneSerializable(draft);
    const incomingArchives = detachHistoryArchives(persistedDraft);
    const deltaArchives: Archives = {};
    for (const [key, entry] of Object.entries(incomingArchives)) {
        const fresh = entry.history.filter((item) => !loaded.knownArchiveIds.has(`${key}:${item.id}`));
        if (fresh.length) deltaArchives[key] = { history: fresh };
    }
    delete persistedDraft.extensions.timeline;

    const writer = createHistoryWriter(
        fromProjectFile(attachmentsFromHashes(JSON.parse(currentDiskText), loaded.projectId)),
        loaded.storageMeta
    );
    const eventsOnDisk = newEvents.map((event) => attachmentsToHashes(eventToFile(event, writer)));
    const changedHistory = eventsOnDisk.length > 0 || Object.keys(deltaArchives).length > 0;
    const transactionId = changedHistory ? `tx_${Date.now()}_${crypto.randomUUID().slice(0, 8)}` : undefined;

    persistedDraft.extensions.projectStorage = {
        version: 1,
        baselineEventId: loaded.storageMeta.baselineEventId,
        ...(loaded.storageMeta.legacyFileName ? { legacyFileName: loaded.storageMeta.legacyFileName } : {}),
        ...(transactionId ? { historyTransactionId: transactionId } : {}),
        ...(loaded.storageMeta.convertedFromHash ? { convertedFromHash: loaded.storageMeta.convertedFromHash } : {}),
        checkpointBytes: writer.checkpointBytes,
        patchBytes: writer.patchBytes
    };

    const projectText = jsonPretty(attachmentsToHashes(toProjectFile(persistedDraft)));
    const nextProjectHash = hashTextContent(projectText);

    // 3-step durable protocol matching src/src/infrastructure/persistence/projectDirectory.ts:
    // 1. Stage events in history.json with the expected next project.json hash.
    if (changedHistory && transactionId) {
        appendHistoryEntry(loaded.historyFile, {
            kind: 'stage',
            id: transactionId,
            projectHash: nextProjectHash,
            events: eventsOnDisk,
            recordHistory: attachmentsToHashes(archivesToRecordHistory(deltaArchives))
        });
    }

    // 2. Re-check disk hash right before replacing project.json, then write project.json.
    if (hashTextContent(fs.readFileSync(loaded.projectFile, 'utf8')) !== loaded.projectHash) {
        throw new CliError(
            'CONFLICT',
            `${loaded.folder}/project.json changed on disk during save. Retry the command.`
        );
    }
    const temp = path.join(loaded.dir, `.teamos-${crypto.randomUUID()}.tmp`);
    try {
        fs.writeFileSync(temp, projectText, { flag: 'wx', mode: fs.statSync(loaded.projectFile).mode & 0o777, flush: true });
        if (hashTextContent(fs.readFileSync(loaded.projectFile, 'utf8')) !== loaded.projectHash) {
            throw new CliError('CONFLICT', 'Another save occurred during staging. Preview again.');
        }
        fs.renameSync(temp, loaded.projectFile);
    } finally { fs.rmSync(temp, { force: true }); }

    // 3. Append commit marker to history.json.
    if (changedHistory && transactionId) {
        appendHistoryEntry(loaded.historyFile, { kind: 'commit', id: transactionId });
    }

    if (hashTextContent(fs.readFileSync(loaded.projectFile, 'utf8')) !== nextProjectHash) {
        throw new CliError('VERIFY_FAILED', 'State changed after save. Inspect history before taking another action.');
    }
}

export type CreateProjectInput = {
    parentDir: string;
    folderName: string;
    title: string;
    acronym?: string;
    productName?: string;
    description?: string;
    status?: ProjectData['status'];
    members?: string[];
    tags?: string[];
    dryRun?: boolean;
};

export function createProjectFolder(input: CreateProjectInput) {
    const parent = path.resolve(input.parentDir);
    const folderName = input.folderName.trim();
    if (!folderName || /[\\/<>:"|?*]/.test(folderName) || folderName.startsWith('.') || /[. ]$/.test(folderName)) {
        throw new CliError('INVALID_FOLDER', 'Invalid project folder name.');
    }
    if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
        throw new CliError('INVALID_ROOT', `${parent}: parent directory does not exist.`);
    }
    const existingEntries = fs.readdirSync(parent);
    if (existingEntries.some((entry) => entry.toLocaleLowerCase() === folderName.toLocaleLowerCase())) {
        throw new CliError('FOLDER_EXISTS', `${folderName}: this folder already exists.`);
    }

    const title = input.title.trim();
    if (!title) throw new CliError('INVALID_INPUT', 'Project title is required.');

    const acronym = (input.acronym ? input.acronym.trim().toUpperCase() : defaultProjectAcronym(title));
    if (!isValidProjectAcronym(acronym)) {
        throw new CliError('INVALID_ACRONYM', `Project Acronym must be exactly 4 uppercase letters (got "${acronym}").`);
    }

    // Check acronym uniqueness across sibling projects in the Portfolio Folder.
    const discovered = discoverProjects(parent);
    if (discovered.mode === 'project' || discovered.errors.length) throw new CliError('INVALID_ROOT', 'Use a portfolio with no unreadable projects to create a Project Folder.');
    const otherProjects: ProjectData[] = discovered.projects.map((project) => ({
        version: 1,
        id: project.id,
        acronym: project.acronym || undefined,
        description: '',
        status: project.status,
        members: project.members,
        tags: project.tags
    }));

    const base = createEmptyProjectData(title, acronym);
    const project = base.extensions.project!;
    if (input.productName?.trim()) project.productName = input.productName.trim();
    if (input.description !== undefined) project.description = input.description;
    if (input.status !== undefined) project.status = input.status;
    if (input.members?.length) {
        const seen = new Set<string>();
        project.members = [];
        for (const rawName of input.members) {
            const name = rawName.trim();
            if (!name) continue;
            const key = projectNameKey(name);
            if (seen.has(key)) throw new CliError('DUPLICATE_MEMBER', `Duplicate member name: ${name}`);
            seen.add(key);
            project.members.push({ id: `member_${crypto.randomUUID().slice(0, 8)}`, name });
        }
    }
    if (input.tags) {
        const seen = new Set<string>();
        project.tags = [];
        for (const rawTag of input.tags) {
            const tag = projectNameKey(rawTag);
            if (!tag) continue;
            if (tag.length > 30) throw new CliError('INVALID_TAG', `Tag too long (max 30 chars): ${tag}`);
            if (!seen.has(tag)) {
                seen.add(tag);
                project.tags.push(tag);
            }
        }
    }

    assertUniqueProjectAcronym(project, otherProjects);

    const data = serializeBoardDataFromObject(base);
    ensureBoardTimelineBaseline(data);
    retainControlContext(data, base, data.extensions.timeline?.events);
    if (data.extensions.timeline) reserveHistoricalControlNumber(data, data.extensions.timeline.events);
    validateBoardData(data);

    const targetDir = path.join(parent, folderName);
    const summary = {
        folder: folderName,
        path: targetDir,
        id: project.id,
        title: data.board.settings.title,
        acronym,
        productName: project.productName || null,
        status: project.status,
        members: project.members,
        tags: project.tags
    };

    if (input.dryRun) {
        return { dryRun: true, created: false, project: summary };
    }

    const separated = cloneSerializable(data);
    const archives = detachHistoryArchives(separated);
    const timeline = separated.extensions.timeline!;
    delete separated.extensions.timeline;
    const writer = createHistoryWriter(undefined, undefined, separated);
    const historyEvents = timeline.events.map((event) => eventToFile(event, writer));
    separated.extensions.projectStorage = {
        version: 1,
        baselineEventId: timeline.baselineEventId,
        checkpointBytes: writer.checkpointBytes,
        patchBytes: writer.patchBytes
    };

    const historyText = serializeHistoryFile(project.id, timeline.baselineEventId, historyEvents, archives);
    const projectText = jsonPretty(attachmentsToHashes(toProjectFile(separated)));

    fs.mkdirSync(targetDir);
    fs.mkdirSync(path.join(targetDir, 'attachments'));
    fs.writeFileSync(path.join(targetDir, 'history.json'), historyText, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'project.json'), projectText, 'utf8');

    return { dryRun: false, created: true, project: summary };
}
