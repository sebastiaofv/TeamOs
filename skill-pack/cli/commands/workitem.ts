import { automationEvents } from '../automationEvents';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { BoardData, ChecklistItem, Effort, Priority, Task, TimelineEventInput, WorkitemType } from '@/domain/types';
import { buildComment, getComments, visibleComments } from '@/domain/comments';
import { TASK_TITLE_MAX_LENGTH, isEffort } from '@/domain/constants';
import { getDayPlannerBlocks, setDayPlannerBlocks } from '@/domain/dayPlanner';
import { applyHierarchyAutomations, type AutomationEffect } from '@/domain/hierarchyAutomations';
import { projectNameKey } from '@/domain/projectData';
import { normalizeTask } from '@/domain/task';
import { createWorkitemDisplayId, reservedTaskHighWaterMark, workitemLabel, workitemLabelFor } from '@/domain/taskIdentity';
import { getDependencyBlockedTaskIds, removeTaskRelation, setTaskRelation } from '@/domain/taskRelations';
import { buildTaskTimelineEvent } from '@/domain/timeline';
import { priorityRank, taskScore } from '@/domain/scoring';
import { nowIso, todayLocalIsoDate } from '@/domain/util';
import { canTransition, getWorkflow, statusCategory } from '@/domain/workflow';
import {
    applyStoryAutomation,
    assertAcceptance,
    childrenOf,
    effectivePlanning,
    eligibleSprint,
    hasPendingWork,
    isPlanningUnit,
    isTerminal,
    validParent,
    WORKITEM_TYPES,
    workitemType
} from '@/domain/workitems';
import { parseRoadmapIsoDate } from '@/domain/roadmap';
import { isLeafPhase } from '@/domain/phaseTree';
import {
    formatWorkitemDetail,
    formatWorkitemSummary,
    getBoolFlag,
    getListFlag,
    getNumberFlag,
    getStringFlag,
    resolveAuthor,
    resolveMemberName,
    resolveMilestone,
    resolvePhase,
    resolvePortfolioTargets,
    resolveProject,
    resolveSprint,
    resolveStatusId,
    resolveWorkitem,
    type ParsedArgs
} from '../resolve';
import { CliError, commitMutation, hydrateProjectHistory } from '../storage';

function readJsonPayload(flags: ParsedArgs['flags']): Record<string, unknown> {
    const raw = getStringFlag(flags, 'json');
    if (!raw) return {};
    const text = raw.startsWith('@') ? fs.readFileSync(raw.slice(1), 'utf8') : raw;
    try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('JSON payload must be an object.');
        }
        return parsed as Record<string, unknown>;
    } catch (error) {
        throw new CliError('INVALID_JSON', `Failed to parse --json payload: ${(error as Error).message}`);
    }
}

function parseChecklist(raw: unknown): ChecklistItem[] {
    if (!Array.isArray(raw)) throw new CliError('INVALID_INPUT', 'checklist must be an array.');
    return raw.map((item) => {
        if (typeof item === 'string') return { text: item.trim(), done: false };
        if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
            return { text: String((item as { text: string }).text).trim(), done: Boolean((item as { done?: unknown }).done) };
        }
        throw new CliError('INVALID_INPUT', 'Invalid checklist item.');
    }).filter((item) => item.text.length > 0);
}

function resolveAssigneesAndResponsible(
    data: BoardData,
    assigneesInput: string[] | undefined,
    responsibleInput: string | null | undefined,
    existing?: { assignees: string[]; responsible: string }
): { assignees: string[]; assigneeIds: string[]; responsible: string; responsibleId: string } {
    const baseAssignees = assigneesInput !== undefined ? assigneesInput : (existing?.assignees || []);
    const members = baseAssignees.map((name) => resolveMemberName(data, name));
    const unique = new Map(members.map((m) => [m.id, m]));
    let responsibleMember = responsibleInput === undefined
        ? (existing?.responsible ? resolveMemberName(data, existing.responsible) : undefined)
        : responsibleInput === null || responsibleInput === ''
            ? undefined
            : resolveMemberName(data, responsibleInput);
    if (responsibleMember && !unique.has(responsibleMember.id)) {
        unique.set(responsibleMember.id, responsibleMember);
    }
    const list = [...unique.values()];
    if (responsibleMember && !list.some((m) => m.id === responsibleMember!.id)) {
        responsibleMember = undefined;
    }
    return {
        assignees: list.map((m) => m.name),
        assigneeIds: list.map((m) => m.id),
        responsible: responsibleMember?.name || '',
        responsibleId: responsibleMember?.id || ''
    };
}

function resolveTags(data: BoardData, tagsInput: string[]): string[] {
    const known = data.extensions.project?.tags || [];
    return [...new Set(tagsInput.map((raw) => {
        const match = known.find((tag) => projectNameKey(tag) === projectNameKey(raw));
        if (!match) {
            throw new CliError('UNKNOWN_TAG', `Unknown project tag "${raw}". Available tags: ${known.join(', ') || '(none)'}.`);
        }
        return match;
    }))];
}

function runAutomations(
    draft: BoardData,
    before: BoardData,
    approveConfirm: boolean
) {
    const events = collectTaskEvents(draft, before);
    const prior = structuredClone(draft.board.tasks);
    const proposals: AutomationEffect[] = [];
    const effects = applyHierarchyAutomations(draft, before, (effect) => {
        if (approveConfirm) return true;
        proposals.push({ ...effect, outcome: 'rejected' });
        return false;
    });
    events.push(...automationEvents(draft, prior, effects));
    const stories = structuredClone(draft.board.tasks);
    for (const effect of applyStoryAutomation(draft, before)) {
        const event = buildTaskTimelineEvent(stories.find(t => t.id === effect.storyId), draft.board.tasks.find(t => t.id === effect.storyId));
        events.push({ ...(event || { kind: 'task.automation.blocked', entityType: 'task', entityId: String(effect.storyId), summary: 'Story transition blocked' }),
            meta: { automatic: true, automationRule: 'storyTransition', causeTaskId: effect.taskId, automationOutcome: effect.blocked ? 'blocked' : 'automatic' } });
    }
    return {
        events,
        applied: effects.filter((e) => e.outcome === 'automatic' || e.outcome === 'approved'),
        proposals
    };
}

function collectTaskEvents(draft: BoardData, before: BoardData): TimelineEventInput[] {
    const events: TimelineEventInput[] = [];
    const beforeMap = new Map(before.board.tasks.map((t) => [t.id, t]));
    const afterMap = new Map(draft.board.tasks.map((t) => [t.id, t]));
    for (const [id, after] of afterMap) {
        const prev = beforeMap.get(id);
        const event = buildTaskTimelineEvent(prev, after);
        if (event) events.push(event);
    }
    for (const [id, prev] of beforeMap) {
        if (!afterMap.has(id)) {
            const event = buildTaskTimelineEvent(prev, null);
            if (event) events.push(event);
        }
    }
    return events;
}

function resolveChecklistIndices(checklist: ChecklistItem[], selector: string, flagName: string): number[] {
    const trimmed = selector.trim();
    if (!trimmed) throw new CliError('INVALID_INPUT', `--${flagName} requires a 1-based index or checklist item text.`);
    if (/^\d+(?:\s*,\s*\d+)*$/.test(trimmed)) {
        const indices = [...new Set(trimmed.split(',').map((part) => Number(part.trim()) - 1))];
        for (const index of indices) {
            if (index < 0 || index >= checklist.length) {
                throw new CliError('INVALID_INPUT', `--${flagName} index ${index + 1} is out of range (checklist has ${checklist.length} items).`);
            }
        }
        return indices;
    }
    const needle = trimmed.toLowerCase();
    const exact = checklist.map((item, index) => ({ item, index })).filter(({ item }) => item.text.toLowerCase() === needle);
    if (exact.length === 1) return [exact[0].index];
    const partial = checklist.map((item, index) => ({ item, index })).filter(({ item }) => item.text.toLowerCase().includes(needle));
    if (partial.length === 1) return [partial[0].index];
    if (partial.length > 1) {
        throw new CliError('AMBIGUOUS_INPUT', `--${flagName} "${selector}" matches multiple checklist items; use a 1-based index or exact text.`);
    }
    throw new CliError('INVALID_INPUT', `--${flagName} "${selector}" did not match any checklist item.`);
}

export function runWorkitemCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'list') {
        const typeFilter = getStringFlag(args.flags, 'type')?.toLowerCase();
        const statusFilter = getStringFlag(args.flags, 'status')?.toLowerCase();
        const categoryFilter = getStringFlag(args.flags, 'category')?.toLowerCase();
        const sprintFilter = getStringFlag(args.flags, 'sprint');
        const phaseFilter = getStringFlag(args.flags, 'phase');
        const milestoneFilter = getStringFlag(args.flags, 'milestone');
        const parentFilter = getStringFlag(args.flags, 'parent');
        const responsibleFilter = getStringFlag(args.flags, 'responsible')?.toLowerCase();
        const assigneeFilter = getStringFlag(args.flags, 'assignee')?.toLowerCase();
        const tagFilter = getStringFlag(args.flags, 'tag')?.toLowerCase();
        const priorityFilter = getStringFlag(args.flags, 'priority')?.toLowerCase();
        const searchFilter = getStringFlag(args.flags, 'search')?.toLowerCase();
        const onlyBlocked = getBoolFlag(args.flags, 'blocked');
        const onlyUnaccepted = getBoolFlag(args.flags, 'unaccepted');
        const onlyOpen = getBoolFlag(args.flags, 'open');
        const onlyOverdue = getBoolFlag(args.flags, 'overdue');
        const dueBefore = getStringFlag(args.flags, 'due-before');
        const sortBy = getStringFlag(args.flags, 'sort')?.toLowerCase();
        const limit = getNumberFlag(args.flags, 'limit');

        if (priorityFilter && !['high', 'medium', 'low', 'none'].includes(priorityFilter)) {
            throw new CliError('INVALID_INPUT', `Invalid --priority "${priorityFilter}". Valid: high, medium, low, none.`);
        }
        if (dueBefore && !parseRoadmapIsoDate(dueBefore)) {
            throw new CliError('INVALID_DATES', `Invalid --due-before date "${dueBefore}" (expected YYYY-MM-DD).`);
        }
        if (sortBy && !['priority', 'due', 'updated', 'score', 'id'].includes(sortBy)) {
            throw new CliError('INVALID_INPUT', `Invalid --sort "${sortBy}". Valid: priority, due, updated, score, id.`);
        }
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
            throw new CliError('INVALID_INPUT', '--limit must be a positive integer.');
        }

        const { mode, targets, errors } = resolvePortfolioTargets(args.flags);
        if (mode === 'portfolio') {
            if (phaseFilter || milestoneFilter || parentFilter || (sprintFilter && !['backlog', 'none'].includes(sprintFilter.toLowerCase()))) {
                throw new CliError('INVALID_INPUT', 'With --all, project-specific --phase, --milestone, --parent, and named --sprint filters are not supported (use --sprint backlog|none or specify --project).');
            }
        }

        const today = todayLocalIsoDate();
        type WorkitemEntry = {
            task: Task;
            summary: ReturnType<typeof formatWorkitemSummary> & { project?: { folder: string; title: string; acronym: string } };
            projectKey: string;
        };

        const entries: WorkitemEntry[] = [];
        for (const loaded of targets) {
            const data = loaded.data;
            const blockedIds = getDependencyBlockedTaskIds(data);
            const projectInfo = { folder: loaded.folder, title: data.board.settings.title, acronym: data.extensions.project?.acronym || '' };
            const resolvedSprint = sprintFilter && !['backlog', 'none'].includes(sprintFilter.toLowerCase())
                ? resolveSprint(data, sprintFilter).id : undefined;
            const resolvedPhase = phaseFilter ? resolvePhase(data, phaseFilter).id : undefined;
            const resolvedMilestone = milestoneFilter ? resolveMilestone(data, milestoneFilter).id : undefined;
            const resolvedParent = parentFilter ? resolveWorkitem(data, parentFilter).id : undefined;

            for (const task of data.board.tasks) {
                const type = workitemType(task);
                const cat = statusCategory(task.status, data, task);
                if (typeFilter && type !== typeFilter) continue;
                if (statusFilter && task.status.toLowerCase() !== statusFilter) continue;
                if (categoryFilter && cat !== categoryFilter) continue;
                if (onlyOpen && isTerminal(data, task)) continue;
                if (onlyOverdue && (isTerminal(data, task) || !task.dueDate || task.dueDate >= today)) continue;
                if (dueBefore && (!task.dueDate || task.dueDate > dueBefore)) continue;
                if (priorityFilter) {
                    if (priorityFilter === 'none' ? task.priority !== null : task.priority !== priorityFilter) continue;
                }
                if (sprintFilter) {
                    const lower = sprintFilter.toLowerCase();
                    if (lower === 'backlog') {
                        if (!isPlanningUnit(data, task) || !hasPendingWork(data, task) || eligibleSprint(data, task.sprintId)) continue;
                    } else if (lower === 'none') {
                        if (task.sprintId) continue;
                    } else if (task.sprintId !== resolvedSprint) {
                        continue;
                    }
                }
                if (resolvedPhase && effectivePlanning(data, task, 'phaseId') !== resolvedPhase) continue;
                if (resolvedMilestone && effectivePlanning(data, task, 'milestoneId') !== resolvedMilestone) continue;
                if (resolvedParent !== undefined && task.parentId !== resolvedParent) continue;
                if (responsibleFilter && task.responsible.toLowerCase() !== responsibleFilter) continue;
                if (assigneeFilter && !task.assignees.some((a) => a.toLowerCase() === assigneeFilter)) continue;
                if (tagFilter && !task.tags.some((t) => t.toLowerCase() === tagFilter)) continue;
                if (onlyBlocked && !(task.blocked || blockedIds.has(task.id))) continue;
                if (onlyUnaccepted && !(['story', 'bug'].includes(type) && !task.acceptance && cat === 'testing')) continue;
                if (searchFilter) {
                    const hay = `${workitemLabel(task)} ${task.title} ${task.description} ${task.tags.join(' ')}`.toLowerCase();
                    if (!hay.includes(searchFilter)) continue;
                }
                entries.push({
                    task,
                    summary: {
                        ...(mode === 'portfolio' ? { project: projectInfo } : {}),
                        ...formatWorkitemSummary(data, task, blockedIds)
                    },
                    projectKey: projectInfo.acronym || projectInfo.folder
                });
            }
        }

        if (sortBy) {
            entries.sort((a, b) => {
                if (sortBy === 'priority') {
                    return priorityRank(a.task.priority) - priorityRank(b.task.priority)
                        || (a.task.dueDate || '9999-99-99').localeCompare(b.task.dueDate || '9999-99-99')
                        || a.task.id - b.task.id;
                }
                if (sortBy === 'due') {
                    return (a.task.dueDate || '9999-99-99').localeCompare(b.task.dueDate || '9999-99-99')
                        || priorityRank(a.task.priority) - priorityRank(b.task.priority)
                        || a.task.id - b.task.id;
                }
                if (sortBy === 'updated') {
                    return b.task.updatedAt.localeCompare(a.task.updatedAt) || a.task.id - b.task.id;
                }
                if (sortBy === 'score') {
                    const sa = taskScore(a.task) ?? -1;
                    const sb = taskScore(b.task) ?? -1;
                    return sb - sa || priorityRank(a.task.priority) - priorityRank(b.task.priority) || a.task.id - b.task.id;
                }
                return a.projectKey.localeCompare(b.projectKey) || a.task.id - b.task.id;
            });
        }

        const total = entries.length;
        const truncated = limit !== undefined && total > limit;
        const sliced = limit !== undefined ? entries.slice(0, limit) : entries;
        const workitems = sliced.map((entry) => entry.summary);

        if (mode === 'portfolio') {
            return {
                mode: 'portfolio',
                total,
                ...(truncated ? { returned: workitems.length, truncated: true } : {}),
                workitems,
                errors
            };
        }
        const loaded = targets[0];
        return {
            project: { folder: loaded.folder, title: loaded.data.board.settings.title, acronym: loaded.data.extensions.project?.acronym || '' },
            total,
            ...(truncated ? { returned: workitems.length, truncated: true } : {}),
            workitems
        };
    }

    if (subcommand === 'get') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'workitem get requires <workitem-id-or-displayId>.');
        const wantHistory = getBoolFlag(args.flags, 'history');
        const wantComments = getBoolFlag(args.flags, 'comments') || wantHistory;
        const loaded = resolveProject(args.flags, { withHistory: wantComments || wantHistory });
        const task = resolveWorkitem(loaded.data, ref);
        const detail = formatWorkitemDetail(loaded, task);
        const comments = wantComments
            ? visibleComments(loaded.data, task).map((c) => ({ id: c.id, at: c.at, author: c.author.name, text: c.text }))
            : getComments(loaded.data).filter((c) => c.taskId === task.id).map((c) => ({ id: c.id, at: c.at, author: c.author.name, text: c.text }));
        const history = wantHistory
            ? (loaded.data.extensions.timeline?.events || [])
                .filter((e) => e.entityType === 'task' && e.entityId === String(task.id))
                .map((e) => ({ id: e.id, at: e.at, kind: e.kind, summary: e.summary, changes: e.changes || null }))
            : undefined;
        return {
            ...detail,
            comments,
            ...(history ? { history } : {})
        };
    }

    if (subcommand === 'create') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const payload = readJsonPayload(args.flags);
        const typeRaw = String(getStringFlag(args.flags, 'type') ?? payload.type ?? 'task').toLowerCase() as WorkitemType;
        if (!WORKITEM_TYPES.includes(typeRaw)) {
            throw new CliError('INVALID_INPUT', `Invalid --type "${typeRaw}". Valid: ${WORKITEM_TYPES.join(', ')}.`);
        }
        const title = String(getStringFlag(args.flags, 'title') ?? payload.title ?? '').trim();
        if (!title) throw new CliError('INVALID_INPUT', 'workitem create requires --title <title>.');
        if (title.length > TASK_TITLE_MAX_LENGTH) {
            throw new CliError('INVALID_INPUT', `Workitem title exceeds ${TASK_TITLE_MAX_LENGTH} characters (${title.length}).`);
        }

        const noChildTask = getBoolFlag(args.flags, 'no-child-task') || payload.noChildTask === true;
        const approveAutomations = getBoolFlag(args.flags, 'approve-automations');

        return commitMutation(loaded, (draft, before) => {
            const acronym = draft.extensions.project?.acronym;
            if (!acronym) throw new CliError('MISSING_ACRONYM', 'Project has no acronym configured.');

            let parentId: number | null = null;
            const parentRef = getStringFlag(args.flags, 'parent') ?? (payload.parent != null ? String(payload.parent) : undefined);
            if (parentRef) {
                if (typeRaw === 'epic') throw new CliError('INVALID_PARENT', 'An Epic cannot have a parent.');
                const parent = resolveWorkitem(draft, parentRef);
                if (!validParent(typeRaw, parent)) {
                    throw new CliError('INVALID_PARENT', `A ${typeRaw} cannot be placed under ${workitemType(parent)} (${workitemLabel(parent)}).`);
                }
                parentId = parent.id;
            }

            const workflow = getWorkflow(draft, { type: typeRaw });
            const statusFlag = getStringFlag(args.flags, 'status') ?? (typeof payload.status === 'string' ? payload.status : undefined);
            const backlogState = workflow.states.find((s) => s.id === workflow.references.backlog) || workflow.states.find((s) => s.category === 'backlog') || workflow.states[0];
            const status = statusFlag ? resolveStatusId(draft, { type: typeRaw }, statusFlag) : backlogState.id;
            if (['story', 'bug'].includes(typeRaw) && statusCategory(status, draft, { type: typeRaw }) === 'completed') {
                throw new CliError('ACCEPTANCE_REQUIRED', 'Cannot create a Story or Bug directly in a Completed state without Functional Acceptance.');
            }

            const priorityRaw = getStringFlag(args.flags, 'priority') ?? (typeof payload.priority === 'string' ? payload.priority : undefined);
            let priority: Priority | null = null;
            if (priorityRaw) {
                const p = priorityRaw.toLowerCase();
                if (!['high', 'medium', 'low'].includes(p)) throw new CliError('INVALID_INPUT', `Invalid priority "${priorityRaw}".`);
                priority = p as Priority;
            }

            const effortRaw = getStringFlag(args.flags, 'effort') ?? (typeof payload.effort === 'string' ? payload.effort : undefined);
            let effort: Effort | null = null;
            if (effortRaw) {
                if (typeRaw === 'epic') throw new CliError('INVALID_FIELD', 'Epics cannot have effort.');
                const e = effortRaw.toUpperCase();
                if (!isEffort(e)) throw new CliError('INVALID_INPUT', `Invalid effort "${effortRaw}". Valid: XS, S, M, L, XL.`);
                effort = e as Effort;
            }

            const dueDate = getStringFlag(args.flags, 'due') ?? (typeof payload.dueDate === 'string' ? payload.dueDate : '');
            if (dueDate && !parseRoadmapIsoDate(dueDate)) {
                throw new CliError('INVALID_INPUT', `Invalid --due date "${dueDate}" (expected YYYY-MM-DD).`);
            }

            const assigneesInput = getListFlag(args.flags, 'assignees') ?? (Array.isArray(payload.assignees) ? payload.assignees.map(String) : undefined);
            const responsibleInput = getStringFlag(args.flags, 'responsible') ?? (typeof payload.responsible === 'string' ? payload.responsible : undefined);
            const people = resolveAssigneesAndResponsible(draft, assigneesInput, responsibleInput);

            const tagsInput = getListFlag(args.flags, 'tags') ?? (Array.isArray(payload.tags) ? payload.tags.map(String) : []);
            const tags = resolveTags(draft, tagsInput);

            let phaseId = '';
            let phaseMode: Task['phaseMode'] = parentId != null ? 'inherit' : 'explicit';
            const phaseRef = getStringFlag(args.flags, 'phase') ?? (typeof payload.phase === 'string' ? payload.phase : undefined);
            if (phaseRef === 'inherit' && parentId == null) throw new CliError('INVALID_PHASE', 'Inheritance requires a parent.');
            if (phaseRef && phaseRef !== 'inherit') {
                const phase = resolvePhase(draft, phaseRef);
                if (!isLeafPhase(draft.extensions.roadmap?.phases || [], phase.id)) {
                    throw new CliError('INVALID_PHASE', `Phase "${phase.title}" is not a leaf phase. Assign to one of its child phases.`);
                }
                phaseId = phase.id;
                phaseMode = 'explicit';
            }

            let milestoneId = '';
            let milestoneMode: Task['milestoneMode'] = parentId != null ? 'inherit' : 'explicit';
            const milestoneRef = getStringFlag(args.flags, 'milestone') ?? (typeof payload.milestone === 'string' ? payload.milestone : undefined);
            if (milestoneRef === 'inherit' && parentId == null) throw new CliError('INVALID_MILESTONE', 'Inheritance requires a parent.');
            if (milestoneRef && milestoneRef !== 'inherit') {
                milestoneId = resolveMilestone(draft, milestoneRef).id;
                milestoneMode = 'explicit';
            }

            let sprintId = '';
            const sprintRef = getStringFlag(args.flags, 'sprint') ?? (typeof payload.sprint === 'string' ? payload.sprint : undefined);
            if (sprintRef) {
                if (typeRaw === 'epic') throw new CliError('INVALID_FIELD', 'Epics cannot be assigned to a Sprint.');
                const sprint = resolveSprint(draft, sprintRef);
                if (!eligibleSprint(draft, sprint.id)) {
                    throw new CliError('CLOSED_SPRINT', `Sprint "${sprint.title}" is already closed.`);
                }
                sprintId = sprint.id;
            }

            const sp = getNumberFlag(args.flags, 'story-points') ?? (typeof payload.storyPoints === 'number' ? payload.storyPoints : undefined);
            const description = String(getStringFlag(args.flags, 'description') ?? payload.description ?? '');
            const checklist = payload.checklist !== undefined ? parseChecklist(payload.checklist) : [];
            const blocked = getBoolFlag(args.flags, 'blocked') || payload.blocked === true;
            const blockerReason = String(getStringFlag(args.flags, 'blocker-reason') ?? payload.blockerReason ?? '');
            if (blocked && !blockerReason.trim()) {
                throw new CliError('INVALID_INPUT', 'Blocked workitems require --blocker-reason.');
            }

            const id = reservedTaskHighWaterMark(draft) + 1;
            const timestamp = nowIso();
            const created: Task = normalizeTask({
                id,
                type: typeRaw,
                displayId: createWorkitemDisplayId(acronym, { id, type: typeRaw }),
                permanentId: `workitem:${encodeURIComponent(draft.extensions.project!.id)}:${id}:${encodeURIComponent(timestamp)}`,
                title,
                description,
                status,
                priority,
                effort,
                dueDate,
                assignees: people.assignees,
                responsible: people.responsible,
                tags,
                blocked,
                blockerReason: blocked ? blockerReason.trim() : '',
                checklist,
                attachments: [],
                archived: false,
                createdAt: timestamp,
                updatedAt: timestamp,
                statusChangedAt: timestamp,
                phaseId,
                milestoneId,
                sprintId,
                phaseMode,
                milestoneMode,
                ...(parentId != null ? { parentId } : {})
            });
            created.assigneeIds = people.assigneeIds;
            created.responsibleId = people.responsibleId;

            if (typeRaw === 'epic') {
                const objective = getStringFlag(args.flags, 'objective') ?? (typeof payload.objective === 'string' ? payload.objective : undefined);
                const scope = getStringFlag(args.flags, 'scope') ?? (typeof payload.scope === 'string' ? payload.scope : undefined);
                const businessValue = getStringFlag(args.flags, 'business-value') ?? (typeof payload.businessValue === 'string' ? payload.businessValue : undefined);
                if (objective !== undefined) created.objective = objective;
                if (scope !== undefined) created.scope = scope;
                if (businessValue !== undefined) created.businessValue = businessValue;
            } else if (typeRaw === 'story') {
                const ac = getStringFlag(args.flags, 'acceptance-criteria') ?? (typeof payload.acceptanceCriteria === 'string' ? payload.acceptanceCriteria : undefined);
                if (ac !== undefined) created.acceptanceCriteria = ac;
            } else if (typeRaw === 'bug') {
                const steps = getStringFlag(args.flags, 'steps') ?? (typeof payload.stepsToReproduce === 'string' ? payload.stepsToReproduce : undefined);
                const expected = getStringFlag(args.flags, 'expected') ?? (typeof payload.expectedResult === 'string' ? payload.expectedResult : undefined);
                const actual = getStringFlag(args.flags, 'actual') ?? (typeof payload.actualResult === 'string' ? payload.actualResult : undefined);
                const severity = getStringFlag(args.flags, 'severity') ?? (typeof payload.severity === 'string' ? payload.severity : undefined);
                const environment = getStringFlag(args.flags, 'environment') ?? (typeof payload.environment === 'string' ? payload.environment : undefined);
                if (steps !== undefined) created.stepsToReproduce = steps;
                if (expected !== undefined) created.expectedResult = expected;
                if (actual !== undefined) created.actualResult = actual;
                if (severity !== undefined) created.severity = severity;
                if (environment !== undefined) created.environment = environment;
            }

            if (sp !== undefined) {
                draft.board.tasks.push(created);
                if (!isPlanningUnit(draft, created)) {
                    throw new CliError('INVALID_FIELD', 'Story Points can only be set on a Planning Unit (Story, Bug, or standalone Task).');
                }
                created.storyPoints = sp;
            } else {
                draft.board.tasks.push(created);
            }

            // Mirror TeamOS UI: creating a Bug automatically creates one child Task unless opted out.
            let autoChildTask: Task | undefined;
            if (typeRaw === 'bug' && !noChildTask) {
                const childId = reservedTaskHighWaterMark(draft) + 1;
                const taskWorkflow = getWorkflow(draft, { type: 'task' });
                const taskBacklog = taskWorkflow.states.find((s) => s.id === taskWorkflow.references.backlog) || taskWorkflow.states.find((s) => s.category === 'backlog') || taskWorkflow.states[0];
                const childTitle = `Fix: ${title}`.slice(0, TASK_TITLE_MAX_LENGTH);
                autoChildTask = normalizeTask({
                    id: childId,
                    type: 'task',
                    parentId: created.id,
                    displayId: createWorkitemDisplayId(acronym, { id: childId, type: 'task' }),
                    permanentId: `workitem:${encodeURIComponent(draft.extensions.project!.id)}:${childId}:${encodeURIComponent(timestamp)}`,
                    title: childTitle,
                    description: '',
                    status: taskBacklog.id,
                    priority,
                    effort: null,
                    dueDate: '',
                    assignees: people.assignees,
                    responsible: people.responsible,
                    tags,
                    blocked: false,
                    blockerReason: '',
                    checklist: [],
                    attachments: [],
                    archived: false,
                    createdAt: timestamp,
                    updatedAt: timestamp,
                    statusChangedAt: timestamp,
                    phaseId: '',
                    milestoneId: '',
                    sprintId: created.sprintId,
                    phaseMode: 'inherit',
                    milestoneMode: 'inherit'
                });
                autoChildTask.assigneeIds = [...people.assigneeIds];
                autoChildTask.responsibleId = people.responsibleId;
                draft.board.tasks.push(autoChildTask);
            }

            const auto = runAutomations(draft, before, approveAutomations);
            const events = auto.events;
            return {
                result: {
                    workitem: formatWorkitemSummary(draft, created),
                    ...(autoChildTask ? { autoChildTask: formatWorkitemSummary(draft, autoChildTask) } : {}),
                    ...(auto.applied.length ? { automationsApplied: auto.applied } : {})
                },
                events,
                proposals: auto.proposals
            };
        }, { dryRun });
    }

    if (subcommand === 'update') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'workitem update requires <workitem-id-or-displayId>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const approveAutomations = getBoolFlag(args.flags, 'approve-automations');
        const payload = readJsonPayload(args.flags);

        return commitMutation(loaded, (draft, before) => {
            const task = resolveWorkitem(draft, ref);
            const type = workitemType(task);
            const beforeTask = structuredClone(task);

            const nextTitle = getStringFlag(args.flags, 'title') ?? (typeof payload.title === 'string' ? payload.title : undefined);
            if (nextTitle !== undefined) {
                const trimmed = nextTitle.trim();
                if (!trimmed || trimmed.length > TASK_TITLE_MAX_LENGTH) {
                    throw new CliError('INVALID_INPUT', `Title must be 1–${TASK_TITLE_MAX_LENGTH} characters.`);
                }
                task.title = trimmed;
            }
            const nextDesc = getStringFlag(args.flags, 'description') ?? (typeof payload.description === 'string' ? payload.description : undefined);
            if (nextDesc !== undefined) task.description = nextDesc;

            const nextPriority = getStringFlag(args.flags, 'priority') ?? (payload.priority !== undefined ? String(payload.priority ?? '') : undefined);
            if (nextPriority !== undefined) {
                if (!nextPriority || nextPriority === 'null' || nextPriority === 'none') task.priority = null;
                else if (['high', 'medium', 'low'].includes(nextPriority.toLowerCase())) task.priority = nextPriority.toLowerCase() as Priority;
                else throw new CliError('INVALID_INPUT', `Invalid priority "${nextPriority}".`);
            }

            const nextEffort = getStringFlag(args.flags, 'effort') ?? (payload.effort !== undefined ? String(payload.effort ?? '') : undefined);
            if (nextEffort !== undefined) {
                if (type === 'epic') throw new CliError('INVALID_FIELD', 'Epics cannot have effort.');
                if (!nextEffort || nextEffort === 'null' || nextEffort === 'none') task.effort = null;
                else if (isEffort(nextEffort.toUpperCase())) task.effort = nextEffort.toUpperCase() as Effort;
                else throw new CliError('INVALID_INPUT', `Invalid effort "${nextEffort}".`);
            }

            const nextDue = getStringFlag(args.flags, 'due') ?? (typeof payload.dueDate === 'string' ? payload.dueDate : undefined);
            if (nextDue !== undefined) {
                if (nextDue === '' || nextDue === 'none') task.dueDate = '';
                else if (parseRoadmapIsoDate(nextDue)) task.dueDate = nextDue;
                else throw new CliError('INVALID_INPUT', `Invalid due date "${nextDue}".`);
            }

            const spFlag = getStringFlag(args.flags, 'story-points');
            if (spFlag !== undefined || 'storyPoints' in payload) {
                if (spFlag === 'none' || spFlag === 'null' || payload.storyPoints === null) {
                    delete task.storyPoints;
                } else {
                    const value = spFlag !== undefined ? Number(spFlag) : Number(payload.storyPoints);
                    if (!Number.isFinite(value) || value < 0) throw new CliError('INVALID_INPUT', 'storyPoints must be a non-negative number.');
                    if (!isPlanningUnit(draft, task)) throw new CliError('INVALID_FIELD', 'Only Planning Units can carry Story Points.');
                    task.storyPoints = value;
                }
            }

            const assigneesInput = getListFlag(args.flags, 'assignees') ?? (Array.isArray(payload.assignees) ? payload.assignees.map(String) : undefined);
            const addAssignees = getListFlag(args.flags, 'add-assignees');
            const removeAssignees = getListFlag(args.flags, 'remove-assignees');
            if (assigneesInput !== undefined && (addAssignees || removeAssignees)) {
                throw new CliError('INVALID_INPUT', 'Use either --assignees or --add-assignees/--remove-assignees, not both.');
            }
            const responsibleFlag = getStringFlag(args.flags, 'responsible');
            const responsibleInput = responsibleFlag !== undefined
                ? (responsibleFlag === 'none' ? null : responsibleFlag)
                : ('responsible' in payload ? (payload.responsible ? String(payload.responsible) : null) : undefined);
            let mergedAssignees = assigneesInput;
            if (addAssignees || removeAssignees) {
                const current = new Map(task.assignees.map((name) => {
                    const member = resolveMemberName(draft, name);
                    return [member.id, member];
                }));
                for (const name of addAssignees || []) {
                    const member = resolveMemberName(draft, name);
                    current.set(member.id, member);
                }
                for (const name of removeAssignees || []) {
                    const member = resolveMemberName(draft, name);
                    if (task.responsibleId === member.id && responsibleInput === undefined) {
                        throw new CliError('INVALID_INPUT', `Cannot remove responsible member "${member.name}" without also clearing or changing --responsible.`);
                    }
                    current.delete(member.id);
                }
                mergedAssignees = [...current.values()].map((m) => m.name);
            }
            if (mergedAssignees !== undefined || responsibleInput !== undefined) {
                const people = resolveAssigneesAndResponsible(draft, mergedAssignees, responsibleInput, task);
                task.assignees = people.assignees;
                task.assigneeIds = people.assigneeIds;
                task.responsible = people.responsible;
                task.responsibleId = people.responsibleId;
            }

            const tagsInput = getListFlag(args.flags, 'tags') ?? (Array.isArray(payload.tags) ? payload.tags.map(String) : undefined);
            const addTags = getListFlag(args.flags, 'add-tags');
            const removeTags = getListFlag(args.flags, 'remove-tags');
            if (tagsInput !== undefined && (addTags || removeTags)) {
                throw new CliError('INVALID_INPUT', 'Use either --tags or --add-tags/--remove-tags, not both.');
            }
            if (tagsInput !== undefined) {
                task.tags = resolveTags(draft, tagsInput);
            } else if (addTags || removeTags) {
                const current = new Set(task.tags);
                for (const tag of resolveTags(draft, addTags || [])) current.add(tag);
                for (const raw of removeTags || []) {
                    const key = projectNameKey(raw);
                    for (const existing of [...current]) {
                        if (projectNameKey(existing) === key) current.delete(existing);
                    }
                }
                task.tags = [...current];
            }

            if ('blocked' in args.flags || 'blocked' in payload) {
                const blocked = 'blocked' in args.flags ? getBoolFlag(args.flags, 'blocked') : Boolean(payload.blocked);
                task.blocked = blocked;
                if (!blocked) task.blockerReason = '';
            }
            const reason = getStringFlag(args.flags, 'blocker-reason') ?? (typeof payload.blockerReason === 'string' ? payload.blockerReason : undefined);
            if (reason !== undefined) {
                task.blockerReason = reason.trim();
                if (task.blockerReason) task.blocked = true;
            }
            if (task.blocked && !task.blockerReason.trim()) {
                throw new CliError('INVALID_INPUT', 'Blocked workitems require --blocker-reason.');
            }

            const parentRef = getStringFlag(args.flags, 'parent') ?? ('parent' in payload ? String(payload.parent ?? 'none') : undefined);
            if (parentRef !== undefined) {
                if (parentRef === 'none' || parentRef === '') {
                    task.parentId = null;
                } else {
                    if (type === 'epic') throw new CliError('INVALID_PARENT', 'An Epic cannot have a parent.');
                    const parent = resolveWorkitem(draft, parentRef);
                    if (!validParent(type, parent)) throw new CliError('INVALID_PARENT', `Invalid parent ${workitemLabel(parent)} for ${type}.`);
                    task.parentId = parent.id;
                }
            }

            const phaseRef = getStringFlag(args.flags, 'phase') ?? (typeof payload.phase === 'string' ? payload.phase : undefined);
            if (phaseRef !== undefined) {
                if (phaseRef === 'inherit') { task.phaseMode = 'inherit'; task.phaseId = ''; }
                else if (phaseRef === 'none' || phaseRef === '') { task.phaseMode = 'none'; task.phaseId = ''; }
                else {
                    const phase = resolvePhase(draft, phaseRef);
                    if (!isLeafPhase(draft.extensions.roadmap?.phases || [], phase.id)) {
                        throw new CliError('INVALID_PHASE', `Phase "${phase.title}" is not a leaf phase.`);
                    }
                    task.phaseMode = 'explicit';
                    task.phaseId = phase.id;
                }
            }

            const milestoneRef = getStringFlag(args.flags, 'milestone') ?? (typeof payload.milestone === 'string' ? payload.milestone : undefined);
            if (milestoneRef !== undefined) {
                if (milestoneRef === 'inherit') { task.milestoneMode = 'inherit'; task.milestoneId = ''; }
                else if (milestoneRef === 'none' || milestoneRef === '') { task.milestoneMode = 'none'; task.milestoneId = ''; }
                else {
                    task.milestoneMode = 'explicit';
                    task.milestoneId = resolveMilestone(draft, milestoneRef).id;
                }
            }

            const sprintRef = getStringFlag(args.flags, 'sprint') ?? (typeof payload.sprint === 'string' ? payload.sprint : undefined);
            if (sprintRef !== undefined) {
                if (type === 'epic') throw new CliError('INVALID_FIELD', 'Epics cannot be assigned to a Sprint.');
                if (sprintRef === 'none' || sprintRef === '') {
                    task.sprintId = '';
                } else {
                    const sprint = resolveSprint(draft, sprintRef);
                    if (!eligibleSprint(draft, sprint.id)) throw new CliError('CLOSED_SPRINT', `Sprint "${sprint.title}" is already closed.`);
                    task.sprintId = sprint.id;
                }
            }

            const checkFlag = getStringFlag(args.flags, 'check');
            const uncheckFlag = getStringFlag(args.flags, 'uncheck');
            const addCheckFlag = getStringFlag(args.flags, 'add-check');
            if (payload.checklist !== undefined && (checkFlag || uncheckFlag || addCheckFlag)) {
                throw new CliError('INVALID_INPUT', 'Use either --json checklist replacement or --check/--uncheck/--add-check, not both.');
            }
            if (payload.checklist !== undefined) {
                task.checklist = parseChecklist(payload.checklist);
            } else if (checkFlag || uncheckFlag || addCheckFlag) {
                task.checklist = task.checklist.map((item) => ({ ...item }));
                if (checkFlag) {
                    for (const idx of resolveChecklistIndices(task.checklist, checkFlag, 'check')) task.checklist[idx].done = true;
                }
                if (uncheckFlag) {
                    for (const idx of resolveChecklistIndices(task.checklist, uncheckFlag, 'uncheck')) task.checklist[idx].done = false;
                }
                if (addCheckFlag !== undefined) {
                    const text = addCheckFlag.trim();
                    if (!text) throw new CliError('INVALID_INPUT', '--add-check requires non-empty text.');
                    task.checklist.push({ text, done: false });
                }
            }
            const prList = getListFlag(args.flags, 'prs') ?? (Array.isArray(payload.pullRequests) ? payload.pullRequests.map(String) : undefined);
            if (prList !== undefined) {
                if (type === 'epic') throw new CliError('INVALID_FIELD', 'Epics cannot have pullRequests.');
                task.pullRequests = [...new Set([...(task.pullRequests || []), ...prList])];
            }

            if (type === 'epic') {
                const objective = getStringFlag(args.flags, 'objective') ?? (typeof payload.objective === 'string' ? payload.objective : undefined);
                const scope = getStringFlag(args.flags, 'scope') ?? (typeof payload.scope === 'string' ? payload.scope : undefined);
                const businessValue = getStringFlag(args.flags, 'business-value') ?? (typeof payload.businessValue === 'string' ? payload.businessValue : undefined);
                if (objective !== undefined) task.objective = objective;
                if (scope !== undefined) task.scope = scope;
                if (businessValue !== undefined) task.businessValue = businessValue;
            } else if (type === 'story') {
                const ac = getStringFlag(args.flags, 'acceptance-criteria') ?? (typeof payload.acceptanceCriteria === 'string' ? payload.acceptanceCriteria : undefined);
                if (ac !== undefined) {
                    if (task.acceptance && ac !== (task.acceptanceCriteria || '')) {
                        throw new CliError('REACCEPTANCE_REQUIRED', 'Editing Acceptance Criteria on an accepted Story requires moving it out of Completed or re-accepting explicitly via `accept`.');
                    }
                    task.acceptanceCriteria = ac;
                }
            } else if (type === 'bug') {
                const steps = getStringFlag(args.flags, 'steps') ?? (typeof payload.stepsToReproduce === 'string' ? payload.stepsToReproduce : undefined);
                const expected = getStringFlag(args.flags, 'expected') ?? (typeof payload.expectedResult === 'string' ? payload.expectedResult : undefined);
                const actual = getStringFlag(args.flags, 'actual') ?? (typeof payload.actualResult === 'string' ? payload.actualResult : undefined);
                const severity = getStringFlag(args.flags, 'severity') ?? (typeof payload.severity === 'string' ? payload.severity : undefined);
                const environment = getStringFlag(args.flags, 'environment') ?? (typeof payload.environment === 'string' ? payload.environment : undefined);
                if (steps !== undefined) task.stepsToReproduce = steps;
                if (expected !== undefined) task.expectedResult = expected;
                if (actual !== undefined) task.actualResult = actual;
                if (severity !== undefined) task.severity = severity;
                if (environment !== undefined) task.environment = environment;
            }

            if (JSON.stringify(beforeTask) === JSON.stringify(task)) {
                return { unchanged: true, result: { workitem: formatWorkitemSummary(draft, task) }, events: [] };
            }
            task.updatedAt = nowIso();
            const auto = runAutomations(draft, before, approveAutomations);
            const events = auto.events;
            return {
                result: {
                    workitem: formatWorkitemSummary(draft, task),
                    ...(auto.applied.length ? { automationsApplied: auto.applied } : {})
                },
                events,
                proposals: auto.proposals
            };
        }, { dryRun });
    }

    if (subcommand === 'move') {
        const ref = args.positionals[0];
        const statusInput = getStringFlag(args.flags, 'status') || args.positionals[1];
        if (!ref || !statusInput) throw new CliError('INVALID_INPUT', 'workitem move requires <workitem> --status <status>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const approveAutomations = getBoolFlag(args.flags, 'approve-automations');

        return commitMutation(loaded, (draft, before) => {
            const task = resolveWorkitem(draft, ref);
            const nextStatus = resolveStatusId(draft, task, statusInput);
            if (task.status === nextStatus) {
                return { unchanged: true, result: { workitem: formatWorkitemSummary(draft, task) }, events: [] };
            }
            if (!canTransition(draft, task.status, nextStatus, task)) {
                const workflow = getWorkflow(draft, task);
                const allowed = workflow.transitions[task.status] || [];
                throw new CliError(
                    'INVALID_TRANSITION',
                    `Cannot transition ${workitemLabel(task)} from "${task.status}" to "${nextStatus}". Allowed next states: ${allowed.join(', ') || '(none)'}.`
                );
            }
            const nextCategory = statusCategory(nextStatus, draft, task);
            const type = workitemType(task);
            if (['story', 'bug'].includes(type) && nextCategory === 'completed') {
                throw new CliError(
                    'ACCEPTANCE_REQUIRED',
                    `Completing ${workitemLabel(task)} (${type}) requires explicit human Functional Acceptance. Move it to a Testing state or run \`accept ${workitemLabel(task)} --author <member>\` only after the user explicitly confirms acceptance.`
                );
            }
            task.status = nextStatus;
            const timestamp = nowIso();
            task.statusChangedAt = timestamp;
            task.updatedAt = timestamp;
            if (nextCategory !== 'completed') delete task.acceptance;

            const auto = runAutomations(draft, before, approveAutomations);
            const events = auto.events;
            return {
                result: {
                    workitem: formatWorkitemSummary(draft, task),
                    ...(auto.applied.length ? { automationsApplied: auto.applied } : {})
                },
                events,
                proposals: auto.proposals
            };
        }, { dryRun });
    }

    if (subcommand === 'delete') {
        const ref = args.positionals[0];
        if (!ref) throw new CliError('INVALID_INPUT', 'workitem delete requires <workitem>.');
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft, before) => {
            const task = resolveWorkitem(draft, ref);
            const children = childrenOf(draft, task.id);
            if (children.length) {
                throw new CliError(
                    'HAS_CHILDREN',
                    `Cannot delete ${workitemLabel(task)} while it has child workitems: ${children.map(workitemLabel).join(', ')}. Reassign or delete children first.`
                );
            }
            draft.board.tasks = draft.board.tasks.filter((item) => item.id !== task.id);
            removeTaskRelation(draft, task.id);
            const blocks = getDayPlannerBlocks(draft).filter((block) => block.taskId !== task.id);
            setDayPlannerBlocks(draft, blocks);
            const events = collectTaskEvents(draft, before);
            return {
                result: { deleted: { id: task.id, displayId: workitemLabel(task), title: task.title } },
                events
            };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown workitem subcommand "${subcommand}". Expected: list, get, create, update, move, delete.`);
}

export function runRelationCommand(subcommand: string, args: ParsedArgs) {
    const sourceRef = args.positionals[0];
    const targetRef = getStringFlag(args.flags, 'target') || args.positionals[1];
    if (!sourceRef || !targetRef) {
        throw new CliError('INVALID_INPUT', `relation ${subcommand} requires <source> --target <target>.`);
    }
    const loaded = resolveProject(args.flags);
    const dryRun = getBoolFlag(args.flags, 'dry-run');

    if (subcommand === 'add') {
        const kind = (getStringFlag(args.flags, 'kind') || 'related') as 'related' | 'blocks' | 'blockedBy';
        if (!['related', 'blocks', 'blockedBy'].includes(kind)) throw new CliError('INVALID_INPUT', 'Unknown relation kind.');
        const replace = getBoolFlag(args.flags, 'replace');
        return commitMutation(loaded, (draft, before) => {
            const source = resolveWorkitem(draft, sourceRef);
            const target = resolveWorkitem(draft, targetRef);
            const beforeRelations = structuredClone(before.extensions.taskRelations?.relations || []);
            setTaskRelation(draft, source.id, target.id, kind, replace);
            const afterRelations = structuredClone(draft.extensions.taskRelations?.relations || []);
            return {
                result: { source: workitemLabel(source), kind, target: workitemLabel(target) },
                events: [{
                    kind: 'task.relations.updated',
                    entityType: 'task',
                    entityId: String(source.id),
                    summary: `Relation added: ${workitemLabel(source)} ${kind} ${workitemLabel(target)}`,
                    changes: { relations: { before: beforeRelations, after: afterRelations } }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'remove') {
        return commitMutation(loaded, (draft, before) => {
            const source = resolveWorkitem(draft, sourceRef);
            const target = resolveWorkitem(draft, targetRef);
            const beforeRelations = structuredClone(before.extensions.taskRelations?.relations || []);
            removeTaskRelation(draft, source.id, target.id);
            const afterRelations = structuredClone(draft.extensions.taskRelations?.relations || []);
            if (JSON.stringify(beforeRelations) === JSON.stringify(afterRelations)) {
                return { unchanged: true, result: { removed: false, source: workitemLabel(source), target: workitemLabel(target) }, events: [] };
            }
            return {
                result: { removed: true, source: workitemLabel(source), target: workitemLabel(target) },
                events: [{
                    kind: 'task.relations.updated',
                    entityType: 'task',
                    entityId: String(source.id),
                    summary: `Relation removed: ${workitemLabel(source)} ↔ ${workitemLabel(target)}`,
                    changes: { relations: { before: beforeRelations, after: afterRelations } }
                }]
            };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown relation subcommand "${subcommand}". Expected: add, remove.`);
}

export function runCommentCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand !== 'add') throw new CliError('UNKNOWN_COMMAND', `Unknown comment subcommand "${subcommand}". Expected: add.`);
    const ref = args.positionals[0];
    const text = getStringFlag(args.flags, 'text');
    if (!ref || !text?.trim()) throw new CliError('INVALID_INPUT', 'comment add requires <workitem> --text <text> --author <member>.');
    const loaded = resolveProject(args.flags, { withHistory: true });
    hydrateProjectHistory(loaded);
    const dryRun = getBoolFlag(args.flags, 'dry-run');

    return commitMutation(loaded, (draft) => {
        const author = resolveAuthor(draft, args.flags);
        const task = resolveWorkitem(draft, ref);
        const comment = buildComment(
            draft,
            task.id,
            { id: `cmt_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`, author: author.name, memberId: author.id, text, images: [] },
            { writable: true, historical: false }
        );
        draft.extensions.conversations = { version: 1, entries: [...getComments(draft), comment] };
        return {
            result: { workitem: workitemLabel(task), comment: { id: comment.id, at: comment.at, author: comment.author.name, text: comment.text } },
            events: [{
                id: comment.eventId,
                at: comment.at,
                kind: 'task.comment.published',
                entityType: 'task',
                entityId: String(task.id),
                summary: `Comment published: ${workitemLabelFor(draft, task.id)} · ${comment.author.name}`,
                meta: { historyVersion: 1, operationId: comment.eventId, commentId: comment.id, workitemKey: comment.workitemKey, author: comment.author }
            }]
        };
    }, { dryRun });
}

export function runAcceptCommand(args: ParsedArgs) {
    const ref = args.positionals[0];
    if (!ref) throw new CliError('INVALID_INPUT', 'accept requires <story-or-bug> --author <member>.');
    const loaded = resolveProject(args.flags);
    const dryRun = getBoolFlag(args.flags, 'dry-run');
    const approveAutomations = getBoolFlag(args.flags, 'approve-automations');

    return commitMutation(loaded, (draft, before) => {
        const author = resolveAuthor(draft, args.flags);
        const task = resolveWorkitem(draft, ref);
        const type = workitemType(task);
        if (!['story', 'bug'].includes(type)) {
            throw new CliError('INVALID_TYPE', `Functional Acceptance applies only to Stories and Bugs (${workitemLabel(task)} is a ${type}).`);
        }
        assertAcceptance(draft, task);
        if (task.acceptance || statusCategory(task.status, draft, task) !== 'testing') {
            throw new CliError('TESTING_REQUIRED', 'Only unaccepted Stories and Bugs in a Testing state can be accepted.');
        }

        const workflow = getWorkflow(draft, task);
        const requestedStatus = getStringFlag(args.flags, 'status');
        let targetStatus = task.status;
        if (requestedStatus) {
            targetStatus = resolveStatusId(draft, task, requestedStatus);
            if (statusCategory(targetStatus, draft, task) !== 'completed') {
                throw new CliError('INVALID_STATUS', `Target status "${targetStatus}" is not a Completed state.`);
            }
        } else if (statusCategory(task.status, draft, task) !== 'completed') {
            const completed = workflow.states.find((s) => s.id === workflow.references.completed)
                || workflow.states.find((s) => s.category === 'completed');
            if (!completed) throw new CliError('INVALID_WORKFLOW', 'No Completed state configured in workflow.');
            targetStatus = completed.id;
        }

        if (task.status !== targetStatus && !canTransition(draft, task.status, targetStatus, task)) {
            throw new CliError(
                'INVALID_TRANSITION',
                `Cannot transition ${workitemLabel(task)} directly from "${task.status}" to "${targetStatus}".`
            );
        }

        const timestamp = nowIso();
        task.status = targetStatus;
        task.statusChangedAt = timestamp;
        task.updatedAt = timestamp;
        task.acceptance = { author: author.name, at: timestamp, local: true };

        const auto = runAutomations(draft, before, approveAutomations);
        const events = auto.events;
        return {
            result: {
                workitem: formatWorkitemSummary(draft, task),
                acceptance: task.acceptance,
                ...(auto.applied.length ? { automationsApplied: auto.applied } : {})
            },
            events,
            proposals: auto.proposals
        };
    }, { dryRun });
}
