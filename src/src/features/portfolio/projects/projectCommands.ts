import { ProjectFolderExistsError, projectStorage } from '@/infrastructure/persistence/projectStorage';
import type { ProjectDirectoryHandle } from '@/infrastructure/browser/types';
// Folder-picker actions for the portfolio (TeamOS v1 project folders only).
//
// File I/O stays outside React, while the resulting records are handed to the
// store-backed portfolio session action through a single narrow callback.

import type { BoardRecord } from '@/features/portfolio/types';
import { createEmptyProjectData, slugifyColumnName } from '@/domain/board';
import { formatErrorMessage, isAbortError } from '@/domain/util';
import { assertUniqueProjectAcronym, createProjectIdentity, isValidProjectAcronym, ProjectDataError } from '@/domain/projectData';
import { useAppStore } from '@/features/portfolio/state/store';
import { openDialog, closeDialog, closePortfolioContextsForProject } from '@/app/overlays/dialogs';
import { showAlert, showPrompt, type Choice } from '@/app/overlays/appMessages';
import { Logger } from '@/infrastructure/logging/logger';
import { appendPortfolioRecords as appendPortfolioRecordsToStore } from '@/features/portfolio/commands/portfolioControls';
import { translateCurrent } from '@/shared/i18n';

type PickerWindow = Pick<Window, 'showDirectoryPicker'>;

export type PortfolioFileOptions = {
    appendPortfolioRecords?: (records: BoardRecord[], options?: { selectBoardId?: string }) => void | Promise<void>;
    alert?: (text: string, options?: { title?: string }) => unknown;
    openDialogFn?: typeof openDialog;
    prompt?: typeof showPrompt;
    choose?: (text: string, choices: readonly Choice<string>[], options?: { title?: string }) => unknown;
    logger?: Pick<typeof Logger, 'error'>;
    checkFiles?: typeof projectStorage.checkAllNow;
    closeContexts?: (boardId: string) => void;
    windowRef?: PickerWindow | null;
};

function getWindow(): PickerWindow | null {
    return typeof window !== 'undefined' ? window : null;
}

/**
 * Create the browser folder actions. The portfolio session callback is injected
 * so importing folders cannot mutate DOM state itself. `alert`, `prompt` and
 * `choose` return promises (see appMessages.ts).
 */
export function createPortfolioFileActions({
    appendPortfolioRecords = appendPortfolioRecordsToStore,
    alert = showAlert,
    prompt = showPrompt,
    openDialogFn = openDialog,
    logger = Logger,
    checkFiles = projectStorage.checkAllNow,
    closeContexts = closePortfolioContextsForProject,
    windowRef = null
}: PortfolioFileOptions = {}) {
    const getBrowserWindow = () => windowRef || getWindow();

    function checkPortfolioFiles() {
        return checkFiles({ onReload: closeContexts });
    }

    async function createNewProject(productName = '') {
        const data = createEmptyProjectData('');
        // Start with an empty title so the user never has to delete placeholder text.
        data.board.settings.title = '';
        data.extensions.project!.productName = productName;
        const name = useAppStore.getState().activeUserName;
        if (name) data.extensions.project!.members.push({ id: createProjectIdentity('member'), name });
        delete data.extensions.project!.acronym;
        openDialogFn('projectSettings', {
            boardId: '', data, readOnly: false,
            onCreate: async (draft) => {
                try {
                    const project = draft.extensions.project!;
                    if (!isValidProjectAcronym(project.acronym)) throw new ProjectDataError('acronym');
                    assertUniqueProjectAcronym(project, useAppStore.getState().portfolioBoards.flatMap((board) => board.data.extensions.project ? [board.data.extensions.project] : []));
                    const browserWindow = getBrowserWindow();
                    if (!browserWindow?.showDirectoryPicker) throw new Error(translateCurrent('projects.filePickerUnavailable'));
                    const parent = await browserWindow.showDirectoryPicker({ mode: 'readwrite' });
                    // Another project may have been opened while the picker was showing.
                    assertUniqueProjectAcronym(project, useAppStore.getState().portfolioBoards.flatMap((board) => board.data.extensions.project ? [board.data.extensions.project] : []));
                    const handle = await createFolder(parent, draft);
                    if (!handle) return false;
                    const record = await projectStorage.createRecordFromHandle(handle);
                    await appendPortfolioRecords([record], { selectBoardId: record.id });
                    closeDialog('projectSettings');
                    return true;
                } catch (error) {
                    if (!isAbortError(error)) {
                        logger.error('New project failed', error);
                        await alert(error instanceof ProjectDataError ? translateCurrent(`project.error.${error.code}`) : translateCurrent('projects.newProjectFailed', { error: formatErrorMessage(error) }));
                    }
                    return false;
                }
            }
        });
    }

    async function createFolder(parent: ProjectDirectoryHandle, draft: import('@/domain/types').BoardData) {
        let name = slugifyColumnName(draft.board.settings.title) || 'project';
        while (true) {
            try { return await projectStorage.createFolder(parent, name, draft); }
            catch (error) {
                if (!(error instanceof ProjectFolderExistsError)) throw error;
                const next = await prompt(translateCurrent('projects.folderExists', { name }), name, { required: true });
                if (next === null) return null;
                name = next.trim();
            }
        }
    }

    async function importPortfolioProjects() {
        try {
            const browserWindow = getBrowserWindow();
            if (!browserWindow?.showDirectoryPicker) throw new Error(translateCurrent('projects.filePickerUnavailable'));
            const directory = await browserWindow.showDirectoryPicker({ mode: 'readwrite' });
            const found = await projectStorage.findFolders(directory);
            const imported = await projectStorage.importFromHandles(found.handles);
            const errors = [...found.errors, ...imported.errors];
            for (const record of imported.loaded) {
                try { await appendPortfolioRecords([record]); }
                catch (error) { errors.push(`${record.fileName}: ${formatErrorMessage(error)}`); }
            }
            if (errors.length) await alert(translateCurrent('projects.someNotImported', { errors: errors.join('\n') }), { title: translateCurrent('projects.importIncomplete') });
        } catch (error) {
            if (!isAbortError(error)) await alert(translateCurrent('projects.importFailed', { error: formatErrorMessage(error) }));
        }
    }

    return {
        checkPortfolioFiles,
        createNewProject,
        importPortfolioProjects
    };
}

export const { createNewProject, importPortfolioProjects, checkPortfolioFiles } = createPortfolioFileActions();
