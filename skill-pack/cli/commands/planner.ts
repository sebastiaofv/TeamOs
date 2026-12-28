import path from 'node:path';
import type { DayPlanBlock } from '@/domain/types';
import {
    applyPlannerBlockChange,
    createDayPlanBlockId,
    getDayPlannerBlocks,
    getPlannerChangeKind,
    getPlannerWeekDates,
    normalizeDayPlannerBlock
} from '@/domain/dayPlanner';
import { parseRoadmapIsoDate } from '@/domain/roadmap';
import { workitemLabel } from '@/domain/taskIdentity';
import { todayLocalIsoDate } from '@/domain/util';
import { workitemType } from '@/domain/workitems';
import {
    getBoolFlag,
    getStringFlag,
    resolveProject,
    resolveWorkitem,
    type ParsedArgs
} from '../resolve';
import { CliError, commitMutation, discoverProjects, loadProject } from '../storage';

export function runPlannerCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'list') {
        const allPortfolio = getBoolFlag(args.flags, 'all');
        const dateFilter = getStringFlag(args.flags, 'date');
        const weekFilter = getStringFlag(args.flags, 'week');
        const weekDates = weekFilter ? new Set(getPlannerWeekDates(weekFilter === 'true' ? todayLocalIsoDate() : weekFilter)) : null;

        if ([dateFilter, weekFilter].some(date => date !== undefined && !parseRoadmapIsoDate(date))) throw new CliError('INVALID_DATES', 'Use YYYY-MM-DD.');
        const discovery = allPortfolio ? discoverProjects(path.resolve(getStringFlag(args.flags, 'root') || process.cwd())) : null;
        const targets = discovery
            ? discovery.projects.map((p) => loadProject(p.path))
            : [resolveProject(args.flags)];

        const blocks = targets.flatMap((loaded) => {
            const taskById = new Map(loaded.data.board.tasks.map((t) => [t.id, t]));
            return getDayPlannerBlocks(loaded.data)
                .filter((block) => {
                    if (dateFilter && block.date !== dateFilter) return false;
                    if (weekDates && !weekDates.has(block.date)) return false;
                    return true;
                })
                .map((block) => {
                    const task = taskById.get(block.taskId);
                    return {
                        project: loaded.data.extensions.project?.acronym || loaded.folder,
                        projectFolder: loaded.folder,
                        id: block.id,
                        date: block.date,
                        start: block.start,
                        end: block.end,
                        taskId: block.taskId,
                        displayId: task ? workitemLabel(task) : `#${block.taskId}`,
                        title: task?.title || '(missing task)',
                        status: task?.status || null
                    };
                });
        }).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

        return { total: blocks.length, blocks, errors: discovery?.errors || [], legacyFiles: discovery?.legacyFiles || [] };
    }

    if (subcommand === 'set') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const taskRef = getStringFlag(args.flags, 'task');
        const date = getStringFlag(args.flags, 'date') || todayLocalIsoDate();
        const start = getStringFlag(args.flags, 'start');
        const end = getStringFlag(args.flags, 'end');
        const blockId = getStringFlag(args.flags, 'id');
        if (!taskRef || !start || !end) {
            throw new CliError('INVALID_INPUT', 'planner set requires --task <task> --start <HH:MM> --end <HH:MM> [--date <YYYY-MM-DD>].');
        }
        if (!parseRoadmapIsoDate(date)) {
            throw new CliError('INVALID_DATES', `Invalid --date "${date}" (expected YYYY-MM-DD).`);
        }

        return commitMutation(loaded, (draft) => {
            const task = resolveWorkitem(draft, taskRef);
            if (workitemType(task) !== 'task') {
                throw new CliError('INVALID_TYPE', `Day Planner only schedules Tasks (${workitemLabel(task)} is a ${workitemType(task)}).`);
            }
            const id = blockId || createDayPlanBlockId();
            const candidate: DayPlanBlock = { id, taskId: task.id, date, start, end };
            const normalized = normalizeDayPlannerBlock(candidate, new Set(draft.board.tasks.map((t) => t.id)));
            if (!normalized) {
                throw new CliError(
                    'INVALID_BLOCK',
                    'Invalid Day Planner block: times must be on the 15-minute grid within 07:00–21:00 with start < end.'
                );
            }
            const before = getDayPlannerBlocks(draft).find((b) => b.id === id) || null;
            if (blockId && !before) throw new CliError('BLOCK_NOT_FOUND', 'Check the block id before rescheduling.');
            const overlap = getDayPlannerBlocks(draft).find(b => b.id !== id && b.date === date && b.start < end && start < b.end);
            if (overlap) throw new CliError('OVERLAP', `Conflicts with ${overlap.id} (${overlap.start}–${overlap.end}).`);
            const kind = getPlannerChangeKind(before, normalized);
            const workitemSummary = { id: task.id, displayId: workitemLabel(task), title: task.title };
            if (!kind) return { unchanged: true, result: { block: normalized, workitem: workitemSummary }, events: [] };
            applyPlannerBlockChange(draft, before, normalized);
            return {
                result: { block: normalized, workitem: workitemSummary },
                events: [{
                    kind,
                    entityType: 'task',
                    entityId: String(task.id),
                    summary: `${kind}: ${task.title} (${normalized.date} ${normalized.start}–${normalized.end})`,
                    changes: { block: { before, after: normalized } }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'clear') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const blockId = getStringFlag(args.flags, 'id');
        const date = getStringFlag(args.flags, 'date');
        if (!blockId && !date) {
            throw new CliError('INVALID_INPUT', 'planner clear requires --id <blockId> or --date <YYYY-MM-DD>.');
        }

        return commitMutation(loaded, (draft) => {
            const existing = getDayPlannerBlocks(draft);
            const toRemove = existing.filter((b) => (blockId ? b.id === blockId : b.date === date));
            if (!toRemove.length) return { unchanged: true, result: { removed: [] }, events: [] };
            const events = toRemove.map((before) => {
                applyPlannerBlockChange(draft, before, null);
                const task = draft.board.tasks.find((t) => t.id === before.taskId);
                return {
                    kind: 'planner.block.removed',
                    entityType: 'task' as const,
                    entityId: String(before.taskId),
                    summary: `Removed planner block: ${task?.title || `#${before.taskId}`} (${before.date} ${before.start}–${before.end})`,
                    changes: { block: { before, after: null } }
                };
            });
            return { result: { removed: toRemove }, events };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown planner subcommand "${subcommand}". Expected: list, set, clear.`);
}
