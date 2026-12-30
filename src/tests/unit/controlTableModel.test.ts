import { describe, expect, it } from 'vitest';
import { createEmptyProjectData } from '../../src/domain/board';
import { newControlRecord, type ControlRecord } from '../../src/domain/projectControl';
import { buildCsv } from '../../src/infrastructure/browser/csv';
import { CONTROL_TABLE_COLUMNS, DEFAULT_CONTROL_COLUMNS, controlCellValue, defaultControlSort, filterControlRecords, normalizeControlColumns, sortControlRecords } from '../../src/features/portfolio/control/controlTableModel';

const data = createEmptyProjectData('Control');
data.extensions.roadmap = { version: 5, phases: [{ id: 'delivery', title: 'Delivery', startDate: '', endDate: '' }], milestones: [{ id: 'release', title: 'Release', dueDate: '' }], sprints: [] };
const record = (fields: Partial<ControlRecord>): ControlRecord => ({ ...newControlRecord('risks'), id: 'CTL-RK-1', title: 'Risk', ...fields });

describe('Project Control table queries', () => {
    it('keeps column preferences valid for each subsection and restores mandatory columns', () => {
        for (const kind of ['risks', 'decisions', 'deliverables'] as const) {
            expect(normalizeControlColumns(kind, null)).toEqual(DEFAULT_CONTROL_COLUMNS[kind]);
            expect(normalizeControlColumns(kind, [])).toEqual(DEFAULT_CONTROL_COLUMNS[kind]);
            expect(normalizeControlColumns(kind, ['status', 'id', 'status', 'nonsense', 'validator'])).toEqual(kind === 'deliverables' ? ['title', 'status', 'id', 'validator'] : ['title', 'status', 'id']);
            expect(normalizeControlColumns(kind, ['nonsense'])).toEqual(DEFAULT_CONTROL_COLUMNS[kind]);
            expect(DEFAULT_CONTROL_COLUMNS[kind].every(column => (CONTROL_TABLE_COLUMNS[kind] as readonly string[]).includes(column))).toBe(true);
        }
    });
    it('combines search, responsible, assessments, risk level and phase associations', () => {
        const rows = [record({ probability: 'high', impact: 'high', owner: 'Ana', related: { phaseIds: ['delivery'], milestoneIds: [] } }), record({ id: 'CTL-RK-2', owner: 'Ana', probability: 'low', impact: 'low' })];
        expect(filterControlRecords(rows, 'ctl-rk', { owner: 'Ana', probability: 'high', impact: 'high', riskLevel: 'high', related: 'phaseIds:delivery', pending: 'yes' }, '2026-11-06', data)).toEqual([rows[0]]);
        expect(filterControlRecords(rows, 'missing', {}, '2026-11-06', data)).toEqual([]);
        expect(filterControlRecords(rows, '', { related: 'phaseIds:missing' }, '2026-11-06', data)).toEqual([]);
    });
    it('searches and exports the visible words of optional long-text columns without changing stored text', () => {
        const marked = '**Review** [color:green]budget[/color]\n- ++Notify++ team';
        for (const [kind, fields] of [
            ['risks', ['description', 'mitigationPlan', 'contingencyPlan', 'actualImpact']],
            ['decisions', ['description', 'rationale']],
            ['deliverables', ['description']]
        ] as const) {
            for (const field of fields) {
                const item = record({ kind, [field]: marked });
                expect(DEFAULT_CONTROL_COLUMNS[kind]).not.toContain(field);
                expect(normalizeControlColumns(kind, [field])).toContain(field);
                expect(filterControlRecords([item], 'review BUDGET', {}, '', data)).toEqual([item]);
                expect(filterControlRecords([item], 'color:green', {}, '', data)).toEqual([]);
                expect(buildCsv([[controlCellValue(item, field, data)]], ';')).toBe('"Review budget\n\nNotify team"');
                expect(item[field]).toBe(marked);
            }
        }
    });
    it('preserves deliverable acceptance, overdue boundary, status and exact date filters', () => {
        const rows = [record({ kind: 'deliverables', id: 'CTL-DL-1', status: 'delivered', dueDate: '2026-11-05', validator: 'Rui', related: { phaseIds: [], milestoneIds: ['release'] } }), record({ kind: 'deliverables', id: 'CTL-DL-2', status: 'accepted', dueDate: '2026-11-05' }), record({ kind: 'deliverables', id: 'CTL-DL-3', status: 'delivered', dueDate: '2026-11-06' })];
        expect(filterControlRecords(rows, '', { pending: 'yes', overdue: 'yes', awaitingAcceptance: 'yes', status: 'delivered', validator: 'Rui', dueDate: '2026-11-05', related: 'milestoneIds:release' }, '2026-11-06', data)).toEqual([rows[0]]);
        const decision = record({ kind: 'decisions', decisionMaker: 'Ana', decisionDate: '2026-11-06' });
        expect(filterControlRecords([decision], '', { decisionMaker: 'Ana', decisionDate: '2026-11-06' }, '2026-11-06', data)).toEqual([decision]);
        expect(filterControlRecords([decision], '', { decisionDate: '2026-11-05' }, '2026-11-06', data)).toEqual([]);
    });
    it('sorts assessments and numeric IDs, keeps missing values last and preserves the input', () => {
        const rows = [record({ id: 'CTL-RK-10', probability: 'low', impact: 'low', owner: '' }), record({ id: 'CTL-RK-2', probability: 'high', impact: 'high', owner: 'Ana' }), record({ id: 'CTL-RK-3', probability: 'medium', impact: 'medium', owner: 'Rui' })];
        expect(sortControlRecords(rows, 'id', false, data, 'en').map(row => row.id)).toEqual(['CTL-RK-2', 'CTL-RK-3', 'CTL-RK-10']);
        expect(sortControlRecords(rows, 'riskLevel', true, data, 'pt').map(row => row.id)).toEqual(['CTL-RK-2', 'CTL-RK-3', 'CTL-RK-10']);
        expect(sortControlRecords(rows, 'owner', true, data, 'en').map(row => row.owner)).toEqual(['Rui', 'Ana', '']);
        expect(rows[0].id).toBe('CTL-RK-10');
        const timestamps = [record({ id: 'CTL-RK-1', updatedAt: '2026-11-06T09:00:00Z' }), record({ id: 'CTL-RK-2', updatedAt: '2026-11-06T10:00:00+02:00' })];
        expect(sortControlRecords(timestamps, 'updatedAt', false, data, 'en').map(row => row.id)).toEqual(['CTL-RK-2', 'CTL-RK-1']);
    });
    it('resolves related elements, people and tags and exports safely with either separator', () => {
        const item = record({ title: '=SUM(1,2)', assignees: ['Ana', 'Rui'], tags: ['review', 'design'], related: { phaseIds: ['delivery'], milestoneIds: ['release'] } });
        expect(controlCellValue(item, 'related', data)).toBe('delivery · Delivery, release · Release');
        expect(controlCellValue(item, 'assignees', data)).toBe('Ana, Rui');
        expect(controlCellValue(item, 'tags', data)).toBe('review, design');
        expect(buildCsv([['Title', 'Notes'], [item.title, 'line; "quoted"\nnext']], ';')).toBe('Title;Notes\r\n\'=SUM(1,2);"line; ""quoted""\nnext"');
        expect(buildCsv([['Title'], [item.title]], ',')).toBe('Title\r\n"\'=SUM(1,2)"');
    });
    it('supports Meetings default columns, date-desc sort with time/ID tie-breakers, participant and bidirectional related filters, and formatted agenda/minutes CSV', () => {
        expect(DEFAULT_CONTROL_COLUMNS.meetings).toEqual(['id', 'title', 'status', 'owner', 'date', 'related']);
        expect(CONTROL_TABLE_COLUMNS.meetings).toEqual(expect.arrayContaining(['time', 'participants', 'tags', 'description', 'minutes', 'createdAt', 'updatedAt']));
        expect(defaultControlSort('meetings')).toEqual({ key: 'date', desc: true });
        expect(defaultControlSort('risks')).toEqual({ key: 'id', desc: false });

        const boardData = createEmptyProjectData('Meetings Table', 'MTBL');
        boardData.extensions.roadmap = data.extensions.roadmap;
        const risk = record({ id: 'MTBL-RK-1', kind: 'risks', title: 'Vendor risk' });
        const mLate = record({
            id: 'MTBL-MT-2', kind: 'meetings', title: 'Afternoon sync', status: 'scheduled',
            owner: 'Ana', assignees: ['Ana'], externalParticipants: ['Client A'],
            date: '2026-11-10', startTime: '14:00', endTime: '15:00',
            description: '**Agenda** review', minutes: '- ++Action++ follow-up',
            related: { phaseIds: ['delivery'], milestoneIds: [], controlRecordIds: ['MTBL-RK-1'] }
        });
        const mEarly = record({
            id: 'MTBL-MT-3', kind: 'meetings', title: 'Morning sync', status: 'held',
            owner: 'Bruno', assignees: ['Bruno'], externalParticipants: [],
            date: '2026-11-10', startTime: '09:00', endTime: '09:30',
            related: { phaseIds: [], milestoneIds: ['release'], controlRecordIds: [] }
        });
        const mUndated = record({
            id: 'MTBL-MT-4', kind: 'meetings', title: 'Ad-hoc notes', status: 'scheduled',
            date: '', startTime: '', endTime: '',
            related: { phaseIds: [], milestoneIds: [], controlRecordIds: [] }
        });
        const mNewer = record({
            id: 'MTBL-MT-5', kind: 'meetings', title: 'Next week review', status: 'cancelled',
            date: '2026-11-15', startTime: '10:00', endTime: '11:00',
            related: { phaseIds: [], milestoneIds: [], controlRecordIds: [] }
        });
        boardData.extensions.projectControl = { version: 3, lastNumber: 5, records: [risk, mLate, mEarly, mUndated, mNewer] };

        const meetings = [mUndated, mLate, mEarly, mNewer];
        expect(sortControlRecords(meetings, 'date', true, boardData, 'en').map((m) => m.id)).toEqual(['MTBL-MT-5', 'MTBL-MT-3', 'MTBL-MT-2', 'MTBL-MT-4']);
        expect(controlCellValue(mLate, 'time', boardData)).toBe('14:00–15:00');
        expect(controlCellValue(mLate, 'participants', boardData)).toBe('Ana, Client A');
        expect(controlCellValue(mLate, 'related', boardData)).toBe('delivery · Delivery, MTBL-RK-1 · Vendor risk');
        expect(controlCellValue(risk, 'related', boardData)).toBe('MTBL-MT-2 · Afternoon sync');
        expect(controlCellValue(mLate, 'description', boardData)).toBe('Agenda review');
        expect(controlCellValue(mLate, 'minutes', boardData)).toBe('Action follow-up');

        expect(filterControlRecords(meetings, '', { participant: 'Client A' }, '2026-11-10', boardData).map((m) => m.id)).toEqual(['MTBL-MT-2']);
        expect(filterControlRecords(meetings, '', { related: 'controlRecordIds:MTBL-RK-1' }, '2026-11-10', boardData).map((m) => m.id)).toEqual(['MTBL-MT-2']);
        expect(filterControlRecords([risk], '', { related: 'meetingIds:MTBL-MT-2' }, '2026-11-10', boardData).map((r) => r.id)).toEqual(['MTBL-RK-1']);
        expect(filterControlRecords(meetings, '', { pending: 'yes' }, '2026-11-10', boardData).map((m) => m.id)).toEqual(['MTBL-MT-4', 'MTBL-MT-2']);
        expect(filterControlRecords(meetings, 'action FOLLOW', {}, '2026-11-10', boardData).map((m) => m.id)).toEqual(['MTBL-MT-2']);
    });
});
