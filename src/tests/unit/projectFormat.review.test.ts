import { readFileSync } from 'node:fs';
import { expandLargeLegacyHistory } from '../support/largeLegacyHistory';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import type { BoardData } from '../../src/domain/types';
import { createEmptyProjectData } from '../../src/domain/board';
import { createBoardStateSnapshot } from '../../src/domain/serialize';
import { appendTimelineEvent, ensureBoardTimelineBaseline, reconstructBoardStateFromTimeline } from '../../src/domain/timeline';
import { fromProjectFile, toProjectCheckpoint, toProjectFile } from '../../src/domain/projectFormat';
import { applyProjectPatch, diffProjectState } from '../../src/domain/projectPatch';
import { newControlRecord, saveControlRecord } from '../../src/domain/projectControl';
import { closeSprint } from '../../src/domain/sprintResults';
import { createProjectDirectory, getDirectoryProject, loadDirectoryHistory, openProjectDirectory } from '../../src/infrastructure/persistence/projectDirectory';
import { projectStorage as BoardRepository } from '../../src/infrastructure/persistence/projectStorage';
const { writeHandle: writeJsonToFileHandle, getFileState: getProjectFileState, refreshBaseline: refreshProjectFileBaseline, restoreRecovery: restoreProjectRecovery, syncSaveStates: syncProjectSaveStates } = BoardRepository;
import type { ProjectRecovery } from '../../src/infrastructure/persistence/projectRecovery';
import { useAppStore } from '../../src/features/portfolio/state/store';
import { MemoryDirectory, MemoryFile } from '../support/projectDirectory';

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('project folder conversion safeguards', () => {
    const legacyFolder = (path = 'tests/fixtures/legacy/folder-v6/alpha') => {
        const directory = new MemoryDirectory('alpha');
        directory.children.set('project.json', new MemoryFile('project.json', readFileSync(join(path, 'project.json'), 'utf8')));
        directory.children.set('history.json', new MemoryFile('history.json', readFileSync(join(path, 'history.json'), 'utf8')));
        directory.children.set('attachments', new MemoryDirectory('attachments'));
        return directory;
    };
    const text = (directory: MemoryDirectory, name: string) => (directory.children.get(name) as MemoryFile).text();
    const seedFolder = async (title = 'Seed', acronym = 'SED') => {
        const parent = new MemoryDirectory('projects');
        const data = createEmptyProjectData(title, acronym);
        ensureBoardTimelineBaseline(data);
        const handle = await createProjectDirectory(parent, 'seed', data);
        return { parent, handle, directory: await parent.getDirectoryHandle('seed'), record: await BoardRepository.createRecordFromHandle(handle) };
    };

    it('keeps a project readable when the commit marker fails after the project write', async () => {
        const { directory, handle, record } = await seedFolder();
        const history = directory.children.get('history.json') as MemoryFile;
        const edit = (title: string) => { const saved = saveControlRecord(record.data, { ...newControlRecord('risks'), title }, 'Ana'); appendTimelineEvent(record.data, { kind: 'board.control.updated', entityType: 'board', entityId: saved.id, summary: title, snapshot: createBoardStateSnapshot(record.data) }); };
        edit('First');
        history.attempts = 0; history.failOnAttempt = 2;
        await expect(writeJsonToFileHandle(handle, record.data)).rejects.toThrow('write denied');
        history.failOnAttempt = 0;
        edit('Second');
        await writeJsonToFileHandle(handle, record.data);
        const reopened = await openProjectDirectory(directory);
        await BoardRepository.createRecordFromHandle(reopened);
        expect((await loadDirectoryHistory(reopened))!.events.filter((event) => event.kind === 'board.control.updated')).toHaveLength(2);
    });

    it('rejects legacy schema-6 project folders without modifying files or creating backups', async () => {
        const directory = legacyFolder();
        const projectBefore = text(directory, 'project.json');
        const historyBefore = text(directory, 'history.json');
        await expect(openProjectDirectory(directory)).rejects.toThrow('Unsupported project.json format');
        expect(directory.children.has('backup')).toBe(false);
        expect(text(directory, 'project.json')).toBe(projectBefore);
        expect(text(directory, 'history.json')).toBe(historyBefore);
    });

    it('rejects invalid v1 storage metadata', async () => {
        const { directory } = await seedFolder();
        const file = directory.children.get('project.json') as MemoryFile;
        const value = JSON.parse(file.text()); value.system.storage.historyTransactionId = '';
        file.setText(JSON.stringify(value));
        await expect(openProjectDirectory(directory)).rejects.toThrow('projectStorage');
    });

    it('restores a v1 recovery draft when baseHash matches', async () => {
        const { handle, record } = await seedFolder();
        useAppStore.setState({ portfolioBoards: [record] }); syncProjectSaveStates();
        await refreshProjectFileBaseline(record);
        const projectId = record.data.extensions.project!.id;
        const baseHash = getDirectoryProject(handle)!.projectHash!;
        expect(restoreProjectRecovery(record.id, { id: 'draft', projectId, fileName: 'project.json', at: record.data.meta.updatedAt, base: record.data, baseHash, local: record.data } as ProjectRecovery)).toBe(true);
        expect(getProjectFileState(record.id)!.lastTextHash).toBe(baseHash);
    });
});

describe('format rules', () => {
    const task = (patch: Partial<BoardData['board']['tasks'][number]>) => fromPartial<BoardData['board']['tasks'][number]>({ id: 1, type: 'task', title: 'T', description: '', status: 'backlog', assignees: [], responsible: '', tags: [], blocked: false, blockerReason: '', checklist: [], attachments: [], archived: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', dueDate: '', priority: null, effort: null, phaseId: '', milestoneId: '', sprintId: '', phaseMode: 'none', milestoneMode: 'none', permanentId: 'p1', parentId: null, ...patch });
    const withTasks = (...tasks: BoardData['board']['tasks']) => { const data = createEmptyProjectData('Rules', 'RUL'); data.board.tasks.push(...tasks); return data; };

    it('keeps statusChangedAt', () => {
        const statusChangedAt = '2026-02-02T00:00:00.000Z';
        expect(fromProjectFile(roundTrip(toProjectFile(withTasks(task({ statusChangedAt }))))).board.tasks[0].statusChangedAt).toBe(statusChangedAt);
    });

    it('writes only the planning fields of each type and rejects the others', () => {
        const acceptance = { author: 'Ana', at: '2026-01-01T00:00:00.000Z', local: true as const };
        const file = roundTrip(toProjectFile(withTasks(
            task({ id: 1, permanentId: 'a', type: 'epic', storyPoints: 3, severity: 'high', acceptance, sprintHistory: [{ sprintId: 's', status: 'x', at: acceptance.at }] }),
            task({ id: 2, permanentId: 'b', type: 'story', storyPoints: 5, severity: 'high', parentId: 1, acceptance }),
            task({ id: 3, permanentId: 'c', type: 'task', storyPoints: 2, parentId: 2, acceptance }),
            task({ id: 4, permanentId: 'd', type: 'task', storyPoints: 2, parentId: 1 }),
            task({ id: 5, permanentId: 'e', type: 'bug', severity: 'high', acceptance })
        )));
        const [epic, story, child, independent, bug] = file.workitems;
        for (const field of ['storyPoints', 'severity', 'acceptance', 'sprintHistory']) expect(epic).not.toHaveProperty(field);
        expect(story).toMatchObject({ storyPoints: 5, acceptance }); expect(story).not.toHaveProperty('severity');
        expect(child).not.toHaveProperty('storyPoints'); expect(child).not.toHaveProperty('acceptance');
        expect(independent.storyPoints).toBe(2); expect(bug).toMatchObject({ severity: 'high', acceptance });
        const reject = (index: number, field: string, value: unknown) => { const bad = roundTrip(file); (bad.workitems[index] as Record<string, unknown>)[field] = value; expect(() => fromProjectFile(bad)).toThrow(field); };
        reject(0, 'storyPoints', 1); reject(0, 'sprintHistory', []); reject(1, 'severity', 'high'); reject(2, 'acceptance', acceptance); reject(2, 'storyPoints', 1); reject(3, 'severity', 'high');
    });

    it('persists an explicit mode without a value as unplanned, so the file stays readable', () => {
        const file = roundTrip(toProjectFile(withTasks(task({ phaseMode: 'explicit', milestoneMode: 'explicit' }))));
        expect(file.workitems[0]).toMatchObject({ phaseMode: 'none', milestoneMode: 'none' });
        expect(file.workitems[0]).not.toHaveProperty('phaseId');
        expect(() => fromProjectFile(file)).not.toThrow();
    });

    it('stores closures in the v1 workitem shape with the names of that moment, and replays them', () => {
        const data = createEmptyProjectData('Closed', 'CLS');
        data.extensions.project!.members.push({ id: 'ana', name: 'Ana' });
        data.extensions.roadmap = { version: 5, milestones: [], phases: [], sprints: [{ id: 'sprint-1', title: 'S1', startDate: '2026-01-01', endDate: '2026-01-14' }] };
        data.board.tasks.push(task({ sprintId: 'sprint-1', assignees: ['Ana'], assigneeIds: ['ana'], responsible: 'Ana', responsibleId: 'ana' }));
        const before = toProjectCheckpoint(createBoardStateSnapshot(data));
        closeSprint(data, 'sprint-1');
        const file = roundTrip(toProjectFile(data));
        const stored = (file.roadmap.sprintResults as { closures: Record<string, unknown>[] }).closures[0];
        expect(JSON.stringify(stored)).not.toContain('"version"');
        expect(stored).not.toHaveProperty('tasks');
        expect((stored.workitems as Record<string, unknown>[])[0]).toMatchObject({ assigneeIds: ['ana'], responsibleId: 'ana' });
        expect((stored.workitems as Record<string, unknown>[])[0]).not.toHaveProperty('assignees');
        expect(stored.members).toEqual([{ id: 'ana', name: 'Ana' }]);
        // Renaming the member later does not change the closed Sprint.
        file.project.members = [{ id: 'ana', name: 'Ana Renamed' }];
        const restored = fromProjectFile(file).extensions.sprintResults!.closures[0];
        expect(restored.workflow.version).toBe(2);
        expect(restored.tasks[0]).toMatchObject({ assignees: ['Ana'], responsible: 'Ana' });
        expect(restored.tasks[0]).not.toHaveProperty('assigneeIds');
        const previous = fromProjectFile(roundTrip({ ...before, system: {} }) as never);
        const replayed = applyProjectPatch(previous, roundTrip(diffProjectState(before, toProjectCheckpoint(createBoardStateSnapshot(data)))));
        expect(replayed.extensions.sprintResults!.closures[0].workflow.version).toBe(2);
    });

    it('removes unknown extension keys on replay', () => {
        const a = createEmptyProjectData('Ext', 'EXT'), b = createEmptyProjectData('Ext', 'EXT');
        b.extensions.project = a.extensions.project; b.meta = a.meta;
        Object.assign(a.extensions, { thirdParty: { keep: false } });
        const result = applyProjectPatch(a, roundTrip(diffProjectState(toProjectCheckpoint(a), toProjectCheckpoint(b))));
        expect(result.extensions).not.toHaveProperty('thirdParty');
    });

    it('rebuilds from the nearest checkpoint and shows only transfers that already existed', () => {
        const data = createEmptyProjectData('Near', 'NEA');
        ensureBoardTimelineBaseline(data);
        data.extensions.projectStorage = { version: 1, baselineEventId: data.extensions.timeline!.baselineEventId };
        const baseline = data.extensions.timeline!.events[0];
        const operation = (id: string, at: string) => fromPartial<NonNullable<BoardData['extensions']['projectTransfers']>['operations'][number]>({ id, at, history: [] });
        data.extensions.projectTransfers = { version: 1, operations: [operation('past', '2026-01-01T00:00:00.000Z'), operation('future', '2099-01-01T00:00:00.000Z')] };
        const broken = { id: 'broken', at: '2026-02-01T00:00:00.000Z', kind: 'board.control.updated', entityType: 'board', entityId: 'x', summary: 's', patch: [{ op: 'remove', at: 'not-a-collection', key: 'x' }] };
        const checkpoint = { ...baseline, id: 'checkpoint', at: '2026-03-01T00:00:00.000Z', kind: 'board.project.updated' };
        data.extensions.timeline!.events.push(fromAny(broken), checkpoint);
        const state = reconstructBoardStateFromTimeline(data, 2);
        expect(state.extensions.projectTransfers?.operations.map((item) => item.id)).toEqual(['past']);
    });
});

describe('legacy schema-6 folder fixtures rejection', () => {
    const load6 = (name: string) => {
        const base = `tests/fixtures/legacy/${name === 'beta' ? 'folder-v6-large' : 'folder-v6'}/${name}`;
        const project = readFileSync(join(base, 'project.json'), 'utf8');
        const stored = readFileSync(join(base, 'history.json'), 'utf8');
        const history = name === 'beta' ? expandLargeLegacyHistory(stored) : stored;
        const directory = new MemoryDirectory(name);
        directory.children.set('project.json', new MemoryFile('project.json', project));
        directory.children.set('history.json', new MemoryFile('history.json', history));
        directory.children.set('attachments', new MemoryDirectory('attachments'));
        return { directory, project, history };
    };

    it.each(['alpha', 'beta'])('%s: rejects legacy schema-6 folder without modifying files', async (name) => {
        const { directory, project, history } = load6(name);
        await expect(openProjectDirectory(directory)).rejects.toThrow('Unsupported project.json format');
        expect((directory.children.get('project.json') as MemoryFile).text()).toBe(project);
        expect((directory.children.get('history.json') as MemoryFile).text()).toBe(history);
        expect(directory.children.has('backup')).toBe(false);
    });
});
