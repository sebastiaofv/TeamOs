import path from 'node:path';
import {
    dashboardMetrics,
    dashboardPeriodWorkitems,
    dashboardSnapshot,
    dashboardTasks
} from '@/domain/dashboardReport';
import { phaseDescendants, planningProgress } from '@/domain/phaseTree';
import { controlPending, controlRecords, gateControlProgress, riskLevel } from '@/domain/projectControl';
import { getSprintStatus, parseRoadmapIsoDate } from '@/domain/roadmap';
import { allSprintAnalytics } from '@/domain/sprintAnalytics';
import { sprintPointSummary } from '@/domain/sprintResults';
import { workitemLabel } from '@/domain/taskIdentity';
import { todayLocalIsoDate } from '@/domain/util';
import { effectivePlanning, workitemType } from '@/domain/workitems';
import {
    formatWorkitemSummary,
    getBoolFlag,
    getStringFlag,
    resolvePhase,
    resolveProject,
    type ParsedArgs
} from '../resolve';
import { CliError, discoverProjects, hydrateProjectHistory, loadProject } from '../storage';

export function runReportCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'overview') {
        const asOf = getStringFlag(args.flags, 'as-of') || todayLocalIsoDate();
        if (!parseRoadmapIsoDate(asOf)) throw new CliError('INVALID_DATES', `Invalid --as-of date "${asOf}".`);
        const allPortfolio = getBoolFlag(args.flags, 'all');

        const buildOne = (loaded: ReturnType<typeof loadProject>, phaseRef?: string) => {
            const data = loaded.data;
            const phaseId = phaseRef ? resolvePhase(data, phaseRef).id : '';
            const tasks = dashboardTasks(data, phaseId);
            const metrics = dashboardMetrics(data, tasks, asOf);
            const phases = (data.extensions.roadmap?.phases || [])
                .filter((p) => !p.parentId)
                .map((p) => {
                    const desc = phaseDescendants(data.extensions.roadmap?.phases || [], p.id);
                    const phaseTasks = data.board.tasks.filter((t) => desc.has(effectivePlanning(data, t, 'phaseId')));
                    const rawPct = planningProgress(phaseTasks, data);
                    return {
                        id: p.id,
                        title: p.title,
                        startDate: p.startDate || null,
                        endDate: p.endDate || null,
                        progress: gateControlProgress(data, 'phases', desc, rawPct.percent)
                    };
                });
            const milestones = (data.extensions.roadmap?.milestones || []).map((m) => {
                const msTasks = data.board.tasks.filter((t) => effectivePlanning(data, t, 'milestoneId') === m.id);
                const rawPct = planningProgress(msTasks, data);
                return {
                    id: m.id,
                    title: m.title,
                    dueDate: m.dueDate || null,
                    progress: gateControlProgress(data, 'milestones', new Set([m.id]), rawPct.percent)
                };
            });
            const activeSprints = (data.extensions.roadmap?.sprints || [])
                .filter((s) => getSprintStatus(s, asOf) === 'active')
                .map((s) => ({
                    id: s.id,
                    title: s.title,
                    startDate: s.startDate || null,
                    endDate: s.endDate || null,
                    goal: s.goal || '',
                    points: sprintPointSummary(data, s.id)
                }));
            const epics = data.board.tasks
                .filter((t) => workitemType(t) === 'epic')
                .map((e) => formatWorkitemSummary(data, e));
            const openControl = controlRecords(data).filter(controlPending).map((r) => ({
                id: r.id,
                kind: r.kind,
                title: r.title,
                status: r.status,
                dueDate: r.dueDate || null,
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
                progress: metrics.progress,
                counts: {
                    total: metrics.tasks.length,
                    eligibleLeaves: metrics.eligible.length,
                    completed: metrics.completed.length,
                    inProgress: metrics.inProgress.length,
                    pending: metrics.pending.length,
                    blocked: metrics.blocked.length,
                    overdue: metrics.overdue?.length ?? 0,
                    unassigned: metrics.unassigned.length
                },
                blockedWorkitems: metrics.blocked.map((t) => formatWorkitemSummary(data, t)),
                overdueWorkitems: (metrics.overdue || []).map((t) => formatWorkitemSummary(data, t)),
                activeSprints,
                velocitySummary: sprintStats.summary,
                phases,
                milestones,
                epics,
                pendingControl: openControl
            };
        };

        if (allPortfolio) {
            const root = path.resolve(getStringFlag(args.flags, 'root') || process.cwd());
            const discovered = discoverProjects(root);
            return {
                mode: 'portfolio',
                asOf,
                projects: discovered.projects.map((p) => buildOne(loadProject(p.path)))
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
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const data = loaded.data;
        const phaseRef = getStringFlag(args.flags, 'phase');
        const phaseId = phaseRef ? resolvePhase(data, phaseRef).id : '';
        const snap = dashboardSnapshot(data, end, todayLocalIsoDate());
        const endData = snap?.data || data;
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
            period: { start, end, available: activity.available, availableFrom: activity.availableFrom },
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
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown report subcommand "${subcommand}". Expected: overview, activity.`);
}
