import { projectNameKey } from '@/domain/projectData';
import { allPermanentRelations, assertPermanentGraph } from '@/domain/permanentRelations';
import type { BoardRecord, PortfolioFilters } from '@/features/portfolio/types';
import type { AppState } from './slices';
import {
    createPortfolioProjectColor,
    normalizePortfolioViewMode,
    portfolioProjectColorKey
} from '@/domain/board';
import { buildPortfolioTasks, getFilteredSortedPortfolioRows, normalizePortfolioFilters } from '@/features/portfolio/queries/portfolioRowViews';
import { buildPortfolioTimelineViewModel } from '@/features/portfolio/queries/portfolioTimelineViews';
import { reconcileProjectIdentities } from '@/features/portfolio/projects/projectIdentityModel';

type DerivedState = Pick<AppState, 'portfolioTasks' | 'portfolioFilters' | 'portfolioVisibleRows' | 'portfolioTimelineView'>;

// New records arrive without a seed. They take the next seed from a counter that
// only grows, so a removed project's colour is not handed to the next one opened.
function syncPortfolioProjectColors(state: AppState): { boards: BoardRecord[]; nextColorSeed: number } {
    const original = Array.isArray(state?.portfolioBoards) ? state.portfolioBoards : [];
    const boards = original.map((board) => ({ ...board }));
    const usedSeeds = new Set<number>();
    let nextSeed = Math.max(0, state.nextPortfolioProjectColorSeed || 0);

    boards.forEach((board) => {
        if (!board) return;
        const seed = typeof board.colorSeed === 'number' && Number.isInteger(board.colorSeed) && board.colorSeed >= 0
            ? board.colorSeed
            : null;
        if (seed === null || usedSeeds.has(seed)) {
            board.colorSeed = null;
            return;
        }
        usedSeeds.add(seed);
        nextSeed = Math.max(nextSeed, seed + 1);
    });

    boards.forEach((board) => {
        if (!board || Number.isInteger(board.colorSeed)) return;
        while (usedSeeds.has(nextSeed)) nextSeed += 1;
        board.colorSeed = nextSeed;
        usedSeeds.add(nextSeed);
        nextSeed += 1;
    });

    const usedColorKeys = new Set<string>();
    boards
        .filter(Boolean)
        .slice()
        .sort((a, b) => (a.colorSeed as number) - (b.colorSeed as number))
        .forEach((board) => {
            let offset = 0;
            let color = createPortfolioProjectColor(board.colorSeed, offset);
            let key = portfolioProjectColorKey(color);
            while (usedColorKeys.has(key)) {
                offset += 1;
                color = createPortfolioProjectColor(board.colorSeed, offset);
                key = portfolioProjectColorKey(color);
            }
            board.projectColor = color;
            usedColorKeys.add(key);
        });

    return {
        boards: boards.map((board, index) => (
            board.colorSeed === original[index].colorSeed
            && portfolioProjectColorKey(board.projectColor) === portfolioProjectColorKey(original[index].projectColor || {})
                ? original[index] : board
        )),
        nextColorSeed: nextSeed
    };
}

function normalizeSelection(state: AppState) {
    const boards = Array.isArray(state?.portfolioBoards) ? state.portfolioBoards : [];
    const selectedBoardId = boards.some((board) => board?.id === state?.selectedPortfolioBoardId)
        ? state.selectedPortfolioBoardId
        : '';
    let viewMode = normalizePortfolioViewMode(state?.selectedPortfolioViewMode);
    if (boards.length === 0) viewMode = 'board';
    if ((viewMode === 'table' || viewMode === 'dashboard' || viewMode === 'timeline' || viewMode === 'control') && !selectedBoardId) viewMode = 'board';
    if (viewMode === 'calendar' && boards.length === 0) viewMode = 'board';
    return { selectedBoardId, viewMode };
}

// `previous` is empty on the first build, where every input counts as changed,
// so its cached projections are only read once they exist.
export function buildPortfolioDerivedState(state: AppState, previous: Partial<AppState> = {}): DerivedState {
    const changed = (...keys: (keyof AppState)[]) => keys.some((key) => state[key] !== previous[key]);
    const portfolioTasks = changed('portfolioBoards', 'projectIdentityByBoardId')
        ? buildPortfolioTasks(state, previous.portfolioTasks) : previous.portfolioTasks!;
    const filters = changed('portfolioBoards', 'portfolioFilters')
        ? normalizePortfolioFilters({ ...state, portfolioTasks }) : previous.portfolioFilters!;
    const portfolioFilters = previous.portfolioFilters
        && (Object.keys(filters) as (keyof PortfolioFilters)[]).every((key) => filters[key] === previous.portfolioFilters![key])
        ? previous.portfolioFilters : filters;
    const normalized = { ...state, portfolioTasks, portfolioFilters };
    return {
        portfolioTasks,
        portfolioFilters,
        portfolioVisibleRows: changed('portfolioBoards', 'projectIdentityByBoardId', 'selectedPortfolioBoardId', 'portfolioFilters',
            'portfolioSortKey', 'portfolioSortDir', 'portfolioTimelineSelection')
            ? getFilteredSortedPortfolioRows(normalized) : previous.portfolioVisibleRows!,
        portfolioTimelineView: changed('portfolioBoards', 'projectIdentityByBoardId', 'selectedPortfolioBoardId',
            'portfolioTimelineSelection')
            ? buildPortfolioTimelineViewModel(normalized) : previous.portfolioTimelineView!
    };
}

// Derived fields are published atomically with their inputs. Unrelated UI or
// save-status changes retain the existing projections and board identities.
export function derivePortfolioState(state: AppState, previous: Partial<AppState> = {}): AppState {
    const boardsChanged = state.portfolioBoards !== previous.portfolioBoards;
    const colors = boardsChanged ? syncPortfolioProjectColors(state) : null;
    const portfolioBoards = colors ? colors.boards : state.portfolioBoards;
    const next: AppState = { ...state, portfolioBoards, ...(colors ? { nextPortfolioProjectColorSeed: colors.nextColorSeed } : {}) };
    if (boardsChanged || state.activeUserName !== previous.activeUserName || state.projectIdentityByBoardId !== previous.projectIdentityByBoardId) {
        next.projectIdentityByBoardId = reconcileProjectIdentities(portfolioBoards, next.activeUserName, next.projectIdentityByBoardId || {});
    }
    if (boardsChanged) {
        assertPermanentGraph(allPermanentRelations(portfolioBoards));
        const loaded = new Set(portfolioBoards.map((board) => board.data.extensions.project?.id));
        const sources = new Map((state.unloadedRelationSources || []).filter((entry) => !loaded.has(entry.projectId)).map((entry) => [entry.projectId, entry]));
        for (const board of previous.portfolioBoards || []) {
            const projectId = board.data.extensions.project?.id;
            if (projectId && !loaded.has(projectId) && board.data.extensions.permanentRelations?.relations.length) sources.set(projectId, { projectId, relations: board.data.extensions.permanentRelations.relations });
        }
        next.unloadedRelationSources = portfolioBoards.length ? [...sources.values()] : [];
    }
    const { selectedBoardId, viewMode } = normalizeSelection(next);
    next.selectedPortfolioBoardId = selectedBoardId;
    if (previous.selectedPortfolioBoardId !== undefined && selectedBoardId !== previous.selectedPortfolioBoardId
        && next.portfolioTimelineSelection.boardId && next.portfolioTimelineSelection.boardId !== selectedBoardId) {
        next.portfolioTimelineSelection = { boardId: '', eventIndex: null };
    }
    next.selectedPortfolioViewMode = viewMode;
    if (boardsChanged || selectedBoardId !== previous.selectedPortfolioBoardId || state.productProjectSelectionByKey !== previous.productProjectSelectionByKey) {
        const groups = new Map<string, string[]>();
        for (const board of portfolioBoards) {
            const key = projectNameKey(board.data.extensions.project?.productName || '');
            if (key) groups.set(key, [...(groups.get(key) || []), board.id]);
        }
        const rememberedSelections = new Map(Object.entries(state.productProjectSelectionByKey));
        next.productProjectSelectionByKey = Object.fromEntries([...groups].map(([key, ids]) => {
            const remembered = rememberedSelections.get(key) || '';
            return [key, ids.includes(selectedBoardId) ? selectedBoardId : ids.includes(remembered) ? remembered : ids[ids.length - 1]];
        }));
    }
    const inputs: (keyof AppState)[] = [
        'portfolioBoards', 'projectIdentityByBoardId', 'selectedPortfolioBoardId', 'portfolioFilters',
        'portfolioSortKey', 'portfolioSortDir', 'portfolioTimelineSelection'
    ];
    if (inputs.some((key) => next[key] !== previous[key])) {
        Object.assign(next, buildPortfolioDerivedState(next, previous));
    }
    return next;
}
