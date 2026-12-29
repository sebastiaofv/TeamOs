import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProjectData } from '../../src/domain/board';
import type { BoardData } from '../../src/domain/types';
import { fromProjectFile, toProjectFile, type ProjectFileV1 } from '../../src/domain/projectFormat';
import { cloneSerializable } from '../../src/domain/serializable';
import { createProjectDirectory, openProjectDirectory } from '../../src/infrastructure/persistence/projectDirectory';
import { createProjectSaveState, projectStorage } from '../../src/infrastructure/persistence/projectStorage';
const { checkAllNow: checkProjectFilesNow, primeBaselines: primeProjectFileBaselines, enqueueSave: enqueueProjectSave, forgetFileState: forgetProjectFileState, getFileState: getProjectFileState, getSaveState: getProjectSaveState, markDirty: markProjectDirty, resolveConflicts: resolveProjectConflicts } = projectStorage;
import { useAppStore } from '../../src/features/portfolio/state/store';
import { currentProjectMerge } from '../../src/infrastructure/persistence/projectSaveLifecycle';
import { MemoryDirectory, MemoryFile } from '../support/projectDirectory';

async function setup() {
  const parent = new MemoryDirectory('projects');
  const initial = createEmptyProjectData('Initial', 'INIT');
  await createProjectDirectory(parent, 'initial', initial);
  const directory = await parent.getDirectoryHandle('initial');
  const projectFile = await directory.getFileHandle('project.json') as MemoryFile;
  const writes: string[] = [];
  let afterWrite = () => {};
  const originalCreateWritable = projectFile.createWritable.bind(projectFile);
  projectFile.createWritable = async (options) => {
    const stream = await originalCreateWritable(options);
    const originalClose = stream.close.bind(stream);
    return {
      ...stream,
      async close() {
        await originalClose();
        writes.push(projectFile.text());
        afterWrite();
      }
    };
  };
  const handle = await openProjectDirectory(directory);
  const record = await projectStorage.createRecordFromHandle(handle);
  record.id = 'p1';
  useAppStore.setState({ portfolioBoards: [record], projectSaveStateById: new Map([['p1', createProjectSaveState()]]) });
  await primeProjectFileBaselines([record]);
  const edit = (update: (draft: BoardData) => void) => {
    const current = cloneSerializable(useAppStore.getState().portfolioBoards[0]);
    current.handle = handle;
    update(current.data);
    useAppStore.setState({ portfolioBoards: [current] });
    markProjectDirty('p1');
  };
  const external = (update: (draft: BoardData) => void, revision = 1) => {
    const parsed = JSON.parse(projectFile.text()) as ProjectFileV1;
    const draft = fromProjectFile(parsed);
    update(draft);
    draft.meta.revision = revision;
    const nextFile = toProjectFile(draft);
    nextFile.meta.revision = revision;
    nextFile.meta.appId = draft.meta.appId;
    projectFile.setText(JSON.stringify(nextFile, null, 2));
  };
  return {
    record,
    edit,
    external,
    writes,
    read: () => fromProjectFile(JSON.parse(projectFile.text()) as ProjectFileV1),
    afterWrite: (fn: () => void) => { afterWrite = fn; }
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  forgetProjectFileState('p1');
  useAppStore.setState({ portfolioBoards: [], projectSaveStateById: new Map() });
});

describe('conditional project persistence', () => {
  it('keeps unsaved edits pending in Reader Mode even when the file watcher runs', async () => {
    const s = await setup();
    s.edit((data) => { data.board.settings.title = 'Pending'; });
    useAppStore.setState({ projectIdentityByBoardId: { p1: { kind: 'reader' } } });
    expect(await enqueueProjectSave(s.record)).toBe(false);
    await checkProjectFilesNow();
    expect(s.writes).toEqual([]);
    expect(projectStorage.hasUnsavedChanges('p1')).toBe(true);
    useAppStore.setState({ projectIdentityByBoardId: {} });
    expect(await enqueueProjectSave(s.record)).toBe(true);
    expect(s.read().board.settings.title).toBe('Pending');
  });

  it('checks the disk before a save, merging edits made before the next poll', async () => {
    const s = await setup();
    s.external((data) => { data.extensions.project!.description = 'External'; });
    s.edit((data) => { data.board.settings.title = 'Local'; });
    expect(await enqueueProjectSave(s.record)).toBe(true);
    expect(s.read().board.settings.title).toBe('Local');
    expect(s.read().extensions.project!.description).toBe('External');
    expect(s.read().meta.revision).toBe(2);
    expect(s.writes).toHaveLength(1);
    expect(currentProjectMerge(getProjectSaveState('p1'))?.changes.length).toBeGreaterThan(0);
  });

  it('keeps conflicts paused across dismissal, more edits and watcher checks', async () => {
    const s = await setup();
    s.external((data) => { data.board.settings.title = 'External'; });
    s.edit((data) => { data.board.settings.title = 'Local'; });
    expect(await enqueueProjectSave(s.record)).toBe(false);
    expect(getProjectSaveState('p1')?.phase.kind).toBe('conflict');
    s.edit((data) => { data.extensions.project!.description = 'More work'; });
    expect(await enqueueProjectSave(s.record)).toBe(false);
    await checkProjectFilesNow();
    expect(s.writes).toEqual([]);
    expect(getProjectSaveState('p1')?.phase.kind).toBe('conflict');
    const conflicts = currentProjectMerge(getProjectSaveState('p1'))!.conflicts;
    expect(conflicts[0]).toMatchObject({ base: 'Initial', local: 'Local', external: 'External' });
  });

  it('resolves only conflicting fields and keeps unrelated external and local changes', async () => {
    const s = await setup();
    s.external((data) => { data.board.settings.title = 'External'; data.extensions.project!.description = 'External description'; });
    s.edit((data) => { data.board.settings.title = 'Local'; data.extensions.project!.productName = 'Local product'; });
    await enqueueProjectSave(s.record);
    const decisions = Object.fromEntries(currentProjectMerge(getProjectSaveState('p1'))!.conflicts.map((c) => [c.key, 'local' as const]));
    expect(await resolveProjectConflicts('p1', decisions)).toBe(true);
    expect(s.read().board.settings.title).toBe('Local');
    expect(s.read().extensions.project).toMatchObject({ description: 'External description', productName: 'Local product' });
  });

  it('retains applicable decisions but asks again for values changed during reconciliation', async () => {
    const s = await setup();
    s.external((data) => { data.board.settings.title = 'External'; data.extensions.project!.description = 'External description'; });
    s.edit((data) => { data.board.settings.title = 'Local'; data.extensions.project!.description = 'Local description'; });
    await enqueueProjectSave(s.record);
    const decisions = Object.fromEntries(currentProjectMerge(getProjectSaveState('p1'))!.conflicts.map((c) => [c.key, 'local' as const]));
    s.external((data) => { data.board.settings.title = 'New external'; }, 2);
    expect(await resolveProjectConflicts('p1', decisions)).toBe(false);
    expect(s.writes).toEqual([]);
    expect(currentProjectMerge(getProjectSaveState('p1'))!.conflicts).toHaveLength(1);
    expect(currentProjectMerge(getProjectSaveState('p1'))!.conflicts[0].external).toBe('New external');
    // A second confirmation includes the earlier valid decision.
    const remaining = currentProjectMerge(getProjectSaveState('p1'))!.conflicts[0];
    expect(await resolveProjectConflicts('p1', { ...decisions, [remaining.key]: 'external' })).toBe(true);
    expect(s.read().extensions.project!.description).toBe('Local description');
    expect(s.read().board.settings.title).toBe('New external');
  });

  it('uses the exact written baseline and detects a competing post-write version', async () => {
    const s = await setup();
    s.edit((data) => { data.board.settings.title = 'Local'; });
    s.afterWrite(() => s.external((data) => { data.board.settings.title = 'Competing'; }, 1));
    expect(await enqueueProjectSave(s.record)).toBe(false);
    expect(s.writes).toHaveLength(1);
    expect(getProjectFileState('p1')!.base!.board.settings.title).toBe('Local');
    expect(getProjectSaveState('p1')?.phase.kind).toBe('conflict');
    expect(s.read().board.settings.title).toBe('Competing');
  });

  it('blocks automatic integration of equal or regressed revisions', async () => {
    const s = await setup();
    s.external((data) => { data.extensions.project!.description = 'Old copy'; }, 0);
    await checkProjectFilesNow();
    expect(s.writes).toEqual([]);
    expect(currentProjectMerge(getProjectSaveState('p1'))!.conflicts.every((c) => c.reason === 'regression')).toBe(true);
  });

  it('detects changes despite unchanged file size and timestamp and closes stale contexts on reload', async () => {
    const s = await setup();
    s.external((data) => { data.board.settings.title = 'External'; });
    const onReload = vi.fn();
    await checkProjectFilesNow({ onReload });
    expect(useAppStore.getState().portfolioBoards[0].title).toBe('External');
    expect(onReload).toHaveBeenCalledWith('p1');
    expect(s.writes).toEqual([]);
  });

  it('uses the permanent project id for the browser write lock', async () => {
    const s = await setup();
    const request = vi.fn(async (_key: string, fn: () => Promise<boolean>) => fn());
    vi.stubGlobal('navigator', { locks: { request } });
    s.edit((data) => { data.board.settings.title = 'Local'; });
    await enqueueProjectSave(s.record);
    expect(request).toHaveBeenCalledWith(`teamos:project:${s.record.data.extensions.project!.id}`, expect.any(Function));
  });

  it('keeps edits made during a write queued until the latest version is saved', async () => {
    const s = await setup();
    s.edit((data) => { data.board.settings.title = 'First'; });
    s.afterWrite(() => { s.afterWrite(() => {}); s.edit((data) => { data.board.settings.title = 'Second'; }); });
    expect(await enqueueProjectSave(s.record)).toBe(true);
    expect(s.writes).toHaveLength(2);
    expect(s.read().board.settings.title).toBe('Second');
    expect(getProjectSaveState('p1')!.savedRevision).toBe(getProjectSaveState('p1')!.revision);
  });

  it('refuses to overwrite invalid JSON and retains local data', async () => {
    const s = await setup();
    s.external((data) => { data.meta.appId = 'invalid'; });
    s.edit((data) => { data.board.settings.title = 'Retained'; });
    expect(await enqueueProjectSave(s.record)).toBe(false);
    expect(s.writes).toEqual([]);
    expect(useAppStore.getState().portfolioBoards[0].title).toBe('Initial'); // edit harness only changes data
    expect(useAppStore.getState().portfolioBoards[0].data.board.settings.title).toBe('Retained');
  });
});
