import { describe, expect, it } from 'vitest';
import { createEmptyProjectData } from '@/domain/board';
import { appendTimelineEvent, ensureBoardTimelineBaseline } from '@/domain/timeline';
import { createAppStore } from '@/features/portfolio/state/store';
import { createPortfolioRecord, createProjectStorage, type ProjectRecovery } from '@/infrastructure/persistence/projectStorage';
import { MemoryDirectory } from '../support/projectDirectory';

function createMemoryRecovery() {
    const drafts = new Map<string, ProjectRecovery>();
    return {
        drafts,
        adapter: {
            recoveryId: (projectId: string) => `${projectId}:test-tab`,
            save: async (draft: Omit<ProjectRecovery, 'id' | 'at'>) => {
                drafts.set(`${draft.projectId}:test-tab`, { ...draft, id: `${draft.projectId}:test-tab`, at: '2026-12-21T00:00:00.000Z' });
            },
            remove: async (id: string) => { drafts.delete(id); },
            list: async (projectId: string) => [...drafts.values()].filter((entry) => entry.projectId === projectId)
        }
    };
}

describe('ProjectStorage isolated session', () => {
    it('keeps the selected event in another project when a deferred history load finishes', async () => {
        const store = createAppStore();
        const storage = createProjectStorage({ store, recovery: createMemoryRecovery().adapter });
        const root = new MemoryDirectory('workspace');
        await storage.createFolder(root, 'alpha', createEmptyProjectData('Alpha'));
        const { handles } = await storage.findFolders(root);
        const alpha = await storage.createRecordFromHandle(handles[0]);
        const data = createEmptyProjectData('Beta');
        ensureBoardTimelineBaseline(data);
        appendTimelineEvent(data, { kind: 'board.settings.updated', entityType: 'board', entityId: 'board', summary: 'Updated' });
        const beta = createPortfolioRecord({ fileName: 'Beta.board.json', data });
        store.setState({ portfolioBoards: [alpha, beta], selectedPortfolioBoardId: alpha.id });
        storage.attachRecord(alpha);
        expect(storage.hasDeferredHistory(alpha.handle)).toBe(true);

        const loading = storage.ensureHistoryLoaded(alpha.id);
        const selection = { boardId: beta.id, eventIndex: 0 };
        store.setState({ selectedPortfolioBoardId: beta.id, portfolioTimelineSelection: selection });
        expect(store.getState().portfolioTimelineView?.isPreview).toBe(true);
        await loading;

        expect(storage.hasDeferredHistory(alpha.handle)).toBe(false);
        expect(store.getState().portfolioTimelineSelection).toEqual(selection);
        expect(store.getState().portfolioTimelineView?.isPreview).toBe(true);
    });

    it('runs create, baseline, dirty mark, save and recovery without touching global store state', async () => {
        const store = createAppStore();
        const recovery = createMemoryRecovery();
        const storage = createProjectStorage({ store, recovery: recovery.adapter });
        const root = new MemoryDirectory('workspace');

        const handle = await storage.createFolder(root, 'alpha', createEmptyProjectData('Alpha'));
        const record = await storage.createRecordFromHandle(handle);
        store.setState({ portfolioBoards: [record] });
        storage.attachRecord(record);
        storage.syncSaveStates();
        await storage.primeBaselines([record]);

        expect(storage.getSaveState(record.id)?.phase.kind).toBe('synced');
        expect(storage.hasDeferredHistory(record.handle)).toBe(false);

        const edited = structuredClone(record.data);
        edited.board.settings.title = 'Alpha Renamed';
        store.setState({ portfolioBoards: [{ ...record, title: 'Alpha Renamed', data: edited }] });
        storage.markDirty(record.id);
        expect(storage.hasUnsavedChanges(record.id)).toBe(true);

        const saved = await storage.enqueueSave(store.getState().portfolioBoards[0]);
        expect(saved).toBe(true);
        expect(storage.getSaveState(record.id)?.phase.kind).toBe('synced');

        // Re-opening from disk starts with deferred history until hydrated.
        const reopened = await storage.findFolders(root);
        expect(reopened.handles).toHaveLength(1);
        const reopenedRecord = await storage.createRecordFromHandle(reopened.handles[0]);
        const secondStore = createAppStore();
        const secondStorage = createProjectStorage({ store: secondStore, recovery: recovery.adapter });
        secondStore.setState({ portfolioBoards: [reopenedRecord] });
        secondStorage.attachRecord(reopenedRecord);
        secondStorage.syncSaveStates();
        await secondStorage.primeBaselines([reopenedRecord]);
        expect(secondStorage.hasDeferredHistory(reopenedRecord.handle)).toBe(true);
        await secondStorage.ensureHistoryLoaded(reopenedRecord.id);
        expect(secondStorage.hasDeferredHistory(reopenedRecord.handle)).toBe(false);
    });
});
