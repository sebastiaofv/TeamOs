// Deep Dashboard domain module: owns snapshot selection, overview metrics,
// planning/milestone progress, workitem statistics, control records, Sprint
// analytics, period activity transitions, and historical observation counts.

import { phaseDescendants, planningProgress } from './phaseTree';
import { controlPending, controlRecords, gateControlProgress } from './projectControl';
import { getSprintCalendarStatus } from './roadmap';
import { areSerializableValuesEqual } from './serializable';
import { createBoardAnalysisCache, createBoardAnalysisSnapshot, createBoardStateSnapshot } from './serialize';
import { getSprintCatalog } from './sprintCatalog';
import { getDependencyBlockedTaskIds } from './taskRelations';
import { applyTimelineEventToState, getBoardTimelineData, iterateBoardTimeline, reconstructBoardStateFromTimeline } from './timeline';
import type { BoardData, RoadmapItem, Task } from './types';
import { statusCategory, workflowKind, withWorkflowReadCache } from './workflow';
import { consultSprintParticipation, effectivePlanning, isPlanningUnit, workitemType } from './workitems';

export const DASHBOARD_SECTIONS = [
    'projectOverview', 'activeSprint', 'projectStatistics', 'started',
    'completedInPeriod', 'currentlyInProgress', 'openRisks', 'deliverables', 'decisions'
] as const;
export type DashboardSection = typeof DASHBOARD_SECTIONS[number];

/** Dashboard scopes are independent of Board/Table presentation filters and include archives. */
export function dashboardTasks(data: BoardData, phaseId = ''): Task[] {
    if (!phaseId) return data.board.tasks;
    const phases = phaseDescendants(data.extensions.roadmap?.phases || [], phaseId);
    return data.board.tasks.filter((task) => phases.has(effectivePlanning(data, task, 'phaseId')));
}

/** End dates include the entire UTC day. Never use today's state before the first observation. */
export function dashboardSnapshot(data: BoardData, end: string, currentDate: string) {
    if (end >= currentDate) return { data, index: null };
    const timeline = getBoardTimelineData(data);
    if (!timeline?.events[0]?.snapshot?.board || timeline.events[0].at.slice(0, 10) > end) return null;
    const index = timeline.events.findLastIndex((event) => event.at.slice(0, 10) <= end);
    if (index < 0) return null;
    const snapshot = reconstructBoardStateFromTimeline(data, index);
    return {
        data: { ...snapshot, extensions: { ...snapshot.extensions, timeline: { ...timeline, events: timeline.events.slice(0, index + 1) } } },
        index
    };
}

/** Stories and Tasks independent of a Story, matching Table's planning units. */
export function dashboardReportable(data: BoardData, task: Task): boolean {
    return workitemType(task) === 'story' || (workitemType(task) === 'task' && isPlanningUnit(data, task));
}

export function dashboardMetrics(data: BoardData, tasks: readonly Task[], asOf: string, additionalDependencies: ReadonlySet<number> = new Set()) {
    return withWorkflowReadCache(() => {
        const parents = new Set(data.board.tasks.map((task) => task.parentId));
        const leaves = tasks.filter((task) => !parents.has(task.id));
        const category = (task: Task) => statusCategory(task.status, data, task);
        const stateKey = (task: Task) => data.extensions.functionalWorkflow ? `${workflowKind(task)}:${task.status}` : task.status;
        const eligible = leaves.filter((task) => category(task) !== 'cancelled');
        const completed = eligible.filter((task) => category(task) === 'completed');
        const open = eligible.filter((task) => category(task) !== 'completed');
        const dependencies = new Set([...getDependencyBlockedTaskIds(data), ...additionalDependencies]);
        const deadlines = eligible.filter((task) => task.dueDate);
        return {
            tasks: [...tasks], leaves, eligible, completed, open,
            progress: planningProgress(tasks, data),
            inProgress: open.filter((task) => category(task) === 'in-progress'),
            pending: open.filter((task) => category(task) !== 'in-progress'),
            blocked: tasks.filter((task) => !['completed', 'cancelled'].includes(category(task)) && (task.blocked || dependencies.has(task.id))),
            overdue: deadlines.length ? open.filter((task) => task.dueDate && task.dueDate < asOf) : null,
            unassigned: eligible.filter((task) => !task.responsible),
            undated: eligible.filter((task) => !task.dueDate),
            cancelled: leaves.filter((task) => category(task) === 'cancelled'),
            states: [...new Set(tasks.map(stateKey))].map((id) => ({ id, tasks: tasks.filter((task) => stateKey(task) === id) })),
            types: (['story', 'task', 'bug', 'epic'] as const).map((type) => ({ type, tasks: tasks.filter((task) => workitemType(task) === type) })),
            team: [...new Set(tasks.map((task) => task.responsible))].sort().map((name) => {
                const members = tasks.filter((task) => task.responsible === name);
                return {
                    name, tasks: members,
                    completed: members.filter((task) => category(task) === 'completed'),
                    inProgress: members.filter((task) => category(task) === 'in-progress'),
                    pending: members.filter((task) => !['completed', 'cancelled', 'in-progress'].includes(category(task)))
                };
            })
        };
    });
}

export function dashboardPlanning(data: BoardData, phaseId: string, asOf: string) {
    const tasks = dashboardTasks(data, phaseId);
    const allowedPhases = phaseId ? phaseDescendants(data.extensions.roadmap?.phases || [], phaseId) : null;
    const group = (kind: 'phases' | 'milestones', item: RoadmapItem) => {
        const descendants = kind === 'phases' ? phaseDescendants(data.extensions.roadmap?.phases || [], item.id) : null;
        const members = tasks.filter((task) => kind === 'phases'
            ? descendants!.has(effectivePlanning(data, task, 'phaseId'))
            : effectivePlanning(data, task, 'milestoneId') === item.id);
        const progress = planningProgress(members, data);
        const end = kind === 'phases' ? item.endDate : item.dueDate;
        return {
            kind, item, tasks: members, progress,
            current: kind === 'phases' && Boolean(item.startDate && end && item.startDate <= asOf && asOf <= end),
            executing: kind === 'phases' && members.some((task) => statusCategory(task.status, data, task) === 'in-progress'),
            overdue: end && progress.percent !== null ? end < asOf && progress.percent < 100 : null
        };
    };
    return [
        ...(data.extensions.roadmap?.phases || []).filter((item) => !allowedPhases || allowedPhases.has(item.id)).map((item) => group('phases', item)),
        ...(data.extensions.roadmap?.milestones || []).filter((item) => !phaseId || tasks.some((task) => effectivePlanning(data, task, 'milestoneId') === item.id)).map((item) => group('milestones', item))
    ];
}

export function dashboardOverviewPlanning(data: BoardData, phaseId: string, end: string) {
    const scoped = new Set(dashboardTasks(data, phaseId).map((task) => task.id));
    const planning = dashboardPlanning(data, '', end)
        .filter((group) => !phaseId || (group.kind === 'phases'
            ? phaseDescendants(data.extensions.roadmap?.phases || [], group.item.id).has(phaseId) || phaseDescendants(data.extensions.roadmap?.phases || [], phaseId).has(group.item.id)
            : group.tasks.some((task) => scoped.has(task.id))))
        .map((original) => {
            const tasks = original.tasks.filter((task) => scoped.has(task.id));
            const group = { ...original, tasks, progress: planningProgress(tasks, data) };
            const ids = group.kind === 'phases' ? phaseDescendants(data.extensions.roadmap?.phases || [], group.item.id) : new Set([group.item.id]);
            const percent = gateControlProgress(data, group.kind, ids, group.progress.percent);
            const pendingDeliverable = controlRecords(data).some((record) => record.kind === 'deliverables' && record.status !== 'accepted' && record.related[group.kind === 'phases' ? 'phaseIds' : 'milestoneIds'].some((id) => ids.has(id)));
            const open = group.progress.eligible > group.progress.completed || pendingDeliverable || (group.kind === 'milestones' && group.progress.percent === null);
            const date = group.kind === 'phases' ? group.item.endDate : group.item.dueDate;
            return { ...group, progress: { ...group.progress, percent }, open, overdue: Boolean(date && date < end && open) };
        });
    const phases = planning
        .filter((group) => group.kind === 'phases' && !group.item.parentId && group.item.startDate && group.item.startDate <= end && group.open)
        .sort((a, b) => a.item.startDate!.localeCompare(b.item.startDate!));
    const milestones = planning
        .filter((group) => group.kind === 'milestones' && group.open && group.item.dueDate)
        .sort((a, b) => a.item.dueDate!.localeCompare(b.item.dueDate!));
    const next = milestones.find((group) => group.item.dueDate! >= end);
    return { phases, milestones: [...milestones.filter((group) => group.overdue), ...(next ? [next] : [])] };
}

export function dashboardStatistics(data: BoardData, phaseId: string) {
    const tasks = dashboardTasks(data, phaseId);
    return (['story', 'task', 'bug'] as const).map((type) => {
        const members = tasks.filter((task) => workitemType(task) === type && (type !== 'task' || isPlanningUnit(data, task)));
        return {
            type,
            tasks: members,
            categories: (['completed', 'in-progress', 'pending', 'cancelled'] as const).map((category) => ({
                category,
                tasks: members.filter((task) => {
                    const actual = statusCategory(task.status, data, task);
                    return category === 'pending' ? actual === 'backlog' || actual === 'to-do' : actual === category;
                })
            }))
        };
    });
}

export function dashboardControl(data: BoardData, phaseId: string, start: string, end: string) {
    const phases = phaseId ? phaseDescendants(data.extensions.roadmap?.phases || [], phaseId) : null;
    const records = controlRecords(data).filter((record) => record.createdAt.slice(0, 10) <= end && (!phases || record.related.phaseIds.some((id) => phases.has(id))));
    return {
        risks: records.filter((record) => record.kind === 'risks' && record.status !== 'closed'),
        decisions: records.filter((record) => record.kind === 'decisions' && controlPending(record)),
        deliverables: records.filter((record) => record.kind === 'deliverables' && (controlPending(record) || Boolean(record.deliveredDate && record.deliveredDate >= start && record.deliveredDate <= end)))
    };
}

/** Participation is evidence of membership, never a frozen Sprint closure result. */
export function dashboardSprints(data: BoardData, phaseId: string, asOf: string) {
    const catalog = getSprintCatalog(data);
    return (data.extensions.roadmap?.sprints || []).map((item) => {
        const participation = consultSprintParticipation(data, item.id);
        const tasks = dashboardTasks(participation.boardData, phaseId);
        const metrics = dashboardMetrics(participation.boardData, tasks, asOf);
        const units = tasks.filter((task) => isPlanningUnit(participation.boardData, task) && statusCategory(task.status, participation.boardData, task) !== 'cancelled');
        const completeUnits = units.filter((task) => statusCategory(task.status, participation.boardData, task) === 'completed').length;
        return {
            item,
            number: catalog.entries.find((entry) => entry.sprintId === item.id)?.number,
            status: getSprintCalendarStatus(item, asOf),
            data: participation.boardData,
            tasks,
            metrics,
            units,
            unitProgress: units.length ? completeUnits / units.length * 100 : null
        };
    });
}

/** One shared workflow-cached overview pass replacing 6 independent component-level calls. */
export function buildDashboardOverviewReport({
    data,
    phaseId,
    start,
    end,
    dependencyBlockedIds
}: {
    data: BoardData;
    phaseId: string;
    start: string;
    end: string;
    dependencyBlockedIds: ReadonlySet<number>;
}) {
    return withWorkflowReadCache(() => {
        const tasks = dashboardTasks(data, phaseId);
        const metrics = dashboardMetrics(data, tasks, end, dependencyBlockedIds);
        const planning = dashboardOverviewPlanning(data, phaseId, end);
        const statistics = dashboardStatistics(data, phaseId);
        const current = tasks.filter((task) => dashboardReportable(data, task) && statusCategory(task.status, data, task) === 'in-progress');
        const controls = dashboardControl(data, phaseId, start, end);
        const sprints = dashboardSprints(data, phaseId, end).filter(
            (sprint) => sprint.status === 'active' && (!phaseId || sprint.tasks.length || sprint.item.parentId === phaseId)
        );
        return { metrics, planning, statistics, current, controls, sprints };
    });
}

const NON_METRIC_TASK_FIELDS = new Set([
    'title', 'description', 'assignees', 'responsible', 'tags', 'blocked', 'blockerReason',
    'checklist', 'attachments', 'archived', 'dueDate', 'priority', 'effort', 'storyPoints',
    'pullRequests', 'objective', 'scope', 'businessValue', 'acceptanceCriteria',
    'stepsToReproduce', 'expectedResult', 'actualResult', 'severity', 'environment', 'acceptance'
]);

function historyCounts(data: BoardData, phaseId: string) {
    const tasks = dashboardTasks(data, phaseId);
    const parents = new Set(data.board.tasks.map((task) => task.parentId));
    let completed = 0, open = 0;
    for (const task of tasks) {
        if (parents.has(task.id)) continue;
        const category = statusCategory(task.status, data, task);
        if (category === 'completed') completed++;
        else if (category !== 'cancelled') open++;
    }
    return { completed, open, percent: planningProgress(tasks, data).percent };
}

/** The visible history table needs counts, not E copies of all N workitems.
 * Canonical positions remain available for full historical navigation. */
export function dashboardHistorySummary(data: BoardData, phaseId: string, from: string, to: string) {
    return withWorkflowReadCache(() => {
        const rows: { index: number; at: string; completed: number; open: number; percent: number | null }[] = [];
        let counts: Pick<typeof rows[number], 'completed' | 'open' | 'percent'> | undefined;
        let dirty = true;
        const analysis = createBoardAnalysisCache();
        for (const point of iterateBoardTimeline(data)) {
            const event = point.event;
            if (!(event.kind === 'task.updated' && !event.snapshot && !event.checkpoint && event.changes && Object.keys(event.changes).every((field) => NON_METRIC_TASK_FIELDS.has(field)))) dirty = true;
            const date = event.at.slice(0, 10);
            if ((from && date < from) || (to && date > to)) continue;
            if (!counts || dirty) {
                counts = historyCounts(createBoardAnalysisSnapshot(point.state, analysis), phaseId);
                dirty = false;
            }
            rows.push({ index: point.index, at: event.at, ...counts });
        }
        return rows;
    });
}

const PERIOD_TRANSITION_KINDS = new Set(['task.status.changed', 'task.updated', 'task.created', 'board.workitems.updated']);
const taskKey = (task: Task) => `${task.id}\u0000${task.createdAt}`;
function tasksByKey(tasks: Task[]) {
    const rows = new Map<string, Task>();
    for (const task of tasks) if (!rows.has(taskKey(task))) rows.set(taskKey(task), task);
    return rows;
}

type ReplayBoard = NonNullable<ReturnType<typeof applyTimelineEventToState>>;
type RawTask = { id?: unknown; createdAt?: unknown; status?: unknown; type?: unknown };
const STATUS_INPUTS = ['workflow', 'functionalWorkflow', 'workflowTypes'] as const;
const rawTasks = (state: ReplayBoard) => (Array.isArray(state.board?.tasks) ? state.board.tasks : []) as RawTask[];
const rawKey = (task: RawTask) => `${String(task?.id)}\u0000${String(task?.createdAt)}`;

function mayChangeStatuses(before: ReplayBoard, after: ReplayBoard): boolean {
    if (before === after) return false;
    if ((before.meta as { schemaVersion?: unknown } | undefined)?.schemaVersion !== (after.meta as { schemaVersion?: unknown } | undefined)?.schemaVersion) return true;
    for (const key of STATUS_INPUTS) {
        const a = before.extensions?.[key], b = after.extensions?.[key];
        if (a !== b && !areSerializableValuesEqual(a, b)) return true;
    }
    const previous = rawTasks(before), next = rawTasks(after);
    if (previous === next) return false;
    const rows = new Map<string, RawTask>();
    for (const task of previous) if (!rows.has(rawKey(task))) rows.set(rawKey(task), task);
    return next.some((task) => {
        const old = rows.get(rawKey(task));
        return old !== task && (!old || old.status !== task?.status || old.type !== task?.type);
    });
}

/** Count actual status changes, not baseline contents, workflow edits, or restores. */
export function dashboardPeriodWorkitems(source: BoardData, endData: BoardData, phaseId: string, start: string, end: string) {
    return withWorkflowReadCache(() => {
        const timeline = getBoardTimelineData(source);
        const result = {
            started: [] as Task[],
            completed: [] as Task[],
            availableFrom: timeline?.events[0]?.at.slice(0, 10) || null,
            available: Boolean(timeline?.events[0]?.snapshot?.board),
            contexts: new Map<number, BoardData>()
        };
        if (!result.available || !timeline) return result;
        const started = new Map<number, Task>();
        const completed = new Map<number, Task>();
        let replay: Parameters<typeof applyTimelineEventToState>[0] = timeline.events[0].snapshot;
        const analysis = createBoardAnalysisCache();
        let previousState = replay;
        let previous: { data: BoardData; rows?: Map<string, Task> } | undefined;
        let previousIsBaseline = true;
        const inScope = (data: BoardData) => {
            if (!phaseId) return () => true;
            const phases = phaseDescendants(data.extensions.roadmap?.phases || [], phaseId);
            return (task: Task) => phases.has(effectivePlanning(data, task, 'phaseId'));
        };
        const detail = new Map<number, NonNullable<typeof replay>>();
        for (let index = 1; index < timeline.events.length; index++) {
            const event = timeline.events[index];
            const date = event.at.slice(0, 10);
            replay = applyTimelineEventToState(replay, event) || replay;
            const transition = date >= start && date <= end && PERIOD_TRANSITION_KINDS.has(event.kind)
                && (event.kind === 'task.created' || previousIsBaseline || !previousState || !replay || mayChangeStatuses(previousState, replay));
            let next: BoardData | undefined;
            if (transition) {
                previous ??= { data: previousIsBaseline ? reconstructBoardStateFromTimeline(source, 0) : createBoardAnalysisSnapshot(previousState, analysis) };
                const before = previous.data;
                const beforeRows = previous.rows ??= tasksByKey(before.board.tasks);
                const after = next = createBoardAnalysisSnapshot(replay, analysis);
                const scoped = inScope(after);
                for (const task of after.board.tasks) {
                    const old = beforeRows.get(taskKey(task));
                    if ((!old && event.kind !== 'task.created') || old?.status === task.status) continue;
                    if (!scoped(task) || !dashboardReportable(after, task)) continue;
                    const beforeCategory = old ? statusCategory(old.status, before, old) : null;
                    const afterCategory = statusCategory(task.status, after, task);
                    if (beforeCategory === afterCategory) continue;
                    if (afterCategory === 'in-progress') started.set(task.id, task);
                    if (afterCategory === 'completed') completed.set(task.id, task);
                }
            }
            if (date <= end && (started.size > 0 || completed.size > 0) && replay) {
                for (const task of replay.board?.tasks || []) {
                    if (started.has(task.id as number) || completed.has(task.id as number)) detail.set(task.id as number, replay);
                }
            }
            previousState = replay;
            previous = next && { data: next };
            previousIsBaseline = false;
        }
        const latest = new Map<object, BoardData>();
        for (const [id, state] of detail) {
            let snapshot = latest.get(state);
            if (!snapshot) latest.set(state, snapshot = createBoardStateSnapshot(state));
            for (const task of snapshot.board.tasks) {
                if (task.id !== id) continue;
                if (started.has(id)) started.set(id, task);
                if (completed.has(id)) completed.set(id, task);
            }
            result.contexts.set(id, snapshot);
        }
        const endRows = tasksByKey(endData.board.tasks);
        const endScope = new Set(dashboardTasks(endData, phaseId).map((row) => row.id));
        const rows = (members: Map<number, Task>) => [...members.values()].flatMap((task) => {
            const atEnd = endRows.get(taskKey(task));
            if (atEnd && !endScope.has(atEnd.id)) return [];
            return [atEnd || task];
        });
        result.started = rows(started);
        result.completed = rows(completed);
        return result;
    });
}

/** Changes are evidenced by consecutive saved states during the planned Sprint dates. */
export function dashboardSprintScopeChanges(data: BoardData, sprintId: string, phaseId = '') {
    return withWorkflowReadCache(() => {
        const sprint = data.extensions.roadmap?.sprints.find((item) => item.id === sprintId);
        const changes: { at: string; kind: 'added' | 'removed'; tasks: Task[]; data: BoardData }[] = [];
        if (!sprint?.startDate || !sprint.endDate) return changes;
        const analysis = createBoardAnalysisCache();
        const members = (board: BoardData) => {
            const phases = phaseId ? phaseDescendants(board.extensions.roadmap?.phases || [], phaseId) : null;
            return board.board.tasks.filter((task) => task.sprintId === sprintId && (!phases || phases.has(effectivePlanning(board, task, 'phaseId'))));
        };
        const sprintIds = (board: BoardData) => new Set(board.board.tasks.filter((task) => task.sprintId === sprintId).map((task) => task.id));
        let previousPoint: { snapshot: BoardData; state: unknown } | undefined;
        let previousBoard: BoardData | undefined;
        for (const point of iterateBoardTimeline(data)) {
            const { event, index } = point;
            let afterBoard: BoardData | undefined;
            if (previousPoint && event.at.slice(0, 10) >= sprint.startDate && event.at.slice(0, 10) <= sprint.endDate) {
                const before = previousBoard ??= createBoardAnalysisSnapshot(previousPoint.state, analysis);
                const after = afterBoard = createBoardAnalysisSnapshot(point.state, analysis);
                const beforeIds = sprintIds(before), afterIds = sprintIds(after);
                const added = new Set(members(after).filter((task) => !beforeIds.has(task.id)).map((task) => task.id));
                const removed = new Set(members(before).filter((task) => !afterIds.has(task.id)).map((task) => task.id));
                if (added.size) changes.push({ at: event.at, kind: 'added', tasks: members(point.snapshot).filter((task) => added.has(task.id)), get data() { return reconstructBoardStateFromTimeline(data, index); } });
                if (removed.size) changes.push({ at: event.at, kind: 'removed', tasks: members(previousPoint.snapshot).filter((task) => removed.has(task.id)), get data() { return reconstructBoardStateFromTimeline(data, index - 1); } });
            }
            previousPoint = point;
            previousBoard = afterBoard;
        }
        return changes;
    });
}
