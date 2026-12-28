import { dashboardActivityLayout } from './dashboardActivityLayout';
import { unconvertedTimeline } from './legacySequences';
import { parseHierarchyAutomations } from './hierarchyAutomations';
import { parseSprintResults } from './sprintResults';
import { parseProjectControl } from './projectControl';
import type { BoardData, BoardExtensions, BoardMeta, LooseBoardData, Task, TimelineExtension } from './types';
import { BOARD_APP_ID, BOARD_SCHEMA_VERSION, DAY_PLANNER_EXTENSION_KEY, DEFAULT_BOARD_TITLE, ROADMAP_EXTENSION_KEY, TIMELINE_EXTENSION_KEY, defaultColumns } from './constants';
import { getLegacyTaskAttachmentsFromExtensions, stripLegacyTaskAttachmentsFromExtensions } from './attachments';
import { normalizeColumns } from './board';
import { normalizeDayPlannerExtension } from './dayPlanner';
import { normalizeRoadmapExtension, roadmapTaskRefIds } from './roadmap';
import { normalizeTask } from './task';
import { migrateBoardData, migrateWorkflowTypes } from './boardMigrations';
import { isNormalizedTimeline, rememberNormalizedTimeline, normalizeTimelineExtension } from './timelineSchema';
import { normalizeTimestamp, nowIso } from './util';
import { parseTaskRelations } from '@/domain/taskRelations';
import { normalizeSprintCatalog } from '@/domain/sprintCatalog';
import { migrateProjectData, parseProjectData, syncProjectAssignments } from '@/domain/projectData';
import { validatePullRequestTimeline } from './pullRequests';
import { getWorkflow, withWorkflowReadCache, parseWorkflow, parseWorkflowTypes } from './workflow';
import { parseBoardView } from './boardView';
import { ensurePermanentTaskIdentities, reserveTaskIdentities } from './taskIdentity';
import { parsePermanentRelations } from './permanentRelations';
import { parseProjectTransfers } from './projectTransfers';
import { parseConversations } from './comments';
export { getBoardExtensionsObject, getTeamOsExtensionsObject } from './extensions';
export { areSerializableValuesEqual, cloneSerializable } from './serializable';

type LooseMeta = Partial<Record<keyof BoardMeta, unknown>>;
type LooseBoard = NonNullable<LooseBoardData['board']>;

export function hashTextContent(text: unknown): string {
    const value = String(text ?? '');
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return `h${(hash >>> 0).toString(16)}`;
}

export function normalizeBoardExtensionsValue(
    extensionsValue: unknown,
    options: { includeTimeline?: boolean; taskIds?: ReadonlySet<number>; reuseTimeline?: boolean } = {}
): BoardExtensions {
    const includeTimeline = options.includeTimeline !== false;
    const base = stripLegacyTaskAttachmentsFromExtensions(extensionsValue);
    const nextExtensions = ((base && typeof base === 'object' && !Array.isArray(base))
        ? { ...base }
        : {}) as BoardExtensions;
    let timeline: TimelineExtension | null | undefined;
    const getTimeline = () => {
        if (timeline !== undefined) return timeline;
        const value = nextExtensions.timeline;
        timeline = options.reuseTimeline && isNormalizedTimeline(value)
            ? rememberNormalizedTimeline({ ...value, events: value.events.slice() }) : normalizeTimelineExtension(value);
        return timeline;
    };
    if (nextExtensions.dashboardActivity !== undefined) nextExtensions.dashboardActivity = dashboardActivityLayout(nextExtensions.dashboardActivity);
    if (nextExtensions.hierarchyAutomations !== undefined) nextExtensions.hierarchyAutomations = parseHierarchyAutomations(nextExtensions.hierarchyAutomations);
    if (nextExtensions.sprintResults !== undefined) nextExtensions.sprintResults = parseSprintResults(nextExtensions.sprintResults);
    if (nextExtensions.project !== undefined) nextExtensions.project = parseProjectData(nextExtensions.project);
    if (nextExtensions.projectControl !== undefined) nextExtensions.projectControl = parseProjectControl(nextExtensions.projectControl);
    if (nextExtensions.permanentRelations !== undefined) nextExtensions.permanentRelations = parsePermanentRelations(nextExtensions.permanentRelations);
    if (nextExtensions.projectTransfers !== undefined) nextExtensions.projectTransfers = parseProjectTransfers(nextExtensions.projectTransfers);
    delete nextExtensions.conversationRefs;
    if (!includeTimeline) { delete nextExtensions.controlComments; delete nextExtensions.controlRecordHistory; }
    if (!includeTimeline) delete nextExtensions.conversations;
    else if (nextExtensions.conversations !== undefined || getTimeline()?.events.some((event) => event.kind === 'task.comment.published')) {
        const conversations = parseConversations(nextExtensions.conversations, nextExtensions.projectStorage ? null : getTimeline()?.events);
        if (conversations) nextExtensions.conversations = conversations;
    }
    if (nextExtensions.workflow) nextExtensions.workflow = parseWorkflow(nextExtensions.workflow);
    if (nextExtensions.functionalWorkflow !== undefined) nextExtensions.functionalWorkflow = parseWorkflow(nextExtensions.functionalWorkflow);
    if (nextExtensions.workflowTypes !== undefined) nextExtensions.workflowTypes = parseWorkflowTypes(nextExtensions.workflowTypes);
    if (nextExtensions.boardView !== undefined) nextExtensions.boardView = parseBoardView(nextExtensions.boardView, nextExtensions.workflow ? new Set(nextExtensions.workflow.states.map((state) => state.id)) : undefined, nextExtensions.functionalWorkflow ? new Set(nextExtensions.functionalWorkflow.states.map((state) => state.id)) : undefined);

    const relations = parseTaskRelations(nextExtensions.taskRelations, options.taskIds);
    if (relations?.relations.length) nextExtensions.taskRelations = relations;
    else delete nextExtensions.taskRelations;

    if (Object.prototype.hasOwnProperty.call(nextExtensions, ROADMAP_EXTENSION_KEY)) {
        const normalizedRoadmap = normalizeRoadmapExtension(nextExtensions[ROADMAP_EXTENSION_KEY]);
        if (normalizedRoadmap) {
            nextExtensions[ROADMAP_EXTENSION_KEY] = normalizedRoadmap;
        } else {
            delete nextExtensions[ROADMAP_EXTENSION_KEY];
        }
    }

    const sprintCatalog = normalizeSprintCatalog(nextExtensions.sprintCatalog, nextExtensions.roadmap?.sprints || [], unconvertedTimeline({ extensions: nextExtensions }));
    if (sprintCatalog) nextExtensions.sprintCatalog = sprintCatalog;

    if (Object.prototype.hasOwnProperty.call(nextExtensions, DAY_PLANNER_EXTENSION_KEY)) {
        const normalizedPlanner = normalizeDayPlannerExtension(nextExtensions[DAY_PLANNER_EXTENSION_KEY], options.taskIds);
        if (normalizedPlanner) {
            nextExtensions[DAY_PLANNER_EXTENSION_KEY] = normalizedPlanner;
        } else {
            delete nextExtensions[DAY_PLANNER_EXTENSION_KEY];
        }
    }

    if (!includeTimeline) {
        delete nextExtensions[TIMELINE_EXTENSION_KEY];
        return nextExtensions;
    }

    if (Object.prototype.hasOwnProperty.call(nextExtensions, TIMELINE_EXTENSION_KEY)) {
        const normalizedTimeline = getTimeline();
        if (normalizedTimeline) {
            validatePullRequestTimeline(normalizedTimeline.events);
            nextExtensions[TIMELINE_EXTENSION_KEY] = normalizedTimeline;
        } else {
            delete nextExtensions[TIMELINE_EXTENSION_KEY];
        }
    }
    return nextExtensions;
}

function migratedWorkitemStatus(input: LooseBoardData, task: import('./types').TaskInput) {
    if (task.type !== 'bug') return task;
    const workflow = getWorkflow(input, task);
    if (workflow.states.some((state) => state.id === task.status)) return task;
    const category = getWorkflow(input).states.find((state) => state.id === task.status)?.category || 'to-do';
    return { ...task, status: workflow.references[category] || workflow.entryStateId };
}

export function createBoardStateSnapshot(boardData: unknown): BoardData {
    return withWorkflowReadCache(() => {
        const input = migrateWorkflowTypes(migrateProjectData(migrateBoardData((boardData && typeof boardData === 'object' ? boardData : {}) as LooseBoardData)));
        const meta = (input.meta && typeof input.meta === 'object' ? input.meta : {}) as LooseMeta;
        const board = (input.board && typeof input.board === 'object' ? input.board : {}) as LooseBoard;
        const settings = (board.settings && typeof board.settings === 'object' ? board.settings : {}) as { title?: unknown };
        const now = nowIso();
        const roadmap = normalizeRoadmapExtension(input.extensions?.[ROADMAP_EXTENSION_KEY]);
        const roadmapRefs = roadmapTaskRefIds(roadmap);
        const normalizedColumns = input.extensions?.workflow ? getWorkflow(input).states.map((s) => ({ status: s.id, title: s.name })) : normalizeColumns(Array.isArray(board.columns) ? board.columns : defaultColumns);
        const normalizedTasks = Array.isArray(board.tasks)
            ? board.tasks.map((task) => normalizeTask(migratedWorkitemStatus(input, task), {
                fallbackAttachments: getLegacyTaskAttachmentsFromExtensions(input, task?.id),
                includeStatusChangedAt: false,
                workflow: getWorkflow(input, task),
                roadmap,
                roadmapRefs
            }))
            : [];
        const title = typeof settings.title === 'string' && settings.title.trim()
            ? settings.title.trim()
            : DEFAULT_BOARD_TITLE;

        const result: BoardData = {
            meta: {
                schemaVersion: BOARD_SCHEMA_VERSION,
                ...(meta.revision !== undefined ? { revision: Number(meta.revision) } : {}),
                appId: BOARD_APP_ID,
                createdAt: normalizeTimestamp(meta.createdAt) || now,
                updatedAt: normalizeTimestamp(meta.updatedAt) || normalizeTimestamp(meta.createdAt) || now
            },
            board: {
                columns: normalizedColumns.map((col) => ({ status: col.status, title: col.title })),
                tasks: normalizedTasks,
                settings: {
                    title
                }
            },
            extensions: normalizeBoardExtensionsValue(input.extensions, {
                includeTimeline: false,
                taskIds: new Set(normalizedTasks.map((task) => Number(task.id)))
            })
        };
        ensurePermanentTaskIdentities(result);
        syncProjectAssignments(result);
        return result;
    });
}

/** Reused between consecutive `createBoardAnalysisSnapshot` calls over one replay. */
export type BoardAnalysisCache = {
    context?: unknown[];
    roadmap?: ReturnType<typeof normalizeRoadmapExtension>;
    refs?: ReturnType<typeof roadmapTaskRefIds>;
    tasks: WeakMap<object, Task>;
    extensions?: { context: unknown[]; value: BoardExtensions };
    controlInput?: unknown;
    control?: BoardExtensions['projectControl'];
};
export const createBoardAnalysisCache = (): BoardAnalysisCache => ({ tasks: new WeakMap() });
// What workflow resolution, hierarchy and phase scope read. Everything else is left out.
const ANALYSIS_EXTENSIONS = ['workflow', 'functionalWorkflow', 'workflowTypes', ROADMAP_EXTENSION_KEY] as const;

/** A read-only board with the same workitem statuses, types, hierarchy, planning
 * references, workflows and roadmap as `createBoardStateSnapshot`, for scanning many
 * replayed states. Workitems whose saved object is unchanged since the previous call
 * (replay shares unchanged objects) are not normalized again and are shared between
 * results. Identity and assignment reconciliation, attachments and the remaining
 * extensions are omitted: present rows and contexts with `createBoardStateSnapshot`. */
export function createBoardAnalysisSnapshot(
    boardData: unknown,
    cache: BoardAnalysisCache,
    options: { includeProjectControl?: boolean } = {}
): BoardData {
    return withWorkflowReadCache(() => {
        const input = migrateWorkflowTypes(migrateProjectData(migrateBoardData((boardData && typeof boardData === 'object' ? boardData : {}) as LooseBoardData)));
        const board = (input.board && typeof input.board === 'object' ? input.board : {}) as LooseBoard;
        const extensions = (input.extensions && typeof input.extensions === 'object' ? input.extensions : {}) as Record<string, unknown>;
        const context = [input.meta?.schemaVersion, board.columns, ...ANALYSIS_EXTENSIONS.map((key) => extensions[key])];
        if (!cache.context || context.some((value, index) => value !== cache.context![index])) {
            cache.context = context;
            cache.roadmap = normalizeRoadmapExtension(extensions[ROADMAP_EXTENSION_KEY]);
            cache.refs = roadmapTaskRefIds(cache.roadmap);
            cache.tasks = new WeakMap();
        }
        const tasks = (Array.isArray(board.tasks) ? board.tasks : []).map((task) => {
            const cached = task && typeof task === 'object' ? cache.tasks.get(task) : undefined;
            if (cached) return cached;
            const normalized = normalizeTask(migratedWorkitemStatus(input, task), { includeStatusChangedAt: false, workflow: getWorkflow(input, task), roadmap: cache.roadmap, roadmapRefs: cache.refs });
            if (task && typeof task === 'object') cache.tasks.set(task, normalized);
            return normalized;
        });
        const extensionsContext = context.slice(2);
        if (!cache.extensions || extensionsContext.length !== cache.extensions.context.length || extensionsContext.some((value, index) => value !== cache.extensions!.context[index])) {
            const picked = Object.fromEntries(ANALYSIS_EXTENSIONS.filter((key) => key in extensions).map((key) => [key, extensions[key]]));
            cache.extensions = { context: extensionsContext, value: normalizeBoardExtensionsValue(picked, { includeTimeline: false }) };
        }
        let resolvedExtensions = cache.extensions.value;
        if (options.includeProjectControl) {
            const rawControl = extensions.projectControl;
            if (cache.controlInput !== rawControl) {
                cache.controlInput = rawControl;
                cache.control = rawControl !== undefined ? parseProjectControl(rawControl) : undefined;
            }
            if (cache.control !== undefined) {
                resolvedExtensions = { ...resolvedExtensions, projectControl: cache.control };
            }
        }
        const columns = input.extensions?.workflow ? getWorkflow(input).states.map((s) => ({ status: s.id, title: s.name })) : normalizeColumns(Array.isArray(board.columns) ? board.columns : defaultColumns);
        return {
            meta: { schemaVersion: BOARD_SCHEMA_VERSION, appId: BOARD_APP_ID, createdAt: '', updatedAt: '' },
            board: { columns: columns.map((col) => ({ status: col.status, title: col.title })), tasks, settings: { title: DEFAULT_BOARD_TITLE } },
            extensions: resolvedExtensions
        };
    });
}

export function serializeBoardDataFromObject(boardData: unknown, options: { reuseTimeline?: boolean } = {}): BoardData {
    return withWorkflowReadCache(() => {
        const now = nowIso();
        const input = migrateWorkflowTypes(migrateProjectData(migrateBoardData((boardData && typeof boardData === 'object' ? boardData : {}) as LooseBoardData)));
        const reservedInput = { ...input, extensions: { ...input.extensions } };
        reserveTaskIdentities(reservedInput);
        const meta = (input.meta && typeof input.meta === 'object' ? input.meta : {}) as LooseMeta;
        const board = (input.board && typeof input.board === 'object' ? input.board : {}) as LooseBoard;
        const settings = (board.settings && typeof board.settings === 'object' ? board.settings : {}) as { title?: unknown };
        const roadmap = normalizeRoadmapExtension(input.extensions?.[ROADMAP_EXTENSION_KEY]);
        const roadmapRefs = roadmapTaskRefIds(roadmap);

        const normalizedColumns = input.extensions?.workflow ? getWorkflow(input).states.map((s) => ({ status: s.id, title: s.name })) : normalizeColumns(Array.isArray(board.columns) ? board.columns : defaultColumns);
        const normalizedTasks = Array.isArray(board.tasks)
            ? board.tasks.map(task => normalizeTask(migratedWorkitemStatus(input, task), {
                fallbackAttachments: getLegacyTaskAttachmentsFromExtensions(input, task?.id),
                includeStatusChangedAt: true,
                workflow: getWorkflow(input, task),
                roadmap,
                roadmapRefs
            }))
            : [];
        const title = typeof settings.title === 'string' && settings.title.trim()
            ? settings.title.trim()
            : DEFAULT_BOARD_TITLE;

        const result: BoardData = {
            meta: {
                schemaVersion: BOARD_SCHEMA_VERSION,
                ...(meta.revision !== undefined ? { revision: Number(meta.revision) } : {}),
                appId: BOARD_APP_ID,
                createdAt: normalizeTimestamp(meta.createdAt) || now,
                updatedAt: now
            },
            board: {
                columns: normalizedColumns.map(col => ({ status: col.status, title: col.title })),
                tasks: normalizedTasks,
                settings: {
                    title
                }
            },
            extensions: normalizeBoardExtensionsValue(reservedInput.extensions, {
                reuseTimeline: options.reuseTimeline,
                taskIds: new Set(normalizedTasks.map((task) => Number(task.id)))
            })
        };
        ensurePermanentTaskIdentities(result);
        syncProjectAssignments(result);
        return result;
    });
}
