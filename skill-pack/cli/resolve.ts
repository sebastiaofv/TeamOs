import path from 'node:path';
import type { BoardData, ProjectMember, RoadmapItem, Task } from '@/domain/types';
import { parseAttachmentReference } from '@/domain/attachmentReferences';
import { projectNameKey } from '@/domain/projectData';
import { getSprintStatus } from '@/domain/roadmap';
import { getDependencyBlockedTaskIds, getTaskRelations } from '@/domain/taskRelations';
import { workitemLabel } from '@/domain/taskIdentity';
import { getWorkflow, statusCategory } from '@/domain/workflow';
import { childrenOf, effectivePlanning, isPlanningUnit, workitemProgress, workitemType } from '@/domain/workitems';
import { CliError, discoverProjects, loadProject, type LoadedProject } from './storage';

export const draftProject = Symbol('draftProject');
export type ParsedArgs = {
    positionals: string[];
    flags: Record<string, string | boolean | string[]> & { [draftProject]?: LoadedProject };
};

export function parseArgv(argv: string[]): ParsedArgs {
    const positionals: string[] = [];
    const flags: ParsedArgs['flags'] = Object.create(null);
    for (let index = 0; index < argv.length; index++) {
        const token = argv[index];
        if (!token.startsWith('--')) {
            positionals.push(token);
            continue;
        }
        const eq = token.indexOf('=');
        const rawKey = eq >= 0 ? token.slice(2, eq) : token.slice(2);
        const key = rawKey;
        let value: string | boolean;
        if (eq >= 0) {
            value = token.slice(eq + 1);
        } else if (!switches.has(key) && index + 1 < argv.length && !argv[index + 1].startsWith('--')) {
            value = argv[++index];
        } else {
            value = true;
        }
        const existing = flags[key];
        if (existing === undefined) {
            flags[key] = value;
        } else if (Array.isArray(existing)) {
            existing.push(String(value));
        } else {
            flags[key] = [String(existing), String(value)];
        }
    }
    return { positionals, flags };
}

export const switches = new Set(['all', 'pending', 'comments', 'history', 'unaccepted', 'blocked', 'open', 'overdue', 'with-deadlines', 'no-child-task', 'dry-run', 'read-only', 'replace', 'today', 'approve-automations', 'skip-automations', 'confirm-delete', 'confirm-accept', 'help']);

export function getStringFlag(flags: ParsedArgs['flags'], name: string): string | undefined {
    const value = flags[name];
    if (value === undefined || typeof value === 'boolean') return undefined;
    return Array.isArray(value) ? value[value.length - 1] : value;
}

export function getBoolFlag(flags: ParsedArgs['flags'], name: string): boolean {
    const value = flags[name];
    if (value === undefined) return false;
    if (typeof value === 'boolean') return value;
    const text = (Array.isArray(value) ? value[value.length - 1] : value).toLowerCase();
    return !['false', '0', 'no'].includes(text);
}

export function getNumberFlag(flags: ParsedArgs['flags'], name: string): number | undefined {
    const text = getStringFlag(flags, name);
    if (text === undefined) return undefined;
    const num = Number(text);
    if (!Number.isFinite(num)) throw new CliError('INVALID_INPUT', `Flag --${name} must be a valid number (got "${text}").`);
    return num;
}

export function getListFlag(flags: ParsedArgs['flags'], name: string): string[] | undefined {
    const value = flags[name];
    if (value === undefined || typeof value === 'boolean') return undefined;
    const items = Array.isArray(value) ? value : [value];
    return items.flatMap((entry) => entry.split(',')).map((entry) => entry.trim()).filter(Boolean);
}

export function resolveProject(
    flags: ParsedArgs['flags'],
    options: { withHistory?: boolean } = {}
): LoadedProject {
    if (flags[draftProject]) return flags[draftProject];
    const root = path.resolve(getStringFlag(flags, 'root') || process.cwd());
    const selector = getStringFlag(flags, 'project');
    const discovered = discoverProjects(root);

    if (!discovered.projects.length) {
        if (discovered.legacyFiles.length) {
            throw new CliError(
                'LEGACY_ONLY',
                `No v1 project folders found in ${root} (found unsupported legacy files: ${discovered.legacyFiles.join(', ')}). TeamOS v1 supports project folders (project.json, history.json, attachments/) only.`
            );
        }
        throw new CliError('NO_PROJECTS', `No valid TeamOS v1 project folders found in ${root}.`);
    }

    if (!selector) {
        if (discovered.projects.length === 1) {
            return loadProject(discovered.projects[0].path, options);
        }
        throw new CliError(
            'AMBIGUOUS_PROJECT',
            `Multiple projects found in ${root}. Pass --project <acronym|folder|title> (${discovered.projects.map((p) => p.acronym || p.folder).join(', ')}).`
        );
    }

    const needle = selector.trim().toLowerCase();
    const matches = discovered.projects.filter((project) =>
        project.acronym.toLowerCase() === needle
        || project.folder.toLowerCase() === needle
        || project.id.toLowerCase() === needle
        || project.title.toLowerCase() === needle
    );
    if (matches.length > 1) throw new CliError('AMBIGUOUS_PROJECT', 'More than one project matches. Use a unique id or --root pointing to the project.');
    const match = matches[0];
    if (!match) {
        throw new CliError(
            'PROJECT_NOT_FOUND',
            `Project "${selector}" not found in ${root}. Available: ${discovered.projects.map((p) => `${p.acronym || p.folder} (${p.title})`).join(', ')}.`
        );
    }
    return loadProject(match.path, options);
}

export function resolvePortfolioTargets(
    flags: ParsedArgs['flags'],
    options: { withHistory?: boolean } = {}
): {
    mode: 'project' | 'portfolio';
    targets: LoadedProject[];
    errors: { folder: string; error: string }[];
    legacyFiles: string[];
} {
    if (!getBoolFlag(flags, 'all')) {
        return { mode: 'project', targets: [resolveProject(flags, options)], errors: [], legacyFiles: [] };
    }
    const root = path.resolve(getStringFlag(flags, 'root') || process.cwd());
    const discovered = discoverProjects(root);
    const errors = [...discovered.errors];
    const targets: LoadedProject[] = [];
    for (const project of discovered.projects) {
        try {
            targets.push(loadProject(project.path, options));
        } catch (error) {
            errors.push({ folder: project.folder, error: error instanceof Error ? error.message : String(error) });
        }
    }
    return { mode: 'portfolio', targets, errors, legacyFiles: discovered.legacyFiles };
}

export function resolveAuthor(data: BoardData, flags: ParsedArgs['flags']): ProjectMember {
    const project = data.extensions.project!;
    const raw = getStringFlag(flags, 'author') || process.env.TEAMOS_AUTHOR;
    if (!raw?.trim()) {
        throw new CliError(
            'AUTHOR_REQUIRED',
            'Author Identity is required (--author <member-name-or-id> or TEAMOS_AUTHOR).',
            { members: project.members }
        );
    }
    const key = projectNameKey(raw);
    const member = project.members.find((item) => item.id === raw.trim() || projectNameKey(item.name) === key);
    if (!member) {
        throw new CliError(
            'UNKNOWN_AUTHOR',
            `Author "${raw}" is not a member of this project. Available members: ${project.members.map((m) => m.name).join(', ') || '(none — add a member first)'}.`,
            { members: project.members }
        );
    }
    return member;
}

export function resolveMemberName(data: BoardData, value: string): ProjectMember {
    const project = data.extensions.project!;
    const key = projectNameKey(value);
    const member = project.members.find((item) => item.id === value.trim() || projectNameKey(item.name) === key);
    if (!member) {
        throw new CliError(
            'UNKNOWN_MEMBER',
            `Unknown project member "${value}". Available members: ${project.members.map((m) => m.name).join(', ') || '(none)'}.`
        );
    }
    return member;
}

export function resolveWorkitem(data: BoardData, ref: string): Task {
    const cleaned = ref.trim();
    const numeric = /^#?(\d+)$/.exec(cleaned);
    let found: Task | undefined;
    if (numeric) {
        const id = Number(numeric[1]);
        found = data.board.tasks.find((task) => task.id === id);
    } else {
        const lower = cleaned.toLowerCase();
        found = data.board.tasks.find(
            (task) => task.displayId?.toLowerCase() === lower || task.permanentId?.toLowerCase() === lower
        );
        if (!found && /^(ep|us|bg|tk)-\d+$/.test(lower)) {
            const matches = data.board.tasks.filter(t => t.displayId?.toLowerCase().endsWith(`-${lower}`));
            if (matches.length > 1) throw new CliError('AMBIGUOUS_WORKITEM', 'Use the full displayId.');
            found = matches[0];
        }
    }
    if (!found) throw new CliError('WORKITEM_NOT_FOUND', `Workitem "${ref}" not found.`);
    return found;
}

export function resolveSprint(data: BoardData, ref: string): RoadmapItem {
    const sprints = data.extensions.roadmap?.sprints || [];
    const cleaned = ref.trim().toLowerCase();
    const found = sprints.find((sprint) => sprint.id.toLowerCase() === cleaned || sprint.title.toLowerCase() === cleaned);
    if (!found) {
        throw new CliError(
            'SPRINT_NOT_FOUND',
            `Sprint "${ref}" not found. Available: ${sprints.map((s) => `${s.id} (${s.title})`).join(', ') || '(none)'}.`
        );
    }
    return found;
}

export function resolvePhase(data: BoardData, ref: string): RoadmapItem {
    const phases = data.extensions.roadmap?.phases || [];
    const cleaned = ref.trim().toLowerCase();
    const found = phases.find((phase) => phase.id.toLowerCase() === cleaned || phase.title.toLowerCase() === cleaned);
    if (!found) {
        throw new CliError(
            'PHASE_NOT_FOUND',
            `Phase "${ref}" not found. Available: ${phases.map((p) => `${p.id} (${p.title})`).join(', ') || '(none)'}.`
        );
    }
    return found;
}

export function resolveMilestone(data: BoardData, ref: string): RoadmapItem {
    const milestones = data.extensions.roadmap?.milestones || [];
    const cleaned = ref.trim().toLowerCase();
    const found = milestones.find((item) => item.id.toLowerCase() === cleaned || item.title.toLowerCase() === cleaned);
    if (!found) {
        throw new CliError(
            'MILESTONE_NOT_FOUND',
            `Milestone "${ref}" not found. Available: ${milestones.map((m) => `${m.id} (${m.title})`).join(', ') || '(none)'}.`
        );
    }
    return found;
}

export function resolveStatusId(data: BoardData, task: Pick<Task, 'type'>, value: string): string {
    const workflow = getWorkflow(data, task);
    const needle = value.trim().toLowerCase();
    const state = workflow.states.find((item) => item.id.toLowerCase() === needle || item.name.toLowerCase() === needle);
    if (!state) {
        throw new CliError(
            'INVALID_STATUS',
            `Status "${value}" is not valid for ${workitemType(task)}. Valid states: ${workflow.states.map((s) => `${s.id} (${s.name})`).join(', ')}.`
        );
    }
    return state.id;
}

export function formatWorkitemSummary(data: BoardData, task: Task, dependencyBlocked?: ReadonlySet<number>) {
    const blockedIds = dependencyBlocked ?? getDependencyBlockedTaskIds(data);
    const type = workitemType(task);
    const parent = task.parentId != null ? data.board.tasks.find((item) => item.id === task.parentId) : undefined;
    return {
        id: task.id,
        displayId: workitemLabel(task),
        type,
        title: task.title,
        status: task.status,
        statusCategory: statusCategory(task.status, data, task),
        parentId: task.parentId ?? null,
        parentDisplayId: parent ? workitemLabel(parent) : null,
        priority: task.priority,
        effort: type === 'epic' ? null : task.effort,
        storyPoints: isPlanningUnit(data, task) ? (task.storyPoints ?? null) : null,
        responsible: task.responsible || null,
        assignees: task.assignees,
        tags: task.tags,
        blocked: task.blocked,
        blockerReason: task.blocked ? task.blockerReason : null,
        dependencyBlocked: blockedIds.has(task.id),
        dueDate: task.dueDate || null,
        sprintId: task.sprintId || null,
        phaseId: effectivePlanning(data, task, 'phaseId') || null,
        milestoneId: effectivePlanning(data, task, 'milestoneId') || null,
        accepted: Boolean(task.acceptance),
        ...(type === 'story' ? { hasAcceptanceCriteria: Boolean(task.acceptanceCriteria?.trim()) } : {}),
        updatedAt: task.updatedAt
    };
}

export function formatWorkitemDetail(loaded: LoadedProject, task: Task) {
    const data = loaded.data;
    const summary = formatWorkitemSummary(data, task);
    const relations = getTaskRelations(data, task.id);
    const children = childrenOf(data, task.id).map((child) => formatWorkitemSummary(data, child));
    const type = workitemType(task);
    const attachments = (task.attachments || []).map((att) => {
        const ref = parseAttachmentReference(att.dataUrl);
        return {
            id: att.id,
            name: att.name,
            mime: att.mime,
            sizeBytes: att.sizeBytes,
            kind: att.kind,
            createdAt: att.createdAt,
            uploadedBy: att.uploadedBy || null,
            filePath: ref ? path.join(loaded.attachmentsDir, ref.fileName) : null
        };
    });
    const sprints = data.extensions.roadmap?.sprints || [];
    const sprint = task.sprintId ? sprints.find((s) => s.id === task.sprintId) : undefined;
    return {
        ...summary,
        permanentId: task.permanentId || null,
        description: task.description,
        checklist: task.checklist,
        ...(type === 'epic' ? {
            objective: task.objective || '',
            scope: task.scope || '',
            businessValue: task.businessValue || '',
            progress: workitemProgress(data, task.id)
        } : {}),
        ...(type === 'story' ? {
            acceptanceCriteria: task.acceptanceCriteria || '',
            acceptance: task.acceptance || null,
            progress: workitemProgress(data, task.id)
        } : {}),
        ...(type === 'bug' ? {
            stepsToReproduce: task.stepsToReproduce || '',
            expectedResult: task.expectedResult || '',
            actualResult: task.actualResult || '',
            severity: task.severity || '',
            environment: task.environment || '',
            acceptance: task.acceptance || null
        } : {}),
        ...(type !== 'epic' ? { pullRequests: task.pullRequests || [] } : {}),
        sprint: sprint ? { id: sprint.id, title: sprint.title, status: getSprintStatus(sprint) } : null,
        phaseMode: task.phaseMode || 'explicit',
        milestoneMode: task.milestoneMode || 'explicit',
        relations: {
            blocks: relations.blocks.map((item) => ({ id: item.id, displayId: workitemLabel(item), title: item.title, status: item.status })),
            blockedBy: relations.blockedBy.map((item) => ({ id: item.id, displayId: workitemLabel(item), title: item.title, status: item.status })),
            related: relations.related.map((item) => ({ id: item.id, displayId: workitemLabel(item), title: item.title, status: item.status }))
        },
        externalRelations: (data.extensions.permanentRelations?.relations || [])
            .filter((edge) => task.permanentId && (edge.source.permanentId === task.permanentId || edge.target.permanentId === task.permanentId))
            .map((edge) => {
                const outgoing = edge.source.permanentId === task.permanentId;
                const ref = outgoing ? edge.target : edge.source;
                return {
                    kind: edge.kind === 'related' ? 'related' : outgoing ? 'blocks' : 'blockedBy',
                    permanentId: ref.permanentId,
                    projectId: ref.projectId,
                    projectTitle: ref.projectTitle,
                    displayId: ref.displayId || `#${ref.taskId}`,
                    title: ref.title
                };
            }),
        children,
        attachments,
        createdAt: task.createdAt
    };
}
