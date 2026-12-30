// Runs a palette action descriptor directly against the portfolio commands and
// shell controls, without a 25-callback pass-through injection bag.
// 'push' and 'setQuery' change the palette itself and are handled in CommandPalette.

import { openDocs, openDocsForCurrentView } from '@/app/docs/docsMode';
import { PALETTE_DOCS_TOPIC } from '@/app/docs/docsTopics';
import { openDialog } from '@/app/overlays/dialogs';
import type { TaskStatus } from '@/domain/types';
import { portfolioActions, type PortfolioMutationActions } from '@/features/portfolio/commands/portfolioCommands';
import {
    resetActivePortfolioFilters,
    selectPortfolioBoard,
    setActivePortfolioSearch,
    setPortfolioViewMode
} from '@/features/portfolio/commands/portfolioControls';
import { createNewProject, importPortfolioProjects } from '@/features/portfolio/projects/projectCommands';
import { useAppStore, type AppStore } from '@/features/portfolio/state/store';
import { toggleThemePreference } from '@/shared/hooks/useTheme';
import { translateCurrent, type TranslationKey } from '@/shared/i18n';
import { requestOpenFilters } from './openCommandPalette';
import type { PaletteAction } from './paletteModel';

const STATUS_KEYS: Record<TaskStatus, TranslationKey> = {
    backlog: 'board.backlog', 'to-do': 'board.toDo', doing: 'board.doing', done: 'board.done'
};

export type PaletteRunContext = {
    store?: AppStore;
    actions?: PortfolioMutationActions;
    toggleLanguage?: () => void;
};

// Actions that make sense while reading the documentation. Every other action
// works on the workspace, so it is shown again first.
export function keepsDocsOpen(action: PaletteAction): boolean {
    if (action.type === 'openTask') return true;
    return action.type === 'command' && ['toggle-theme', 'toggle-language', 'open-shortcuts', 'open-help', 'open-view-help', 'open-palette-help'].includes(action.id);
}

export async function runPaletteAction(
    action: PaletteAction,
    { store = useAppStore, actions = portfolioActions, toggleLanguage }: PaletteRunContext = {}
): Promise<void> {
    switch (action.type) {
    case 'filterBoard': setActivePortfolioSearch(action.text); return;
    case 'openTask': actions.openPortfolioTaskDetailsForCalendar(action.boardId, action.taskId); return;
    case 'editTask': actions.editPortfolioTask(action.boardId, action.taskId); return;
    case 'toggleAssignee': await actions.togglePortfolioTaskAssignee(action.boardId, action.taskId, action.name); return;
    case 'setResponsible': await actions.setPortfolioTaskResponsible(action.boardId, action.taskId, action.name); return;
    case 'setPriority': await actions.setPortfolioTaskPriority(action.boardId, action.taskId, action.priority); return;
    case 'planTask': await actions.addPlannerBlock(action.boardId, action.taskId, action.date, action.startMinutes); return;
    case 'selectProject': selectPortfolioBoard(action.boardId); return;
    case 'openRoadmap':
        selectPortfolioBoard(action.boardId);
        setPortfolioViewMode('roadmap');
        return;
    case 'moveTask': {
        const beforeRow = store.getState().portfolioTasks.find((entry) => entry.boardId === action.boardId && Number(entry.taskId) === action.taskId);
        const before = beforeRow ? { title: beforeRow.task.title, status: beforeRow.task.status } : null;
        if (!before || !(await actions.movePortfolioTaskToStatus(action.boardId, action.taskId, action.status))) return;
        actions.showUndo(
            translateCurrent('palette.moved', {
                title: before.title,
                status: STATUS_KEYS[action.status] ? translateCurrent(STATUS_KEYS[action.status]) : action.status
            }),
            () => actions.movePortfolioTaskToStatus(action.boardId, action.taskId, before.status)
        );
        return;
    }
    case 'createTask': {
        const id = await actions.createPortfolioTaskFromFields(action.boardId, action.fields);
        if (id !== null) actions.setSelectedPortfolioCard(action.boardId, id);
        return;
    }
    case 'command':
        switch (action.id) {
        case 'view-board': setPortfolioViewMode('board'); return;
        case 'view-roadmap': setPortfolioViewMode('roadmap'); return;
        case 'view-table': setPortfolioViewMode('table'); return;
        case 'view-control': setPortfolioViewMode('control'); return;
        case 'view-calendar': setPortfolioViewMode('calendar'); return;
        case 'view-planner': setPortfolioViewMode('planner'); return;
        case 'view-timeline': setPortfolioViewMode('timeline'); return;
        case 'view-dashboard': setPortfolioViewMode('dashboard'); return;
        case 'open-filters': requestOpenFilters(); return;
        case 'reset-filters': resetActivePortfolioFilters(); return;
        case 'clear-board-filter': setActivePortfolioSearch(''); return;
        case 'toggle-theme': toggleThemePreference(); return;
        case 'toggle-language': toggleLanguage?.(); return;
        case 'open-shortcuts': openDialog('shortcuts'); return;
        case 'open-help': openDocs(); return;
        case 'open-view-help': openDocsForCurrentView(); return;
        case 'open-palette-help': openDocs(PALETTE_DOCS_TOPIC); return;
        case 'new-project': await createNewProject(); return;
        case 'import-projects': await importPortfolioProjects(); return;
        }
        return;
    default:
        return;
    }
}
