import { MemoryDirectory } from '../support/projectDirectory';
import { createProjectDirectory } from '../../src/infrastructure/persistence/projectDirectory';
import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it, vi } from 'vitest';
import type { DialogPropsByName } from '../../src/features/portfolio/types';
import { createEmptyProjectData } from '../../src/domain/board';
import { createPortfolioFileActions } from '../../src/features/portfolio/projects/projectCommands';

describe('portfolio folder actions', () => {
    it('checks files without opening a modal conflict choice', async () => {
        const choose = vi.fn();
        const checkFiles = vi.fn(async () => true);
        const closeContexts = vi.fn();
        const actions = createPortfolioFileActions({ choose, checkFiles, closeContexts });
        expect(await actions.checkPortfolioFiles()).toBe(true);
        expect(checkFiles).toHaveBeenCalledWith({ onReload: closeContexts });
        expect(choose).not.toHaveBeenCalled();
    });

    it('creates a v1 project folder and sends its record to the portfolio session', async () => {
        const parent = new MemoryDirectory('portfolio');
        const showDirectoryPicker = vi.fn(async () => parent);
        const appendPortfolioRecords = vi.fn();
        let settings: DialogPropsByName['projectSettings'] | undefined;
        const actions = createPortfolioFileActions({
            openDialogFn: (_name, props) => { settings = fromAny(props); },
            windowRef: { showDirectoryPicker },
            appendPortfolioRecords
        });

        await actions.createNewProject('House');
        expect(showDirectoryPicker).not.toHaveBeenCalled();
        expect(settings?.data.extensions.project?.productName).toBe('House');
        const draft = createEmptyProjectData('Planning', 'PLAN');
        draft.extensions.project!.productName = 'House';
        expect(await settings!.onCreate!(draft)).toBe(true);

        expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'readwrite' });
        expect(appendPortfolioRecords).toHaveBeenCalledTimes(1);
        expect(appendPortfolioRecords.mock.calls[0][0][0].title).toBe('Planning');
        expect(appendPortfolioRecords.mock.calls[0][1]).toMatchObject({ selectBoardId: expect.any(String) });
        const createdDir = await parent.getDirectoryHandle('planning');
        expect(createdDir.children.has('project.json')).toBe(true);
        expect(createdDir.children.has('history.json')).toBe(true);
        expect(createdDir.children.has('attachments')).toBe(true);
    });

    it('rejects creating a project when the acronym is not exactly 4 uppercase letters', async () => {
        const alert = vi.fn();
        const appendPortfolioRecords = vi.fn();
        const showDirectoryPicker = vi.fn();
        let settings: DialogPropsByName['projectSettings'] | undefined;
        const actions = createPortfolioFileActions({
            alert,
            openDialogFn: (_name, props) => { settings = fromAny(props); },
            windowRef: { showDirectoryPicker: fromAny(showDirectoryPicker) },
            appendPortfolioRecords
        });

        await actions.createNewProject();
        for (const acronym of [undefined, '', 'A', 'AB', 'ABC', 'ABCDE', 'ab12']) {
            const draft = createEmptyProjectData('Planning', 'PLAN');
            if (acronym === undefined) delete draft.extensions.project!.acronym;
            else draft.extensions.project!.acronym = acronym;
            expect(await settings!.onCreate!(draft)).toBe(false);
        }
        expect(showDirectoryPicker).not.toHaveBeenCalled();
        expect(appendPortfolioRecords).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledTimes(7);
    });

    it('imports valid v1 project folders and reports broken sibling folders without stopping', async () => {
        const directory = new MemoryDirectory('portfolio');
        await createProjectDirectory(directory, 'first', createEmptyProjectData('First', 'FRST'));
        await createProjectDirectory(directory, 'second', createEmptyProjectData('Second', 'SCND'));
        const broken = await directory.getDirectoryHandle('broken', { create: true });
        (await broken.getFileHandle('project.json', { create: true })).setText('invalid JSON');
        const showDirectoryPicker = vi.fn(async () => directory);
        const appendPortfolioRecords = vi.fn();
        const alert = vi.fn();
        const actions = createPortfolioFileActions({ appendPortfolioRecords, alert, windowRef: { showDirectoryPicker } });
        await actions.importPortfolioProjects();
        expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'readwrite' });
        expect(appendPortfolioRecords.mock.calls.map((call) => call[0][0].title)).toEqual(['First', 'Second']);
        expect(alert).toHaveBeenCalledWith(expect.stringContaining('broken'), expect.objectContaining({ title: 'Import incomplete' }));
    });

    it('ignores legacy .board.json files inside a selected folder and reports when no v1 project folders exist', async () => {
        const directory = new MemoryDirectory('legacy-only');
        (await directory.getFileHandle('legacy.board.json', { create: true })).setText(JSON.stringify(createEmptyProjectData('Legacy', 'LGCN')));
        const appendPortfolioRecords = vi.fn();
        const alert = vi.fn();
        const actions = createPortfolioFileActions({ appendPortfolioRecords, alert, windowRef: { showDirectoryPicker: async () => directory } });
        await actions.importPortfolioProjects();
        expect(appendPortfolioRecords).not.toHaveBeenCalled();
        expect(directory.children.size).toBe(1);
        expect(alert).toHaveBeenCalledWith(expect.stringContaining('no project.json found'), expect.objectContaining({ title: 'Import incomplete' }));
    });
});
