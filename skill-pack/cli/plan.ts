import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { BoardData } from '@/domain/types';
import { todayLocalIsoDate } from '@/domain/util';
import { controlRecords } from '@/domain/projectControl';
import { annotateTimelineOperation } from '@/domain/taskHistory';
import { resolveAuthor, draftProject, getStringFlag, parseArgv, resolveProject, switches, type ParsedArgs } from './resolve';
import { CliError, discoverProjects, publishPlan, type CommitOutput } from './storage';

const item = 'title description parent priority effort story-points due assignees responsible tags phase milestone sprint blocked blocker-reason objective scope business-value acceptance-criteria steps expected actual severity environment json';
const control = 'title description status owner assignees tags due phases milestones probability impact mitigation contingency materialized-date actual-impact decision-maker decision-date rationale validator delivered-date accepted-date date start-time end-time minutes external-participants control-records meetings json';
const phase = 'title start end objective color';
const sprint = 'title start end goal capacity';
const automation = 'approve-automations skip-automations';
const queries: Record<string, string> = {
    discover: '', 'project summary': '',
    'workitem list': 'all type status category sprint phase milestone parent responsible assignee tag priority blocked unaccepted open overdue due-before search sort limit',
    'workitem get': 'comments history', 'sprint list': 'all status', 'sprint analytics': '', 'roadmap show': '',
    'control list': 'all kind status pending', 'control get': '', 'planner list': 'date week all responsible assignee with-deadlines',
    'report overview': 'all phase as-of', 'report activity': 'all start end phase', 'report health': 'all stale-days',
    'report history': 'start end entity kind limit'
};
const changes: Record<string, string> = {
    'project create': 'title description product status acronym folder members tags',
    'project update': 'title description product status add-member remove-member rename-member add-tag remove-tag',
    'workitem create': `${item} type status no-child-task ${automation}`,
    'workitem update': `${item} prs add-tags remove-tags add-assignees remove-assignees check uncheck add-check ${automation}`,
    'workitem move': `status ${automation}`, 'workitem delete': '', 'relation add': 'kind target replace', 'relation remove': 'target',
    'comment add': 'text', accept: `status ${automation}`, 'sprint create': `${sprint} items`,
    'sprint update': `${sprint} review retrospective add-items remove-items`, 'sprint start': 'today', 'sprint finish': `today ${automation}`,
    'roadmap phase-create': `${phase} parent`, 'roadmap phase-update': phase, 'roadmap phase-delete': '',
    'roadmap milestone-create': 'title due color', 'roadmap milestone-update': 'title due color', 'roadmap milestone-delete': '',
    'control create': `${control} kind`, 'control update': control, 'control delete': '', 'control comment': 'text',
    'planner set': 'task start end date id', 'planner clear': 'date id', batch: 'json'
};

function invalid(message: string): never { throw new CliError('INVALID_INPUT', message); }
function command({ positionals: [group, action] }: ParsedArgs) {
    return ['discover', 'batch', 'accept'].includes(group) ? group : `${group} ${action}`;
}

function validate(args: ParsedArgs, nested = false) {
    const key = command(args);
    const flags = args.flags;
    const write = Object.hasOwn(changes, key);
    if (!write && !Object.hasOwn(queries, key)) invalid(`Unknown command: ${key}`);
    if (nested && (!write || key === 'batch' || key === 'project create')) invalid('Batch entries must modify the same existing project.');
    const globals = nested ? '' : `root read-only ${['project create', 'discover'].includes(key) ? '' : 'project'} ${write ? 'dry-run apply confirm-delete confirm-accept' : ''}`;
    const allowed = new Set(`${globals} ${write ? 'author' : ''} ${(write ? changes : queries)[key]}`.split(' ').filter(Boolean));
    for (const [name, value] of Object.entries(flags)) {
        if (!allowed.has(name) || Array.isArray(value)) invalid(`Unexpected or repeated --${name} for ${key}.`);
        if (switches.has(name)) {
            if (value !== true && !(name === 'blocked' && value === 'false')) invalid(`Use --${name} without a value.`);
        } else if (typeof value !== 'string' || (!value.trim() && ['project', 'root', 'json', 'apply', 'author'].includes(name))) invalid(`--${name} requires a value.`);
    }
    if (flags.all && flags.project) invalid('Choose --all or --project.');
    if (flags['approve-automations'] && flags['skip-automations']) invalid('Choose one automation policy.');
    if (key === 'planner clear' && flags.date && flags.id) invalid('Choose a block or a date.');
    const count = args.positionals.length - key.split(' ').length;
    const refs = ['workitem get','workitem update','workitem move','workitem delete','comment add','accept','sprint update','sprint start','sprint finish','control get','control update','control delete','control comment','relation add','relation remove'];
    const required = refs.includes(key) || /-(update|delete)$/.test(key) ? 1 : 0;
    const optional = key === 'sprint analytics' || (key === 'workitem move' && !flags.status) || (key.startsWith('relation ') && !flags.target);
    if (count < required || count > required + Number(optional)) invalid(`Wrong number of references for ${key}.`);
    if (flags.json) {
        const text = String(flags.json);
        if (text.startsWith('@') && nested) invalid('Inline JSON in batch entries.');
        const payload = JSON.parse(text.startsWith('@') ? fs.readFileSync(text.slice(1), 'utf8') : text);
        flags.json = JSON.stringify(payload);
        if (key !== 'batch') {
            if (!payload || Array.isArray(payload) || typeof payload !== 'object') invalid('Expected a JSON object.');
            const names = key.startsWith('control') ? 'title description status owner assignees tags dueDate phaseIds milestoneIds probability impact mitigationPlan contingencyPlan materializedDate actualImpact decisionMaker decisionDate rationale validator deliveredDate acceptedDate date startTime endTime minutes externalParticipants controlRecordIds meetingIds'
                : 'title description parent priority effort storyPoints dueDate assignees responsible tags phase milestone sprint blocked blockerReason objective scope businessValue acceptanceCriteria stepsToReproduce expectedResult actualResult severity environment checklist';
            const extra = key === 'control create' ? 'kind' : key === 'workitem create' ? 'type status noChildTask' : key === 'workitem update' ? 'pullRequests' : '';
            for (const field of Object.keys(payload)) if (!`${names} ${extra}`.split(' ').includes(field)) invalid(`Unknown JSON field: ${field}`);
        }
    }
    return write;
}

// Show changed user-facing fields, including indirect effects, without copying attachment bodies or the journal.
function diff(before: BoardData, after: BoardData) {
    const rows: { collection: string; id: string | number; fields: Record<string, unknown> }[] = [];
    function compare<T extends { id: string | number }>(collection: string, a: T[] = [], b: T[] = []) {
        const left = new Map(a.map(x => [x.id, x]));
        const right = new Map(b.map(x => [x.id, x]));
        for (const id of new Set([...left.keys(), ...right.keys()])) {
            const from = left.get(id), to = right.get(id);
            const fields: Record<string, unknown> = {};
            for (const key of Object.keys({ ...from, ...to }) as (keyof T & string)[]) {
                if (['history','attachments','comments','updatedAt','createdAt','statusChangedAt','permanentId'].includes(key)) continue;
                if (JSON.stringify(from?.[key]) !== JSON.stringify(to?.[key])) fields[key] = { before: from?.[key] ?? null, after: to?.[key] ?? null };
            }
            if (Object.keys(fields).length) rows.push({ collection, id, fields });
        }
    }
    compare('workitems', before.board.tasks, after.board.tasks);
    compare('control', controlRecords(before), controlRecords(after));
    for (const key of ['phases','milestones','sprints'] as const) compare(key, before.extensions.roadmap?.[key], after.extensions.roadmap?.[key]);
    compare('project', [{ ...before.extensions.project!, title: before.board.settings.title }], [{ ...after.extensions.project!, title: after.board.settings.title }]);
    compare('planner', before.extensions.dayPlanner?.blocks, after.extensions.dayPlanner?.blocks);
    const links = (data: BoardData) => data.extensions.taskRelations?.relations.map(r => ({ ...r, id: `${r.sourceId}:${r.targetId}` }));
    compare('relations', links(before), links(after));
    return rows;
}

export function executePlan(args: ParsedArgs, invoke: (parsed: ParsedArgs) => unknown) {
    if (!validate(args)) return invoke(args);
    const flags = args.flags;
    if (flags['read-only'] || process.env.TEAMOS_READ_ONLY === '1') throw new CliError('READ_ONLY', 'This session permits queries only.');
    const preview = Boolean(flags['dry-run']);
    const apply = getStringFlag(flags, 'apply');
    if (preview === Boolean(apply)) throw new CliError('PREVIEW_REQUIRED', 'Use --dry-run, then replace it with --apply <token> after review.');
    const key = command(args);
    const root = path.resolve(getStringFlag(flags, 'root') || process.cwd());
    const loaded = key === 'project create' ? null : resolveProject(flags, { withHistory: true });
    const base = loaded ? [loaded.dir, loaded.projectHash, loaded.baseRevision] : discoverProjects(root);
    const { 'dry-run': dry, apply: tokenArg, 'confirm-delete': del, 'confirm-accept': accept, ...inputs } = flags;
    const token = createHash('sha256').update(JSON.stringify(['2.0', base, todayLocalIsoDate(), args.positionals, inputs, process.env.TEAMOS_AUTHOR])).digest('hex');
    if (apply && apply !== token) throw new CliError('CONFLICT', 'The project, date, author or instructions changed. Review a new preview.');
    if (!loaded) return { ...invoke(args) as object, ...(preview ? { token } : {}) };
    const before = loaded.data;
    const batch = key === 'batch';
    const list = batch ? JSON.parse(getStringFlag(flags, 'json') || 'null') : [args.positionals];
    if (!Array.isArray(list) || !list.length || list.length > 50) invalid('Expected 1–50 commands as JSON arrays of strings.');
    const refs: string[] = [];
    const operationId = crypto.randomUUID();
    const required = new Set<string>();
    const results = list.map((line: unknown) => {
        if (!Array.isArray(line) || line.some(v => typeof v !== 'string')) invalid('Use argument arrays, one per command.');
        const step = batch ? parseArgv(line.map((v: string) => v.replace(/(^|,)\$(\d+)(?=,|$)/g, (_, start, n) => start + (refs[Number(n)-1] || invalid(`Invalid reference $${n}`))))) : args;
        if (batch) {
            validate(step, true);
            if (flags.author && !step.flags.author) step.flags.author = flags.author;
            if (preview) step.flags['dry-run'] = true;
        }
        step.flags[draftProject] = loaded;
        const action = command(step);
        if (action.endsWith('delete') || action === 'planner clear' || action === 'relation remove' || step.flags.replace || step.flags['remove-member'] || step.flags['remove-tag']) required.add('confirm-delete');
        const previous = loaded.data;
        const actor = resolveAuthor(previous, step.flags);
        const first = previous.extensions.timeline?.events.length || 0;
        const result = invoke(step) as CommitOutput<Record<string, { displayId?: string; id?: string; status?: string }>>;
        if (result.changed) {
            annotateTimelineOperation(previous, loaded.data, first, operationId);
            for (const event of loaded.data.extensions.timeline?.events.slice(first) || []) {
                event.meta = { ...event.meta, operationId, origin: 'cli', memberId: actor.id, author: event.meta?.author || actor.name };
            }
        }
        const { workitem, record, phase, milestone, sprint } = result.result;
        if (action === 'accept' || record?.status === 'accepted') required.add('confirm-accept');
        if (result.proposals?.length && !step.flags['skip-automations']) required.add('automation-choice');
        refs.push(workitem?.displayId || record?.id || phase?.id || milestone?.id || sprint?.id || '');
        return result;
    });
    const changed = results.some(r => r.changed);
    if (!preview) {
        for (const choice of required) {
            if (choice === 'automation-choice') throw new CliError('AUTOMATION_CHOICE', 'Preview again with --approve-automations or --skip-automations on the affected command.');
            if (!flags[choice]) throw new CliError('CONFIRMATION_REQUIRED', `Obtain explicit consent before supplying --${choice}.`);
        }
        if (changed) publishPlan(loaded);
    }
    return {
        ...(batch ? { dryRun: preview, changed, project: results.at(-1)!.project, results } : results[0]),
        baseRevision: loaded.baseRevision,
        ...(preview ? { token, required: [...required], changes: diff(before, loaded.data) } : { verified: changed })
    };
}
