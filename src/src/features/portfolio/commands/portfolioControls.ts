import { assertUniqueProjectAcronym, projectNameKey } from '@/domain/projectData';
// Store-backed portfolio controls and project-session actions.
//
// The module owns the state transitions behind toolbar filters, project chips,
// bulk controls, board selection, and calendar navigation.

import type { BoardRecord, PortfolioFilters } from '@/features/portfolio/types';
import type { BoardFileHandle } from '@/infrastructure/browser/types';
import { normalizePortfolioSortKey, normalizePortfolioViewMode } from '@/domain/board';
import { DEFAULT_PORTFOLIO_FILTERS, PANEL_PORTFOLIO_FILTERS, normalizePortfolioFilterValue, type PortfolioFilterName } from '@/domain/portfolioFilters';
import { getRoadmapExtension } from '@/domain/roadmap';
import { shiftPlannerDate } from '@/domain/dayPlanner';
import { todayLocalIsoDate } from '@/domain/util';
import { portfolioActions } from './portfolioCommands';
import { isProjectReaderBinding } from '../projects/projectIdentityModel';
import { canRetrySave, needsCloseWarning } from '@/infrastructure/persistence/projectSaveLifecycle';
import { showChoice, showConfirm } from '@/app/overlays/appMessages';
import { translateCurrent } from '@/shared/i18n';
import { closePortfolioContextsForProject as defaultClosePortfolioContextsForProject } from '@/app/overlays/dialogs';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { useAppStore, type AppState, type AppStore } from '@/features/portfolio/state/store';
import { updatePortfolioUrlState } from './portfolioNavigation';
import { buildPortfolioCalendarViewModel } from '@/features/portfolio/queries/portfolioCalendarViews';
import { getPortfolioBulkTaskIds } from '@/features/portfolio/queries/portfolioTimelineViews';
import type { TableFilters, TableSort } from '@/features/portfolio/table/tableQuery';

export type TableFilterState = TableFilters & { type: string };
export const DEFAULT_TABLE_FILTER_STATE: TableFilterState = Object.freeze({ ...DEFAULT_PORTFOLIO_FILTERS, type: '' });

export function getTableFilters(scope = useAppStore.getState().activeTableFilterScope): TableFilterState {
    return useAppStore.getState().tableFiltersByScope[scope] || DEFAULT_TABLE_FILTER_STATE;
}

export function setTableFilter<K extends keyof TableFilterState>(key: K, value: unknown, scope = useAppStore.getState().activeTableFilterScope): void {
    if (!scope) return;
    useAppStore.setState((state) => ({
        tableFiltersByScope: {
            ...state.tableFiltersByScope,
            [scope]: {
                ...(state.tableFiltersByScope[scope] || DEFAULT_TABLE_FILTER_STATE),
                [key]: key === 'type' ? (typeof value === 'string' ? value : '') : normalizePortfolioFilterValue(key, value)
            }
        }
    }));
}

export function clearTableFilters(keepSearch = false, scope = useAppStore.getState().activeTableFilterScope): void {
    if (!scope) return;
    useAppStore.setState((state) => ({
        tableFiltersByScope: {
            ...state.tableFiltersByScope,
            [scope]: { ...DEFAULT_TABLE_FILTER_STATE, search: keepSearch ? (state.tableFiltersByScope[scope]?.search || '') : '' }
        }
    }));
}

export function clearTablePanelFilters(scope: string): void {
    clearTableFilters(true, scope);
}

export function setTableSort(column: TableSort['column'], direction: TableSort['direction'] = 'asc'): void {
    const state = useAppStore.getState();
    if (!state.selectedPortfolioBoardId) return;
    useAppStore.setState({
        portfolioTableSortByBoardId: {
            ...state.portfolioTableSortByBoardId,
            [state.selectedPortfolioBoardId]: { column, direction }
        }
    });
}

export function getActivePortfolioSearch(state: Pick<AppState, 'selectedPortfolioViewMode' | 'tableFiltersByScope' | 'activeTableFilterScope' | 'portfolioFilters'>): string {
    return state.selectedPortfolioViewMode === 'table'
        ? (state.tableFiltersByScope[state.activeTableFilterScope]?.search || '')
        : state.portfolioFilters.search;
}

export type PortfolioControlOptions = {
    store?: AppStore;
    updateUrlState?: (() => void) | null;
    primeProjectFiles?: (records: BoardRecord[]) => unknown;
    closePortfolioContextsForProject?: (boardId: string) => void;
    clearPortfolioTimelineSelection?: () => void;
    openCreateSprintModal?: (boardId: string) => unknown;
    openAssignSprintModal?: (boardId: string) => unknown;
    forgetFileState?: (boardId: string) => void;
};

function assignFilter<K extends PortfolioFilterName>(filters: PortfolioFilters, name: K, value: unknown) {
    filters[name] = normalizePortfolioFilterValue(name, value);
}

async function handlesReferToSameFile(left: BoardFileHandle | null | undefined, right: BoardFileHandle | null | undefined): Promise<boolean> {
    if (!left || !right) return false;
    if (left === right) return true;

    for (const [handle, other] of [[left, right], [right, left]] as const) {
        if (typeof handle.isSameEntry !== 'function') continue;
        try {
            if (await handle.isSameEntry(other)) return true;
        } catch {
            // A revoked or stale handle cannot prove equality.
        }
    }
    return false;
}

async function recordsReferToSameFile(left: BoardRecord, right: BoardRecord): Promise<boolean> {
    if (left.data.extensions.project?.id && left.data.extensions.project.id === right.data.extensions.project?.id) return true;
    if (left.sourceKey && right.sourceKey && left.sourceKey === right.sourceKey) return true;
    return handlesReferToSameFile(left.handle, right.handle);
}

/**
 * Create the actions that control the portfolio shell.
 *
 * Browser-facing collaborators remain injectable for isolated consumers. The
 * application uses the store-owned derived-state transition by default.
 */
export function createPortfolioControlActions({
    store = useAppStore,
    updateUrlState = null,
    primeProjectFiles = projectStorage.primeBaselines,
    closePortfolioContextsForProject = defaultClosePortfolioContextsForProject,
    clearPortfolioTimelineSelection = () => portfolioActions.clearPortfolioTimelineSelection(),
    openCreateSprintModal = (boardId) => portfolioActions.openRoadmapEntityModal('sprints', '', { mode: 'create-sprint-from-selection', boardId }),
    openAssignSprintModal = (boardId) => portfolioActions.openRoadmapEntityModal('sprints', '', { mode: 'assign-sprint-from-selection', boardId }),
    forgetFileState = projectStorage.forgetFileState
}: PortfolioControlOptions = {}) {
    const getState = () => store.getState();
    let appendQueue = Promise.resolve();
    const syncUrlState = typeof updateUrlState === 'function'
        ? updateUrlState
        : () => updatePortfolioUrlState(undefined, getState());

    function commitState(partial: Partial<AppState>) {
        store.setState(partial);
    }

    function setSelectedPortfolioBoardId(boardId: string | null | undefined, options: { resetViewModeWhenEmpty?: boolean } = {}) {
        const state = getState();
        const nextBoardId = boardId || '';
        const partial: Partial<AppState> = { selectedPortfolioBoardId: nextBoardId };
        if (nextBoardId !== state.selectedPortfolioBoardId) {
            partial.portfolioBulkSelectionByBoardId = {};
        }
        if (options.resetViewModeWhenEmpty !== false && !nextBoardId) {
            partial.selectedPortfolioViewMode = 'board';
        }
        commitState(partial);
    }

    function appendPortfolioRecords(records: readonly (BoardRecord | null | undefined)[] | null | undefined, options: { selectBoardId?: string } = {}): Promise<void> {
        const operation = appendQueue.then(async () => {
            const list = Array.isArray(records) ? records.filter((record): record is BoardRecord => Boolean(record)) : [];
            if (list.length === 0) return;

            const state = getState();
            const candidates = [...state.portfolioBoards];
            const additions: BoardRecord[] = [];
            const duplicateBoardIds = new Map<string, string>();
            for (const record of list) {
                let existingRecord: BoardRecord | null = null;
                for (const candidate of [...candidates, ...additions]) {
                    if (await recordsReferToSameFile(candidate, record)) {
                        existingRecord = candidate;
                        break;
                    }
                }
                if (existingRecord) {
                    duplicateBoardIds.set(record.id, existingRecord.id);
                    continue;
                }
                if (record.data.extensions.project) assertUniqueProjectAcronym(record.data.extensions.project, [...candidates, ...additions].flatMap((candidate) => candidate.data.extensions.project ? [candidate.data.extensions.project] : []));
                projectStorage.attachRecord(record);
                additions.push(record);
            }
            if (additions.length === 0) {
                if (typeof options.selectBoardId === 'string') {
                    const selectedDuplicate = duplicateBoardIds.get(options.selectBoardId);
                    if (selectedDuplicate) setSelectedPortfolioBoardId(selectedDuplicate);
                }
                return;
            }

            const portfolioBoards = [...state.portfolioBoards, ...additions].sort((a, b) => {
                const aLabel = String(a.title || a.fileName || '').toLowerCase();
                const bLabel = String(b.title || b.fileName || '').toLowerCase();
                return aLabel.localeCompare(bLabel, undefined, { sensitivity: 'base' });
            });
            let selectedPortfolioBoardId = state.selectedPortfolioBoardId;
            if (typeof options.selectBoardId === 'string') {
                selectedPortfolioBoardId = duplicateBoardIds.get(options.selectBoardId) || options.selectBoardId;
            }
            if (
                selectedPortfolioBoardId
                && !portfolioBoards.some((board) => board.id === selectedPortfolioBoardId)
            ) {
                selectedPortfolioBoardId = '';
            }

            // Preserve picker order: the visible board list is sorted alphabetically.
            const productSelections = new Map(Object.entries(state.productProjectSelectionByKey));
            for (const board of additions) {
                const key = projectNameKey(board.data.extensions.project?.productName || '');
                if (key && !Object.hasOwn(state.productProjectSelectionByKey, key)) productSelections.set(key, board.id);
            }
            const partial: Partial<AppState> = { portfolioBoards, productProjectSelectionByKey: Object.fromEntries(productSelections) };
            if (selectedPortfolioBoardId !== state.selectedPortfolioBoardId) {
                partial.selectedPortfolioBoardId = selectedPortfolioBoardId;
                partial.portfolioBulkSelectionByBoardId = {};
            }
            commitState(partial);
            projectStorage.syncSaveStates(store);

            void primeProjectFiles(additions);
        });
        appendQueue = operation.catch(() => {});
        return operation;
    }

    function selectPortfolioBoard(boardId: string) {
        const state = getState();
        if ((boardId || '') !== state.selectedPortfolioBoardId) {
            clearPortfolioTimelineSelection();
        }
        setSelectedPortfolioBoardId(boardId, {
            resetViewModeWhenEmpty: !(!boardId
                && (state.selectedPortfolioViewMode === 'calendar' || state.selectedPortfolioViewMode === 'planner' || state.selectedPortfolioViewMode === 'roadmap'))
        });

        syncUrlState();
    }

    function removePortfolioBoard(boardId: string) {
        const state = getState();
        if (!state.portfolioBoards.some((board) => board.id === boardId)) return;

        closePortfolioContextsForProject(boardId);
        const timelineSelection: Partial<AppState['portfolioTimelineSelection']> = state.portfolioTimelineSelection || {};
        if (timelineSelection.boardId === boardId) {
            clearPortfolioTimelineSelection();
        }

        const portfolioBulkSelectionByBoardId = { ...(state.portfolioBulkSelectionByBoardId || {}) };
        delete portfolioBulkSelectionByBoardId[boardId];
        const portfolioTableSortByBoardId = { ...state.portfolioTableSortByBoardId };
        delete portfolioTableSortByBoardId[boardId];
        const projectSaveStateById = new Map(state.projectSaveStateById || []);
        projectSaveStateById.delete(boardId);
        forgetFileState(boardId);

        const partial: Partial<AppState> = {
            portfolioBoards: state.portfolioBoards.filter((board) => board.id !== boardId),
            portfolioBulkSelectionByBoardId,
            portfolioTableSortByBoardId,
            projectSaveStateById
        };
        if (state.selectedPortfolioCardRef?.boardId === boardId) {
            partial.selectedPortfolioCardRef = null;
        }
        if (state.hoveredPortfolioCardRef?.boardId === boardId) {
            partial.hoveredPortfolioCardRef = null;
        }
        if (state.selectedPortfolioBoardId === boardId) {
            partial.selectedPortfolioBoardId = '';
        }
        if (timelineSelection.boardId === boardId) {
            partial.portfolioTimelineSelection = { boardId: '', eventIndex: null };
        }

        commitState(partial);
    }

    async function requestClosePortfolioBoard(boardId: string): Promise<boolean> {
        const state = getState();
        const board = state.portfolioBoards.find((entry) => entry.id === boardId);
        if (!board) return false;
        const saveState = state.projectSaveStateById.get(boardId);
        if (!needsCloseWarning(saveState)) {
            removePortfolioBoard(boardId);
            return true;
        }
        const project = board.title || board.fileName;
        const writable = !isProjectReaderBinding(state.projectIdentityByBoardId, boardId) && Boolean(board.handle);
        const phase = saveState?.phase;
        const warningText = phase?.kind === 'conflict'
            ? translateCurrent('toolbar.closeProjectConflictWarning')
            : phase?.kind === 'failed'
                ? translateCurrent('toolbar.closeProjectFailedWarning', { error: phase.error || translateCurrent('toolbar.saveFailedPeriod') })
                : translateCurrent('toolbar.closeProjectUnsavedWarning');

        if (writable && canRetrySave(saveState) && phase?.kind !== 'conflict') {
            const decision = await showChoice<'retry' | 'close'>(warningText, [
                { value: 'close', label: translateCurrent('toolbar.closeWithoutSaving') },
                { value: 'retry', label: translateCurrent('toolbar.retrySave'), primary: true }
            ], { title: translateCurrent('toolbar.closeProjectWarningTitle', { project }) });
            if (decision === 'retry') {
                void retryPortfolioSave(boardId);
                return false;
            }
            if (decision !== 'close') return false;
        } else {
            const confirmed = await showConfirm(warningText, {
                title: translateCurrent('toolbar.closeProjectWarningTitle', { project }),
                cancelLabel: translateCurrent('toolbar.keepOpen'),
                confirmLabel: translateCurrent('toolbar.closeProject'),
                danger: true
            });
            if (!confirmed) return false;
        }
        removePortfolioBoard(boardId);
        return true;
    }

    function setPortfolioFilter(name: string, value: unknown) {
        if (!Object.prototype.hasOwnProperty.call(DEFAULT_PORTFOLIO_FILTERS, name)) return;
        const next = { ...DEFAULT_PORTFOLIO_FILTERS, ...(getState().portfolioFilters || {}) };
        assignFilter(next, name as PortfolioFilterName, value);
        commitState({ portfolioFilters: next });

        syncUrlState();
    }

    function setPortfolioSort(value: unknown) {
        const state = getState();
        const nextKey = value === 'name' ? 'task' : normalizePortfolioSortKey(value);
        if (nextKey === state.portfolioSortKey && state.portfolioSortDir === 'asc') return;
        commitState({ portfolioSortKey: nextKey, portfolioSortDir: 'asc' });

        syncUrlState();
    }

    function canUsePortfolioViewMode(mode: unknown): boolean {
        const state = getState();
        const normalized = normalizePortfolioViewMode(mode);
        if (normalized === 'calendar') return state.portfolioBoards.length > 0;
        if (normalized === 'table' || normalized === 'dashboard' || normalized === 'timeline' || normalized === 'control') return Boolean(state.selectedPortfolioBoardId);
        return state.portfolioBoards.length > 0;
    }

    function setPortfolioViewMode(mode: unknown) {
        const state = getState();
        const nextMode = normalizePortfolioViewMode(mode);
        if (!canUsePortfolioViewMode(nextMode) || nextMode === state.selectedPortfolioViewMode) return;
        commitState({ selectedPortfolioViewMode: nextMode });

        syncUrlState();
    }

    // Resets one Filters-panel filter to its default.
    function clearPortfolioFilter(name: PortfolioFilterName) {
        setPortfolioFilter(name, DEFAULT_PORTFOLIO_FILTERS[name]);
    }

    // Resets the Filters-panel filters; the search text and sort are kept.
    function clearPortfolioFilters() {
        const next = { ...DEFAULT_PORTFOLIO_FILTERS, ...(getState().portfolioFilters || {}) };
        PANEL_PORTFOLIO_FILTERS.forEach((name) => assignFilter(next, name, DEFAULT_PORTFOLIO_FILTERS[name]));
        commitState({ portfolioFilters: next });

        syncUrlState();
    }

    function resetPortfolioFilters() {
        commitState({
            portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS },
            portfolioSortKey: 'priority',
            portfolioSortDir: 'asc'
        });

        syncUrlState();
    }

    function openCreateSprintFromSelection(boardId = getState().selectedPortfolioBoardId) {
        if (!boardId || getPortfolioBulkTaskIds(getState(), boardId).length === 0) return;
        return openCreateSprintModal(boardId);
    }

    function openAssignSprintFromSelection(boardId = getState().selectedPortfolioBoardId) {
        if (!boardId || getPortfolioBulkTaskIds(getState(), boardId).length === 0) return;
        const board = getState().portfolioBoards.find((record) => record.id === boardId);
        const sprints = getRoadmapExtension(board?.data)?.sprints;
        if (!Array.isArray(sprints) || sprints.length === 0) return;
        return openAssignSprintModal(boardId);
    }

    function retryPortfolioSave(boardId: string) {
        if (isProjectReaderBinding(getState().projectIdentityByBoardId, boardId)) return false;
        return projectStorage.retrySave(boardId);
    }

    function setPortfolioCalendarPeriod(year: unknown, month: unknown) {
        commitState({
            portfolioCalendarYear: Number(year),
            portfolioCalendarMonth: Number(month),
            portfolioCalendarView: 'month'
        });
    }

    function setPortfolioCalendarView(view: unknown) {
        if (view !== 'year' && view !== 'month') return;
        commitState({ portfolioCalendarView: view });
    }

    function togglePortfolioCalendarDisplayMode() {
        commitState({
            portfolioCalendarDisplayMode: getState().portfolioCalendarDisplayMode === 'heatmap'
                ? 'calendar'
                : 'heatmap'
        });
    }

    function shiftPortfolioCalendarMonth(step: unknown) {
        const state = getState();
        const currentYear = typeof state.portfolioCalendarYear === 'number' && Number.isInteger(state.portfolioCalendarYear)
            ? state.portfolioCalendarYear
            : new Date().getUTCFullYear();
        const currentMonth = typeof state.portfolioCalendarMonth === 'number' && Number.isInteger(state.portfolioCalendarMonth)
            ? state.portfolioCalendarMonth
            : new Date().getUTCMonth();
        const next = new Date(Date.UTC(currentYear, currentMonth + Number(step || 0), 1));
        setPortfolioCalendarPeriod(next.getUTCFullYear(), next.getUTCMonth());
    }

    function setPortfolioPlannerMode(mode: unknown) {
        if (mode !== 'day' && mode !== 'week') return;
        commitState({ portfolioPlannerMode: mode });
    }

    // One step is a day in Day mode and a week in Week mode.
    function shiftPortfolioPlannerDate(step: number) {
        const state = getState();
        const current = state.portfolioPlannerDate || todayLocalIsoDate();
        const days = Number(step || 0) * (state.portfolioPlannerMode === 'week' ? 7 : 1);
        commitState({ portfolioPlannerDate: shiftPlannerDate(current, days) });
    }

    function showPortfolioPlannerToday() {
        commitState({ portfolioPlannerDate: '' });
    }

    function shiftPortfolioCalendarYear(step: unknown) {
        const model = buildPortfolioCalendarViewModel(getState());
        commitState({ portfolioCalendarYear: model.year + Number(step || 0) });
    }
    return {
        appendPortfolioRecords,
        canUsePortfolioViewMode,
        clearPortfolioFilter,
        clearPortfolioFilters,
        openAssignSprintFromSelection,
        openCreateSprintFromSelection,
        removePortfolioBoard,
        requestClosePortfolioBoard,
        resetPortfolioFilters,
        retryPortfolioSave,
        selectPortfolioBoard,
        setPortfolioCalendarPeriod,
        setPortfolioCalendarView,
        setPortfolioFilter,
        setPortfolioPlannerMode,
        setPortfolioSort,
        setPortfolioViewMode,
        setSelectedPortfolioBoardId,
        shiftPortfolioCalendarMonth,
        shiftPortfolioCalendarYear,
        shiftPortfolioPlannerDate,
        showPortfolioPlannerToday,
        togglePortfolioCalendarDisplayMode
    };
}

export const {
    appendPortfolioRecords,
    openAssignSprintFromSelection,
    openCreateSprintFromSelection,
    removePortfolioBoard,
    requestClosePortfolioBoard,
    resetPortfolioFilters,
    retryPortfolioSave,
    selectPortfolioBoard,
    setPortfolioCalendarPeriod,
    setPortfolioCalendarView,
    setPortfolioFilter,
    setPortfolioSort,
    setPortfolioViewMode,
    setSelectedPortfolioBoardId,
    shiftPortfolioCalendarMonth,
    shiftPortfolioCalendarYear,
    togglePortfolioCalendarDisplayMode,
    setPortfolioPlannerMode,
    shiftPortfolioPlannerDate,
    showPortfolioPlannerToday,
    clearPortfolioFilter,
    clearPortfolioFilters,
} = createPortfolioControlActions();

export function setActivePortfolioSearch(text: string): void {
    if (useAppStore.getState().selectedPortfolioViewMode === 'table') setTableFilter('search', text);
    else setPortfolioFilter('search', text);
}

export function resetActivePortfolioFilters(): void {
    if (useAppStore.getState().selectedPortfolioViewMode === 'table') clearTableFilters();
    else resetPortfolioFilters();
}
