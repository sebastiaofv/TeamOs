import { changeOrigin } from '@/domain/timelineActivity';
import path from 'node:path';
import {
    dashboardMetrics,
    dashboardPeriodWorkitems,
    dashboardSnapshot,
    dashboardTasks
} from '@/domain/dashboardReport';
import { phaseDescendants } from '@/domain/phaseTree';
import { planningCompletion } from '@/domain/planningProgress';
import { controlPending, controlRecords, riskLevel } from '@/domain/projectControl';
import { getSprintStatus, parseRoadmapIsoDate } from '@/domain/roadmap';
import { allSprintAnalytics } from '@/domain/sprintAnalytics';
import { sprintPointSummary } from '@/domain/sprintResults';
import { workitemLabel } from '@/domain/taskIdentity';
import { todayLocalIsoDate } from '@/domain/util';
import { childrenOf, effectivePlanning, isPlanningUnit, isTerminal, workitemType } from '@/domain/workitems';
import { getDependencyBlockedTaskIds, getTaskRelations } from '@/domain/taskRelations';
import { statusCategory } from '@/domain/workflow';
import {
    formatWorkitemSummary,
    getBoolFlag,
    getNumberFlag,
    getStringFlag,
    resolvePhase,
    resolvePortfolioTargets,
    resolveProject,
    type ParsedArgs
} from '../resolve';
import { CliError, discoverProjects, hydrateProjectHistory, loadProject } from '../storage';

export function runReportCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'health') {
        const asOf = todayLocalIsoDate();
        const staleDays = Number(getStringFlag(args.flags, 'stale-days') ?? 14);
        if (!Number.isSafeInteger(staleDays) || staleDays < 1) throw new CliError('INVALID_INPUT', 'Use a positive number of days.');
        const { mode, targets, errors } = resolvePortfolioTargets(args.flags);

        const healthFor = (loaded: (typeof targets)[number]) => {
            const { data, folder } = loaded;
            const open = data.board.tasks.filter(t => !isTerminal(data, t));
            const dependencies = getDependencyBlockedTaskIds(data);
            const duplicates = new Map<string, string[]>();
            const workitems = open.flatMap(t => {
                const title = t.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
                const id = workitemLabel(t);
                if (title) duplicates.set(title, [...(duplicates.get(title) || []), id]);
                const signals = [];
                if (t.blocked) signals.push('manual-block');
                if (dependencies.has(t.id)) signals.push('dependency');
                if (t.dueDate && t.dueDate < asOf) signals.push('overdue');
                if (Date.parse(asOf) - Date.parse(t.updatedAt.slice(0, 10)) >= staleDays * 86400000) signals.push('stale');
                if (!t.responsible) signals.push('no-owner');
                if (isPlanningUnit(data, t) && t.storyPoints == null) signals.push('unestimated');
                if (workitemType(t) === 'story' && !t.acceptanceCriteria?.trim()) signals.push('missing-criteria');
                if (workitemType(t) === 'bug' && !(t.stepsToReproduce && t.actualResult && t.expectedResult)) signals.push('missing-reproduction');
                if (['story','bug'].includes(workitemType(t)) && statusCategory(t.status, data, t) === 'testing' && !t.acceptance) {
                    signals.push(childrenOf(data,t.id).every(c => isTerminal(data,c)) ? 'awaiting-acceptance' : 'testing-with-open-children');
                }
                return signals.length ? [{ id, signals, responsible: t.responsible || null, due: t.dueDate || null,
                    blockedBy: dependencies.has(t.id) ? getTaskRelations(data,t.id).blockedBy.filter(b => statusCategory(b.status,data,b) !== 'completed').map(workitemLabel) : [] }] : [];
            });
            const control = controlRecords(data).filter(controlPending).map(r => ({
                id: r.id,
                kind: r.kind,
                status: r.status,
                overdue: r.kind !== 'meetings' && Boolean(r.dueDate && r.dueDate < asOf),
                owner: r.owner || null,
                ...(r.kind === 'risks' ? { exposure: riskLevel(r) }
                    : r.kind === 'deliverables' ? { validator: r.validator || null }
                    : r.kind === 'meetings' ? { date: r.date || null, startTime: r.startTime || null, endTime: r.endTime || null }
                    : { decisionMaker: r.decisionMaker || null })
            }));
            return {
                folder,
                project: { title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
                asOf,
                staleDays,
                openCount: open.length,
                workitems,
                control,
                possibleDuplicates: [...duplicates.values()].filter(ids => ids.length > 1)
            };
        };

        if (mode === 'portfolio') {
            return {
                mode: 'portfolio',
                asOf,
                staleDays,
                projects: targets.map(healthFor),
                errors
            };
        }
        return healthFor(targets[0]);
    }
    if (subcommand === 'overview') {
        const asOf = getStringFlag(args.flags, 'as-of') || todayLocalIsoDate();
        if (!parseRoadmapIsoDate(asOf)) throw new CliError('INVALID_DATES', `Invalid --as-of date "${asOf}".`);
        const allPortfolio = getBoolFlag(args.flags, 'all');

        const buildOne = (loaded: ReturnType<typeof loadProject>, phaseRef?: string) => {
            if (asOf < todayLocalIsoDate()) hydrateProjectHistory(loaded);
            const data = dashboardSnapshot(loaded.data, asOf, todayLocalIsoDate())?.data;
            if (!data) throw new CliError('NO_HISTORY', `No project snapshot available on ${asOf}.`);
            const phaseId = phaseRef ? resolvePhase(data, phaseRef).id : '';
            const tasks = dashboardTasks(data, phaseId);
            const metrics = dashboardMetrics(data, tasks, asOf);
            const completion = planningCompletion(data);
            const phases = (data.extensions.roadmap?.phases || [])
                .filter((p) => phaseId ? p.id === phaseId : !p.parentId)
                .map((p) => {
                    const desc = phaseDescendants(data.extensions.roadmap?.phases || [], p.id);
                    const phaseTasks = data.board.tasks.filter((t) => desc.has(effectivePlanning(data, t, 'phaseId')));
                    return {
                        id: p.id,
                        title: p.title,
                        startDate: p.startDate || null,
                        endDate: p.endDate || null,
                        progress: completion.group('phases', p.id, phaseTasks).progress.percent
                    };
                });
            const milestones = (data.extensions.roadmap?.milestones || []).filter(m => !phaseId || tasks.some(t => effectivePlanning(data, t, 'milestoneId') === m.id)).map((m) => {
                const msTasks = tasks.filter((t) => effectivePlanning(data, t, 'milestoneId') === m.id);
                return {
                    id: m.id,
                    title: m.title,
                    dueDate: m.dueDate || null,
                    progress: completion.group('milestones', m.id, msTasks).progress.percent
                };
            });
            const activeSprints = (data.extensions.roadmap?.sprints || [])
                .filter((s) => getSprintStatus(s, asOf) === 'active' && (!phaseId || tasks.some(t => t.sprintId === s.id)))
                .map((s) => ({
                    id: s.id,
                    title: s.title,
                    startDate: s.startDate || null,
                    endDate: s.endDate || null,
                    goal: s.goal || '',
                    points: sprintPointSummary(data, s.id)
                }));
            const epics = tasks
                .filter((t) => workitemType(t) === 'epic')
                .map((e) => formatWorkitemSummary(data, e));
            const phaseIds = phaseDescendants(data.extensions.roadmap?.phases || [], phaseId);
            const openControl = controlRecords(data).filter(controlPending).filter(r => !phaseId || r.related.phaseIds.some(id => phaseIds.has(id)) || r.related.milestoneIds.some(id => milestones.some(m => m.id === id))).map((r) => ({
                id: r.id,
                kind: r.kind,
                title: r.title,
                status: r.status,
                ...(r.kind === 'meetings' ? { date: r.date || null, startTime: r.startTime || null, endTime: r.endTime || null } : { dueDate: r.dueDate || null }),
                ...(r.kind === 'risks' ? { riskLevel: riskLevel(r) } : {})
            }));
            const sprintStats = allSprintAnalytics(data);

            return {
                project: {
                    folder: loaded.folder,
                    title: data.board.settings.title,
                    acronym: data.extensions.project?.acronym || '',
                    productName: data.extensions.project?.productName || null,
                    status: data.extensions.project?.status || null
                },
                asOf,
                phaseId: phaseId || null,
                sprintMetricsScope: 'whole-sprint',
                progress: metrics.progress,
                counts: {
                    total: metrics.tasks.length,
                    eligibleLeaves: metrics.eligible.length,
                    completed: metrics.completed.length,
                    inProgress: metrics.inProgress.length,
                    pending: metrics.pending.length,
                    blocked: metrics.blocked.length,
                    overdue: metrics.overdue?.length ?? null,
                    unassigned: metrics.unassigned.length
                },
                blockedWorkitems: metrics.blocked.map((t) => formatWorkitemSummary(data, t)),
                overdueWorkitems: (metrics.overdue || []).map((t) => formatWorkitemSummary(data, t)),
                activeSprints,
                velocitySummary: phaseId ? null : sprintStats.summary,
                phases,
                milestones,
                epics,
                pendingControl: openControl
            };
        };

        if (allPortfolio) {
            const root = path.resolve(getStringFlag(args.flags, 'root') || process.cwd());
            const discovered = discoverProjects(root);
            const errors = [...discovered.errors];
            const projects = discovered.projects.flatMap(p => {
                try { return [buildOne(loadProject(p.path), getStringFlag(args.flags, 'phase'))]; }
                catch (error) {
                    errors.push({ folder: p.folder, error: error instanceof Error ? error.message : String(error) });
                    return [];
                }
            });
            return {
                mode: 'portfolio',
                asOf,
                projects, errors
            };
        }

        return buildOne(resolveProject(args.flags), getStringFlag(args.flags, 'phase'));
    }

    if (subcommand === 'activity') {
        const start = getStringFlag(args.flags, 'start');
        const end = getStringFlag(args.flags, 'end') || todayLocalIsoDate();
        if (!start || !parseRoadmapIsoDate(start) || !parseRoadmapIsoDate(end) || end < start) {
            throw new CliError('INVALID_DATES', 'report activity requires --start <YYYY-MM-DD> [--end <YYYY-MM-DD>] with end >= start.');
        }
        const phaseRef = getStringFlag(args.flags, 'phase');
        const { mode, targets, errors } = resolvePortfolioTargets(args.flags, { withHistory: true });
        if (mode === 'portfolio' && phaseRef) {
            throw new CliError('INVALID_INPUT', 'With --all, --phase is not supported; pass --project for a single-project phase filter.');
        }

        const activityFor = (loaded: (typeof targets)[number]) => {
            hydrateProjectHistory(loaded);
            const data = loaded.data;
            const phaseId = phaseRef ? resolvePhase(data, phaseRef).id : '';
            const snap = dashboardSnapshot(data, end, todayLocalIsoDate());
            const availableFrom = data.extensions.timeline?.events[0]?.at.slice(0, 10) || null;
            if (!snap || !availableFrom || end < availableFrom) return {
                project: { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
                period: { start, end, available: false, availableFrom, coverage: 'none' },
                counts: { storiesCreated: null, started: null, testing: null, completed: null },
                storiesCreated: [], started: [], testing: [], completed: []
            };
            const endData = snap.data;
            const activity = dashboardPeriodWorkitems(data, endData, phaseId, start, end);
            const compact = (list: typeof activity.started, times?: Map<number, string>) => list.map((task) => ({
                id: task.id,
                displayId: workitemLabel(task),
                type: workitemType(task),
                title: task.title,
                status: task.status,
                responsible: task.responsible || null,
                storyPoints: task.storyPoints ?? null,
                ...(times?.get(task.id) ? { at: times.get(task.id) } : {})
            }));
            return {
                project: { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
                period: { start, end, available: activity.available, availableFrom, coverage: start < availableFrom || end > todayLocalIsoDate() ? 'partial' : 'full' },
                counts: {
                    storiesCreated: activity.created.length,
                    started: activity.started.length,
                    testing: activity.testing.length,
                    completed: activity.completed.length
                },
                storiesCreated: compact(activity.created),
                started: compact(activity.started, activity.startedAt),
                testing: compact(activity.testing, activity.testingAt),
                completed: compact(activity.completed, activity.completedAt)
            };
        };

        if (mode === 'portfolio') {
            return {
                mode: 'portfolio',
                period: { start, end },
                projects: targets.map(activityFor),
                errors
            };
        }
        return activityFor(targets[0]);
    }

    if (subcommand === 'history') {
        const start = getStringFlag(args.flags, 'start');
        const end = getStringFlag(args.flags, 'end');
        if (start && !parseRoadmapIsoDate(start)) throw new CliError('INVALID_DATES', `Invalid --start date "${start}".`);
        if (end && !parseRoadmapIsoDate(end)) throw new CliError('INVALID_DATES', `Invalid --end date "${end}".`);
        if (start && end && end < start) throw new CliError('INVALID_DATES', 'End date must be on or after start date.');
        const entityFilter = getStringFlag(args.flags, 'entity')?.toLowerCase();
        if (entityFilter && !['workitem', 'project'].includes(entityFilter)) {
            throw new CliError('INVALID_INPUT', `Invalid --entity "${entityFilter}". Valid: workitem, project.`);
        }
        const kindFilter = getStringFlag(args.flags, 'kind')?.toLowerCase();
        const limit = getNumberFlag(args.flags, 'limit') ?? 50;
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
            throw new CliError('INVALID_INPUT', '--limit must be an integer between 1 and 200.');
        }

        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const data = loaded.data;
        const rawEvents = data.extensions.timeline?.events || [];
        const availableFrom = rawEvents[0]?.at.slice(0, 10) || null;
        const taskById = new Map(data.board.tasks.map((t) => [String(t.id), workitemLabel(t)]));

        const matched = rawEvents
            .filter((event) => {
                const date = event.at.slice(0, 10);
                if (start && date < start) return false;
                if (end && date > end) return false;
                if (entityFilter) {
                    const mapped = event.entityType === 'task' ? 'workitem' : 'project';
                    if (mapped !== entityFilter) return false;
                }
                if (kindFilter && !event.kind.toLowerCase().startsWith(kindFilter)) return false;
                return true;
            })
            .reverse();

        const extractAuthor = (meta: unknown): string | undefined => {
            if (!meta || typeof meta !== 'object') return undefined;
            const author = (meta as Record<string, unknown>).author;
            if (typeof author === 'string' && author.trim()) return author;
            if (author && typeof author === 'object' && typeof (author as Record<string, unknown>).name === 'string') {
                return String((author as Record<string, unknown>).name);
            }
            return undefined;
        };

        const sliced = matched.slice(0, limit).map((event) => {
            const author = extractAuthor(event.meta);
            return {
                id: event.id,
                at: event.at,
                kind: event.kind,
                entityType: event.entityType === 'task' ? 'workitem' : 'project',
                entityId: event.entityType === 'task' ? (taskById.get(event.entityId) || `#${event.entityId}`) : event.entityId,
                summary: event.summary,
                origin: changeOrigin(event), operationId: event.meta?.operationId,
                automationRule: event.meta?.automationRule, automationOutcome: event.meta?.automationOutcome,
                ...(author ? { author } : {})
            };
        });

        return {
            project: { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
            availableFrom,
            total: matched.length,
            returned: sliced.length,
            truncated: matched.length > sliced.length,
            events: sliced
        };
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown report subcommand "${subcommand}". Expected: overview, activity, health, history.`);
}
