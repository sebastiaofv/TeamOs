import { cloneBoardForMutation } from '../boardMutation';
import { TASK_TITLE_MAX_LENGTH, isEffort } from '../constants';
import { isLeafPhase } from '../phaseTree';
import { planningCompletion } from '../planningProgress';
import { getProjectData, projectNameKey, syncProjectAssignments } from '../projectData';
import { parsePullRequestLinks } from '../pullRequests';
import { getRoadmapTaskFieldTasks, parseRoadmapIsoDate } from '../roadmap';
import { sprintPhaseDateConflicts } from '../sprintPhaseDates';
import { bugExecutionTask, nextTaskIdForBoard, normalizeTask } from '../task';
import { createWorkitemDisplayId, ensurePermanentTaskIdentities, reserveTaskIdentities, workitemLabel } from '../taskIdentity';
import { getDependencyBlockedTaskIds, setTaskRelation } from '../taskRelations';
import { ensureBoardTimelineBaseline } from '../timeline';
import type { BoardData, Task, WorkitemType } from '../types';
import { nowIso } from '../util';
import { getWorkflow, statusCategory, withWorkflowReadCache } from '../workflow';
import { childrenOf, isPlanningUnit, isTerminal, syncWorkitemPlanning, validParent, WORKITEM_TYPES, workitemFieldNames, workitemProgress, workitemType } from '../workitems';
import { prepareRoadmap } from './planning';
import { resolveImport, type Resolution } from './resolution';
import { common, relationFields, specific, type Choices, type Entry, type ImportFile } from './schema';

const root = { sheet: 'Excel', line: 0, cells: {} };

function elements(ctx: Resolution, file: ImportFile) {
    const { report, t } = ctx;
    const refs = new Set<string>();
    const rows: Entry[] = [];
    for (const row of file.rows) {
        const c = row.cells;
        const relationship = row.sheet === 'Relações';
        for (const key of relationship ? relationFields : common) if (!c[key]) report(row, key, t('Required field.', 'Campo obrigatório.'));
        if (relationship) continue;
        for (const field of ['start_date', 'end_date', 'due_date']) {
            if (c[field] && !parseRoadmapIsoDate(c[field])) report(row, field, t('Enter a valid YYYY-MM-DD date.', 'Indique uma data válida em AAAA-MM-DD.'));
        }
        const types: readonly string[] = row.sheet === 'Roadmap' ? ['phase', 'milestone'] : WORKITEM_TYPES;
        if (!types.includes(c.type)) report(row, 'type', t('Choose: ', 'Escolha: ') + types.join(', '));
        if (!c.ref || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(c.ref) || refs.has(c.ref)) {
            report(row, 'ref', t('Use a unique reference such as US1.', 'Use uma referência única, por exemplo US1.'));
            continue;
        }
        refs.add(c.ref);
        if (types.includes(c.type) && c.title) rows.push(row);
    }
    if (!rows.length) report(root, 'ref', t('Add a Phase, Milestone or Workitem.', 'Adicione uma Phase, Milestone ou Workitem.'));
    // Allocate IDs in reference order, independent of worksheet sorting.
    return rows.sort((a, b) => a.cells.ref < b.cells.ref ? -1 : 1);
}

function readTask(ctx: Resolution, row: Entry, id: number, at: string) {
    const { data, report, t } = ctx;
    const c = row.cells;
    const type = c.type as WorkitemType;
    const invalid = (field: string) => report(row, field, t('Invalid for this type. Check the template.', 'Inválido para este tipo. Consulte o modelo.'));
    if (c.title.length > TASK_TITLE_MAX_LENGTH) report(row, 'title', t('Use up to 80 characters.', 'Use até 80 caracteres.'));
    if (c.priority && !['low', 'medium', 'high'].includes(c.priority)) invalid('priority');
    if (c.effort && (!isEffort(c.effort) || type === 'epic')) invalid('effort');
    if (c.blocked && !['true', 'false'].includes(c.blocked)) invalid('blocked');
    if ((c.blocked === 'true') !== Boolean(c.blocker_reason)) report(row, 'blocker_reason', t('Give a reason only when blocked is true.', 'Indique o motivo apenas quando blocked é true.'));
    if (c.story_points && (!/^\d+(\.\d+)?$/.test(c.story_points) || !Number.isFinite(Number(c.story_points)))) invalid('story_points');
    let pullRequests: string[] = [];
    if (c.pull_requests) {
        if (type !== 'task') invalid('pull_requests');
        try { pullRequests = parsePullRequestLinks(ctx.list(row, 'pull_requests')); }
        catch { report(row, 'pull_requests', t('Use unique HTTP(S) links without credentials.', 'Use links HTTP(S) únicos sem credenciais.')); }
    }
    const fields: Partial<Task> = {};
    for (const [field, key] of Object.entries(specific)) {
        if (!c[field]) continue;
        if (workitemFieldNames(type).includes(key)) fields[key] = c[field];
        else invalid(field);
    }
    return normalizeTask({ ...fields, ...ctx.assignments(row), id, type, title: c.title, description: c.description, priority: c.priority, effort: c.effort,
        status: ctx.status(row, type), dueDate: c.due_date, pullRequests, blocked: c.blocked === 'true', blockerReason: c.blocker_reason,
        createdAt: at, updatedAt: at }, { workflow: getWorkflow(data, { type }) });
}

function linkTask(ctx: Resolution, row: Entry, task: Task, tasks: Map<number, Task>) {
    const { data, report, reference, t } = ctx;
    const c = row.cells;
    const id = reference(row, 'parent_ref', 'workitem');
    const parent = typeof id === 'number' && tasks.get(id);
    if (parent) {
        if (!validParent(workitemType(task), parent)) report(row, 'parent_ref', t('Choose a valid parent type.', 'Escolha um tipo de pai válido.'));
        else task.parentId = parent.id;
    }
    if (c.story_points) {
        if (!isPlanningUnit(data, task)) report(row, 'story_points', t('Only Planning Units can have points.', 'Só as unidades de planeamento podem ter pontos.'));
        else if (Number.isFinite(Number(c.story_points))) task.storyPoints = Number(c.story_points);
    }
    for (const kind of ['phase', 'milestone'] as const) {
        const field = `${kind}_ref`;
        const mode = c[`${kind}_mode`] || (c[field] ? 'explicit' : task.parentId ? 'inherit' : 'none');
        if (!['inherit', 'none', 'explicit'].includes(mode) || (mode === 'explicit') !== Boolean(c[field]) || (mode === 'inherit' && !task.parentId)) {
            report(row, `${kind}_mode`, t('Use explicit with a reference, inherit with a parent, or none.', 'Use explicit com referência, inherit com pai ou none.'));
        } else {
            task[`${kind}Mode`] = mode as Task['phaseMode'];
            const target = reference(row, field, kind);
            if (typeof target !== 'string') continue;
            if (kind === 'phase' && !isLeafPhase(data.extensions.roadmap?.phases || [], target)) report(row, field, t('Select a leaf Phase.', 'Selecione uma Phase folha.'));
            task[`${kind}Id`] = target;
        }
    }
}

function linkRelations(ctx: Resolution, rows: Entry[], created: Map<number, Entry>) {
    const { data, report, reference, t } = ctx;
    const links = new Map<Entry, { source: number; target: number }>();
    for (const row of rows) {
        const a = reference(row, 'source_ref', 'workitem');
        const b = reference(row, 'target_ref', 'workitem');
        const kind = row.cells.relation;
        if (kind !== 'blocks' && kind !== 'blocked_by' && kind !== 'related') {
            report(row, 'relation', t('Use blocks, blocked_by or related.', 'Use blocks, blocked_by ou related.'));
        } else if (typeof a === 'number' && typeof b === 'number') {
            if (!created.has(a) && !created.has(b)) report(row, 'source_ref', t('Include a new Workitem.', 'Inclua um Workitem novo.'));
            else {
                try {
                    setTaskRelation(data, a, b, kind === 'blocked_by' ? 'blockedBy' : kind);
                    links.set(row, { source: a, target: b });
                }
                catch { report(row, 'relation', t('Remove self-links, duplicate pairs and dependency cycles.', 'Remova autorrelações, pares repetidos e ciclos de dependência.')); }
            }
        }
    }
    return links;
}

function reviewPlanningEffects({ base, data, report, t }: Resolution) {
    const before = planningCompletion(base);
    const after = planningCompletion(data);
    for (const kind of ['phases', 'milestones'] as const) {
        const field = kind === 'phases' ? 'phaseId' : 'milestoneId';
        for (const item of base.extensions.roadmap?.[kind] || []) {
            const progress = (board: BoardData, completion: typeof before) => {
                const { progress: p } = completion.group(kind, item.id, getRoadmapTaskFieldTasks(board, field, item.id));
                return `${p.completed}/${p.eligible} (${p.percent === null ? '—' : `${Math.round(p.percent)}%`})`;
            };
            const a = progress(base, before);
            const b = progress(data, after);
            if (a !== b) report(root, item.title, `${t('Progress', 'Progresso')}: ${a} → ${b}`, true);
        }
    }
}

function reviewEffects(ctx: Resolution, created: Map<number, Entry>, tasks: Map<number, Task>) {
    const { data, base, t, report } = ctx;
    const acceptance: Task[] = [];
    const blocked = getDependencyBlockedTaskIds(data);
    const previous = getDependencyBlockedTaskIds(base);
    for (const task of data.board.tasks) {
        const row = created.get(task.id);
        if (!row && blocked.has(task.id) && !previous.has(task.id)) report(root, workitemLabel(task), t('Now blocked: ', 'Fica bloqueado: ') + task.title, true);
        if (task.type === 'task' || !task.type) continue;
        const children = childrenOf(data, task.id);
        const newChild = children.find(child => created.has(child.id));
        if (!row && newChild) {
            const progress = (board: BoardData) => { const p = workitemProgress(board, task.id); return `${p.completed}/${p.eligible}`; };
            report(created.get(newChild.id)!, 'parent_ref', `${workitemLabel(task)} · ${task.title}: ${progress(base)} → ${progress(data)}`, true);
        }
        if (statusCategory(task.status, data, task) !== 'completed') continue;
        const pending = children.filter(child => !isTerminal(data, child) && (row || created.has(child.id)));
        for (const child of pending) report(created.get(child.id)!, 'parent_ref', t('Unfinished Task or Story under completed ', 'Trabalho por terminar sob ') + workitemLabel(task), task.type === 'epic');
        if (row && task.type !== 'epic') acceptance.push(task);
    }
    for (const conflict of sprintPhaseDateConflicts(data, base, new Set(created.keys()))) {
        for (const id of conflict.tasks) report(created.get(id)!, 'phase_ref', `${tasks.get(id)!.title}: ` + t('Sprint outside Phase dates. Dates kept.', 'Sprint fora das datas da Phase. Datas mantidas.'), true);
    }
    return { acceptance, blocked };
}

// Prefer the same type and parent when several elements have the same title.
// A title is only a warning; it never changes the target of a reference.
function reviewDuplicates({ base, data, report, t }: Resolution, created: Map<number, Entry>, tasks: Map<number, Task>, roadmap: ReturnType<typeof prepareRoadmap>) {
    const titles = new Map<string, string>();
    const matches = new Map<string, string>();
    function check(type: string, title: string, parent: string, id: string, row?: Entry) {
        const key = projectNameKey(title);
        const path = JSON.stringify([type, projectNameKey(parent), key]);
        const previous = matches.get(path) ?? titles.get(key);
        if (row && previous) report(row, 'title', t('Importing creates another record. Check possible duplicate: ', 'Importar cria outro registo. Verifique o possível duplicado: ') + previous, true);
        const label = `${row?.cells.ref || id}${parent ? ` · ${parent}` : ''}`;
        titles.set(key, label);
        matches.set(path, label);
    }
    const phases = new Map(data.extensions.roadmap?.phases.map(item => [item.id, item.title]));
    function checkTask(task: Task, row?: Entry) {
        check(workitemType(task), task.title, tasks.get(task.parentId ?? -1)?.title || '', workitemLabel(task), row);
    }
    for (const task of base.board.tasks) checkTask(task);
    for (const kind of ['phase', 'milestone'] as const) {
        for (const item of base.extensions.roadmap?.[`${kind}s`] || []) {
            check(kind, item.title, phases.get(item.parentId || '') || '', item.id);
        }
    }
    for (const [row, item] of roadmap) check(row.cells.type, item.title, phases.get(item.parentId || '') || '', item.id, row);
    for (const [id, row] of created) {
        const task = tasks.get(id)!;
        if (row.cells.type === workitemType(task)) checkTask(task, row);
    }
}

export function prepareImport(base: BoardData, file: ImportFile, choices: Choices = new Map(), pt = false) {
    return withWorkflowReadCache(() => {
        const data = cloneBoardForMutation(base);
        ensureBoardTimelineBaseline(data);
        const project = data.extensions.project = getProjectData(base);
        const ctx = resolveImport(base, data, file, choices, pt);
        const { report, t, issues, mappings, local } = ctx;
        const rows = elements(ctx, file);
        if (file.projectId && file.projectId !== project.id) report(root, 'Listas', t('Template from another project. Review existing links.', 'Modelo de outro projeto. Reveja as ligações existentes.'), true);
        const roadmap = prepareRoadmap(ctx, rows.filter(r => r.sheet === 'Roadmap'));
        const created = new Map<number, Entry>();
        const tasks = new Map(data.board.tasks.map(task => [task.id, task]));
        const generated = new Set<number>();
        const at = nowIso();
        let nextId = nextTaskIdForBoard({ data });
        function add(task: Task, row: Entry) {
            if (project.acronym) task.displayId = createWorkitemDisplayId(project.acronym, task);
            tasks.set(task.id, task);
            created.set(task.id, row);
            data.board.tasks.push(task);
        }
        for (const row of rows.filter(r => r.sheet === 'Work Items')) {
            const task = readTask(ctx, row, nextId++, at);
            local.set(row.cells.ref, { type: row.cells.type, id: task.id });
            add(task, row);
        }
        if (created.size && !project.acronym) report(root, 'Project', t('Set the project acronym in Settings first.', 'Defina a sigla nas definições do projeto.'));
        for (const [id, row] of created) linkTask(ctx, row, tasks.get(id)!, tasks);
        for (const [id, row] of created) {
            const bug = tasks.get(id)!;
            if (bug.type === 'bug' && !childrenOf(data, id).length) {
                generated.add(nextId);
                add(bugExecutionTask(data, bug, nextId++), row);
                report(row, 'ref', t('An execution Task will be created.', 'Será criada uma Task de execução.'), true);
            }
        }
        reviewDuplicates(ctx, created, tasks, roadmap);
        ensurePermanentTaskIdentities(data);
        reserveTaskIdentities(data, base);
        syncProjectAssignments(data);
        syncWorkitemPlanning(data, base);
        const relations = file.rows.filter(r => r.sheet === 'Relações');
        const links = linkRelations(ctx, relations, created);
        const effects = reviewEffects(ctx, created, tasks);
        if (!issues.some(issue => !issue.warning)) reviewPlanningEffects(ctx);
        return { data, base, file, choices, pt, issues, mappings, roadmap, tasks, created, generated, relations, links, ...effects };
    });
}
export type ImportReview = ReturnType<typeof prepareImport>;
