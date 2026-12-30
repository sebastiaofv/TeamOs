import { readFile } from 'node:fs/promises';
import { fromPartial } from '@total-typescript/shoehorn';
import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { createEmptyProjectData } from '@/domain/board';
import { fromProjectFile, toProjectFile } from '@/domain/projectFormat';
import { createEmptyRoadmapExtension } from '@/domain/roadmap';
import { reconstructBoardStateFromTimeline } from '@/domain/timeline';
import { effectivePlanning } from '@/domain/workitems';
import { prepareImport } from '@/domain/excel/prepareImport';
import { listValues, type Entry, type ImportFile } from '@/domain/excel/schema';
import { createBoardMutationContext } from '@/features/portfolio/commands/changePipeline';
import { confirmed, createExcelActions } from '@/features/portfolio/commands/excelCommands';
import { createAppStore } from '@/features/portfolio/state/store';
import { makeWorkbook, readWorkbook } from '@/infrastructure/browser/excelWorkbook';

const row = (cells: Entry['cells'], sheet: Entry['sheet'] = 'Work Items'): Entry => ({ cells, sheet, line: 2 });
const work = (ref: string, type = 'task', fields: Entry['cells'] = {}) => row({ ref, type, title: ref, ...fields });
const relation = (a: string, b: string, kind = 'blocks') => row({ source_ref: a, target_ref: b, relation: kind }, 'Relações');
const file = (...rows: Entry[]): ImportFile => ({ rows, issues: [] });
const base = () => {
    const data = createEmptyProjectData('Test');
    data.extensions.project!.members = [{ id: 'm', name: 'Ana' }];
    return data;
};
const fixture = async (variant: string) => {
    const bytes = await readFile(`../test-board/excel/TeamOS-import-${variant}.xlsx`);
    return readWorkbook(Uint8Array.from(bytes).buffer);
};
const confirmation = { authorId: 'm', accepted: new Set<number>(), warnings: false };
function session(data = base(), saved = true) {
    const store = createAppStore({ portfolioBoards: [fromPartial({ id: 'p', handle: {}, data })], selectedPortfolioBoardId: 'p', projectIdentityByBoardId: { p: { kind: 'member', memberId: 'm' } } });
    const enqueueSave = vi.fn(async () => saved);
    const context = createBoardMutationContext({ store, enqueueSave, markDirty: vi.fn() });
    const { importExcel } = createExcelActions(context, async () => true);
    return { store, enqueueSave, importExcel, current: () => store.getState().portfolioBoards[0].data };
}

describe('Excel import', () => {
    it('ships a blank template and a working example with order-independent identities and one replayable operation', async () => {
        const data = base();
        expect((await fixture('template')).rows).toHaveLength(0);
        const input = await fixture('example');
        expect(input.rows).toHaveLength(10);
        const review = prepareImport(data, input);
        expect(review.issues).toEqual([]);
        const reverse = prepareImport(data, { ...input, rows: [...input.rows].reverse() });
        const ids = (r: typeof review) => r.data.board.tasks.map(t => [t.displayId, t.title, t.parentId]);
        expect(ids(reverse)).toEqual(ids(review));
        expect(review.created.size).toBe(6);
        expect(review.generated.size).toBe(0);
        expect(review.roadmap.size).toBe(2);
        expect(review.blocked.size).toBe(1);
        expect(effectivePlanning(review.data, review.tasks.get([...review.blocked][0])!, 'phaseId')).toBe('mvp');
        const { importExcel, current, enqueueSave } = session(data);
        expect(await importExcel('p', review, confirmation)).toBe('saved');
        expect(enqueueSave).toHaveBeenCalledOnce();
        expect(current().extensions.timeline?.events).toHaveLength(2);
        expect(current().extensions.timeline?.events.at(-1)?.meta).toMatchObject({ author: 'Ana', memberId: 'm', relationCount: 2 });
        expect(reconstructBoardStateFromTimeline(current(), 1).board.tasks).toHaveLength(6);
        expect(reconstructBoardStateFromTimeline(current(), 0).board.tasks).toHaveLength(0);
        const reopened = fromProjectFile(toProjectFile(current()));
        expect(reopened.extensions.taskRelations?.relations).toHaveLength(2);
        const repeat = prepareImport(reopened, input);
        expect(repeat.issues.filter(i => i.warning)).toHaveLength(8);
        expect(confirmed(repeat, confirmation)).toBe(false);
        expect(confirmed(repeat, { ...confirmation, warnings: true })).toBe(true);
        expect(data.board.tasks).toEqual([]);
    });
    it('reads filtered and hidden rows, preserves text and reports unsupported sheets, headers and formulas', async () => {
        const book = new ExcelJS.Workbook();
        const sheet = book.addWorksheet('Work Items');
        sheet.addRow(['ref', 'type', 'title', 'description', 'priority', 'sprint_ref', 'priority', 'severity']);
        sheet.addRow(['01', 'task', ' A ', ' João\n"A" ', { formula: '1+1' }]).hidden = true;
        book.addWorksheet('Sprints').addRow(['SP1']);
        const input = await readWorkbook(await book.xlsx.writeBuffer());
        expect(input.rows[0].cells).toEqual({ ref: '01', type: 'task', title: 'A', description: ' João\n"A" ' });
        expect(input.issues.map(i => i.field)).toEqual(['F1', 'G1', 'H1', 'priority', '']);
        expect(listValues('A\\|B|C\\\\D')).toEqual(['A|B', 'C\\D']);
        expect(() => listValues('a\\z')).toThrow();
    });
    it('keeps Bug details, execution links and acceptance through a v1 save and replay', async () => {
        const data = base();
        const book = new ExcelJS.Workbook();
        book.addWorksheet('Work Items').addRows([
            ['ref', 'type', 'title', 'parent_ref', 'status', 'environment', 'steps_to_reproduce', 'expected_result', 'pull_requests'],
            ['BG', 'bug', 'Sessão', '', 'done', 'Chromium', 'Abrir\nIniciar sessão', 'Acesso'],
            ['T', 'task', 'Corrigir', 'BG', 'done', '', '', '', 'https://example.org/pr/1']
        ]);
        const review = prepareImport(data, await readWorkbook(await book.xlsx.writeBuffer()));
        expect(review.issues).toEqual([]);
        const { importExcel, current } = session(data);
        expect(await importExcel('p', review, { ...confirmation, accepted: new Set([1]) })).toBe('saved');
        const details = { environment: 'Chromium', stepsToReproduce: 'Abrir\nIniciar sessão', expectedResult: 'Acesso', acceptance: { author: 'Ana' } };
        const reopened = fromProjectFile(toProjectFile(current()));
        expect(reopened.board.tasks[0]).toMatchObject(details);
        expect(reopened.board.tasks[1].pullRequests).toEqual(['https://example.org/pr/1']);
        expect(reconstructBoardStateFromTimeline(current(), 1).board.tasks[0]).toMatchObject(details);
    });
    it('prefers the duplicate in the same hierarchy without linking by title', () => {
        const story = work('S', 'story', { title: 'Billing' });
        const child = work('T', 'task', { title: 'Review', parent_ref: 'S' });
        const data = prepareImport(base(), file(story, child, work('Z', 'task', { title: 'Review' }))).data;
        const review = prepareImport(data, file(child, story));
        expect(review.issues.find(i => i.value === 'Review')?.message).toContain('TEST-TK-2 · Billing');
        expect(review.tasks.get(5)?.parentId).toBe(4);
    });
    it('requires text IDs and an explicit choice when the workbook catalog is ambiguous', async () => {
        const data = prepareImport(base(), file(work('US', 'story'))).data;
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(await makeWorkbook(data));
        const catalog = book.getWorksheet('Listas')!;
        catalog.getCell('B3').value = catalog.getCell('B2').text;
        catalog.getCell('D3').value = catalog.getCell('D2').text;
        const sheet = book.getWorksheet('Work Items')!;
        sheet.getCell('A2').value = 1;
        sheet.getCell('A2').numFmt = '000';
        sheet.addRow(['T', 'task', 'Follow up', 'TEST-US-1']);
        const input = await readWorkbook(await book.xlsx.writeBuffer());
        expect(input.issues).toMatchObject([{ field: 'ref', line: 2, value: '1' }]);
        expect(prepareImport(data, input).mappings.has('link:existing:TEST-US-1')).toBe(true);
    });
    it('maps existing IDs safely, flags stale catalogs, inherits active Sprint and requires review of existing effects', async () => {
        const data = prepareImport(base(), file(work('US', 'story'))).data;
        data.extensions.roadmap = createEmptyRoadmapExtension();
        data.extensions.roadmap.sprints.push({ id: 'sp', title: 'Current', status: 'active', startDate: '2027-01-01', endDate: '2027-01-31' });
        data.board.tasks[0].sprintId = 'sp';
        const input = await readWorkbook(await makeWorkbook(data));
        input.rows.push(work('T', 'task', { parent_ref: 'TEST-US-1' }));
        const review = prepareImport(data, input);
        expect(review.issues.every(i => i.warning)).toBe(true);
        expect(review.tasks.get(2)).toMatchObject({ parentId: 1, sprintId: 'sp' });
        const phase = row({ ref: 'P', type: 'phase', title: 'Short', start_date: '2027-01-03', end_date: '2027-01-15' }, 'Roadmap');
        const conflict = prepareImport(data, { ...input, rows: [phase, work('T', 'task', { phase_ref: 'P', parent_ref: 'TEST-US-1' })] });
        expect(conflict.issues.some(i => i.field === 'phase_ref' && i.warning)).toBe(true);
        expect(conflict.roadmap.get(phase)?.endDate).toBe('2027-01-15');
        expect(prepareImport(data, { ...input, projectId: 'other' }).mappings.size).toBe(1);
        data.board.tasks = [];
        expect(prepareImport(data, input).issues.some(i => !i.warning)).toBe(true);
    });
    it('resolves catalogs and workflow without touching originals and requires per-item functional acceptance', async () => {
        const data = base();
        const input = file(work('US', 'story', { status: 'Finished', participants: 'João', tags: 'abc', responsible: 'ana' }));
        const initial = prepareImport(data, input);
        expect(initial.mappings.size).toBe(3);
        const choices = new Map([['member:joão', 'create'], ['tag:abc', 'create'], ['functional:Finished', 'done']]);
        const review = prepareImport(data, input, choices);
        expect(review.issues.filter(i => !i.warning)).toEqual([]);
        expect(review.acceptance).toHaveLength(1);
        expect(data.extensions.project?.members).toHaveLength(1);
        const { importExcel, current } = session(data);
        expect(await importExcel('p', review, { ...confirmation, warnings: true })).toBe('stale');
        expect(await importExcel('p', review, { ...confirmation, warnings: true, accepted: new Set([1]) })).toBe('saved');
        expect(current().board.tasks[0]).toMatchObject({ acceptance: { author: 'Ana' }, assignees: ['João', 'Ana'], tags: ['abc'] });
    });
    it('identifies all broken links and field errors without reserving IDs or publishing partial data', () => {
        const data = base();
        const review = prepareImport(data, file(work('A', 'task', { parent_ref: 'US', blocked: 'true', due_date: '2026-02-29', environment: 'bad' }),
            work('B', 'task', { parent_ref: 'US', pull_requests: 'javascript:1' }), work('B'), work('X', 'sprint'), work('C', 'epic', { story_points: '2' }),
            relation('A', 'A'), relation('A', 'B'), relation('B', 'A', 'blocked_by'), relation('B', 'C'), relation('C', 'A')));
        expect(review.issues.filter(i => i.field === 'parent_ref')).toHaveLength(2);
        expect(review.issues.filter(i => i.field === 'relation')).toHaveLength(3);
        expect(review.issues.map(i => i.field)).toEqual(expect.arrayContaining(['ref', 'type', 'blocker_reason', 'due_date', 'environment', 'pull_requests', 'story_points']));
        expect(data.extensions.taskIdentity).toBeUndefined();
    });
    it('calculates Phase ranges and blocks cycles and non-leaf allocations', () => {
        const phase = (ref: string, parent_ref = '') => row({ ref, title: ref, type: 'phase', parent_ref }, 'Roadmap');
        const leaf = phase('P2', 'P1');
        Object.assign(leaf.cells, { start_date: '2027-01-01', end_date: '2027-01-03' });
        const review = prepareImport(base(), file(leaf, phase('P1'), work('T', 'task', { phase_ref: 'P1' })));
        expect(review.data.extensions.roadmap?.phases[0].endDate).toBe('2027-01-03');
        expect(review.issues.map(i => i.field)).toEqual(['phase_ref']);
        expect(prepareImport(base(), file(leaf, phase('P1', 'P2'))).issues[0].field).toBe('parent_ref');
    });
    it('saves Roadmap alone and safely resolves an existing Phase in another batch', async () => {
        const data = base();
        const phase = row({ ref: 'P', type: 'phase', title: 'Release', start_date: '2027-01-01', end_date: '2027-01-29' }, 'Roadmap');
        const milestone = row({ ref: 'M', type: 'milestone', title: 'Demo', due_date: '2027-01-20' }, 'Roadmap');
        const { importExcel, current } = session(data);
        const plan = prepareImport(data, file(phase, milestone));
        expect(await importExcel('p', plan, confirmation)).toBe('saved');
        const input = await readWorkbook(await makeWorkbook(current()));
        input.rows.push(work('E', 'epic', { phase_ref: 'existing:phase:release', milestone_ref: 'existing:milestone:demo' }),
            work('S', 'story', { parent_ref: 'E', milestone_mode: 'none' }));
        const review = prepareImport(current(), input);
        expect(review.issues.filter(i => !i.warning)).toEqual([]);
        expect(review.issues.some(i => i.message.includes('Progress'))).toBe(true);
        expect(effectivePlanning(review.data, review.tasks.get(2)!, 'phaseId')).toBe('release');
        expect(effectivePlanning(review.data, review.tasks.get(2)!, 'milestoneId')).toBe('');
        expect(await importExcel('p', review, { ...confirmation, warnings: true })).toBe('saved');
        const next = await readWorkbook(await makeWorkbook(current()));
        next.rows.push(row({ ...phase.cells, title: 'Child', parent_ref: 'existing:phase:release' }, 'Roadmap'));
        const invalid = prepareImport(current(), next);
        expect(invalid.issues.some(i => !i.warning && i.field === 'parent_ref')).toBe(true);
    });
    it('detects cycles through existing edges and derived blocking on existing Workitems', async () => {
        const data = prepareImport(base(), file(work('A'), work('B'), relation('A', 'B'))).data;
        const input = await readWorkbook(await makeWorkbook(data));
        input.rows.push(work('C'), relation('C', 'TEST-TK-1'), relation('TEST-TK-2', 'C'));
        const review = prepareImport(data, input);
        expect(review.issues.some(i => i.field === 'relation' && !i.warning)).toBe(true);
        expect(review.issues.some(i => i.field === 'TEST-TK-1' && i.warning)).toBe(true);
        expect(data.extensions.taskRelations?.relations).toHaveLength(1);
    });
    it('does not silently assign a Task to a closed Sprint or accept a pending child of a completed parent', async () => {
        const data = prepareImport(base(), file(work('S', 'story', { status: 'done' }))).data;
        data.extensions.roadmap = createEmptyRoadmapExtension();
        data.extensions.roadmap.sprints.push({ id: 'closed', title: 'Old', status: 'done' });
        data.board.tasks[0].sprintId = 'closed';
        const input = await readWorkbook(await makeWorkbook(data));
        input.rows.push(work('T', 'task', { parent_ref: 'existing:TEST-US-1' }));
        const review = prepareImport(data, input);
        expect(review.tasks.get(2)?.sprintId).toBe('');
        expect(review.issues.some(i => i.field === 'parent_ref' && !i.warning)).toBe(true);
    });
    it('generates execution work, rejects unfinished children of completed Bugs and respects stale and read-only state', async () => {
        const data = base();
        const review = prepareImport(data, file(work('BG', 'bug', { status: 'done' })));
        expect(review.generated.size).toBe(1);
        expect(review.issues.some(i => !i.warning)).toBe(true);
        const valid = prepareImport(data, file(work('TK')));
        const { store, importExcel, enqueueSave } = session(data);
        store.setState({ projectIdentityByBoardId: { p: { kind: 'reader' } } });
        expect(await importExcel('p', valid, confirmation)).toBe('stale');
        expect(enqueueSave).not.toHaveBeenCalled();
        const failed = session(data, false);
        expect(await failed.importExcel('p', valid, confirmation)).toBe('pending');
        expect(await failed.importExcel('p', valid, confirmation)).toBe('stale');
        expect(failed.current().board.tasks).toHaveLength(1);
    });
});
