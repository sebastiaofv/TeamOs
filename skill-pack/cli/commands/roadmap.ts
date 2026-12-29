import crypto from 'node:crypto';
import type { RoadmapItem } from '@/domain/types';
import { isLeafPhase, phaseDescendants, recalculatePhaseDates } from '@/domain/phaseTree';
import { planningCompletion, planningProgress } from '@/domain/planningProgress';
import { removeDeletedControlLinks } from '@/domain/projectControl';
import { createEmptyRoadmapExtension, getSprintStatus, parseRoadmapIsoDate } from '@/domain/roadmap';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { effectivePlanning, isTerminal } from '@/domain/workitems';
import {
    getBoolFlag,
    getStringFlag,
    resolveAuthor,
    resolveMilestone,
    resolvePhase,
    resolveProject,
    type ParsedArgs
} from '../resolve';
import { CliError, commitMutation } from '../storage';

export function runRoadmapCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'show') {
        const loaded = resolveProject(args.flags);
        const data = loaded.data;
        const roadmap = data.extensions.roadmap || createEmptyRoadmapExtension();
        const completion = planningCompletion(data);
        return {
            project: { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' },
            phases: roadmap.phases.map((p) => {
                const desc = phaseDescendants(roadmap.phases, p.id);
                const phaseTasks = data.board.tasks.filter((t) => desc.has(effectivePlanning(data, t, 'phaseId')));
                const rawPct = planningProgress(phaseTasks, data);
                const progress = completion.group('phases', p.id, phaseTasks).progress.percent;
                return {
                    id: p.id,
                    title: p.title,
                    parentId: p.parentId || null,
                    isLeaf: isLeafPhase(roadmap.phases, p.id),
                    startDate: p.startDate || null,
                    endDate: p.endDate || null,
                    objective: p.objective || '',
                    color: p.color || null,
                    workitemCount: phaseTasks.length,
                    openCount: phaseTasks.filter((t) => !isTerminal(data, t)).length,
                    progress,
                    deliverableGated: Boolean(rawPct.percent !== null && progress !== null && progress < rawPct.percent)
                };
            }),
            milestones: roadmap.milestones.map((m) => {
                const msTasks = data.board.tasks.filter((t) => effectivePlanning(data, t, 'milestoneId') === m.id);
                const rawPct = planningProgress(msTasks, data);
                const progress = completion.group('milestones', m.id, msTasks).progress.percent;
                return {
                    id: m.id,
                    title: m.title,
                    dueDate: m.dueDate || null,
                    color: m.color || null,
                    workitemCount: msTasks.length,
                    openCount: msTasks.filter((t) => !isTerminal(data, t)).length,
                    progress,
                    deliverableGated: Boolean(rawPct.percent !== null && progress !== null && progress < rawPct.percent)
                };
            }),
            sprints: roadmap.sprints.map((s) => ({
                id: s.id,
                title: s.title,
                status: getSprintStatus(s),
                startDate: s.startDate || null,
                endDate: s.endDate || null,
                capacity: s.capacity ?? null,
                goal: s.goal || ''
            }))
        };
    }

    if (subcommand === 'phase-create') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const title = getStringFlag(args.flags, 'title')?.trim();
        const startDate = getStringFlag(args.flags, 'start');
        const endDate = getStringFlag(args.flags, 'end');
        if (!title || !startDate || !endDate) {
            throw new CliError('INVALID_INPUT', 'roadmap phase-create requires --title <title> --start <YYYY-MM-DD> --end <YYYY-MM-DD>.');
        }
        if (!parseRoadmapIsoDate(startDate) || !parseRoadmapIsoDate(endDate) || endDate < startDate) {
            throw new CliError('INVALID_DATES', 'Phase dates must be valid YYYY-MM-DD with endDate >= startDate.');
        }
        const parentRef = getStringFlag(args.flags, 'parent');
        const objective = getStringFlag(args.flags, 'objective') || '';
        const color = getStringFlag(args.flags, 'color');

        return commitMutation(loaded, (draft) => {
            const roadmap = draft.extensions.roadmap ||= createEmptyRoadmapExtension();
            let parentId: string | undefined;
            if (parentRef) {
                const parent = resolvePhase(draft, parentRef);
                // Ensure no workitems are directly assigned to the parent before turning it into a non-leaf phase.
                const directTasks = draft.board.tasks.filter((t) => t.phaseId === parent.id);
                if (directTasks.length) {
                    throw new CliError('PARENT_HAS_WORKITEMS', `Phase "${parent.title}" has ${directTasks.length} workitems directly assigned; move them before adding child phases.`);
                }
                parentId = parent.id;
            }
            const id = `phase_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
            const phase: RoadmapItem = {
                id,
                title,
                startDate,
                endDate,
                ...(parentId ? { parentId } : {}),
                ...(objective ? { objective } : {}),
                ...(color ? { color } : {})
            };
            roadmap.phases.push(phase);
            recalculatePhaseDates(roadmap.phases);
            return {
                result: { phase },
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Phase created: ${title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'phases', roadmapItemId: id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'phase-update') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'roadmap phase-update requires <phase-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft) => {
            const phase = resolvePhase(draft, ref);
            const beforeJson = JSON.stringify(phase);
            const title = getStringFlag(args.flags, 'title');
            const startDate = getStringFlag(args.flags, 'start');
            const endDate = getStringFlag(args.flags, 'end');
            const objective = getStringFlag(args.flags, 'objective');
            const color = getStringFlag(args.flags, 'color');

            if (title !== undefined) phase.title = title.trim();
            if (startDate !== undefined) phase.startDate = startDate;
            if (endDate !== undefined) phase.endDate = endDate;
            if (phase.startDate && phase.endDate && (!parseRoadmapIsoDate(phase.startDate) || !parseRoadmapIsoDate(phase.endDate) || phase.endDate < phase.startDate)) {
                throw new CliError('INVALID_DATES', 'Invalid phase dates.');
            }
            if (objective !== undefined) phase.objective = objective;
            if (color !== undefined) phase.color = color;

            recalculatePhaseDates(draft.extensions.roadmap!.phases);
            if (beforeJson === JSON.stringify(phase)) return { unchanged: true, result: { phase }, events: [] };
            return {
                result: { phase },
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Phase updated: ${phase.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'phases', roadmapItemId: phase.id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'phase-delete') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'roadmap phase-delete requires <phase-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft, before) => {
            const phase = resolvePhase(draft, ref);
            const roadmap = draft.extensions.roadmap!;
            if (roadmap.phases.some((p) => p.parentId === phase.id)) {
                throw new CliError('HAS_CHILDREN', `Phase "${phase.title}" has child phases; delete child phases first.`);
            }
            roadmap.phases = roadmap.phases.filter((p) => p.id !== phase.id);
            for (const task of draft.board.tasks) {
                if (task.phaseId === phase.id) {
                    task.phaseId = '';
                    task.phaseMode = task.parentId != null ? 'inherit' : 'none';
                }
            }
            recalculatePhaseDates(roadmap.phases);
            const authorName = resolveAuthor(draft, args.flags).name;
            const events = [{
                kind: 'roadmap.updated',
                entityType: 'board' as const,
                entityId: 'board',
                summary: `Phase deleted: ${phase.title}`,
                snapshot: createBoardStateSnapshot(draft),
                meta: { roadmapKind: 'phases', roadmapItemId: phase.id }
            }];
            if (removeDeletedControlLinks(draft, before, authorName)) {
                events.push({
                    kind: 'board.control.associations',
                    entityType: 'board' as const,
                    entityId: 'board',
                    summary: 'Project Control associations updated after phase deletion',
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'phases', roadmapItemId: phase.id }
                });
            }
            return { result: { deleted: phase }, events };
        }, { dryRun });
    }

    if (subcommand === 'milestone-create') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const title = getStringFlag(args.flags, 'title')?.trim();
        const dueDate = getStringFlag(args.flags, 'due');
        if (!title || !dueDate) {
            throw new CliError('INVALID_INPUT', 'roadmap milestone-create requires --title <title> --due <YYYY-MM-DD>.');
        }
        if (!parseRoadmapIsoDate(dueDate)) {
            throw new CliError('INVALID_DATES', `Invalid milestone due date "${dueDate}" (expected YYYY-MM-DD).`);
        }
        const color = getStringFlag(args.flags, 'color');

        return commitMutation(loaded, (draft) => {
            const roadmap = draft.extensions.roadmap ||= createEmptyRoadmapExtension();
            const id = `ms_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
            const milestone: RoadmapItem = { id, title, dueDate, ...(color ? { color } : {}) };
            roadmap.milestones.push(milestone);
            return {
                result: { milestone },
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Milestone created: ${title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'milestones', roadmapItemId: id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'milestone-update') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'roadmap milestone-update requires <milestone-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft) => {
            const milestone = resolveMilestone(draft, ref);
            const beforeJson = JSON.stringify(milestone);
            const title = getStringFlag(args.flags, 'title');
            const dueDate = getStringFlag(args.flags, 'due');
            const color = getStringFlag(args.flags, 'color');
            if (title !== undefined) milestone.title = title.trim();
            if (dueDate !== undefined) {
                if (!parseRoadmapIsoDate(dueDate)) throw new CliError('INVALID_DATES', `Invalid due date "${dueDate}".`);
                milestone.dueDate = dueDate;
            }
            if (color !== undefined) milestone.color = color;
            if (beforeJson === JSON.stringify(milestone)) return { unchanged: true, result: { milestone }, events: [] };
            return {
                result: { milestone },
                events: [{
                    kind: 'roadmap.updated',
                    entityType: 'board',
                    entityId: 'board',
                    summary: `Milestone updated: ${milestone.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'milestones', roadmapItemId: milestone.id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'milestone-delete') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'roadmap milestone-delete requires <milestone-id-or-title>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft, before) => {
            const milestone = resolveMilestone(draft, ref);
            const roadmap = draft.extensions.roadmap!;
            roadmap.milestones = roadmap.milestones.filter((m) => m.id !== milestone.id);
            for (const task of draft.board.tasks) {
                if (task.milestoneId === milestone.id) {
                    task.milestoneId = '';
                    task.milestoneMode = task.parentId != null ? 'inherit' : 'none';
                }
            }
            const authorName = resolveAuthor(draft, args.flags).name;
            const events = [{
                kind: 'roadmap.updated',
                entityType: 'board' as const,
                entityId: 'board',
                summary: `Milestone deleted: ${milestone.title}`,
                snapshot: createBoardStateSnapshot(draft),
                meta: { roadmapKind: 'milestones', roadmapItemId: milestone.id }
            }];
            if (removeDeletedControlLinks(draft, before, authorName)) {
                events.push({
                    kind: 'board.control.associations',
                    entityType: 'board' as const,
                    entityId: 'board',
                    summary: 'Project Control associations updated after milestone deletion',
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { roadmapKind: 'milestones', roadmapItemId: milestone.id }
                });
            }
            return { result: { deleted: milestone }, events };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown roadmap subcommand "${subcommand}". Expected: show, phase-create, phase-update, phase-delete, milestone-create, milestone-update, milestone-delete.`);
}
