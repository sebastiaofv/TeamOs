import type { Attachment, BoardData, LooseBoardData, TimelineChanges } from './types';
import { isRecord, normalizeTimestamp, nowIso } from './util';
import { cloneSerializable } from './serializable';
import { parseRoadmapIsoDate } from './roadmap';
import { validateCommentInput } from './comments';
import { retainControlContext } from './controlHistory';
import { isValidLegacyProjectAcronym, ProjectDataError, getProjectData } from './projectData';
import { ATTACHMENT_HARD_MAX_BYTES, ATTACHMENT_MAX_COUNT } from './constants';
import { normalizeAttachmentList, validateAttachmentRecord } from './attachments';

export type ControlErrorCode = 'invalid' | 'references' | 'authorRequired' | 'stale' | 'dates' | 'materializedDateRequired' | 'meetingDateRequired' | 'meetingTimeRange';
export class ControlError extends Error {
    constructor(public readonly code: ControlErrorCode, message: string) { super(message); }
}

export const CONTROL_KINDS = ['risks', 'decisions', 'deliverables', 'meetings'] as const;
export type ControlKind = typeof CONTROL_KINDS[number];
export const CONTROL_TYPE_CODES = { risks: 'RK', decisions: 'DC', deliverables: 'DL', meetings: 'MT' } as const;
export const CONTROL_STATUSES = {
    risks: ['open', 'in-mitigation', 'materialized', 'closed'],
    decisions: ['proposed', 'approved', 'rejected', 'superseded', 'cancelled'],
    deliverables: ['planned', 'in-progress', 'delivered', 'accepted', 'cancelled'],
    meetings: ['scheduled', 'held', 'cancelled']
} as const;
export const ASSESSMENTS = ['low', 'medium', 'high'] as const;
export type Assessment = typeof ASSESSMENTS[number];
export type ControlRelated = { phaseIds: string[]; milestoneIds: string[]; controlRecordIds?: string[] };
export type ControlComment = { id: string; at: string; author: { name: string; kind: 'local' }; text: string; images: Attachment[] };
export type ControlHistory = { id: string; at: string; author: string; changes: TimelineChanges };
export type ControlRecord = {
    id: string; kind: ControlKind; title: string; description: string; status: string; owner: string; assignees: string[]; tags: string[];
    probability: Assessment; impact: Assessment; mitigationPlan: string; contingencyPlan: string;
    decisionMaker: string; decisionDate: string; rationale: string;
    validator: string; dueDate: string; deliveredDate: string; acceptedDate: string;
    materializedDate: string; actualImpact: string;
    date: string; startTime: string; endTime: string; minutes: string; externalParticipants: string[];
    related: ControlRelated; createdAt: string; updatedAt: string;
    attachments: Attachment[]; comments: ControlComment[]; history: ControlHistory[];
};
export type ProjectControl = { version: 3; lastNumber: number; records: ControlRecord[] };
export function emptyProjectControl(): ProjectControl { return { version: 3, lastNumber: 0, records: [] }; }
export function controlRecords(data?: LooseBoardData | null): ControlRecord[] {
    return (data?.extensions?.projectControl as ProjectControl | undefined)?.records || [];
}
export function parseMeetingTime(value: unknown): number | null {
    if (typeof value !== 'string') return null;
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
}
export function formatMeetingTimeRange(record: Pick<ControlRecord, 'startTime' | 'endTime'>): string {
    return record.startTime && record.endTime ? `${record.startTime}–${record.endTime}` : '';
}
export function meetingParticipants(record: Pick<ControlRecord, 'assignees' | 'externalParticipants'>): string[] {
    return [...(record.assignees || []), ...(record.externalParticipants || [])];
}
export function meetingsLinkedToControlRecord(data: LooseBoardData | null | undefined, recordId: string): ControlRecord[] {
    return controlRecords(data).filter((record) => record.kind === 'meetings' && Boolean(record.related.controlRecordIds?.includes(recordId)));
}
export function normalizeExternalParticipants(entries: readonly string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of entries) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(trimmed);
    }
    return result;
}
export function riskLevel(record: Pick<ControlRecord, 'probability' | 'impact'>): Assessment {
    const score = (ASSESSMENTS.indexOf(record.probability) + 1) * (ASSESSMENTS.indexOf(record.impact) + 1);
    return score >= 6 ? 'high' : score >= 3 ? 'medium' : 'low';
}
export function controlPending(record: ControlRecord): boolean {
    return !['closed', 'accepted', 'cancelled', 'approved', 'rejected', 'superseded', 'held'].includes(record.status);
}
export function newControlRecord(kind: ControlKind, related?: Partial<ControlRelated>): ControlRecord {
    const at = nowIso();
    const baseRelated: ControlRelated = kind === 'meetings'
        ? { phaseIds: [], milestoneIds: [], controlRecordIds: [], ...related }
        : { phaseIds: related?.phaseIds || [], milestoneIds: related?.milestoneIds || [] };
    return { id: '', kind, title: '', description: '', status: CONTROL_STATUSES[kind][0], owner: '', assignees: [], tags: [], probability: 'medium', impact: 'medium', mitigationPlan: '', contingencyPlan: '', decisionMaker: '', decisionDate: '', rationale: '', validator: '', dueDate: '', deliveredDate: '', acceptedDate: '', materializedDate: '', actualImpact: '', date: '', startTime: '', endTime: '', minutes: '', externalParticipants: [], related: baseRelated, createdAt: at, updatedAt: at, attachments: [], comments: [], history: [] };
}
const textFields = ['title', 'description', 'owner', 'mitigationPlan', 'contingencyPlan', 'decisionMaker', 'rationale', 'validator', 'actualImpact'] as const;
const dateFields = ['decisionDate', 'dueDate', 'deliveredDate', 'acceptedDate', 'materializedDate'] as const;
function fail(): never { throw new ControlError('invalid', 'Invalid Project Control record.'); }
export function parseProjectControl(value: unknown): ProjectControl | undefined {
    if (value === undefined) return undefined;
    if (!isRecord(value) || value.version !== 3 || !Number.isSafeInteger(value.lastNumber) || Number(value.lastNumber) < 0 || !Array.isArray(value.records)) fail();
    const ids = new Set<string>();
    for (const item of value.records) {
        if (!isRecord(item) || typeof item.id !== 'string' || !CONTROL_KINDS.includes(item.kind as ControlKind)) fail();
        const kind = item.kind as ControlKind;
        const idPattern = new RegExp(`^(?:PC|[A-Z]{1,4}-${CONTROL_TYPE_CODES[kind]})-([1-9]\\d*)$`);
        const number = item.id.match(idPattern)?.[1];
        if (!number || !Number.isSafeInteger(Number(number)) || ids.has(item.id) || Number(number) > Number(value.lastNumber)) fail();
        ids.add(item.id);
        if (!(CONTROL_STATUSES[kind] as readonly unknown[]).includes(item.status) || !ASSESSMENTS.includes(item.probability as Assessment) || !ASSESSMENTS.includes(item.impact as Assessment)) fail();
        if (textFields.some((key) => typeof item[key] !== 'string') || !String(item.title).trim() || String(item.title).length > 200) fail();
        if (dateFields.some((key) => typeof item[key] !== 'string' || (item[key] !== '' && !parseRoadmapIsoDate(item[key])))) fail();
        if (Object.prototype.hasOwnProperty.call(item, 'date') && (typeof item.date !== 'string' || (item.date !== '' && !parseRoadmapIsoDate(item.date)))) fail();
        if (Object.prototype.hasOwnProperty.call(item, 'startTime') && (typeof item.startTime !== 'string' || (item.startTime !== '' && parseMeetingTime(item.startTime) === null))) fail();
        if (Object.prototype.hasOwnProperty.call(item, 'endTime') && (typeof item.endTime !== 'string' || (item.endTime !== '' && parseMeetingTime(item.endTime) === null))) fail();
        if (Object.prototype.hasOwnProperty.call(item, 'minutes') && typeof item.minutes !== 'string') fail();
        if (Object.prototype.hasOwnProperty.call(item, 'externalParticipants')) {
            const externals = item.externalParticipants;
            if (!Array.isArray(externals) || externals.some((entry) => typeof entry !== 'string' || !entry.trim() || entry !== entry.trim() || entry.length > 120) || new Set(externals.map((entry) => entry.toLowerCase())).size !== externals.length) fail();
        }
        if (kind === 'meetings') {
            if (typeof item.date !== 'string' || typeof item.startTime !== 'string' || typeof item.endTime !== 'string' || typeof item.minutes !== 'string' || !Array.isArray(item.externalParticipants)) fail();
            if (item.dueDate !== '') fail();
            const hasStart = item.startTime !== '';
            const hasEnd = item.endTime !== '';
            if (hasStart !== hasEnd) fail();
            if (hasStart && hasEnd) {
                const start = parseMeetingTime(item.startTime);
                const end = parseMeetingTime(item.endTime);
                if (start === null || end === null || end <= start || !item.date) fail();
            }
            if (item.status === 'held' && !item.date) fail();
        } else {
            if (item.date || item.startTime || item.endTime || item.minutes || (Array.isArray(item.externalParticipants) && item.externalParticipants.length > 0)) fail();
        }
        if (!normalizeTimestamp(item.createdAt) || !normalizeTimestamp(item.updatedAt) || !isRecord(item.related)) fail();
        for (const key of ['phaseIds', 'milestoneIds']) {
            const refs = item.related[key];
            if (!Array.isArray(refs) || new Set(refs).size !== refs.length || refs.some((ref) => typeof ref !== 'string' || !ref.trim())) fail();
        }
        if ('workitemIds' in item.related) fail();
        if (kind === 'meetings') {
            if (Object.prototype.hasOwnProperty.call(item.related, 'controlRecordIds')) {
                const refs = item.related.controlRecordIds;
                if (!Array.isArray(refs) || new Set(refs).size !== refs.length || refs.some((ref) => typeof ref !== 'string' || !ref.trim() || ref === item.id)) fail();
            }
        } else if ('controlRecordIds' in item.related) fail();
        for (const key of ['assignees', 'tags']) {
            const entries = item[key];
            if (!Array.isArray(entries) || entries.some((entry) => typeof entry !== 'string' || !entry.trim() || (entry !== entry.trim() && (key === 'tags' || entry !== item.owner)) || (key === 'tags' && entry.length > 30)) || new Set(entries.map((entry) => entry.trim().toLowerCase())).size !== entries.length) fail();
        }
        if (String(item.owner).trim() && !(item.assignees as string[]).includes(String(item.owner))) fail();
        if (Object.prototype.hasOwnProperty.call(item, 'attachments')) {
            if (!Array.isArray(item.attachments)) fail();
            const attachmentIds = new Set<string>();
            for (const attachment of item.attachments) {
                try { validateAttachmentRecord(attachment); } catch { fail(); }
                const id = (attachment as Attachment).id;
                if (attachmentIds.has(id)) fail();
                attachmentIds.add(id);
            }
        }
        if (!Array.isArray(item.comments) || !Array.isArray(item.history)) fail();
        const commentIds = new Set<string>();
        for (const comment of item.comments) {
            if (!isRecord(comment) || typeof comment.id !== 'string' || commentIds.has(comment.id) || !normalizeTimestamp(comment.at) || !isRecord(comment.author) || comment.author.kind !== 'local') fail();
            validateCommentInput({ id: comment.id, author: comment.author.name as string, text: comment.text as string, images: comment.images as Attachment[] });
            commentIds.add(comment.id);
        }
        const historyIds = new Set<string>();
        for (const event of item.history) {
            if (!isRecord(event) || typeof event.id !== 'string' || !event.id || historyIds.has(event.id) || typeof event.author !== 'string' || !event.author.trim() || !normalizeTimestamp(event.at) || !isRecord(event.changes)) fail();
            historyIds.add(event.id);
            for (const change of Object.values(event.changes)) if (!isRecord(change) || !('before' in change) || !('after' in change)) fail();
        }
    }
    const parsed = cloneSerializable(value) as ProjectControl;
    for (const item of parsed.records) {
        item.attachments ??= [];
        item.date ??= '';
        item.startTime ??= '';
        item.endTime ??= '';
        item.minutes ??= '';
        item.externalParticipants ??= [];
        if (item.kind === 'meetings') item.related.controlRecordIds ??= [];
    }
    return parsed;
}
export function assertControlGraph(control: ProjectControl | undefined): void {
    if (!control) return;
    const byId = new Map(control.records.map((record) => [record.id, record]));
    for (const record of control.records) {
        if (record.kind !== 'meetings') continue;
        for (const refId of record.related.controlRecordIds || []) {
            const target = byId.get(refId);
            if (!target || target.kind === 'meetings' || target.id === record.id) {
                throw new ControlError('references', 'A related project element no longer exists.');
            }
        }
    }
}
export function assertControlReferences(data: BoardData, record: ControlRecord): void {
    const roadmap = data.extensions.roadmap;
    if (record.related.phaseIds.some((id) => !roadmap?.phases.some((item) => item.id === id)) || record.related.milestoneIds.some((id) => !roadmap?.milestones.some((item) => item.id === id))) throw new ControlError('references', 'A related project element no longer exists.');
    if (record.kind === 'meetings') {
        const records = controlRecords(data);
        for (const refId of record.related.controlRecordIds || []) {
            const target = records.find((item) => item.id === refId);
            if (!target || target.kind === 'meetings' || target.id === record.id) {
                throw new ControlError('references', 'A related project element no longer exists.');
            }
        }
    }
}
function safeControlChangeValue(key: keyof ControlRecord, value: unknown): unknown {
    if (key === 'attachments') {
        if (!Array.isArray(value)) return value ?? null;
        return value.map((item) => (isRecord(item)
            ? { id: item.id, name: item.name, mime: item.mime, sizeBytes: item.sizeBytes, kind: item.kind }
            : { unavailable: true }));
    }
    return value === undefined ? null : cloneSerializable(value);
}

export function saveControlRecord(data: BoardData, input: ControlRecord, author: string): ControlRecord {
    if (!author.trim()) throw new ControlError('authorRequired', 'An author is required.');
    const extension = data.extensions.projectControl || emptyProjectControl();
    const before = extension.records.find((record) => record.id === input.id);
    if (input.id && !before) throw new ControlError('stale', 'Project Control record no longer exists.');
    const lastNumber = extension.lastNumber;
    const record = cloneSerializable(input);
    if (!before && !isValidLegacyProjectAcronym(data.extensions.project?.acronym)) throw new ProjectDataError('acronym');
    record.id = before?.id || `${data.extensions.project!.acronym}-${CONTROL_TYPE_CODES[record.kind]}-${lastNumber + 1}`;
    if (before && before.kind !== record.kind) fail();
    record.title = record.title.trim();
    record.date = record.kind === 'meetings' ? (record.date || '') : '';
    record.startTime = record.kind === 'meetings' ? (record.startTime || '') : '';
    record.endTime = record.kind === 'meetings' ? (record.endTime || '') : '';
    record.minutes = record.kind === 'meetings' ? (record.minutes || '') : '';
    record.externalParticipants = record.kind === 'meetings' ? normalizeExternalParticipants(Array.isArray(record.externalParticipants) ? record.externalParticipants : []) : [];
    if (record.kind === 'meetings') {
        record.dueDate = '';
        record.related = {
            phaseIds: [...(record.related.phaseIds || [])],
            milestoneIds: [...(record.related.milestoneIds || [])],
            controlRecordIds: [...new Set(record.related.controlRecordIds || [])]
        };
    } else {
        record.related = {
            phaseIds: [...(record.related.phaseIds || [])],
            milestoneIds: [...(record.related.milestoneIds || [])]
        };
    }
    const rawAttachments = Array.isArray(record.attachments) ? record.attachments : [];
    const attachments = normalizeAttachmentList(rawAttachments);
    if (attachments.length !== rawAttachments.length || attachments.length > ATTACHMENT_MAX_COUNT || attachments.some((item) => item.sizeBytes > ATTACHMENT_HARD_MAX_BYTES) || new Set(attachments.map((item) => item.id)).size !== attachments.length) fail();
    record.attachments = attachments;
    const project = getProjectData(data);
    if (record.assignees.some((name) => !before?.assignees.includes(name) && !project.members.some((member) => member.name === name))) throw new ProjectDataError('unknownMember');
    if (record.tags.some((tag) => !before?.tags.includes(tag) && !project.tags.includes(tag))) throw new ProjectDataError('unknownTag');
    if (record.kind === 'deliverables' && ((['delivered', 'accepted'].includes(record.status) && !record.deliveredDate) || (record.status === 'accepted' && !record.acceptedDate) || (record.acceptedDate && record.deliveredDate && record.acceptedDate < record.deliveredDate))) throw new ControlError('dates', 'Delivery and acceptance dates are required and must be in chronological order.');
    if (record.kind === 'risks' && record.status === 'materialized' && !record.materializedDate) throw new ControlError('materializedDateRequired', 'A materialization date is required.');
    if (record.kind === 'meetings') {
        const hasStart = Boolean(record.startTime);
        const hasEnd = Boolean(record.endTime);
        if (hasStart !== hasEnd) throw new ControlError('meetingTimeRange', 'Start and end times must be provided together.');
        if (hasStart && hasEnd) {
            const start = parseMeetingTime(record.startTime);
            const end = parseMeetingTime(record.endTime);
            if (start === null || end === null || end <= start) throw new ControlError('meetingTimeRange', 'End time must be after start time.');
        }
        if ((record.status === 'held' || hasStart) && !record.date) throw new ControlError('meetingDateRequired', 'A date is required for held or timed meetings.');
        if (record.date && !parseRoadmapIsoDate(record.date)) throw new ControlError('meetingDateRequired', 'A valid date is required.');
        if (record.externalParticipants.some((entry) => entry.length > 120)) fail();
    }
    record.createdAt = before?.createdAt || nowIso(); record.updatedAt = nowIso();
    record.comments = before?.comments || []; record.history = before?.history || [];
    assertControlReferences(data, record);
    const changes: TimelineChanges = {};
    for (const key of Object.keys(record) as (keyof ControlRecord)[]) {
        if (['comments', 'history', 'updatedAt'].includes(key)) continue;
        const previousValue = key === 'attachments' ? (before?.attachments || []) : before?.[key];
        if (JSON.stringify(previousValue) !== JSON.stringify(record[key])) {
            changes[key] = {
                before: before ? safeControlChangeValue(key, previousValue) : null,
                after: safeControlChangeValue(key, record[key])
            };
        }
    }
    if (!Object.keys(changes).length) return before!;
    record.history = [...record.history, { id: crypto.randomUUID(), at: record.updatedAt, author: author.trim(), changes }];
    const next: ProjectControl = { version: 3, lastNumber: before ? lastNumber : lastNumber + 1, records: [...extension.records.filter((item) => item.id !== record.id), record] };
    parseProjectControl(next); data.extensions.projectControl = next;
    return record;
}
/** Synchronize Meeting links from the Risk/Decision/Deliverable side while keeping Meetings as the single source of truth. */
export function syncControlRecordMeetings(data: BoardData, recordId: string, meetingIds: readonly string[], author: string): boolean {
    if (!author.trim()) throw new ControlError('authorRequired', 'An author is required.');
    const records = controlRecords(data);
    const target = records.find((record) => record.id === recordId);
    if (!target || target.kind === 'meetings') throw new ControlError('references', 'A related project element no longer exists.');
    const desired = new Set(meetingIds);
    for (const meetingId of desired) {
        const meeting = records.find((record) => record.id === meetingId);
        if (!meeting || meeting.kind !== 'meetings') throw new ControlError('references', 'A related project element no longer exists.');
    }
    let changed = false;
    for (const meeting of records.filter((record) => record.kind === 'meetings')) {
        const currentIds = meeting.related.controlRecordIds || [];
        const hasLink = currentIds.includes(recordId);
        const wantLink = desired.has(meeting.id);
        if (hasLink === wantLink) continue;
        const nextIds = wantLink ? [...currentIds, recordId] : currentIds.filter((id) => id !== recordId);
        saveControlRecord(data, { ...meeting, related: { ...meeting.related, controlRecordIds: nextIds } }, author);
        changed = true;
    }
    return changed;
}
/** Delete a Project Control record while preserving its monotonic sequence number, canonical history/comments, and cleaning reciprocal meeting links. */
export function deleteControlRecord(data: BoardData, recordId: string, author = 'System'): ControlRecord {
    const extension = data.extensions.projectControl;
    const removed = extension?.records.find((record) => record.id === recordId);
    if (!extension || !removed) throw new ControlError('stale', 'Project Control record no longer exists.');
    const lastNumber = extension.lastNumber;
    const actor = author.trim() || 'System';
    const at = nowIso();
    // Preserve canonical comments and record history before removing the record from the active roster.
    if (removed.comments.length || removed.history.length) retainControlContext(data, data);
    const surviving = extension.records
        .filter((record) => record.id !== recordId)
        .map((record) => cloneSerializable(record));
    if (removed.kind !== 'meetings') {
        for (const record of surviving) {
            if (record.kind !== 'meetings' || !record.related.controlRecordIds?.includes(recordId)) continue;
            const beforeRelated = cloneSerializable(record.related);
            record.related = {
                ...record.related,
                controlRecordIds: record.related.controlRecordIds.filter((id) => id !== recordId)
            };
            record.updatedAt = at;
            record.history = [...record.history, {
                id: crypto.randomUUID(),
                at,
                author: actor,
                changes: { related: { before: beforeRelated, after: cloneSerializable(record.related) } }
            }];
        }
    } else if (removed.related.controlRecordIds?.length) {
        const affectedIds = new Set(removed.related.controlRecordIds);
        for (const record of surviving) {
            if (!affectedIds.has(record.id)) continue;
            const otherMeetings = surviving
                .filter((item) => item.kind === 'meetings' && item.related.controlRecordIds?.includes(record.id))
                .map((item) => item.id);
            const beforeMeetings = [...otherMeetings, removed.id];
            record.updatedAt = at;
            record.history = [...record.history, {
                id: crypto.randomUUID(),
                at,
                author: actor,
                changes: { meetings: { before: beforeMeetings, after: otherMeetings } }
            }];
        }
    }
    const next: ProjectControl = {
        version: 3,
        lastNumber,
        records: surviving
    };
    parseProjectControl(next);
    data.extensions.projectControl = next;
    return removed;
}

/** Deleting an element removes its links, retaining the record and its previous associations in history. */
export function removeDeletedControlLinks(data: BoardData, previous: BoardData, author: string): boolean {
    let changed = false;
    const removed = {
        phaseIds: new Set((previous.extensions.roadmap?.phases || []).filter((item) => !data.extensions.roadmap?.phases.some((next) => next.id === item.id)).map((item) => item.id)),
        milestoneIds: new Set((previous.extensions.roadmap?.milestones || []).filter((item) => !data.extensions.roadmap?.milestones.some((next) => next.id === item.id)).map((item) => item.id))
    };
    for (const record of controlRecords(data)) {
        const related: ControlRelated = {
            ...record.related,
            phaseIds: record.related.phaseIds.filter((id) => !removed.phaseIds.has(id)),
            milestoneIds: record.related.milestoneIds.filter((id) => !removed.milestoneIds.has(id))
        };
        if (JSON.stringify(related) !== JSON.stringify(record.related)) { saveControlRecord(data, { ...record, related }, author); changed = true; }
    }
    return changed;
}
