import { automationEvents } from '../automationEvents';
import crypto from 'node:crypto';
import type { RoadmapItem, SprintStatus } from '@/domain/types';
import { applyHierarchyAutomations, type AutomationEffect } from '@/domain/hierarchyAutomations';
import { createEmptyRoadmapExtension, getSprintStatus, parseRoadmapIsoDate } from '@/domain/roadmap';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { allSprintAnalytics } from '@/domain/sprintAnalytics';
import { getSprintCatalog, registerSprintCreation } from '@/domain/sprintCatalog';
import { sprintPhaseDateConflicts } from '@/domain/sprintPhaseDates';
import { closeSprint, sprintPointSummary, startSprint } from '@/domain/sprintResults';
import { workitemLabel } from '@/domain/taskIdentity';
import { nowIso, todayLocalIsoDate } from '@/domain/util';
import { consultSprintParticipation, eligibleSprint, isPlanningUnit, workitemType } from '@/domain/workitems';
import {
    formatWorkitemSummary,
    getBoolFlag,
    getListFlag,
    getNumberFlag,
    getStringFlag,
    resolvePortfolioTargets,
    resolveProject,
    resolveSprint,
    resolveWorkitem,
    type ParsedArgs
} from '../resolve';
import { CliError, commitMutation, hydrateProjectHistory } from '../storage';

export function runSprintCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'list') {
        const statusFilter = getStringFlag(args.flags, 'status')?.toLowerCase();
        const { mode, targets, errors } = resolvePortfolioTargets(args.flags);
        const listFor = (loaded: (typeof targets)[number]) => {
            const data = loaded.data;
            const catalog = getSprintCatalog(data);
            const numById = new Map(catalog.entries.map((e) => [e.sprintId, e.number]));
            const projectInfo = { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' };
            return (data.extensions.roadmap?.sprints || [])
                .filter((sprint) => !statusFilter || getSprintStatus(sprint) === statusFilter)
                .map((sprint) => {
                    const status = getSprintStatus(sprint);
                    const points = sprintPointSummary(data, sprint.id);
                    const participation = consultSprintParticipation(data, sprint.id);
                    return {
                        ...(mode === 'portfolio' ? { project: projectInfo } : {}),
                        id: sprint.id,
                        number: numById.get(sprint.id) ?? null,
                        title: sprint.title,
                        status,
                        startDate: sprint.startDate || null,
                        endDate: sprint.endDate || null,
                        goal: sprint.goal || '',
                        capacity: sprint.capacity ?? null,
                        points,
                        planningUnits: participation.planningMembers.length,
                        totalWorkitems: participation.members.length,
                        review: sprint.review || '',
                        retrospective: sprint.retrospective || ''
                    };
                });
        };
        if (mode === 'portfolio') {
            const sprints = targets.flatMap(listFor);
            return { mode: 'portfolio', total: sprints.length, sprints, errors };
        }
        const loaded = targets[0];
        return {
            project: { folder: loaded.folder, title: loaded.data.board.settings.title, acronym: loaded.data.extensions.project?.acronym || '' },
            sprints: listFor(loaded)
        };
    }

    if (subcommand === 'create') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const title = getStringFlag(args.flags, 'title')?.trim();
        const startDate = getStringFlag(args.flags, 'start');
        const endDate = getStringFlag(args.flags, 'end');
        if (!title || !startDate || !endDate) {
            throw new CliError('INVALID_INPUT', 'sprint create requires --title <title> --start <YYYY-MM-DD> --end <YYYY-MM-DD>.');
        }
        if (!parseRoadmapIsoDate(startDate) || !parseRoadmapIsoDate(endDate) || endDate < startDate) {
            throw new CliError('INVALID_DATES', 'Sprint dates must be valid YYYY-MM-DD with endDate >= startDate.');
        }
        const goal = getStringFlag(args.flags, 'goal') || '';
        const capacity = getNumberFlag(args.flags, 'capacity');
        const itemRefs = getListFlag(args.flags, 'items') || [];

        return commitMutation(loaded, (draft, before) => {
            const roadmap = draft.extensions.roadmap ||= createEmptyRoadmapExtension();
            const id = `sprint_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
            const createdAt = nowIso();
            const identity = registerSprintCreation(draft, id, createdAt);
            const sprint: RoadmapItem = {
                id,
                title,
                startDate,
                endDate,
                status: 'planned',
                goal,
                ...(capacity !== undefined ? { capacity } : {}),
                review: '',
                retrospective: ''
            };
            roadmap.sprints.push(sprint);

            const assignedIds = new Set<number>();
            for (const ref of itemRefs) {
                const task = resolveWorkitem(draft, ref);
                if (workitemType(task) === 'epic') {
                    throw new CliError('INVALID_FIELD', `Cannot assign Epic ${workitemLabel(task)} to a Sprint.`);
                }
                if (!isPlanningUnit(draft, task)) {
                    throw new CliError('INVALID_FIELD', `${workitemLabel(task)} is a child Task; assign its parent Story or Bug instead.`);
                }
                task.sprintId = id;
                task.updatedAt = createdAt;
                assignedIds.add(task.id);
            }

            const phaseConflicts = sprintPhaseDateConflicts(draft, before, assignedIds);
            return {
                result: {
                    sprint: { ...sprint, number: identity.number },
                    assignedCount: assignedIds.size,
                    phaseDateConflicts: phaseConflicts
                },
                warnings: phaseConflicts.length
                    ? phaseConflicts.map((c) => `Phase "${c.title}" (${c.phaseId}) dates do not cover Sprint range; suggested range ${c.startDate}..${c.endDate}.`)
                    : undefined,
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Sprint created: Sprint ${identity.number} - ${title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'sprints', roadmapItemId: id, sprint }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'update') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'sprint update requires <sprint-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft, before) => {
            const sprint = resolveSprint(draft, ref);
            const status = getSprintStatus(sprint);
            const beforeJson = JSON.stringify(sprint);

            const title = getStringFlag(args.flags, 'title');
            const startDate = getStringFlag(args.flags, 'start');
            const endDate = getStringFlag(args.flags, 'end');
            const goal = getStringFlag(args.flags, 'goal');
            const capacityRaw = getStringFlag(args.flags, 'capacity');
            const review = getStringFlag(args.flags, 'review');
            const retrospective = getStringFlag(args.flags, 'retrospective');
            const addItems = getListFlag(args.flags, 'add-items') || [];
            const removeItems = getListFlag(args.flags, 'remove-items') || [];

            if (status === 'done' && (title || startDate || endDate || goal || capacityRaw || addItems.length || removeItems.length)) {
                throw new CliError('CLOSED_SPRINT', 'Closed Sprints are frozen; only --review and --retrospective can be updated.');
            }
            if (title !== undefined) sprint.title = title.trim();
            if (startDate !== undefined) sprint.startDate = startDate;
            if (endDate !== undefined) sprint.endDate = endDate;
            if (sprint.startDate && sprint.endDate && (!parseRoadmapIsoDate(sprint.startDate) || !parseRoadmapIsoDate(sprint.endDate) || sprint.endDate < sprint.startDate)) {
                throw new CliError('INVALID_DATES', 'Invalid sprint dates.');
            }
            if (goal !== undefined) sprint.goal = goal;
            if (capacityRaw !== undefined) {
                if (capacityRaw === 'none' || capacityRaw === 'null') sprint.capacity = null;
                else {
                    const num = Number(capacityRaw);
                    if (!Number.isFinite(num) || num < 0) throw new CliError('INVALID_INPUT', 'capacity must be a non-negative number.');
                    sprint.capacity = num;
                }
            }
            if (review !== undefined) sprint.review = review;
            if (retrospective !== undefined) sprint.retrospective = retrospective;

            const touched = new Set<number>();
            const ts = nowIso();
            for (const itemRef of addItems) {
                const task = resolveWorkitem(draft, itemRef);
                if (!isPlanningUnit(draft, task)) throw new CliError('INVALID_FIELD', `${workitemLabel(task)} is not a Planning Unit.`);
                if (!eligibleSprint(draft, sprint.id)) throw new CliError('CLOSED_SPRINT', `Sprint "${sprint.title}" is closed.`);
                task.sprintId = sprint.id;
                task.updatedAt = ts;
                touched.add(task.id);
            }
            for (const itemRef of removeItems) {
                const task = resolveWorkitem(draft, itemRef);
                if (task.sprintId === sprint.id) {
                    task.sprintId = '';
                    task.updatedAt = ts;
                    touched.add(task.id);
                }
            }

            if (beforeJson === JSON.stringify(sprint) && touched.size === 0) {
                return { unchanged: true, result: { sprint, updatedItems: 0, phaseDateConflicts: [] }, events: [] };
            }
            const phaseConflicts = sprintPhaseDateConflicts(draft, before, touched);
            return {
                result: { sprint, updatedItems: touched.size, phaseDateConflicts: phaseConflicts },
                warnings: phaseConflicts.length
                    ? phaseConflicts.map((c) => `Phase "${c.title}" (${c.phaseId}) dates do not cover Sprint range; suggested range ${c.startDate}..${c.endDate}.`)
                    : undefined,
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Sprint updated: ${sprint.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'sprints', roadmapItemId: sprint.id, sprint }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'start') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'sprint start requires <sprint-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const useToday = getBoolFlag(args.flags, 'today');

        return commitMutation(loaded, (draft) => {
            const sprint = resolveSprint(draft, ref);
            const currentStatus: SprintStatus = getSprintStatus(sprint);
            if (currentStatus !== 'planned') {
                throw new CliError('INVALID_TRANSITION', `Sprint "${sprint.title}" is already ${currentStatus}.`);
            }
            sprint.status = 'active';
            if (useToday) sprint.startDate = todayLocalIsoDate();
            const movedIds = startSprint(draft, sprint.id);
            return {
                result: {
                    sprint,
                    movedToTodo: movedIds.map((id) => {
                        const t = draft.board.tasks.find((item) => item.id === id)!;
                        return { id, displayId: workitemLabel(t), title: t.title, status: t.status };
                    })
                },
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `${sprint.title}: active`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'sprints', roadmapItemId: sprint.id, action: 'active', sprint }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'finish') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'sprint finish requires <sprint-id-or-title>.');
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const useToday = getBoolFlag(args.flags, 'today');
        const approveAutomations = getBoolFlag(args.flags, 'approve-automations');

        return commitMutation(loaded, (draft, before) => {
            const sprint = resolveSprint(draft, ref);
            if (getSprintStatus(sprint) !== 'active') {
                throw new CliError('INVALID_TRANSITION', `Only Active Sprints can be finished ("${sprint.title}" is ${getSprintStatus(sprint)}).`);
            }
            sprint.status = 'done';
            if (useToday) sprint.endDate = todayLocalIsoDate();
            closeSprint(draft, sprint.id, sprint);

            const closed = createBoardStateSnapshot(draft);
            const proposals: AutomationEffect[] = [];
            const effects = applyHierarchyAutomations(draft, before, (effect) => {
                if (approveAutomations) return true;
                proposals.push({ ...effect, outcome: 'rejected' });
                return false;
            });
            const closure = draft.extensions.sprintResults?.closures.find((c) => c.sprintId === sprint.id);
            return {
                result: {
                    sprint,
                    closure: closure ? {
                        plannedPoints: closure.plannedPoints,
                        velocity: closure.velocity,
                        completedCount: closure.completedIds.length,
                        carryOverCount: closure.carryOverIds.length,
                        initialPlan: closure.initialPlan || null
                    } : null,
                    automationsApplied: effects.filter((e) => e.outcome === 'automatic' || e.outcome === 'approved')
                },
                proposals,
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `${sprint.title}: done`,
                    snapshot: closed,
                    meta: { roadmapKind: 'sprints', roadmapItemId: sprint.id, action: 'done', sprint }
                }, ...automationEvents(draft, closed.board.tasks, effects)]
            };
        }, { dryRun });
    }

    if (subcommand === 'analytics') {
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const data = loaded.data;
        const analytics = allSprintAnalytics(data);
        const ref = args.positionals[0];
        if (ref) {
            const sprint = resolveSprint(data, ref);
            const participation = consultSprintParticipation(data, sprint.id);
            const points = sprintPointSummary(data, sprint.id);
            const row = analytics.rows.find((r) => r.id === sprint.id) || null;
            return {
                sprint: {
                    id: sprint.id,
                    title: sprint.title,
                    status: getSprintStatus(sprint),
                    startDate: sprint.startDate || null,
                    endDate: sprint.endDate || null,
                    goal: sprint.goal || '',
                    capacity: sprint.capacity ?? null,
                    review: sprint.review || '',
                    retrospective: sprint.retrospective || ''
                },
                points,
                closureMetrics: row,
                planningUnits: participation.planningMembers.map((t) => formatWorkitemSummary(participation.boardData, t))
            };
        }
        return {
            project: { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
            summary: analytics.summary,
            incomplete: analytics.incomplete,
            sprints: analytics.rows
        };
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown sprint subcommand "${subcommand}". Expected: list, create, update, start, finish, analytics.`);
}
