import { ASSESSMENTS, controlPending, formatMeetingTimeRange, meetingParticipants, meetingsLinkedToControlRecord, riskLevel, type ControlKind, type ControlRecord } from '@/domain/projectControl';
import type { BoardData } from '@/domain/types';
import { projectElementOptions } from './ControlRelated';
import { stripTextFormatting } from '@/domain/formattedText';
import { CONTROL_TEXT_FIELDS, matchesControlSearch } from './controlText';

export const CONTROL_TABLE_COLUMNS = {
    risks: ['id', 'title', 'status', 'owner', 'probability', 'impact', 'riskLevel', 'dueDate', 'related', 'assignees', 'tags', 'createdAt', 'updatedAt', ...CONTROL_TEXT_FIELDS.risks],
    decisions: ['id', 'title', 'status', 'owner', 'decisionMaker', 'decisionDate', 'dueDate', 'related', 'assignees', 'tags', 'createdAt', 'updatedAt', ...CONTROL_TEXT_FIELDS.decisions],
    deliverables: ['id', 'title', 'status', 'owner', 'validator', 'dueDate', 'related', 'assignees', 'tags', 'deliveredDate', 'acceptedDate', 'createdAt', 'updatedAt', ...CONTROL_TEXT_FIELDS.deliverables],
    meetings: ['id', 'title', 'status', 'owner', 'date', 'related', 'time', 'participants', 'tags', ...CONTROL_TEXT_FIELDS.meetings, 'createdAt', 'updatedAt']
} as const;
export type ControlColumn = typeof CONTROL_TABLE_COLUMNS[ControlKind][number];
const formattedColumns = new Set<ControlColumn>(Object.values(CONTROL_TEXT_FIELDS).flat());
export const DEFAULT_CONTROL_COLUMNS: Record<ControlKind, readonly ControlColumn[]> = {
    risks: CONTROL_TABLE_COLUMNS.risks.slice(0, 9),
    decisions: CONTROL_TABLE_COLUMNS.decisions.slice(0, 8),
    deliverables: CONTROL_TABLE_COLUMNS.deliverables.slice(0, 7),
    meetings: CONTROL_TABLE_COLUMNS.meetings.slice(0, 6)
};
export function defaultControlSort(kind: ControlKind): { key: ControlColumn; desc: boolean } {
    return kind === 'meetings' ? { key: 'date', desc: true } : { key: 'id', desc: false };
}
export function normalizeControlColumns(kind: ControlKind, value: unknown): ControlColumn[] {
    if (!Array.isArray(value)) return [...DEFAULT_CONTROL_COLUMNS[kind]];
    const available: readonly string[] = CONTROL_TABLE_COLUMNS[kind];
    const columns = [...new Set(value.filter((column): column is ControlColumn => typeof column === 'string' && available.includes(column)))];
    if (!columns.length) return [...DEFAULT_CONTROL_COLUMNS[kind]];
    return [...(['id', 'title'] as const).filter(column => !columns.includes(column)), ...columns];
}
export function controlCellValue(record: ControlRecord, column: ControlColumn, data: BoardData): string {
    if (column === 'riskLevel') return riskLevel(record);
    if (column === 'time') return formatMeetingTimeRange(record);
    if (column === 'participants') return meetingParticipants(record).join(', ');
    if (column === 'related') {
        const elements = projectElementOptions(data, {
            includeControlRecords: record.kind === 'meetings',
            includeMeetings: record.kind !== 'meetings'
        });
        const linkedMeetingIds = record.kind === 'meetings'
            ? null
            : new Set(meetingsLinkedToControlRecord(data, record.id).map((meeting) => meeting.id));
        return elements
            .filter((element) => {
                if (element.key === 'meetingIds') return Boolean(linkedMeetingIds?.has(element.id));
                return Boolean(record.related[element.key]?.includes(element.id));
            })
            .map((element) => element.label)
            .join(', ');
    }
    const value = record[column];
    if (typeof value === 'string' && formattedColumns.has(column)) return stripTextFormatting(value);
    return Array.isArray(value) ? value.join(', ') : String(value || '');
}
export function filterControlRecords(records: ControlRecord[], search: string, filters: Record<string, string>, today: string, data: BoardData): ControlRecord[] {
    const elements = projectElementOptions(data, { includeControlRecords: true, includeMeetings: true });
    return records.filter(record => {
        if (!matchesControlSearch(record, search)) return false;
        return Object.entries(filters).every(([key, value]) => {
            if (!value) return true;
            if (key === 'pending') return controlPending(record);
            if (key === 'overdue') return Boolean(record.dueDate && record.dueDate < today && controlPending(record));
            if (key === 'awaitingAcceptance') return record.status === 'delivered';
            if (key === 'participant') return meetingParticipants(record).includes(value);
            if (key === 'related') {
                return elements.some((element) => {
                    if (`${element.key}:${element.id}` !== value) return false;
                    if (element.key === 'meetingIds') {
                        return record.kind !== 'meetings' && meetingsLinkedToControlRecord(data, record.id).some((meeting) => meeting.id === element.id);
                    }
                    return Boolean(record.related[element.key]?.includes(element.id));
                });
            }
            if (key === 'riskLevel') return riskLevel(record) === value;
            return String(record[key as keyof ControlRecord]) === value;
        });
    });
}
function compareOptionalTimeAsc(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
    if (!aStart && bStart) return 1;
    if (!bStart && aStart) return -1;
    return aStart.localeCompare(bStart) || aEnd.localeCompare(bEnd);
}
export function sortControlRecords(records: ControlRecord[], column: ControlColumn, desc: boolean, data: BoardData, language: string): ControlRecord[] {
    const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
    return [...records].sort((a, b) => {
        if (column === 'date') {
            if (!a.date && b.date) return 1;
            if (!b.date && a.date) return -1;
            const dateDiff = a.date.localeCompare(b.date) * (desc ? -1 : 1);
            return dateDiff || compareOptionalTimeAsc(a.startTime, a.endTime, b.startTime, b.endTime) || collator.compare(a.id, b.id);
        }
        if (column === 'time') {
            if (!a.startTime && b.startTime) return 1;
            if (!b.startTime && a.startTime) return -1;
            const timeDiff = (a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime)) * (desc ? -1 : 1);
            return timeDiff || a.date.localeCompare(b.date) || collator.compare(a.id, b.id);
        }
        const x = controlCellValue(a, column, data), y = controlCellValue(b, column, data);
        if (!x && y) return 1;
        if (!y && x) return -1;
        const diff = column === 'createdAt' || column === 'updatedAt' ? Date.parse(x) - Date.parse(y) : ['probability', 'impact', 'riskLevel'].includes(column)
            ? ASSESSMENTS.indexOf(x as typeof ASSESSMENTS[number]) - ASSESSMENTS.indexOf(y as typeof ASSESSMENTS[number])
            : collator.compare(x, y);
        return diff * (desc ? -1 : 1) || collator.compare(a.id, b.id);
    });
}
