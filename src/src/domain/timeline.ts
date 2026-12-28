import { dashboardActivityLayout } from './dashboardActivityLayout';
import { unconvertedTimeline } from './legacySequences';
import { workitemLabelFor } from '@/domain/taskIdentity';
import type {
    BoardData,
    LooseBoardData,
    RoadmapItem,
    Task,
    TimelineChanges,
    TimelineEvent,
    TimelineEventInput,
    TimelineExtension
} from './types';
import type { TaskRelation } from '@/domain/types';
import { ROADMAP_EXTENSION_KEY, TIMELINE_EXTENSION_KEY, TIMELINE_VERSION } from './constants';
import { getTaskAttachments } from './attachments';
import { createBoardStateSnapshot, hashTextContent } from './serialize';
import { applyProjectPatch } from './projectPatch';
import type { ProjectControl } from './projectControl';
import { controlReferencesThrough } from './controlHistory';
import { getBoardExtensionsObject } from './extensions';
import { cloneSerializable, areSerializableValuesEqual } from './serializable';
import { nowIso } from './util';
import { createEmptyRoadmapExtension, getRoadmapExtension, normalizeRoadmapExtension } from './roadmap';
import { applyPlannerBlockChange, normalizeDayPlannerBlock } from './dayPlanner';
import { findTaskInBoardData } from './boardData';
import { normalizeTask } from './task';
import { getRelations } from '@/domain/taskRelations';
import { isNormalizedTimeline, rememberNormalizedTimeline, normalizeTimelineEvent, normalizeTimelineExtension } from './timelineSchema';
import { normalizeSprintCatalog, parseSprintCatalog } from '@/domain/sprintCatalog';
import { getWorkflow } from './workflow';
import { parseBoardView } from './boardView';
import { inheritLegacyTaskIdentities, reserveTaskIdentities } from './taskIdentity';
import { commentsThrough } from './comments';

export { normalizeTimelineChanges, normalizeTimelineEvent, normalizeTimelineExtension } from './timelineSchema';

// Board state while replaying timeline events: loosely shaped, since event
// changes and snapshots come from files.
type ReplayState = {
    [key: string]: unknown;
    board?: {
        columns?: unknown[];
        tasks?: Record<string, unknown>[];
        settings?: Record<string, unknown>;
    };
    extensions?: Record<string, unknown>;
};

const TASK_TIMELINE_FIELDS = ['title', 'description', 'assignees', 'responsible', 'tags', 'blocked', 'blockerReason', 'checklist', 'attachments', 'archived', 'dueDate', 'priority', 'effort', 'storyPoints', 'phaseId', 'milestoneId', 'sprintId', 'status', 'pullRequests', 'type', 'parentId', 'objective', 'scope', 'businessValue', 'acceptanceCriteria', 'stepsToReproduce', 'expectedResult', 'actualResult', 'severity', 'environment', 'phaseMode', 'milestoneMode', 'acceptance', 'sprintHistory'] as const;

export function createEmptyTimelineData(): TimelineExtension {
    return rememberNormalizedTimeline({
        version: TIMELINE_VERSION,
        baselineEventId: '',
        events: []
    });
}

export function createTimelineEventId(): string {
    return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatTimelineValue(value: unknown): string {
    if (value === undefined) return '(unset)';
    if (value === null) return 'null';
    if (typeof value === 'string') return value || '(empty)';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return JSON.stringify(value, null, 2);
}

export function buildTaskTimelineChanges(beforeTask: Task | null | undefined, afterTask: Task | null | undefined): TimelineChanges | null {
    const changes: TimelineChanges = {};
    TASK_TIMELINE_FIELDS.forEach((field) => {
        const beforeValue = beforeTask ? beforeTask[field] : undefined;
        const afterValue = afterTask ? afterTask[field] : undefined;
        if (areSerializableValuesEqual(beforeValue, afterValue)) return;
        changes[field] = {
            before: cloneSerializable(beforeValue ?? null),
            after: cloneSerializable(afterValue ?? null)
        };
    });
    return Object.keys(changes).length > 0 ? changes : null;
}

export function buildTaskTimelineEvent(beforeTask: Task | null | undefined, afterTask: Task | null | undefined): TimelineEventInput | null {
    const taskRef = afterTask || beforeTask;
    if (!taskRef) return null;
    const taskTitle = String(taskRef.title || '').trim() || `Task ${taskRef.id}`;
    if (!beforeTask && afterTask) {
        return {
            kind: 'task.created',
            entityType: 'task',
            entityId: String(afterTask.id),
            summary: `Task created: ${taskTitle}`,
            snapshot: cloneSerializable(afterTask)
        };
    }
    if (beforeTask && !afterTask) {
        return {
            kind: 'task.deleted',
            entityType: 'task',
            entityId: String(beforeTask.id),
            summary: `Task deleted: ${taskTitle}`,
            snapshot: cloneSerializable(beforeTask)
        };
    }

    const changes = buildTaskTimelineChanges(beforeTask, afterTask);
    if (!changes) return null;
    const changedFields = Object.keys(changes);
    if (changedFields.length === 1 && changedFields[0] === 'archived') {
        const isArchived = Boolean(afterTask?.archived);
        return {
            kind: isArchived ? 'task.archived' : 'task.restored',
            entityType: 'task',
            entityId: String(taskRef.id),
            summary: `${isArchived ? 'Task archived' : 'Task restored'}: ${taskTitle}`,
            changes
        };
    }
    if (changedFields.length === 1 && changedFields[0] === 'status') {
        return {
            kind: 'task.status.changed',
            entityType: 'task',
            entityId: String(taskRef.id),
            summary: `Status changed: ${taskTitle}`,
            changes
        };
    }
    return {
        kind: 'task.updated',
        entityType: 'task',
        entityId: String(taskRef.id),
        summary: `Task updated: ${taskTitle}`,
        changes
    };
}

// Unconverted histories carry a whole project in `snapshot` for these kinds.
// Converted histories use `checkpoint` and `patch` instead.
const LEGACY_STATE_SNAPSHOT_KINDS = new Set(['board.restored', 'board.reconciled', 'board.project.updated', 'workflow.updated', 'board.workitems.updated', 'board.control.updated', 'board.control.deleted', 'board.control.comment', 'board.control.associations']);
/** Kinds whose legacy snapshot can start a replay, when it holds the complete project. */
const LEGACY_COMPLETE_SNAPSHOT_KINDS = new Set(['board.baseline', 'roadmap.updated', ...LEGACY_STATE_SNAPSHOT_KINDS]);

export function applyTimelineEventToState(state: ReplayState | null | undefined, event: TimelineEvent | null | undefined): ReplayState | null | undefined {
    if (!state || !event) return state;
    if (event.checkpoint) return cloneSerializable(event.checkpoint);
    if (event.patch) return applyProjectPatch(state, event.patch);
    if (LEGACY_STATE_SNAPSHOT_KINDS.has(event.kind) && event.snapshot) {
        return cloneSerializable(event.snapshot);
    }

    // Replay states are immutable. Copy only the containers/values changed by
    // this event, keeping earlier observations and canonical event data intact.
    const nextState = { ...state };
    const board = { ...nextState.board };
    nextState.board = board;
    board.tasks = Array.isArray(board.tasks) ? board.tasks : [];
    board.columns = Array.isArray(board.columns) ? board.columns : [];
    board.settings = board.settings && typeof board.settings === 'object'
        ? board.settings
        : {};
    const tasks = board.tasks;
    const settings = { ...board.settings };
    board.settings = settings;
    if (event.kind === 'sprint.results.updated' && event.changes?.sprintResults) { nextState.extensions = { ...nextState.extensions, sprintResults: cloneSerializable(event.changes.sprintResults.after) }; return nextState; }
    if (event.kind === 'sprint.participation.updated' && event.changes?.sprintParticipation) { nextState.extensions = { ...nextState.extensions, sprintParticipation: cloneSerializable(event.changes.sprintParticipation.after) }; return nextState; }
    if (['task.comment.published', 'task.comment.referenced'].includes(event.kind) && typeof event.meta?.commentId === 'string') {
        const previous = nextState.extensions?.conversationRefs;
        nextState.extensions = { ...nextState.extensions, conversationRefs: [...new Set([...(Array.isArray(previous) ? previous : []), event.meta.commentId])] };
        return nextState;
    }
    if (event.kind === 'board.dashboard.activity.changed' && event.changes?.dashboardActivity) {
        nextState.extensions = { ...nextState.extensions, dashboardActivity: dashboardActivityLayout(event.changes.dashboardActivity.after) };
        return nextState;
    }
    if (event.kind === 'board.columns.visibility.changed' && event.changes?.boardView) {
        nextState.extensions = { ...nextState.extensions, boardView: parseBoardView(event.changes.boardView.after) };
        return nextState;
    }

    if (event.kind === 'task.relations.updated' && event.changes?.relations) {
        nextState.extensions = { ...(nextState.extensions || {}), taskRelations: { version: 1, relations: cloneSerializable(event.changes.relations.after) } };
        return nextState;
    }

    if (event.kind === 'task.created' && event.snapshot) {
        board.tasks = tasks.filter((task) => Number(task?.id) !== Number(event.entityId));
        board.tasks.push(cloneSerializable(event.snapshot));
        return nextState;
    }
    if (event.kind === 'task.deleted') {
        board.tasks = tasks.filter((task) => Number(task?.id) !== Number(event.entityId));
        return nextState;
    }
    if (event.kind === 'task.updated' || event.kind === 'task.status.changed' || event.kind === 'task.archived' || event.kind === 'task.restored') {
        const taskIndex = tasks.findIndex((entry) => Number(entry?.id) === Number(event.entityId));
        if (taskIndex < 0 || !event.changes) return nextState;
        const task = { ...tasks[taskIndex] };
        board.tasks = tasks.slice();
        board.tasks[taskIndex] = task;
        Object.entries(event.changes).forEach(([field, change]) => {
            task[field] = cloneSerializable(change.after);
        });
        return nextState;
    }
    if (event.kind === 'board.settings.updated' && event.changes) {
        Object.entries(event.changes).forEach(([field, change]) => {
            settings[field] = cloneSerializable(change.after);
        });
        return nextState;
    }
    if (event.kind === 'board.columns.updated') {
        if (event.changes?.columns) {
            board.columns = (cloneSerializable(event.changes.columns.after) as unknown[] | null) || [];
        } else if (event.snapshot?.board?.columns) {
            board.columns = cloneSerializable(event.snapshot.board.columns) || [];
        }
        return nextState;
    }
    if (event.kind === 'roadmap.bulk-assigned') {
        const extensions = nextState.extensions && typeof nextState.extensions === 'object'
            ? { ...nextState.extensions }
            : {};
        nextState.extensions = extensions;
        const roadmap = normalizeRoadmapExtension(extensions[ROADMAP_EXTENSION_KEY]) || createEmptyRoadmapExtension();
        extensions[ROADMAP_EXTENSION_KEY] = roadmap;

        const sprint: RoadmapItem | null = event.meta?.sprint && typeof event.meta.sprint === 'object'
            ? cloneSerializable(event.meta.sprint)
            : null;
        if (!sprint?.id) {
            return nextState;
        }

        roadmap.sprints = Array.isArray(roadmap.sprints) ? roadmap.sprints : [];
        roadmap.sprints = roadmap.sprints.filter((entry) => entry?.id !== sprint.id);
        roadmap.sprints.push(sprint);
        if (event.meta?.sprintCatalog !== undefined) extensions.sprintCatalog = parseSprintCatalog(event.meta.sprintCatalog);

        const taskIdSet = new Set(Array.isArray(event.meta?.taskIds) ? event.meta.taskIds.map((taskId) => Number(taskId)) : []);
        board.tasks = tasks.map((task) => taskIdSet.has(Number(task?.id)) ? { ...task, sprintId: sprint.id } : task);
        return nextState;
    }
    if (event.kind.startsWith('planner.block.')) {
        const change = event.changes?.block;
        if (!change) return nextState;
        nextState.extensions = cloneSerializable(nextState.extensions || {});
        applyPlannerBlockChange(nextState, normalizeDayPlannerBlock(change.before), normalizeDayPlannerBlock(change.after));
        return nextState;
    }
    if (event.kind === 'roadmap.updated') {
        if (event.snapshot) {
            return cloneSerializable(event.snapshot);
        }
        return nextState;
    }
    return nextState;
}

export function getTimelineExtensionObject(boardData: LooseBoardData, options: { create: true }): TimelineExtension;
export function getTimelineExtensionObject(boardData: LooseBoardData | null | undefined, options?: { create?: boolean }): TimelineExtension | null;
export function getTimelineExtensionObject(boardData: LooseBoardData | null | undefined, options: { create?: boolean } = {}): TimelineExtension | null {
    const create = Boolean(options.create);
    const extensions = getBoardExtensionsObject(boardData, { create });
    if (!extensions) return null;
    const current = extensions[TIMELINE_EXTENSION_KEY];
    if (isNormalizedTimeline(current)) return current;
    const normalized = normalizeTimelineExtension(current);
    if (normalized) {
        extensions[TIMELINE_EXTENSION_KEY] = normalized;
        return normalized;
    }
    if (!create) return null;
    const created = createEmptyTimelineData();
    extensions[TIMELINE_EXTENSION_KEY] = created;
    return created;
}

export function captureTaskTimelineSnapshot(boardData: LooseBoardData | null | undefined, taskId: unknown): Task | null {
    const task = findTaskInBoardData(boardData, taskId);
    if (!task) return null;
    return normalizeTask(task, {
        fallbackAttachments: getTaskAttachments(boardData, taskId),
        includeStatusChangedAt: false,
        workflow: getWorkflow(boardData, task),
        roadmap: getRoadmapExtension(boardData)
    });
}

export function recordTaskRelationsTimelineEvent(data: BoardData, taskId: number, before: TaskRelation[]): void {
    const after = getRelations(data);
    if (areSerializableValuesEqual(before, after)) return;
    appendTimelineEvent(data, {
        kind: 'task.relations.updated', entityType: 'task', entityId: String(taskId),
        summary: `Relations updated: ${workitemLabelFor(data, taskId)}`,
        changes: { relations: { before: cloneSerializable(before), after: cloneSerializable(after) } },
        meta: { taskIds: [...new Set([...before, ...after].flatMap((relation) => [relation.sourceId, relation.targetId]))] }
    });
}

export function getBoardTimelineData(boardData: LooseBoardData | null | undefined): TimelineExtension | null {
    return getTimelineExtensionObject(boardData);
}

/** One forward replay for reports. Snapshots omit conversation/history payloads;
 * opening an observation still uses the complete standalone projection below.
 * `state` is the raw replayed state, for scans that normalize less than `snapshot`. */
export function* iterateBoardTimeline(boardData: BoardData, include: (event: TimelineEvent, index: number) => boolean = () => true, snapshotExtensions?: readonly string[]) {
    const timeline = getBoardTimelineData(boardData);
    if (!timeline?.events[0]?.snapshot?.board) return;
    let state: ReplayState | null | undefined = timeline.events[0].snapshot;
    for (let index = 0; index < timeline.events.length; index++) {
        const event = timeline.events[index];
        if (index) state = applyTimelineEventToState(state, event);
        if (!include(event, index)) continue;
        const replay = state;
        let snapshot: BoardData | undefined;
        yield { index, event, state: replay, get snapshot() {
            if (!snapshot) {
                // Metric-only consumers can omit unrelated frozen rosters, comments and attachments.
                const input = snapshotExtensions && replay ? { ...replay, extensions: Object.fromEntries(snapshotExtensions.flatMap(key => replay.extensions?.[key] === undefined ? [] : [[key, replay.extensions[key]]])) } : replay;
                snapshot = createBoardStateSnapshot(input);
                if (snapshot.extensions.project && boardData.extensions.project) snapshot.extensions.project.id = boardData.extensions.project.id;
                inheritLegacyTaskIdentities(snapshot, replay as LooseBoardData, boardData);
            }
            return snapshot;
        } };
    }
}

export function ensureBoardTimelineBaseline(boardData: LooseBoardData): TimelineExtension | null {
    const timeline = getTimelineExtensionObject(boardData, { create: true });
    if (!timeline) return null;
    if (Array.isArray(timeline.events) && timeline.events.length > 0) {
        if (!timeline.baselineEventId) {
            timeline.baselineEventId = timeline.events[0].id;
        }
        return timeline;
    }

    // Opening the same legacy file in two sessions must seed the same history
    // identity; later user events still receive unique IDs.
    const snapshot = createBoardStateSnapshot(boardData);
    const baselineEvent: TimelineEvent = {
        id: `baseline_${hashTextContent(JSON.stringify(snapshot))}`,
        at: snapshot.meta.updatedAt,
        kind: 'board.baseline',
        entityType: 'board',
        entityId: 'board',
        summary: 'Baseline snapshot created',
        snapshot
    };
    timeline.version = TIMELINE_VERSION;
    timeline.baselineEventId = baselineEvent.id;
    timeline.events = [baselineEvent];
    return timeline;
}

/** Checkpoints exclude comments, record histories, sequences and transfers: those stay canonical
 * in the current project, and an observation sees what existed at its moment. */
function applyCurrentRecordContext(snapshot: BoardData, current: LooseBoardData, events: readonly TimelineEvent[], index: number): void {
    const currentControl = current.extensions?.projectControl as ProjectControl | undefined;
    if (currentControl?.lastNumber && !snapshot.extensions.projectControl) snapshot.extensions.projectControl = { version: 3, lastNumber: currentControl.lastNumber, records: [] };
    const control = snapshot.extensions.projectControl;
    if (control) {
        control.lastNumber = Math.max(control.lastNumber, currentControl?.lastNumber || 0);
        const visible = controlReferencesThrough(events, index);
        const comments = new Map<string, typeof control.records[number]['comments']>();
        for (const { recordId, comment } of current.extensions?.controlComments as BoardData['extensions']['controlComments'] || []) comments.set(recordId, [...(comments.get(recordId) || []), comment]);
        const histories = current.extensions?.controlRecordHistory as BoardData['extensions']['controlRecordHistory'];
        for (const record of control.records) {
            const source = currentControl?.records.find((item) => item.id === record.id);
            if (!record.comments.length) record.comments = cloneSerializable((comments.get(record.id) || source?.comments || []).filter((comment) => visible.get(record.id)?.comments.has(comment.id)));
            if (!record.history.length) record.history = cloneSerializable((histories?.[record.id] || source?.history || []).filter((entry) => visible.get(record.id)?.history.has(entry.id)));
        }
    }
    const transfers = current.extensions?.projectTransfers as BoardData['extensions']['projectTransfers'];
    if (transfers && !snapshot.extensions.projectTransfers) {
        const until = Date.parse(events[index].at);
        const operations = transfers.operations.filter((operation) => Date.parse(operation.at) <= until);
        if (operations.length) snapshot.extensions.projectTransfers = { ...transfers, operations: cloneSerializable(operations) };
    }
}

export function reconstructBoardStateFromTimeline(boardData: LooseBoardData | null | undefined, eventIndex: unknown): BoardData {
    const timeline = getBoardTimelineData(boardData);
    if (!timeline || !Array.isArray(timeline.events) || timeline.events.length === 0) {
        return createBoardStateSnapshot(boardData);
    }
    const maxIndex = timeline.events.length - 1;
    const targetIndex = Math.max(0, Math.min(maxIndex, Number(eventIndex)));
    let checkpointIndex = targetIndex;
    const completeCheckpoint = (event: TimelineEvent) => event.checkpoint || (
        LEGACY_COMPLETE_SNAPSHOT_KINDS.has(event.kind)
        && Array.isArray(event.snapshot?.board?.tasks) && event.snapshot?.board?.settings && event.snapshot.extensions ? event.snapshot : undefined);
    while (checkpointIndex > 0 && !completeCheckpoint(timeline.events[checkpointIndex])) checkpointIndex--;
    const checkpoint = timeline.events[checkpointIndex].checkpoint || timeline.events[checkpointIndex].snapshot;
    let state: ReplayState | null | undefined = checkpoint
        ? cloneSerializable(checkpoint)
        : createBoardStateSnapshot(boardData);
    for (let index = checkpointIndex + 1; index <= targetIndex; index += 1) {
        state = applyTimelineEventToState(state, timeline.events[index]);
    }
    const snapshot = createBoardStateSnapshot(state);
    if (snapshot.extensions.project && boardData?.extensions?.project) {
        snapshot.extensions.project.id = (boardData.extensions.project as { id: string }).id;
    }
    inheritLegacyTaskIdentities(snapshot, state as LooseBoardData, boardData);
    // Identities are project-wide reservations, not mutable planning state.
    // Preview/restore may change membership, but must not renumber or reuse identities.
    const knownCatalog = normalizeSprintCatalog(boardData?.extensions?.sprintCatalog, getRoadmapExtension(boardData)?.sprints || [], unconvertedTimeline(boardData));
    if (knownCatalog) snapshot.extensions.sprintCatalog = normalizeSprintCatalog(knownCatalog, snapshot.extensions.roadmap?.sprints || []);
    reserveTaskIdentities(snapshot, boardData || undefined);
    if (boardData?.extensions?.projectStorage) applyCurrentRecordContext(snapshot, boardData as LooseBoardData, timeline.events, targetIndex);
    const conversations = boardData && commentsThrough(boardData, targetIndex);
    if (conversations) {
        snapshot.extensions.conversations = conversations;
        // A projected board remains self-contained and validates its publication references.
        // Persistent snapshots still strip both the timeline and conversation payloads.
        snapshot.extensions.timeline = { version: timeline.version, baselineEventId: timeline.baselineEventId, events: cloneSerializable(timeline.events.slice(0, targetIndex + 1)) };
    }
    return snapshot;
}

export function appendTimelineEvent(boardData: LooseBoardData, eventInput: TimelineEventInput | null | undefined): TimelineEvent | null {
    const timeline = ensureBoardTimelineBaseline(boardData);
    if (!timeline || !eventInput) return null;
    const rawEvent: Record<string, unknown> = {
        id: eventInput.id || createTimelineEventId(),
        at: eventInput.at || nowIso(),
        kind: eventInput.kind,
        entityType: eventInput.entityType,
        entityId: eventInput.entityId,
        summary: eventInput.summary
    };
    if (Object.prototype.hasOwnProperty.call(eventInput, 'changes')) {
        rawEvent.changes = eventInput.changes;
    }
    if (Object.prototype.hasOwnProperty.call(eventInput, 'snapshot')) {
        rawEvent.snapshot = eventInput.snapshot;
    }
    if (eventInput.checkpoint) rawEvent.checkpoint = eventInput.checkpoint;
    if (eventInput.patch) rawEvent.patch = eventInput.patch;
    if (Object.prototype.hasOwnProperty.call(eventInput, 'meta')) {
        rawEvent.meta = eventInput.meta;
    }
    const normalizedEvent = normalizeTimelineEvent(rawEvent);
    if (!normalizedEvent) return null;
    timeline.events.push(normalizedEvent);
    return normalizedEvent;
}

export function recordBoardRestoreTimelineEvent(boardData: LooseBoardData, restoredFromEvent: TimelineEvent | null | undefined): TimelineEvent | null {
    return appendTimelineEvent(boardData, {
        kind: 'board.restored',
        entityType: 'board',
        entityId: 'board',
        summary: 'Board restored from timeline',
        snapshot: createBoardStateSnapshot(boardData),
        meta: {
            fromEventId: restoredFromEvent?.id || '',
            fromTimestamp: restoredFromEvent?.at || ''
        }
    });
}

export function recordTaskTimelineEvent(boardData: LooseBoardData, beforeTask: Task | null | undefined, afterTask: Task | null | undefined): TimelineEvent | null {
    const event = buildTaskTimelineEvent(beforeTask, afterTask);
    if (!event) return null;
    if (event.changes?.status) {
        const workflow = getWorkflow(boardData, afterTask || beforeTask);
        event.meta = { ...event.meta, statusLabels: Object.fromEntries(workflow.states.map((s) => [s.id, s.name])) };
    }
    return appendTimelineEvent(boardData, event);
}
