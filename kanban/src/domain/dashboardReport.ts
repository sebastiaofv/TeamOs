// Deep Dashboard domain module: owns snapshot selection, overview metrics,
// planning/milestone progress, workitem statistics, control records, Sprint
// analytics, period activity transitions, and historical observation counts.

import { phaseDescendants, planningProgress } from './phaseTree';
import { controlPending, controlRecords, gateControlProgress } from './projectControl';
import { getSprintCalendarStatus, getSprintStatus } from './roadmap';
import { areSerializableValuesEqual } from './serializable';
import { createBoardAnalysisCache, createBoardAnalysisSnapshot, createBoardStateSnapshot } from './serialize';
import { getSprintCatalog } from './sprintCatalog';
import { developmentCompleted, sprintPointSummary } from './sprintResults';
import { getDependencyBlockedTaskIds } from './taskRelations';
import { applyTimelineEventToState, getBoardTimelineData, iterateBoardTimeline, reconstructBoardStateFromTimeline } from './timeline';
import type { BoardData, RoadmapItem, Task, TimelineEvent } from './types';
import { defaultWorkflow, WORKFLOW_CATEGORIES, statusCategory, workflowKind, withWorkflowReadCache } from './workflow';
import { consultSprintParticipation, effectivePlanning, isPlanningUnit, transferDescendants, workitemProgress, workitemType } from './workitems';

export { DASHBOARD_WIDGETS as DASHBOARD_SECTIONS, type DashboardWidget as DashboardSection } from './dashboardActivityLayout';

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
    // Legacy snapshots have no lifecycle status. Import normalization uses today,
    // but historical consultation must infer that status at the selected end date.
    const events = timeline.events.slice(0, index + 1);
    for (const sprint of snapshot.extensions.roadmap?.sprints || []) {
        const event = events.findLast((entry) => entry.meta?.sprint?.id === sprint.id || entry.snapshot?.extensions?.roadmap?.sprints?.some((item) => item.id === sprint.id));
        const recorded = event?.meta?.sprint?.id === sprint.id ? event.meta.sprint : event?.snapshot?.extensions?.roadmap?.sprints?.find((item) => item.id === sprint.id);
        if (recorded && !recorded.status) sprint.status = getSprintCalendarStatus(sprint, end);
    }
    return {
        data: { ...snapshot, extensions: { ...snapshot.extensions, timeline: { ...timeline, events: timeline.events.slice(0, index + 1) } } },
        index
    };
}

/** User Stories, Bugs and independent Tasks; children never duplicate their parent. */
export function dashboardReportable(data: BoardData, task: Task): boolean {
    return ['story', 'bug'].includes(workitemType(task)) || (workitemType(task) === 'task' && isPlanningUnit(data, task));
}

export function dashboardInProgress(data: BoardData) {
    return dashboardTasks(data).filter((task) => dashboardReportable(data, task) && statusCategory(task.status, data, task) === 'in-progress');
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
    return withWorkflowReadCache(() => {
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
                const open = (group.kind === 'phases' && group.progress.associated === 0) || group.progress.eligible > group.progress.completed || pendingDeliverable || (group.kind === 'milestones' && group.progress.percent === null);
                const date = group.kind === 'phases' ? group.item.endDate : group.item.dueDate;
                return { ...group, progress: { ...group.progress, percent }, open, overdue: Boolean(date && date < end && open) };
            });
        const phases = planning
            .filter((group) => group.kind === 'phases' && !group.item.parentId)
            .map((group) => {
                const started = group.tasks.some((task) => ['in-progress', 'testing', 'completed'].includes(statusCategory(task.status, data, task)));
                return { ...group, started, situation: group.progress.percent === 100 ? 'completed' as const : group.overdue ? 'overdue' as const : !started && Boolean(group.item.startDate && group.item.startDate < end) ? 'late' as const : 'onTarget' as const };
            })
            .sort((a, b) => (a.item.startDate || '').localeCompare(b.item.startDate || '') || a.item.id.localeCompare(b.item.id));
        const milestones = planning
            .filter((group) => group.kind === 'milestones')
            .sort((a, b) => (a.item.dueDate || '9999').localeCompare(b.item.dueDate || '9999') || a.item.id.localeCompare(b.item.id));
        return { phases, milestones };
    });
}

const MILESTONE_PROGRESS_TASK_FIELDS = new Set(['status', 'type', 'parentId', 'milestoneId', 'milestoneMode', 'phaseId', 'phaseMode']);
const MILESTONE_PATCH_TARGETS = new Set(['workitems', 'workflow', 'roadmap.milestones', 'roadmap.phases', 'projectControl.records', 'extensions']);
function mayAffectMilestoneCompletion(event: TimelineEvent, index: number): boolean {
    if (index === 0 || event.snapshot?.board || event.checkpoint) return true;
    if (event.kind === 'task.status.changed' || event.kind === 'task.created' || event.kind === 'task.deleted') return true;
    if (event.kind === 'task.updated' && event.changes) {
        const fields = Object.keys(event.changes);
        if (fields.length > 0) return fields.some((field) => MILESTONE_PROGRESS_TASK_FIELDS.has(field));
    }
    if (
        event.kind === 'roadmap.updated'
        || event.kind === 'workflow.updated'
        || event.kind === 'board.workitems.updated'
        || event.kind === 'board.restored'
        || event.kind === 'board.reconciled'
        || event.kind === 'board.project.updated'
        || event.kind.startsWith('board.control.')
        || event.kind.startsWith('control.')
    ) return true;
    return Boolean(event.patch?.some((op) => MILESTONE_PATCH_TARGETS.has(op.at)));
}

/** Completion dates come from recorded progress transitions, never the planned due date.
 * A completed baseline has an unknown completion date until it reopens and completes again. */
export function dashboardMilestones(data: BoardData, end: string, milestones = dashboardOverviewPlanning(data, '', end).milestones) {
    return withWorkflowReadCache(() => {
        const completed = milestones.filter((group) => group.progress.percent === 100);
        const delayed = milestones.filter((group) => group.progress.percent !== 100 && group.overdue);
        const remaining = milestones.filter((group) => group.progress.percent !== 100);
        const completedIds = new Set(completed.map((group) => group.item.id));
        const completedAt = new Map<string, string>();
        let previous = new Set<string>();
        if (completedIds.size) {
            const analysis = createBoardAnalysisCache();
            for (const observation of iterateBoardTimeline(data, (event, index) => event.at.slice(0, 10) <= end && mayAffectMilestoneCompletion(event, index))) {
                // Use cached analysis snapshots (reusing unchanged tasks/roadmap/control)
                // and O(N) parent/deliverable lookups instead of O(N^2) per-task parent scans.
                const { event, index } = observation;
                const snapshot = createBoardAnalysisSnapshot(observation.state, analysis, { includeProjectControl: true });
                const tasks = snapshot.board.tasks;
                const taskById = new Map<number, Task>();
                const parentIds = new Set<number | null | undefined>();
                for (const task of tasks) {
                    if (!taskById.has(task.id)) taskById.set(task.id, task);
                    if (task.parentId != null) parentIds.add(task.parentId);
                }
                const resolvedMilestone = new Map<number, string>();
                const effectiveMilestone = (task: Task): string => {
                    const cached = resolvedMilestone.get(task.id);
                    if (cached !== undefined) return cached;
                    const seen = new Set<number>();
                    let current: Task | undefined = task;
                    let result = '';
                    while (current && !seen.has(current.id)) {
                        seen.add(current.id);
                        if (current.milestoneMode !== 'inherit') {
                            result = current.milestoneMode === 'none' ? '' : current.milestoneId || '';
                            break;
                        }
                        current = current.parentId == null ? undefined : taskById.get(current.parentId);
                    }
                    resolvedMilestone.set(task.id, result);
                    return result;
                };
                const pendingDeliverableMilestones = new Set<string>();
                for (const record of controlRecords(snapshot)) {
                    if (record.kind === 'deliverables' && record.status !== 'accepted') {
                        for (const id of record.related.milestoneIds) pendingDeliverableMilestones.add(id);
                    }
                }
                const counts = new Map<string, { eligible: number; completed: number }>();
                for (const task of tasks) {
                    if (parentIds.has(task.id)) continue;
                    const id = effectiveMilestone(task);
                    if (!completedIds.has(id)) continue;
                    const category = statusCategory(task.status, snapshot, task);
                    if (category === 'cancelled') continue;
                    let entry = counts.get(id);
                    if (!entry) { entry = { eligible: 0, completed: 0 }; counts.set(id, entry); }
                    entry.eligible += 1;
                    if (category === 'completed') entry.completed += 1;
                }
                const current = new Set<string>();
                for (const item of snapshot.extensions.roadmap?.milestones || []) {
                    if (!completedIds.has(item.id) || pendingDeliverableMilestones.has(item.id)) continue;
                    const entry = counts.get(item.id);
                    if (entry && entry.eligible > 0 && entry.completed === entry.eligible) current.add(item.id);
                }
                for (const id of completedIds) {
                    if (!current.has(id)) completedAt.delete(id);
                    else if (index > 0 && !previous.has(id)) completedAt.set(id, event.at);
                }
                previous = current;
            }
        }
        const latest = completed.filter((group) => completedAt.has(group.item.id))
            .sort((a, b) => completedAt.get(b.item.id)!.localeCompare(completedAt.get(a.item.id)!) || a.item.id.localeCompare(b.item.id))[0];
        const age = latest ? (Date.parse(end) - Date.parse(completedAt.get(latest.item.id)!.slice(0, 10))) / 86_400_000 : Infinity;
        const next = remaining.find((group) => !group.overdue);
        const relevant = new Set([...delayed.map((group) => group.item.id),
            ...(latest && age >= 0 && age <= 10 ? [latest.item.id] : []), ...(next ? [next.item.id] : [])]);
        return { summary: { completed: completed.length, delayed: delayed.length, remaining: remaining.length },
            visible: milestones.filter((group) => relevant.has(group.item.id)) };
    });
}

export function dashboardStatistics(data: BoardData, phaseId: string) {
    return withWorkflowReadCache(() => {
        const tasks = dashboardTasks(data, phaseId);
        return (['story', 'task', 'bug'] as const).map((type) => {
            const members = tasks.filter((task) => workitemType(task) === type && (type !== 'task' || isPlanningUnit(data, task)));
            return {
                type,
                tasks: members,
                states: WORKFLOW_CATEGORIES.map((category) => ({
                    id: category,
                    category,
                    color: defaultWorkflow().states.find((state) => state.category === category)!.color,
                    tasks: members.filter((task) => statusCategory(task.status, data, task) === category)
                }))
            };
        });
    });
}

/** Active at the report end or closed within the inclusive period. Closure data preserves the final roster and metrics. */
export function dashboardActiveSprints(data: BoardData, end: string, start = end) {
    return withWorkflowReadCache(() => dashboardSprints(data, '', end).filter((sprint) => {
        const status = getSprintStatus(sprint.item, end);
        if (status === 'active') return true;
        const closure = data.extensions.sprintResults?.closures.find((entry) => entry.sprintId === sprint.item.id);
        // Legacy Sprints without closure observations retain their calendar completion date.
        const completedOn = closure?.closedAt.slice(0, 10) || sprint.item.endDate;
        return status === 'done' && Boolean(completedOn && completedOn >= start && completedOn <= end);
    }).map((sprint) => {
        const closed = getSprintStatus(sprint.item, end) === 'done';
        const units = sprint.tasks.filter((task) => isPlanningUnit(sprint.data, task) && statusCategory(task.status, sprint.data, task) !== 'cancelled');
        const completed = units.filter((task) => statusCategory(task.status, sprint.data, task) === 'completed');
        const points = sprintPointSummary(data, sprint.item.id);
        const completedPoints = data.board.tasks.filter((task) => task.sprintId === sprint.item.id && developmentCompleted(data, task)).reduce((sum, task) => sum + (task.storyPoints ?? 0), 0);
        return {
            ...sprint,
            units,
            stories: sprint.tasks.filter((task) => workitemType(task) === 'story'),
            closed,
            points: { ...points, completed: closed && points.completed !== null ? points.completed : completedPoints },
            percent: units.length ? completed.length / units.length * 100 : null,
            overdue: Boolean(sprint.item.endDate && sprint.item.endDate < end)
        };
    }));
}

export function dashboardEpics(data: BoardData) {
    return withWorkflowReadCache(() => data.board.tasks
        .filter((task) => workitemType(task) === 'epic' && ['in-progress', 'testing', 'completed'].includes(statusCategory(task.status, data, task)))
        .map((task) => {
            const units = transferDescendants(data, task.id).filter((child) => isPlanningUnit(data, child));
            return {
                task,
                progress: workitemProgress(data, task.id),
                points: {
                    total: units.reduce((sum, child) => sum + (child.storyPoints ?? 0), 0),
                    completed: units.filter((child) => developmentCompleted(data, child)).reduce((sum, child) => sum + (child.storyPoints ?? 0), 0)
                }
            };
        }));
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
        const createdInPeriod = (context: BoardData) => dashboardTasks(context, phaseId).filter((task) => workitemType(task) === 'story' && task.createdAt.slice(0, 10) >= start && task.createdAt.slice(0, 10) <= end);
        const created = new Map(createdInPeriod(endData).map((task) => [task.id, task]));
        const result = {
            created: [...created.values()],
            testing: [] as Task[],
            startedAt: new Map<number, string>(),
            completedAt: new Map<number, string>(),
            testingAt: new Map<number, string>(),
            started: [] as Task[],
            completed: [] as Task[],
            availableFrom: timeline?.events[0]?.at.slice(0, 10) || null,
            available: Boolean(timeline?.events[0]?.snapshot?.board),
            contexts: new Map<number, BoardData>()
        };
        if (!result.available || !timeline) return result;
        const started = new Map<number, Task>();
        const completed = new Map<number, Task>();
        const testing = new Map<number, Task>();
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
        if (timeline.events[0].at.slice(0, 10) <= end) {
            const baseline = reconstructBoardStateFromTimeline(source, 0);
            previous = { data: baseline };
            for (const task of createdInPeriod(baseline)) {
                created.set(task.id, task); result.contexts.set(task.id, baseline);
            }
        }
        for (let index = 1; index < timeline.events.length; index++) {
            const event = timeline.events[index];
            const date = event.at.slice(0, 10);
            replay = applyTimelineEventToState(replay, event) || replay;
            const transition = date >= start && date <= end && PERIOD_TRANSITION_KINDS.has(event.kind)
                && (event.kind === 'task.created' || previousIsBaseline || !previousState || !replay || mayChangeStatuses(previousState, replay));
            let next: BoardData | undefined;
            const hasUncapturedCreatedStory = date <= end && replay !== previousState && Boolean(replay?.board?.tasks?.some((task) => {
                const raw = task as RawTask;
                return raw?.type === 'story' && typeof raw.id === 'number' && !created.has(raw.id)
                    && typeof raw.createdAt === 'string' && raw.createdAt.slice(0, 10) >= start && raw.createdAt.slice(0, 10) <= end;
            }));
            if (hasUncapturedCreatedStory) {
                next = createBoardAnalysisSnapshot(replay, analysis);
                for (const task of createdInPeriod(next)) created.set(task.id, task);
            }
            if (transition) {
                previous ??= { data: previousIsBaseline ? reconstructBoardStateFromTimeline(source, 0) : createBoardAnalysisSnapshot(previousState, analysis) };
                const before = previous.data;
                const beforeRows = previous.rows ??= tasksByKey(before.board.tasks);
                const after = next ??= createBoardAnalysisSnapshot(replay, analysis);
                const scoped = inScope(after);
                for (const task of after.board.tasks) {
                    const old = beforeRows.get(taskKey(task));
                    if ((!old && event.kind !== 'task.created') || old?.status === task.status) continue;
                    if (!scoped(task) || !dashboardReportable(after, task)) continue;
                    const beforeCategory = old ? statusCategory(old.status, before, old) : null;
                    const afterCategory = statusCategory(task.status, after, task);
                    if (beforeCategory === afterCategory) continue;
                    if (['in-progress', 'testing'].includes(afterCategory) && !['in-progress', 'testing'].includes(beforeCategory || '')) {
                        started.set(task.id, task);
                        if (!result.startedAt.has(task.id)) result.startedAt.set(task.id, event.at);
                    }
                    if (afterCategory === 'testing') {
                        testing.set(task.id, task);
                        if (!result.testingAt.has(task.id)) result.testingAt.set(task.id, event.at);
                    }
                    if (afterCategory === 'completed') {
                        completed.set(task.id, task);
                        if (!result.completedAt.has(task.id)) result.completedAt.set(task.id, event.at);
                    }
                }
            }
            if (date <= end && replay !== previousState && (created.size > 0 || started.size > 0 || completed.size > 0 || testing.size > 0) && replay) {
                for (const task of replay.board?.tasks || []) {
                    if (created.has(task.id as number) || started.has(task.id as number) || completed.has(task.id as number) || testing.has(task.id as number)) detail.set(task.id as number, replay);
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
                if (created.has(id)) created.set(id, task);
                if (testing.has(id)) testing.set(id, task);
                if (started.has(id)) started.set(id, task);
                if (completed.has(id)) completed.set(id, task);
            }
            result.contexts.set(id, snapshot);
        }
        const endRows = tasksByKey(endData.board.tasks), currentRows = tasksByKey(source.board.tasks);
        const endScope = new Set(dashboardTasks(endData, phaseId).map((row) => row.id));
        const currentScope = new Set(dashboardTasks(source, phaseId).map((row) => row.id));
        const rows = (members: Map<number, Task>, context = endData) => [...members.values()].flatMap((task) => {
            const atEnd = (context === endData ? endRows : currentRows).get(taskKey(task));
            if (atEnd && (!dashboardReportable(context, atEnd) || !(context === endData ? endScope : currentScope).has(atEnd.id))) return [];
            return [atEnd || task];
        });
        result.created = [...created.values()].map((task) => endRows.get(taskKey(task)) || task);
        result.started = rows(started);
        result.completed = rows(completed);
        // Testing is a period event; show the current status even after the item leaves Testing.
        result.testing = rows(testing, source);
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
