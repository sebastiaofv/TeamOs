import type { BoardData, TimelineEvent } from './types';
import { isRecord } from './util';
import { reconstructBoardStateFromTimeline } from './timeline';
import { areSerializableValuesEqual } from './serializable';

export const activityTypes = ['creation', 'deletion', 'archive', 'status', 'people', 'fields', 'comments', 'attachments', 'relations', 'planning', 'control', 'project', 'automation', 'restore', 'other'] as const;
export const origins = ['manual', 'cli', 'automation', 'external', 'unknown'] as const;
type ActivityType = typeof activityTypes[number];
type Origin = typeof origins[number];
export type ActivityFilter = { types: ActivityType[]; origin: Origin | ''; author: string; from: string; to: string };
export const allActivity: ActivityFilter = { types: [], origin: '', author: '', from: '', to: '' };

export function changeOrigin({ kind, meta }: TimelineEvent): Origin {
    if (meta?.origin === 'automation' || meta?.automatic || meta?.automationRule || kind.startsWith('task.automation.')) return 'automation';
    if (kind === 'board.reconciled' || meta?.origin === 'external') return 'external';
    return meta?.origin === 'cli' || meta?.origin === 'manual' ? meta.origin : 'unknown';
}

function classify(event: TimelineEvent, origin: Origin) {
    const types = new Set<ActivityType>();
    const { kind } = event;
    if (kind === 'task.created') types.add('creation');
    if (kind === 'task.deleted') types.add('deletion');
    if (kind === 'task.archived' || kind === 'task.restored') types.add('archive');
    if (kind === 'task.status.changed') types.add('status');
    if (kind.includes('comment')) types.add('comments');
    if (kind.includes('attachment')) types.add('attachments');
    if (kind.includes('relation')) types.add('relations');
    if (/^(roadmap|planner|sprint)\./.test(kind)) types.add('planning');
    if (kind.startsWith('board.control.')) types.add('control');
    else if (kind === 'board.restored') types.add('restore');
    else if (/^(board|workflow|project)\./.test(kind)) types.add('project');
    if (origin === 'automation') types.add('automation');
    for (const field of Object.keys(event.changes || {})) {
        if (field === 'status') types.add('status');
        else if (field === 'archived') types.add('archive');
        else if (/^(assignee|responsible|owner)/.test(field)) types.add('people');
        else if (/^(sprint|phase|milestone|block$|dueDate)/.test(field)) types.add('planning');
        else if (field === 'attachments') types.add('attachments');
        else if (/^(parentId|relations)/.test(field)) types.add('relations');
        else if (!/^(updatedAt|statusChangedAt)$/.test(field)) types.add('fields');
    }
    if (!types.size) types.add(kind === 'task.updated' ? 'fields' : 'other');
    return types;
}

function effect(event: TimelineEvent, index: number) {
    const origin = changeOrigin(event);
    const raw = event.meta?.author;
    const author = typeof raw === 'string' ? raw : isRecord(raw) && typeof raw.name === 'string' ? raw.name : '';
    const authorId = String(event.meta?.memberId || (isRecord(raw) && raw.memberId) || author);
    const attempt = ['rejected', 'blocked'].includes(String(event.meta?.automationOutcome))
        || event.kind === 'task.automation.rejected' || event.kind === 'task.automation.blocked';
    const day = event.at.slice(0, 10);
    return { event, index, origin, author, authorId, attempt, day, types: classify(event, origin) };
}
export type ActivityEffect = ReturnType<typeof effect>;
export type Operation = { start: number; end: number; effects: ActivityEffect[] };

// Only adjacent events with an explicit shared identity form an atomic point.
// Equal timestamps and missing ids never imply a relationship.
export function operationEnd(events: TimelineEvent[], index: number) {
    const id = events[index]?.meta?.operationId;
    if (typeof id === 'string' && id) while (events[index + 1]?.meta?.operationId === id) index++;
    return index;
}

/** Use the triggering edit for the banner and confirmation, even when the last
 * event only records bookkeeping such as Sprint participation. */
export function operationTrigger(events: TimelineEvent[], end: number) {
    const id = events[end].meta?.operationId;
    let start = end;
    if (typeof id === 'string' && id) while (start && events[start - 1].meta?.operationId === id) start--;
    for (let i = start; i <= end; i++) if (changeOrigin(events[i]) !== 'automation') return events[i];
    return events[start];
}

export function timelineOperations(events: TimelineEvent[]) {
    const operations: Operation[] = [];
    const authors = new Map<string, string>();
    for (let start = 0; start < events.length;) {
        const end = operationEnd(events, start);
        const effects = events.slice(start, end + 1).map((event, offset) => effect(event, start + offset));
        for (const item of effects) if (item.author) authors.set(item.authorId, item.author);
        operations.push({ start, end, effects });
        start = end + 1;
    }
    return { operations, authors };
}

export function filterActivity(operations: Operation[], filter: ActivityFilter) {
    const { types, origin, author, from, to } = filter;
    const includeAttempts = types.includes('automation') || origin === 'automation';
    return operations.flatMap(operation => {
        const matches = operation.effects.filter(item => (!item.attempt || includeAttempts)
            && (!origin || item.origin === origin) && (!author || item.authorId === author)
            && (!from || item.day >= from) && (!to || item.day <= to)
            && (!types.length || types.some(type => item.types.has(type))));
        return matches.length ? [{ operation, matches }] : [];
    }).reverse();
}

export function restoreImpact(current: BoardData, target: BoardData) {
    function count<T extends { id: string | number }>(before: T[] = [], after: T[] = []) {
        const left = new Map(before.map(item => [item.id, item]));
        const right = new Map(after.map(item => [item.id, item]));
        return [...new Set([...left.keys(), ...right.keys()])].filter(id => !areSerializableValuesEqual(left.get(id), right.get(id))).length;
    }
    const a = current.extensions, b = target.extensions;
    const reverted = (a.sprintResults?.closures || []).filter(closure => !areSerializableValuesEqual(closure,
        b.sprintResults?.closures.find(item => item.sprintId === closure.sprintId)));
    return { tasks: count(current.board.tasks, target.board.tasks), control: count(a.projectControl?.records, b.projectControl?.records),
        sprints: count(a.roadmap?.sprints, b.roadmap?.sprints), closed: reverted.map(item => item.sprint.title).join(', ') };
}

export type ActivityChange = { path: string[]; before: unknown; after: unknown };
const hidden = new Set(['timeline', 'controlRecordHistory', 'controlComments', 'projectStorage', 'projectTransfers', 'conversations', 'history', 'dataUrl', 'base64', 'data', 'sha256', 'binary', 'version']);

// Structural patches are forward-only. Compare the two recorded prefixes lazily,
// only for an opened detail. Never substitute values from today's project.
export function activityChanges(data: BoardData, { event, index }: ActivityEffect) {
    const rows: ActivityChange[] = [];
    function visit(before: unknown, after: unknown, path: string[]) {
        if (before === after) return;
        if (isRecord(before) || isRecord(after)) {
            const a = isRecord(before) ? before : {}, b = isRecord(after) ? after : {};
            for (const key of Object.keys({ ...a, ...b })) if (!hidden.has(key)) visit(a[key], b[key], [...path, key]);
        } else if (Array.isArray(before) || Array.isArray(after)) {
            const a: unknown[] = Array.isArray(before) ? before : [], b: unknown[] = Array.isArray(after) ? after : [];
            if ([...a, ...b].some(isRecord)) {
                const keyed = (values: unknown[]) => new Map(values.map((item, i) => {
                    if (!isRecord(item)) return [String(i), item];
                    const task = isRecord(item.task) ? item.task : undefined;
                    const key = item.id ?? item.taskKey ?? (task && item.sprintId ? `${item.sprintId}:${task.id}` : item.sprintId) ?? i;
                    return [String(key), item];
                }));
                const left = keyed(a), right = keyed(b);
                for (const key of new Set([...left.keys(), ...right.keys()])) {
                    const row = right.get(key) || left.get(key);
                    const name = isRecord(row) ? row.displayId || row.title || row.name : '';
                    visit(left.get(key), right.get(key), [...path, String(name || key)]);
                }
                if (a.length === b.length && !areSerializableValuesEqual([...left.keys()], [...right.keys()])) rows.push({ path, before: [...left.keys()], after: [...right.keys()] });
            } else if (!areSerializableValuesEqual(a, b)) rows.push({ path, before, after });
        } else rows.push({ path, before, after });
    }
    if (event.changes) {
        for (const [field, { before, after }] of Object.entries(event.changes)) if (!hidden.has(field)) visit(before, after, [field]);
    } else if (event.snapshot && event.entityType === 'task') {
        const created = event.kind === 'task.created';
        visit(created ? null : event.snapshot, created ? event.snapshot : null, []);
    } else if (index && (event.patch || event.checkpoint || event.snapshot?.board) && data.extensions.timeline?.events[0]?.snapshot?.board) {
        const before = reconstructBoardStateFromTimeline(data, index - 1);
        const after = reconstructBoardStateFromTimeline(data, index);
        visit(before.board, after.board, []);
        visit(before.extensions, after.extensions, []);
    }
    return rows;
}
