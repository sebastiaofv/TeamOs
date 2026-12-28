import crypto from 'node:crypto';
import path from 'node:path';
import type { ProjectStatus } from '@/domain/types';
import { controlPending, controlRecords } from '@/domain/projectControl';
import { applyProjectSettings, PROJECT_STATUSES, projectNameKey } from '@/domain/projectData';
import { getSprintStatus } from '@/domain/roadmap';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { getDependencyBlockedTaskIds } from '@/domain/taskRelations';
import { getWorkflow, functionalWorkitemTypes, statusCategory } from '@/domain/workflow';
import { getHierarchyAutomations } from '@/domain/hierarchyAutomations';
import { workitemType } from '@/domain/workitems';
import {
    getBoolFlag,
    getListFlag,
    getStringFlag,
    resolveProject,
    type ParsedArgs
} from '../resolve';
import {
    CliError,
    commitMutation,
    createProjectFolder,
    discoverProjects
} from '../storage';

export function runDiscover(args: ParsedArgs) {
    const root = path.resolve(getStringFlag(args.flags, 'root') || process.cwd());
    return discoverProjects(root);
}

export function runProjectCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'summary') {
        const loaded = resolveProject(args.flags);
        const data = loaded.data;
        const project = data.extensions.project!;
        const techWorkflow = getWorkflow(data, 'technical');
        const funcWorkflow = getWorkflow(data, 'functional');
        const blockedIds = getDependencyBlockedTaskIds(data);
        const tasks = data.board.tasks;
        const byType = { epic: 0, story: 0, task: 0, bug: 0 };
        const byCategory: Record<string, number> = {
            backlog: 0, 'to-do': 0, 'in-progress': 0, testing: 0, completed: 0, cancelled: 0
        };
        let blockedCount = 0;
        let unacceptedCompleted = 0;
        for (const task of tasks) {
            const type = workitemType(task);
            byType[type] += 1;
            const cat = statusCategory(task.status, data, task);
            byCategory[cat] = (byCategory[cat] || 0) + 1;
            if (!['completed', 'cancelled'].includes(cat) && (task.blocked || blockedIds.has(task.id))) blockedCount += 1;
            if (['story', 'bug'].includes(type) && cat === 'testing') unacceptedCompleted += 1;
        }
        const roadmap = data.extensions.roadmap;
        const sprints = (roadmap?.sprints || []).map((sprint) => ({
            id: sprint.id,
            title: sprint.title,
            status: getSprintStatus(sprint),
            startDate: sprint.startDate || null,
            endDate: sprint.endDate || null,
            capacity: sprint.capacity ?? null,
            goal: sprint.goal || ''
        }));
        const records = controlRecords(data);
        const pendingControl = records.filter(controlPending);
        return {
            folder: loaded.folder,
            path: loaded.dir,
            id: project.id,
            title: data.board.settings.title,
            acronym: project.acronym || '',
            productName: project.productName || null,
            description: project.description,
            status: project.status,
            revision: data.meta.revision || 0,
            updatedAt: data.meta.updatedAt,
            members: project.members,
            tags: project.tags,
            workflows: {
                functionalTypes: functionalWorkitemTypes(data),
                technical: {
                    states: techWorkflow.states.map((s) => ({ id: s.id, name: s.name, category: s.category })),
                    transitions: techWorkflow.transitions
                },
                functional: {
                    states: funcWorkflow.states.map((s) => ({ id: s.id, name: s.name, category: s.category })),
                    transitions: funcWorkflow.transitions
                }
            },
            automations: getHierarchyAutomations(data).rules,
            counts: {
                workitems: tasks.length,
                byType,
                byCategory,
                blocked: blockedCount,
                inTesting: unacceptedCompleted,
                phases: roadmap?.phases.length || 0,
                milestones: roadmap?.milestones.length || 0,
                sprints: sprints.length,
                controlTotal: records.length,
                controlPending: pendingControl.length
            },
            openSprints: sprints.filter((s) => s.status !== 'done')
        };
    }

    if (subcommand === 'create') {
        const root = path.resolve(getStringFlag(args.flags, 'root') || process.cwd());
        const title = getStringFlag(args.flags, 'title');
        if (!title) throw new CliError('INVALID_INPUT', 'project create requires --title <title>.');
        const folderName = getStringFlag(args.flags, 'folder')
            || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
            || 'new-project';
        const statusRaw = getStringFlag(args.flags, 'status');
        if (statusRaw && !(PROJECT_STATUSES as readonly string[]).includes(statusRaw)) {
            throw new CliError('INVALID_INPUT', `Invalid --status "${statusRaw}". Valid: ${PROJECT_STATUSES.join(', ')}.`);
        }
        return createProjectFolder({
            parentDir: root,
            folderName,
            title,
            acronym: getStringFlag(args.flags, 'acronym'),
            productName: getStringFlag(args.flags, 'product'),
            description: getStringFlag(args.flags, 'description'),
            status: statusRaw as ProjectStatus | undefined,
            members: getListFlag(args.flags, 'members'),
            tags: getListFlag(args.flags, 'tags'),
            dryRun: getBoolFlag(args.flags, 'dry-run')
        });
    }

    if (subcommand === 'update') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        return commitMutation(loaded, (draft) => {
            const project = structuredClone(draft.extensions.project!);
            let name = draft.board.settings.title;
            const nextTitle = getStringFlag(args.flags, 'title');
            if (nextTitle !== undefined) name = nextTitle;
            const nextProduct = getStringFlag(args.flags, 'product');
            if (nextProduct !== undefined) {
                if (nextProduct.trim()) project.productName = nextProduct.trim();
                else delete project.productName;
            }
            const nextDesc = getStringFlag(args.flags, 'description');
            if (nextDesc !== undefined) project.description = nextDesc;
            const nextStatus = getStringFlag(args.flags, 'status');
            if (nextStatus !== undefined) {
                if (!(PROJECT_STATUSES as readonly string[]).includes(nextStatus)) {
                    throw new CliError('INVALID_INPUT', `Invalid --status "${nextStatus}". Valid: ${PROJECT_STATUSES.join(', ')}.`);
                }
                project.status = nextStatus as ProjectStatus;
            }
            const addMembers = getListFlag(args.flags, 'add-member') || [];
            for (const rawName of addMembers) {
                const trimmed = rawName.trim();
                if (!trimmed) continue;
                if (!project.members.some((m) => projectNameKey(m.name) === projectNameKey(trimmed))) {
                    project.members.push({ id: `member_${crypto.randomUUID().slice(0, 8)}`, name: trimmed });
                }
            }
            const addTags = getListFlag(args.flags, 'add-tag') || [];
            for (const rawTag of addTags) {
                const tag = projectNameKey(rawTag);
                if (!tag) continue;
                if (tag.length > 30) throw new CliError('INVALID_TAG', `Tag "${tag}" exceeds 30 characters.`);
                if (!project.tags.includes(tag)) project.tags.push(tag);
            }
            const beforeJson = JSON.stringify({ name: draft.board.settings.title, project: draft.extensions.project });
            applyProjectSettings(draft, { name, project });
            const afterJson = JSON.stringify({ name: draft.board.settings.title, project: draft.extensions.project });
            if (beforeJson === afterJson) {
                return { unchanged: true, result: { title: draft.board.settings.title, project: draft.extensions.project }, events: [] };
            }
            return {
                result: { title: draft.board.settings.title, project: draft.extensions.project },
                events: [{
                    kind: 'board.project.updated',
                    entityType: 'board',
                    entityId: project.id,
                    summary: `Project updated: ${draft.board.settings.title}`,
                    snapshot: createBoardStateSnapshot(draft)
                }]
            };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown project subcommand "${subcommand}". Expected: summary, create, update.`);
}
