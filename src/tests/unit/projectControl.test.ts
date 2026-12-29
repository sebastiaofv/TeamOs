import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import { createEmptyProjectData, validateBoardData } from '../../src/domain/board';
import { createBoardStateSnapshot, serializeBoardDataFromObject } from '../../src/domain/serialize';
import { ASSESSMENTS, controlRecords, deleteControlRecord, newControlRecord, parseProjectControl, removeDeletedControlLinks, riskLevel, saveControlRecord, type ControlRecord } from '../../src/domain/projectControl';
import { planningCompletion } from '../../src/domain/planningProgress';
import { appendTimelineEvent, ensureBoardTimelineBaseline, reconstructBoardStateFromTimeline } from '../../src/domain/timeline';
import { applyProjectSettings } from '../../src/domain/projectData';
import { dashboardControl, dashboardOverviewPlanning } from '../../src/domain/dashboardReport';
import { fromProjectFile, toProjectFile } from '../../src/domain/projectFormat';
import { attachHistoryArchives, createProjectDirectory, openProjectDirectory, readDirectoryHistory } from '../../src/infrastructure/persistence/projectDirectory';
import { projectStorage as BoardRepository } from '../../src/infrastructure/persistence/projectStorage';
import { createPortfolioMutationActions } from '../../src/features/portfolio/commands/portfolioCommands';
import { createAppStore } from '../../src/features/portfolio/state/store';
import type { BoardData } from '../../src/domain/types';
import type { BoardFileHandle } from '../../src/infrastructure/browser/types';
import { MemoryDirectory } from '../support/projectDirectory';

const fixture = (): BoardData => JSON.parse(readFileSync('tests/fixtures/manual/us-20.board.json', 'utf8'));
describe('Project Control persistence and lifecycle', () => {
    it('migrates v1 workitem links to an archive, preserving IDs, comments and history through round trips', () => {
        const legacy = JSON.parse(readFileSync('tests/fixtures/project-control-v1.json', 'utf8'));
        const migrated = parseProjectControl(legacy)!;
        expect(migrated.version).toBe(3);
        expect(migrated.records.map((record) => record.id)).toEqual(legacy.records.map((record: ControlRecord) => record.id));
        for (const [index, record] of migrated.records.entries()) {
            expect(record.related).toEqual({ phaseIds: legacy.records[index].related.phaseIds, milestoneIds: legacy.records[index].related.milestoneIds });
            expect(record.legacyWorkitemIds || []).toEqual(legacy.records[index].related.workitemIds);
            expect(record.history).toEqual(legacy.records[index].history);
            expect(record.comments).toEqual(legacy.records[index].comments);
        }
        const data = fixture();
        data.extensions.projectControl = fromAny(legacy);
        const saved = serializeBoardDataFromObject(data);
        expect(saved.extensions.projectControl).toEqual(migrated);
        expect(serializeBoardDataFromObject(saved).extensions.projectControl).toEqual(migrated);
        const existing = migrated.records[0];
        expect(saveControlRecord(saved, { ...existing, title: 'Updated legacy risk' }, 'Ana').id).toBe(existing.id);
        expect(controlRecords(saved).find((record) => record.id === existing.id)!.legacyWorkitemIds).toEqual(existing.legacyWorkitemIds);
        expect(saveControlRecord(saved, { ...newControlRecord('risks'), title: 'New risk' }, 'Ana').id).toBe('ATL-RK-9');
        expect(saved.board.tasks).toEqual(serializeBoardDataFromObject(data).board.tasks);
    });
    it('migrates v2 participants and tags without losing legacy owners or changing stored history', () => {
        const legacy = JSON.parse(readFileSync('tests/fixtures/project-control-v2.json', 'utf8'));
        legacy.records[0].owner = ' Legacy external owner ';
        legacy.records[1].owner = '   ';
        const migrated = parseProjectControl(legacy)!;
        expect(migrated.version).toBe(3);
        migrated.records.forEach((record, index) => {
            expect(record).toEqual({ ...legacy.records[index], assignees: legacy.records[index].owner.trim() ? [legacy.records[index].owner] : [], tags: [], attachments: [] });
        });
        expect(legacy.version).toBe(2);
        expect(legacy.records[0].assignees).toBeUndefined();
        const data = fixture(); data.extensions.projectControl = fromAny(legacy);
        const saved = serializeBoardDataFromObject(data);
        expect(saved.extensions.projectControl).toEqual(migrated);
        expect(serializeBoardDataFromObject(saved).extensions.projectControl).toEqual(migrated);
    });
    it('saves curated participants and tags with history and round trips, rejecting unknown additions', () => {
        const data = fixture(); const original = controlRecords(data)[0];
        ensureBoardTimelineBaseline(data);
        const saved = saveControlRecord(data, { ...original, assignees: [...original.assignees, 'Rui Costa'], tags: ['documentation'] }, 'Ana');
        expect(saved.history.at(-1)!.changes.assignees).toEqual({ before: original.assignees, after: ['Ana Silva', 'Rui Costa'] });
        expect(saved.history.at(-1)!.changes.tags).toEqual({ before: ['feature'], after: ['documentation'] });
        expect(controlRecords(serializeBoardDataFromObject(data)).find((record) => record.id === saved.id)).toEqual(saved);
        appendTimelineEvent(data, { kind: 'board.control.updated', entityType: 'board', entityId: saved.id, summary: 'People and tags', snapshot: createBoardStateSnapshot(data) });
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 0))[0].assignees).toEqual(['Ana Silva']);
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 1)).find((record) => record.id === saved.id)!.tags).toEqual(['documentation']);
        expect(() => saveControlRecord(data, { ...saved, assignees: ['Unknown member'] }, 'Ana')).toThrow(/unknownMember/);
        expect(() => saveControlRecord(data, { ...saved, tags: ['unknown'] }, 'Ana')).toThrow(/unknownTag/);
    });
    it('keeps control assignments coherent when project members are renamed and prevents removing used catalog entries', () => {
        const data = fixture(); const project = structuredClone(data.extensions.project!);
        project.members = project.members.map((member) => member.id === 'ana' ? { ...member, name: 'Ana Renamed' } : member);
        applyProjectSettings(data, { name: 'Atlas', project });
        expect(controlRecords(data)[0].owner).toBe('Ana Renamed');
        expect(controlRecords(data)[0].assignees).toEqual(['Ana Renamed']);
        const withoutMember = { ...project, members: project.members.filter((member) => member.id !== 'ana') };
        // These records alone still reserve their curated assignments.
        data.board.tasks = [];
        expect(() => applyProjectSettings(data, { name: 'Atlas', project: withoutMember })).toThrow(/memberInUse/);
        expect(() => applyProjectSettings(data, { name: 'Atlas', project: { ...project, tags: [] } })).toThrow(/tagInUse/);
    });
    it('rejects missing, malformed, duplicate participants/tags and responsibility outside participation in v3', () => {
        const extension = fixture().extensions.projectControl!;
        for (const patch of [
            { assignees: undefined }, { tags: undefined }, { assignees: 'Ana Silva' }, { tags: [42] },
            { assignees: ['Ana Silva', 'ana silva'] }, { assignees: [' Ana Silva '] }, { assignees: [] },
            { tags: ['feature', 'FEATURE'] }, { tags: [''] }, { tags: ['x'.repeat(31)] }
        ]) expect(() => parseProjectControl({ ...extension, records: [{ ...extension.records[0], ...patch }] })).toThrow();
    });
    it('assigns project and type IDs once, keeps numbering across types and rejects active workitem links', () => {
        const data = createEmptyProjectData('Atlas', 'ATL');
        const risk = saveControlRecord(data, { ...newControlRecord('risks'), title: 'Risk' }, 'Ana');
        expect(risk.id).toBe('ATL-RK-1');
        expect(saveControlRecord(data, { ...newControlRecord('decisions'), title: 'Decision' }, 'Ana').id).toBe('ATL-DC-2');
        expect(saveControlRecord(data, { ...newControlRecord('deliverables'), title: 'Deliverable' }, 'Ana').id).toBe('ATL-DL-3');
        data.extensions.project!.acronym = 'NEW';
        expect(saveControlRecord(data, { ...risk, title: 'Renamed' }, 'Ana').id).toBe('ATL-RK-1');
        expect(saveControlRecord(data, { ...newControlRecord('risks'), title: 'Next' }, 'Ana').id).toBe('NEW-RK-4');
        const invalid = structuredClone(data.extensions.projectControl!);
        Object.assign(invalid.records[0].related, { workitemIds: [1] });
        expect(() => parseProjectControl(invalid)).toThrow();
        expect(() => parseProjectControl({ ...invalid, records: [{ ...risk, id: 'ATL-DC-1' }] })).toThrow();
        delete data.extensions.project!.acronym;
        expect(() => saveControlRecord(data, { ...newControlRecord('risks'), title: 'Missing acronym' }, 'Ana')).toThrow(/acronym/);
    });
    it('validates the manual board and round-trips identities, history, completed and superseded records', () => {
        const data = fixture(); validateBoardData(data);
        const saved = serializeBoardDataFromObject(data); validateBoardData(saved);
        expect(saved.extensions.projectControl).toEqual({
            ...data.extensions.projectControl,
            records: data.extensions.projectControl!.records.map((record) => ({ ...record, attachments: [] }))
        });
        expect(serializeBoardDataFromObject(saved).extensions.projectControl).toEqual(saved.extensions.projectControl);
        expect(saved.board.tasks.map((task) => task.id)).toEqual(data.board.tasks.map((task) => task.id));
    });
    it.each([1, 2, 3, 4, 5])('opens legacy board schema %i without inventing control records or modifying IDs', (version) => {
        const data = fixture(); delete data.extensions.projectControl; data.meta.schemaVersion = version;
        data.extensions.roadmap!.version = Math.min(version, 4);
        data.extensions.roadmap!.phases.forEach((item) => { delete item.objective; delete item.color; });
        data.extensions.roadmap!.milestones.forEach((item) => { delete item.objective; delete item.color; });
        validateBoardData(data);
        const saved = serializeBoardDataFromObject(data); validateBoardData(saved);
        expect(saved.extensions.projectControl).toBeUndefined();
        expect(saved.board.tasks.map((task) => [task.id, task.title])).toEqual(data.board.tasks.map((task) => [task.id, task.title]));
    });
    it('uses monotonic IDs, records author and deltas, and preserves materialization without making workitems', () => {
        const data = fixture(); const tasks = structuredClone(data.board.tasks);
        const draft = { ...newControlRecord('risks'), title: 'New risk' };
        const risk = saveControlRecord(data, draft, 'Ana'); expect(risk.id).toBe('ATL-RK-9');
        saveControlRecord(data, { ...risk, status: 'materialized', materializedDate: '2026-10-31', actualImpact: 'Two days' }, 'Rui');
        const updated = controlRecords(data).find((record) => record.id === risk.id)!;
        expect(updated.history).toHaveLength(2); expect(updated.history[1].author).toBe('Rui');
        expect(updated.history[1].changes.status).toEqual({ before: 'open', after: 'materialized' });
        expect(data.board.tasks).toEqual(tasks);
        expect(() => saveControlRecord(data, { ...updated, id: 'PC-999' }, 'Ana')).toThrow(/no longer exists/);
        expect(() => saveControlRecord(data, { ...updated, title: '' }, 'Ana')).toThrow();
    });
    it('calculates all nine risk levels consistently', () => {
        const grid = ASSESSMENTS.flatMap((probability) => ASSESSMENTS.map((impact) => riskLevel({ probability, impact })));
        expect(grid).toEqual(['low', 'low', 'medium', 'low', 'medium', 'high', 'medium', 'high', 'high']);
    });
    it('rejects unsupported versions, duplicate IDs, malformed dates, ratings, history and comments instead of dropping them', () => {
        const extension = fixture().extensions.projectControl!;
        for (const malformed of [
            { ...extension, version: 4 }, { ...extension, lastNumber: 0 }, { ...extension, records: [...extension.records, extension.records[0]] },
            { ...extension, records: [{ ...extension.records[0], dueDate: '2026-02-30' }] },
            { ...extension, records: [{ ...extension.records[0], probability: 'critical' }] },
            { ...extension, records: [{ ...extension.records[0], history: [{ id: 'bad' }] }] },
            { ...extension, records: [{ ...extension.records[0], comments: [{ id: 'bad' }] }] }
        ]) expect(() => parseProjectControl(malformed)).toThrow();
        expect(() => serializeBoardDataFromObject({ ...fixture(), extensions: { projectControl: fromAny({ version: 4 }) } })).toThrow();
    });
    it('keeps associations shared and direct, records unlinking, and never cascades a phase association to its workitems', () => {
        const data = fixture(); const record = controlRecords(data)[0];
        saveControlRecord(data, { ...record, related: { ...record.related, phaseIds: ['launch'] } }, 'Ana');
        expect(controlRecords(data)).toHaveLength(8);
        const updated = controlRecords(data).find((item) => item.id === record.id)!;
        expect(updated.related).toEqual({ phaseIds: ['launch'], milestoneIds: record.related.milestoneIds });
        expect(updated.history.at(-1)!.changes.related).toBeDefined();
        const previous = structuredClone(data); data.extensions.roadmap!.phases = data.extensions.roadmap!.phases.filter((phase) => phase.id !== 'launch');
        expect(removeDeletedControlLinks(data, previous, 'Ana')).toBe(true);
        expect(controlRecords(data).find((item) => item.id === record.id)!.related.phaseIds).toEqual([]);
        expect(controlRecords(data)).toHaveLength(8);
        expect(() => saveControlRecord(data, { ...updated, related: { phaseIds: ['missing'], milestoneIds: [] } }, 'Ana')).toThrow(/no longer exists/);
    });
    it('caps only completion and restores it after explicit acceptance; cancelled deliverables also require acceptance or unlinking', () => {
        const data = fixture();
        const percent = (kind: 'phases' | 'milestones', id: string, tasks = data.board.tasks) =>
            planningCompletion(data).group(kind, id, tasks).progress.percent;
        expect(percent('phases', 'build')).toBe(99);
        expect(percent('milestones', 'release')).toBe(99);
        expect(percent('phases', 'build', [data.board.tasks[0], { ...data.board.tasks[1], status: 'doing' }])).toBe(50);
        expect(percent('phases', 'build', [])).toBeNull();
        expect(percent('milestones', 'independent')).toBe(100);
        const deliverable = controlRecords(data).find((item) => item.id === 'ATL-DL-6')!;
        expect(() => saveControlRecord(data, { ...deliverable, status: 'accepted' }, 'Ana')).toThrow(/dates/);
        saveControlRecord(data, { ...deliverable, status: 'accepted', acceptedDate: '2026-10-31' }, 'Ana');
        expect(percent('phases', 'build')).toBe(100);
        saveControlRecord(data, { ...controlRecords(data).find((item) => item.id === 'ATL-DL-6')!, status: 'cancelled' }, 'Ana');
        expect(percent('phases', 'build')).toBe(99);
    });
    it('does not reuse IDs after a timeline restore to before record creation', () => {
        const data = createEmptyProjectData('Restore'); ensureBoardTimelineBaseline(data);
        const first = saveControlRecord(data, { ...newControlRecord('risks'), title: 'First' }, 'Ana');
        appendTimelineEvent(data, { kind: 'board.control.updated', entityType: 'board', entityId: first.id, summary: 'Created', snapshot: createBoardStateSnapshot(data) });
        delete data.extensions.projectControl;
        const next = saveControlRecord(data, { ...newControlRecord('risks'), title: 'After restore' }, 'Ana');
        expect(next.id).toBe('REST-RK-2');
    });
    it('replays records and comments at their actual timeline cutoff', () => {
        const data = createEmptyProjectData('Timeline'); ensureBoardTimelineBaseline(data);
        const record = saveControlRecord(data, { ...newControlRecord('decisions'), title: 'Decision' }, 'Ana');
        appendTimelineEvent(data, { kind: 'board.control.updated', entityType: 'board', entityId: record.id, summary: 'Decision created', snapshot: createBoardStateSnapshot(data) });
        const extension = data.extensions.projectControl!;
        extension.records[0].comments.push({ id: 'comment-1', at: new Date().toISOString(), author: { name: 'Rui', kind: 'local' }, text: 'Approved evidence', images: [] });
        appendTimelineEvent(data, { kind: 'board.control.comment', entityType: 'board', entityId: record.id, summary: 'Comment published', snapshot: createBoardStateSnapshot(data) });
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 0))).toHaveLength(0);
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 1))[0].comments).toHaveLength(0);
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 2))[0].comments[0].text).toBe('Approved evidence');
    });

    it('deletes risks, decisions and deliverables without reusing sequence numbers and removes pending deliverable completion gates', () => {
        const data = fixture();
        const beforeCount = controlRecords(data).length;
        const lastBefore = data.extensions.projectControl!.lastNumber;
        expect(planningCompletion(data).group('phases', 'build', data.board.tasks).progress.percent).toBe(99);
        expect(planningCompletion(data).group('milestones', 'release', data.board.tasks).progress.percent).toBe(99);

        const removedRisk = deleteControlRecord(data, 'ATL-RK-1');
        const removedDecision = deleteControlRecord(data, 'ATL-DC-4');
        const removedDeliverable = deleteControlRecord(data, 'ATL-DL-6');
        expect(removedRisk.id).toBe('ATL-RK-1');
        expect(removedDecision.id).toBe('ATL-DC-4');
        expect(removedDeliverable.id).toBe('ATL-DL-6');
        expect(controlRecords(data)).toHaveLength(beforeCount - 3);
        expect(data.extensions.projectControl!.lastNumber).toBe(lastBefore);

        // Deleting the pending deliverable immediately removes the 99% completion gate on phases and milestones.
        expect(planningCompletion(data).group('phases', 'build', data.board.tasks).progress.percent).toBe(100);
        expect(planningCompletion(data).group('milestones', 'release', data.board.tasks).progress.percent).toBe(100);
        const overview = dashboardOverviewPlanning(data, '', '2026-10-31');
        expect(overview.phases.find((phase) => phase.item.id === 'launch')?.progress.percent).toBe(100);
        expect(overview.milestones.find((milestone) => milestone.item.id === 'release')?.progress.percent).toBe(100);
        const controls = dashboardControl(data, '', '2026-10-01', '2026-10-31');
        expect(controls.risks.some((record) => record.id === 'ATL-RK-1')).toBe(false);
        expect(controls.decisions.some((record) => record.id === 'ATL-DC-4')).toBe(false);
        expect(controls.deliverables.some((record) => record.id === 'ATL-DL-6')).toBe(false);

        // Sequence remains monotonic even after deleting records, including when the last record is deleted.
        const created = saveControlRecord(data, { ...newControlRecord('deliverables'), title: 'New deliverable' }, 'Ana');
        expect(created.id).toBe(`ATL-DL-${lastBefore + 1}`);
        deleteControlRecord(data, created.id);
        expect(data.extensions.projectControl!.lastNumber).toBe(lastBefore + 1);
        const next = saveControlRecord(data, { ...newControlRecord('risks'), title: 'After deletion' }, 'Ana');
        expect(next.id).toBe(`ATL-RK-${lastBefore + 2}`);

        // Deleting a non-existent record fails with stale.
        expect(() => deleteControlRecord(data, 'ATL-RK-999')).toThrow(/no longer exists/);
    });

    it('preserves canonical comments (subject.current: false), recordHistory.control, sequence and historical replay/restore across folder persistence', async () => {
        const parent = new MemoryDirectory('projects');
        const initial = createEmptyProjectData('Control Delete', 'CDL');
        ensureBoardTimelineBaseline(initial);
        const handle = await createProjectDirectory(parent, 'control-delete', initial);
        const boardRecord = await BoardRepository.createRecordFromHandle(handle);

        const created = saveControlRecord(boardRecord.data, { ...newControlRecord('decisions'), title: 'Keep logs' }, 'Ana');
        created.comments.push({ id: 'c1', at: '2026-10-31T10:00:00.000Z', author: { name: 'Ana', kind: 'local' }, text: 'Recorded rationale', images: [] });
        appendTimelineEvent(boardRecord.data, {
            id: 'evt-create', at: '2026-10-31T10:00:00.000Z', kind: 'board.control.updated', entityType: 'board', entityId: created.id,
            summary: `Project Control: ${created.id} · ${created.title}`, snapshot: createBoardStateSnapshot(boardRecord.data)
        });
        await BoardRepository.writeHandle(handle, boardRecord.data);

        // Delete the record and persist the deletion event to the folder.
        const removed = deleteControlRecord(boardRecord.data, created.id);
        appendTimelineEvent(boardRecord.data, {
            id: 'evt-delete', at: '2026-10-31T11:00:00.000Z', kind: 'board.control.deleted', entityType: 'board', entityId: removed.id,
            summary: `Project Control deleted: ${removed.id} · ${removed.title}`, snapshot: createBoardStateSnapshot(boardRecord.data)
        });
        await BoardRepository.writeHandle(handle, boardRecord.data);

        // Verify project.json on disk: record removed, sequence preserved, comment marked current: false.
        const directory = await parent.getDirectoryHandle('control-delete');
        const projectJson = JSON.parse((await directory.getFileHandle('project.json')).text());
        expect(projectJson.projectControl.records).toEqual([]);
        expect(projectJson.system.sequences.controlRecords.lastNumber).toBe(1);
        expect(projectJson.comments).toHaveLength(1);
        expect(projectJson.comments[0].id).toBe('c1');
        expect(projectJson.comments[0].subject).toEqual({ kind: 'control', recordId: created.id, current: false });

        // Verify history.json on disk: control.deleted event and recordHistory.control retained.
        const historyJson = JSON.parse((await directory.getFileHandle('history.json')).text());
        const stagedEvents = historyJson.transactions.flatMap((entry: { kind: string; events?: { kind: string }[] }) => entry.kind === 'stage' ? entry.events || [] : []);
        expect(stagedEvents.some((event: { kind: string }) => event.kind === 'control.deleted')).toBe(true);
        const archivedHistory = historyJson.transactions.flatMap((entry: { kind: string; recordHistory?: { control?: Record<string, unknown[]> } }) => entry.kind === 'stage' ? entry.recordHistory?.control?.[created.id] || [] : []);
        expect(archivedHistory).toHaveLength(1);

        // Reopen from disk and load full history (matching projectStorage.ensureHistoryLoaded): verify round-trip, historical replay, and restore.
        const reopened = await BoardRepository.createRecordFromHandle(await openProjectDirectory(directory));
        const persistedHistory = (await readDirectoryHistory(reopened.handle!))!;
        reopened.data.extensions.timeline = persistedHistory.timeline;
        attachHistoryArchives(reopened.data, persistedHistory.archives);
        expect(controlRecords(reopened.data)).toHaveLength(0);
        expect(reopened.data.extensions.projectControl!.lastNumber).toBe(1);

        // Replay before deletion restores record with its comments and history; replay after deletion omits it.
        const beforeDelete = reconstructBoardStateFromTimeline(reopened.data, 1);
        expect(controlRecords(beforeDelete)).toHaveLength(1);
        expect(controlRecords(beforeDelete)[0].id).toBe(created.id);
        expect(controlRecords(beforeDelete)[0].comments.map((comment) => comment.id)).toEqual(['c1']);
        expect(controlRecords(beforeDelete)[0].history).toHaveLength(1);
        expect(controlRecords(reconstructBoardStateFromTimeline(reopened.data, 2))).toHaveLength(0);

        // Next created record still advances monotonically without reusing 1.
        const nextRecord = saveControlRecord(reopened.data, { ...newControlRecord('decisions'), title: 'Second decision' }, 'Ana');
        expect(nextRecord.id).toBe('CDL-DC-2');

        // Round-trip via pure projectFormat keeps non-current comment marker and empty active records.
        const file = toProjectFile(boardRecord.data);
        expect(file.comments[0].subject).toEqual({ kind: 'control', recordId: created.id, current: false });
        expect(fromProjectFile(file).extensions.controlComments).toHaveLength(1);
    });

    it('deleteProjectControl command confirms with impact, enforces read-only and historical preview guards, and closes dialog', async () => {
        const data = fixture();
        const store = createAppStore();
        const handle = fromPartial<BoardFileHandle>({});
        const board = { id: 'control', title: 'Atlas control', fileName: 'atlas.board.json', colorSeed: 0, data, handle };
        store.setState({ portfolioBoards: [board], selectedPortfolioBoardId: 'control' });

        const confirm = vi.fn<(text: string) => Promise<boolean>>(async () => false);
        const alert = vi.fn(async () => {});
        const closeDialogFn = vi.fn();
        const enqueueSave = vi.fn(async () => true);
        const actions = createPortfolioMutationActions({ store, confirm, alert, closeDialogFn, enqueueSave, markDirty: vi.fn(), openDialogFn: vi.fn() });

        // Cancelled confirmation leaves state unchanged.
        expect(await actions.deleteProjectControl('control', 'ATL-DL-6')).toBe(false);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm.mock.calls[0][0]).toContain('ATL-DL-6');
        expect(confirm.mock.calls[0][0]).toContain('99%');
        expect(controlRecords(store.getState().portfolioBoards[0].data).some((item) => item.id === 'ATL-DL-6')).toBe(true);
        expect(enqueueSave).not.toHaveBeenCalled();

        // Confirmed deletion removes the record, records timeline event, closes matching dialog, and saves.
        confirm.mockResolvedValueOnce(true);
        store.setState({ activeDialog: 'projectControl', dialogProps: { boardId: 'control', recordId: 'ATL-DL-6', kind: 'deliverables' } });
        const onApplied = vi.fn();
        expect(await actions.deleteProjectControl('control', 'ATL-DL-6', { onApplied })).toBe(true);
        const afterData = store.getState().portfolioBoards[0].data;
        expect(controlRecords(afterData).some((item) => item.id === 'ATL-DL-6')).toBe(false);
        expect(afterData.extensions.projectControl!.lastNumber).toBe(8);
        expect(afterData.extensions.timeline!.events.at(-1)!.kind).toBe('board.control.deleted');
        expect(closeDialogFn).toHaveBeenCalledWith('projectControl');
        expect(onApplied).toHaveBeenCalledTimes(1);
        expect(enqueueSave).toHaveBeenCalledTimes(1);

        // Historical preview blocks deletion without prompting.
        store.setState({ portfolioTimelineSelection: { boardId: 'control', eventIndex: 0 } });
        confirm.mockClear();
        alert.mockClear();
        expect(await actions.deleteProjectControl('control', 'ATL-RK-1')).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledTimes(1);

        // Read-only project (no file handle) blocks deletion without prompting.
        store.setState({
            portfolioTimelineSelection: { boardId: '', eventIndex: null },
            portfolioBoards: [{ ...store.getState().portfolioBoards[0], handle: null }]
        });
        alert.mockClear();
        expect(await actions.deleteProjectControl('control', 'ATL-RK-1')).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledTimes(1);
    });

    it('persists attachments on risks, decisions and deliverables, records metadata-only history, validates limits and supports backward compatibility', () => {
        const data = createEmptyProjectData('Control Attachments', 'CAT');
        ensureBoardTimelineBaseline(data);
        const att1 = {
            id: 'att_ctrl_1', name: 'plan.txt', mime: 'text/plain', sizeBytes: 11,
            kind: 'file' as const, dataUrl: 'data:text/plain;base64,aGVsbG8gd29ybGQ=',
            createdAt: '2026-10-31T12:00:00.000Z', uploadedBy: 'Ana Silva'
        };
        const att2 = {
            id: 'att_ctrl_2', name: 'diagram.png', mime: 'image/png', sizeBytes: 68,
            kind: 'image' as const, dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
            createdAt: '2026-10-31T12:05:00.000Z', uploadedBy: 'Rui Costa'
        };
        const risk = saveControlRecord(data, { ...newControlRecord('risks'), title: 'Vendor risk', attachments: [att1] }, 'Ana Silva');
        appendTimelineEvent(data, { kind: 'board.control.updated', entityType: 'board', entityId: risk.id, summary: 'Risk created', snapshot: createBoardStateSnapshot(data) });
        const decision = saveControlRecord(data, { ...newControlRecord('decisions'), title: 'Architecture choice', attachments: [att1] }, 'Ana Silva');
        const deliverable = saveControlRecord(data, { ...newControlRecord('deliverables'), title: 'Sign-off pack', attachments: [att2] }, 'Rui Costa');
        expect(risk.attachments).toEqual([att1]);
        expect(decision.attachments).toEqual([att1]);
        expect(deliverable.attachments).toEqual([att2]);

        // History records attachment metadata without raw binary dataUrl.
        const updatedRisk = saveControlRecord(data, { ...risk, attachments: [att1, att2] }, 'Rui Costa');
        appendTimelineEvent(data, { kind: 'board.control.updated', entityType: 'board', entityId: risk.id, summary: 'Attachment added', snapshot: createBoardStateSnapshot(data) });
        const attChange = updatedRisk.history.at(-1)!.changes.attachments;
        expect(attChange).toEqual({
            before: [{ id: 'att_ctrl_1', name: 'plan.txt', mime: 'text/plain', sizeBytes: 11, kind: 'file' }],
            after: [
                { id: 'att_ctrl_1', name: 'plan.txt', mime: 'text/plain', sizeBytes: 11, kind: 'file' },
                { id: 'att_ctrl_2', name: 'diagram.png', mime: 'image/png', sizeBytes: 68, kind: 'image' }
            ]
        });
        expect(JSON.stringify(attChange)).not.toContain('dataUrl');

        // Timeline replay restores attachments as of each point.
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 1)).find((r) => r.id === risk.id)!.attachments).toEqual([att1]);
        expect(controlRecords(reconstructBoardStateFromTimeline(data, 2)).find((r) => r.id === risk.id)!.attachments).toEqual([att1, att2]);

        // Round-trip via serializer preserves attachments.
        const saved = serializeBoardDataFromObject(data);
        expect(controlRecords(saved).find((r) => r.id === risk.id)!.attachments).toEqual([att1, att2]);

        // Validation rejects malformed attachments, duplicate IDs, exceeding max count or hard byte limit.
        expect(() => parseProjectControl({ ...data.extensions.projectControl!, records: [{ ...risk, attachments: 'invalid' }] })).toThrow();
        expect(() => parseProjectControl({ ...data.extensions.projectControl!, records: [{ ...risk, attachments: [att1, att1] }] })).toThrow();
        expect(() => parseProjectControl({ ...data.extensions.projectControl!, records: [{ ...risk, attachments: [{ ...att1, dataUrl: 'http://example.com/a' }] }] })).toThrow();
        const eleven = Array.from({ length: 11 }, (_, i) => ({ ...att1, id: `att_${i}`, name: `f${i}.txt` }));
        expect(() => saveControlRecord(data, { ...updatedRisk, attachments: eleven }, 'Ana Silva')).toThrow();
        expect(() => saveControlRecord(data, { ...updatedRisk, attachments: [{ ...att1, sizeBytes: 11 * 1024 * 1024 }] }, 'Ana Silva')).toThrow();
    });
});
