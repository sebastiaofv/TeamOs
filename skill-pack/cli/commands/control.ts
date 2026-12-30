import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseAttachmentReference } from '@/domain/attachmentReferences';
import {
    ASSESSMENTS,
    CONTROL_KINDS,
    CONTROL_STATUSES,
    controlPending,
    controlRecords,
    deleteControlRecord,
    meetingsLinkedToControlRecord,
    newControlRecord,
    normalizeExternalParticipants,
    parseProjectControl,
    riskLevel,
    saveControlRecord,
    syncControlRecordMeetings,
    type Assessment,
    type ControlKind,
    type ControlRecord
} from '@/domain/projectControl';
import { projectNameKey } from '@/domain/projectData';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { nowIso } from '@/domain/util';
import {
    getBoolFlag,
    getListFlag,
    getStringFlag,
    resolveAuthor,
    resolveMemberName,
    resolveMilestone,
    resolvePhase,
    resolvePortfolioTargets,
    resolveProject,
    type ParsedArgs
} from '../resolve';
import { CliError, commitMutation, hydrateProjectHistory, type LoadedProject } from '../storage';

function readJsonPayload(flags: ParsedArgs['flags']): Record<string, unknown> {
    const raw = getStringFlag(flags, 'json');
    if (!raw) return {};
    const text = raw.startsWith('@') ? fs.readFileSync(raw.slice(1), 'utf8') : raw;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new CliError('INVALID_JSON', '--json payload must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
}

function normalizeKind(raw: string | undefined): ControlKind {
    const value = (raw || '').trim().toLowerCase();
    if (value === 'risk' || value === 'risks') return 'risks';
    if (value === 'decision' || value === 'decisions') return 'decisions';
    if (value === 'deliverable' || value === 'deliverables') return 'deliverables';
    if (value === 'meeting' || value === 'meetings') return 'meetings';
    throw new CliError('INVALID_INPUT', `Invalid --kind "${raw}". Valid: risks, decisions, deliverables, meetings.`);
}

function formatControlSummary(record: ControlRecord) {
    return {
        id: record.id,
        kind: record.kind,
        title: record.title,
        status: record.status,
        pending: controlPending(record),
        owner: record.owner || null,
        assignees: record.assignees,
        ...(record.kind === 'meetings' ? {
            externalParticipants: record.externalParticipants || []
        } : {}),
        tags: record.tags,
        ...(record.kind === 'meetings' ? {
            date: record.date || null,
            startTime: record.startTime || null,
            endTime: record.endTime || null
        } : {
            dueDate: record.dueDate || null
        }),
        related: record.related,
        ...(record.kind === 'risks' ? {
            probability: record.probability,
            impact: record.impact,
            riskLevel: riskLevel(record),
            materializedDate: record.materializedDate || null
        } : {}),
        ...(record.kind === 'decisions' ? {
            decisionMaker: record.decisionMaker || null,
            decisionDate: record.decisionDate || null
        } : {}),
        ...(record.kind === 'deliverables' ? {
            validator: record.validator || null,
            deliveredDate: record.deliveredDate || null,
            acceptedDate: record.acceptedDate || null
        } : {}),
        updatedAt: record.updatedAt
    };
}

function formatControlDetail(loaded: LoadedProject, record: ControlRecord) {
    const attachments = (record.attachments || []).map((att) => {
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
    return {
        ...formatControlSummary(record),
        description: record.description,
        ...(record.kind === 'risks' ? {
            mitigationPlan: record.mitigationPlan,
            contingencyPlan: record.contingencyPlan,
            actualImpact: record.actualImpact
        } : {}),
        ...(record.kind === 'decisions' ? {
            rationale: record.rationale
        } : {}),
        ...(record.kind === 'meetings' ? {
            minutes: record.minutes
        } : {
            linkedMeetings: meetingsLinkedToControlRecord(loaded.data, record.id).map((meeting) => ({
                id: meeting.id,
                title: meeting.title,
                status: meeting.status,
                date: meeting.date || null,
                startTime: meeting.startTime || null,
                endTime: meeting.endTime || null
            }))
        }),
        attachments,
        comments: record.comments.map((c) => ({ id: c.id, at: c.at, author: c.author.name, text: c.text })),
        history: record.history,
        createdAt: record.createdAt
    };
}

function resolveControlRef(draft: LoadedProject['data'], raw: string, expectedMeeting: boolean): ControlRecord {
    const target = controlRecords(draft).find((item) => item.id.toLowerCase() === raw.trim().toLowerCase());
    if (!target || (expectedMeeting ? target.kind !== 'meetings' : target.kind === 'meetings')) {
        throw new CliError('CONTROL_NOT_FOUND', `Related Project Control record "${raw}" not found.`);
    }
    return target;
}

function applyControlFields(
    loaded: LoadedProject,
    draft: LoadedProject['data'],
    record: ControlRecord,
    flags: ParsedArgs['flags'],
    payload: Record<string, unknown>
): { linkedMeetingIds?: string[] } {
    const str = (flag: string, key: string) => getStringFlag(flags, flag) ?? (typeof payload[key] === 'string' ? String(payload[key]) : undefined);

    const title = str('title', 'title');
    if (title !== undefined) record.title = title.trim();
    const description = str('description', 'description');
    if (description !== undefined) record.description = description;
    const status = str('status', 'status');
    if (status !== undefined) {
        const valid = CONTROL_STATUSES[record.kind] as readonly string[];
        if (!valid.includes(status)) {
            throw new CliError('INVALID_STATUS', `Invalid status "${status}" for ${record.kind}. Valid: ${valid.join(', ')}.`);
        }
        record.status = status;
    }

    const owner = str('owner', 'owner');
    const assigneesInput = getListFlag(flags, 'assignees') ?? (Array.isArray(payload.assignees) ? payload.assignees.map(String) : undefined);
    if (assigneesInput !== undefined) {
        record.assignees = [...new Set(assigneesInput.map((name) => resolveMemberName(draft, name).name))];
    }
    if (owner !== undefined) {
        if (!owner || owner === 'none') {
            record.owner = '';
        } else {
            const member = resolveMemberName(draft, owner);
            record.owner = member.name;
            if (!record.assignees.includes(member.name)) record.assignees = [...record.assignees, member.name];
        }
    }
    if (record.owner && !record.assignees.includes(record.owner)) {
        record.assignees = [...record.assignees, record.owner];
    }

    const tagsInput = getListFlag(flags, 'tags') ?? (Array.isArray(payload.tags) ? payload.tags.map(String) : undefined);
    if (tagsInput !== undefined) {
        const known = draft.extensions.project?.tags || [];
        record.tags = [...new Set(tagsInput.map((raw) => {
            const match = known.find((tag) => projectNameKey(tag) === projectNameKey(raw));
            if (!match) throw new CliError('UNKNOWN_TAG', `Unknown tag "${raw}". Available: ${known.join(', ') || '(none)'}.`);
            return match;
        }))];
    }

    const dueDate = str('due', 'dueDate');
    if (dueDate !== undefined) {
        if (record.kind === 'meetings') throw new CliError('INVALID_INPUT', 'Meetings use --date, not --due.');
        record.dueDate = dueDate === 'none' ? '' : dueDate;
    }

    const phasesInput = getListFlag(flags, 'phases') ?? (Array.isArray(payload.phaseIds) ? payload.phaseIds.map(String) : undefined);
    if (phasesInput !== undefined) {
        record.related.phaseIds = [...new Set(phasesInput.map((ref) => resolvePhase(draft, ref).id))];
    }
    const milestonesInput = getListFlag(flags, 'milestones') ?? (Array.isArray(payload.milestoneIds) ? payload.milestoneIds.map(String) : undefined);
    if (milestonesInput !== undefined) {
        record.related.milestoneIds = [...new Set(milestonesInput.map((ref) => resolveMilestone(draft, ref).id))];
    }

    let linkedMeetingIds: string[] | undefined;
    const meetingsInput = getListFlag(flags, 'meetings') ?? (Array.isArray(payload.meetingIds) ? payload.meetingIds.map(String) : undefined);
    if (meetingsInput !== undefined) {
        if (record.kind === 'meetings') throw new CliError('INVALID_INPUT', 'Meetings cannot link to other Meetings.');
        linkedMeetingIds = [...new Set(meetingsInput.filter((ref) => ref && ref !== 'none').map((ref) => resolveControlRef(draft, ref, true).id))];
    }

    if (record.kind === 'risks') {
        const probability = str('probability', 'probability');
        if (probability !== undefined) {
            if (!(ASSESSMENTS as readonly string[]).includes(probability)) throw new CliError('INVALID_INPUT', `Invalid probability "${probability}". Valid: ${ASSESSMENTS.join(', ')}.`);
            record.probability = probability as Assessment;
        }
        const impact = str('impact', 'impact');
        if (impact !== undefined) {
            if (!(ASSESSMENTS as readonly string[]).includes(impact)) throw new CliError('INVALID_INPUT', `Invalid impact "${impact}". Valid: ${ASSESSMENTS.join(', ')}.`);
            record.impact = impact as Assessment;
        }
        const mitigation = str('mitigation', 'mitigationPlan');
        if (mitigation !== undefined) record.mitigationPlan = mitigation;
        const contingency = str('contingency', 'contingencyPlan');
        if (contingency !== undefined) record.contingencyPlan = contingency;
        const materializedDate = str('materialized-date', 'materializedDate');
        if (materializedDate !== undefined) record.materializedDate = materializedDate === 'none' ? '' : materializedDate;
        const actualImpact = str('actual-impact', 'actualImpact');
        if (actualImpact !== undefined) record.actualImpact = actualImpact;
    } else if (record.kind === 'decisions') {
        const maker = str('decision-maker', 'decisionMaker');
        if (maker !== undefined) record.decisionMaker = maker;
        const decisionDate = str('decision-date', 'decisionDate');
        if (decisionDate !== undefined) record.decisionDate = decisionDate === 'none' ? '' : decisionDate;
        const rationale = str('rationale', 'rationale');
        if (rationale !== undefined) record.rationale = rationale;
    } else if (record.kind === 'deliverables') {
        const validator = str('validator', 'validator');
        if (validator !== undefined) record.validator = validator;
        const deliveredDate = str('delivered-date', 'deliveredDate');
        if (deliveredDate !== undefined) record.deliveredDate = deliveredDate === 'none' ? '' : deliveredDate;
        const acceptedDate = str('accepted-date', 'acceptedDate');
        if (acceptedDate !== undefined) record.acceptedDate = acceptedDate === 'none' ? '' : acceptedDate;
    } else if (record.kind === 'meetings') {
        const date = str('date', 'date');
        if (date !== undefined) record.date = date === 'none' ? '' : date;
        const startTime = str('start-time', 'startTime');
        if (startTime !== undefined) record.startTime = startTime === 'none' ? '' : startTime;
        const endTime = str('end-time', 'endTime');
        if (endTime !== undefined) record.endTime = endTime === 'none' ? '' : endTime;
        const minutes = str('minutes', 'minutes');
        if (minutes !== undefined) record.minutes = minutes;
        const externalsInput = getListFlag(flags, 'external-participants') ?? (Array.isArray(payload.externalParticipants) ? payload.externalParticipants.map(String) : undefined);
        if (externalsInput !== undefined) {
            record.externalParticipants = normalizeExternalParticipants(externalsInput.filter((entry) => entry !== 'none'));
        }
        const controlRecordsInput = getListFlag(flags, 'control-records') ?? (Array.isArray(payload.controlRecordIds) ? payload.controlRecordIds.map(String) : undefined);
        if (controlRecordsInput !== undefined) {
            record.related.controlRecordIds = [...new Set(controlRecordsInput.filter((ref) => ref && ref !== 'none').map((ref) => resolveControlRef(draft, ref, false).id))];
        }
    }
    void loaded;
    return { linkedMeetingIds };
}

export function runControlCommand(subcommand: string, args: ParsedArgs) {
    if (subcommand === 'list') {
        const kindRaw = getStringFlag(args.flags, 'kind');
        const kindFilter = kindRaw ? normalizeKind(kindRaw) : undefined;
        const statusFilter = getStringFlag(args.flags, 'status')?.toLowerCase();
        const onlyPending = getBoolFlag(args.flags, 'pending');
        const { mode, targets, errors } = resolvePortfolioTargets(args.flags);
        const listFor = (loaded: (typeof targets)[number]) => {
            const projectInfo = { folder: loaded.folder, title: loaded.data.board.settings.title, acronym: loaded.data.extensions.project?.acronym || '' };
            return controlRecords(loaded.data)
                .filter((record) => {
                    if (kindFilter && record.kind !== kindFilter) return false;
                    if (statusFilter && record.status.toLowerCase() !== statusFilter) return false;
                    if (onlyPending && !controlPending(record)) return false;
                    return true;
                })
                .map((record) => ({
                    ...(mode === 'portfolio' ? { project: projectInfo } : {}),
                    ...formatControlSummary(record)
                }));
        };
        if (mode === 'portfolio') {
            const records = targets.flatMap(listFor);
            return { mode: 'portfolio', total: records.length, records, errors };
        }
        const loaded = targets[0];
        const records = listFor(loaded);
        return {
            project: { folder: loaded.folder, title: loaded.data.board.settings.title, acronym: loaded.data.extensions.project?.acronym || '' },
            total: records.length,
            records
        };
    }

    if (subcommand === 'get') {
        const id = args.positionals[0];
        if (!id) throw new CliError('INVALID_INPUT', 'control get requires <record-id>.');
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const record = controlRecords(loaded.data).find((r) => r.id.toLowerCase() === id.trim().toLowerCase());
        if (!record) throw new CliError('CONTROL_NOT_FOUND', `Project Control record "${id}" not found.`);
        return formatControlDetail(loaded, record);
    }

    if (subcommand === 'create') {
        const loaded = resolveProject(args.flags);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const payload = readJsonPayload(args.flags);
        const kind = normalizeKind(getStringFlag(args.flags, 'kind') ?? (typeof payload.kind === 'string' ? payload.kind : undefined));
        if (!CONTROL_KINDS.includes(kind)) throw new CliError('INVALID_INPUT', `Invalid kind "${kind}".`);

        return commitMutation(loaded, (draft) => {
            const author = resolveAuthor(draft, args.flags);
            const record = newControlRecord(kind);
            const { linkedMeetingIds } = applyControlFields(loaded, draft, record, args.flags, payload);
            if (!record.title.trim()) throw new CliError('INVALID_INPUT', 'control create requires --title <title>.');
            const saved = saveControlRecord(draft, record, author.name);
            if (saved.kind !== 'meetings' && linkedMeetingIds !== undefined) {
                syncControlRecordMeetings(draft, saved.id, linkedMeetingIds, author.name);
            }
            return {
                result: { record: formatControlSummary(saved) },
                events: [{
                    kind: 'board.control.updated',
                    entityType: 'board',
                    entityId: saved.id,
                    summary: `Project Control: ${saved.id} · ${saved.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { author: author.name, controlId: saved.id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'update') {
        const id = args.positionals[0];
        if (!id) throw new CliError('INVALID_INPUT', 'control update requires <record-id>.');
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const dryRun = getBoolFlag(args.flags, 'dry-run');
        const payload = readJsonPayload(args.flags);

        return commitMutation(loaded, (draft) => {
            const author = resolveAuthor(draft, args.flags);
            const before = controlRecords(draft).find((r) => r.id.toLowerCase() === id.trim().toLowerCase());
            if (!before) throw new CliError('CONTROL_NOT_FOUND', `Project Control record "${id}" not found.`);
            const next = structuredClone(before);
            const { linkedMeetingIds } = applyControlFields(loaded, draft, next, args.flags, payload);
            const saved = saveControlRecord(draft, next, author.name);
            const meetingsChanged = saved.kind !== 'meetings' && linkedMeetingIds !== undefined
                ? syncControlRecordMeetings(draft, saved.id, linkedMeetingIds, author.name)
                : false;
            if (saved === before && !meetingsChanged) return { unchanged: true, result: { record: formatControlSummary(saved) }, events: [] };
            return {
                result: { record: formatControlSummary(saved) },
                events: [{
                    kind: 'board.control.updated',
                    entityType: 'board',
                    entityId: saved.id,
                    summary: `Project Control: ${saved.id} · ${saved.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { author: author.name, controlId: saved.id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'delete') {
        const id = args.positionals[0];
        if (!id) throw new CliError('INVALID_INPUT', 'control delete requires <record-id>.');
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft) => {
            const author = resolveAuthor(draft, args.flags).name;
            const existing = controlRecords(draft).find((r) => r.id.toLowerCase() === id.trim().toLowerCase());
            if (!existing) throw new CliError('CONTROL_NOT_FOUND', `Project Control record "${id}" not found.`);
            const removed = deleteControlRecord(draft, existing.id, author);
            return {
                result: { deleted: { id: removed.id, kind: removed.kind, title: removed.title } },
                events: [{
                    kind: 'board.control.deleted',
                    entityType: 'board',
                    entityId: removed.id,
                    summary: `Project Control deleted: ${removed.id} · ${removed.title}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { ...(author ? { author } : {}), controlId: removed.id }
                }]
            };
        }, { dryRun });
    }

    if (subcommand === 'comment') {
        const id = args.positionals[0];
        const text = getStringFlag(args.flags, 'text');
        if (!id || !text?.trim()) throw new CliError('INVALID_INPUT', 'control comment requires <record-id> --text <text> --author <member>.');
        const loaded = resolveProject(args.flags, { withHistory: true });
        hydrateProjectHistory(loaded);
        const dryRun = getBoolFlag(args.flags, 'dry-run');

        return commitMutation(loaded, (draft) => {
            const author = resolveAuthor(draft, args.flags);
            const record = controlRecords(draft).find((r) => r.id.toLowerCase() === id.trim().toLowerCase());
            if (!record) throw new CliError('CONTROL_NOT_FOUND', `Project Control record "${id}" not found.`);
            const at = nowIso();
            const comment = { id: `ccmt_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`, at, author: { name: author.name, kind: 'local' as const }, text: text.trim(), images: [] };
            record.comments.push(comment);
            record.history.push({ id: crypto.randomUUID(), at, author: author.name, changes: { comments: { before: record.comments.length - 1, after: record.comments.length } } });
            parseProjectControl(draft.extensions.projectControl);
            return {
                result: { recordId: record.id, comment: { id: comment.id, at: comment.at, author: comment.author.name, text: comment.text } },
                events: [{
                    kind: 'board.control.comment',
                    entityType: 'board',
                    entityId: record.id,
                    summary: `Project Control comment: ${record.id} · ${author.name}`,
                    snapshot: createBoardStateSnapshot(draft),
                    meta: { controlId: record.id, author: author.name }
                }]
            };
        }, { dryRun });
    }

    throw new CliError('UNKNOWN_COMMAND', `Unknown control subcommand "${subcommand}". Expected: list, get, create, update, delete, comment.`);
}
