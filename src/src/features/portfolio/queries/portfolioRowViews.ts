import type { BoardData, Task } from '@/domain/types';
import type { SprintParticipation } from '@/domain/workitems';
import { comparePortfolioRows, normalizePortfolioSortDir, normalizePortfolioSortKey } from '@/domain/board';
import { DEFAULT_PORTFOLIO_FILTERS, normalizePortfolioFilterSet, taskMatchesPortfolioFilters } from '@/domain/portfolioFilters';
import { permanentBlockedIds } from '@/domain/permanentRelations';
import type { BoardRecord, PortfolioFilters, PortfolioRow } from '@/features/portfolio/types';
import type { AppState } from '@/features/portfolio/state/slices';
import { normalizeTask } from '@/domain/task';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { getWorkflow, withWorkflowReadCache } from '@/domain/workflow';
import { getDependencyBlockedTaskIds } from '@/domain/taskRelations';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';
import { getSelectedPortfolioTimelineView } from './portfolioTimelineViews';

// Selectors accept any slice of the store: components pass the fields they
// subscribe to.
export type SelectorState = Partial<AppState> | null | undefined;

export function getBoardRecord(state: SelectorState, boardId: string | null | undefined): BoardRecord | null {
    return (Array.isArray(state?.portfolioBoards) ? state.portfolioBoards : [])
        .find((board) => board?.id === boardId) || null;
}

// Keep explicit people filters even when edits leave zero matching rows.
export function normalizePortfolioFilters(state: SelectorState): PortfolioFilters {
    return normalizePortfolioFilterSet(state?.portfolioFilters);
}

export function getFilteredSortedPortfolioRows(state: SelectorState, options: { sourceRows?: PortfolioRow[] } = {}): PortfolioRow[] {
    const filters = { ...DEFAULT_PORTFOLIO_FILTERS, ...(state?.portfolioFilters || {}) };
    const sortBy = normalizePortfolioSortKey(state?.portfolioSortKey);
    const sortDir = normalizePortfolioSortDir(state?.portfolioSortDir);
    const timelineView = getSelectedPortfolioTimelineView(state);
    const sourceRows = options.sourceRows
        || ((timelineView?.isPreview && timelineView.projectedBoard)
            ? buildPortfolioRowsFromBoardData(state, timelineView.boardRecord, timelineView.projectedBoard, {
                canMutate: false,
                historical: true
            })
            : (Array.isArray(state?.portfolioTasks) ? state.portfolioTasks : buildPortfolioTasks(state)));

    return sourceRows
        .filter((item) => {
            if (state?.selectedPortfolioBoardId && item.boardId !== state.selectedPortfolioBoardId) return false;
            return taskMatchesPortfolioFilters(item.task, filters, item.boardData || getBoardRecord(state, item.boardId)?.data, item);
        })
        .sort((a, b) => comparePortfolioRows(a, b, sortBy, sortDir));
}

export function buildPortfolioTasks(state: SelectorState, previousRows: readonly PortfolioRow[] = []): PortfolioRow[] {
    return withWorkflowReadCache(() => {
        const previous = new Map(previousRows.map((row) => [`${row.boardId}:${row.taskId}`, row]));
        return (Array.isArray(state?.portfolioBoards) ? state.portfolioBoards : []).flatMap((board, boardIndex) => {
            if (!board?.data?.board) return [];
            const dependencyBlocked = new Set([...getDependencyBlockedTaskIds(board.data), ...permanentBlockedIds(board.data, state?.portfolioBoards || [], state?.unloadedRelationSources?.flatMap((entry) => entry.relations))]);
            return (board.data.board.tasks || []).map((task, taskIndex) => {
                const old = previous.get(`${board.id}:${task.id}`);
                const blocked = Boolean(task.blocked) || dependencyBlocked.has(task.id);
                const canMutate = isBoardWritableForIdentity(board, state?.projectIdentityByBoardId);
                if (old && old.boardData === board.data && old.boardIndex === boardIndex && old.taskIndex === taskIndex
                    && old.boardTitle === board.title && old.boardFileName === board.fileName && old.canMutate === canMutate
                    && old.task.blocked === blocked && old.manuallyBlocked === Boolean(task.blocked) && old.dependencyBlocked === dependencyBlocked.has(task.id)) return old;
                return {
                    boardIndex,
                    boardId: board.id,
                    taskId: task.id,
                    taskIndex,
                    boardTitle: board.title,
                    boardFileName: board.fileName,
                    columnTitle: getWorkflow(board.data, task).states.find((state) => state.id === task.status)?.name || task.status,
                    canMutate,
                    boardData: board.data,
                    manuallyBlocked: Boolean(task.blocked), dependencyBlocked: dependencyBlocked.has(task.id),
                    task: { ...normalizeTask(task, { workflow: getWorkflow(board.data, task) }), blocked }
                };
            });
        });
    });
}

export function buildPortfolioRowsFromBoardData(
    state: SelectorState,
    boardRecord: BoardRecord | null | undefined,
    boardData: unknown,
    options: { canMutate?: boolean; historical?: boolean } = {}
): PortfolioRow[] {
    return withWorkflowReadCache(() => {
        if (!boardRecord || !boardData) return [];
        const normalizedBoard = createBoardStateSnapshot(boardData);
        const canMutate = isBoardWritableForIdentity(boardRecord, state?.projectIdentityByBoardId) && options.canMutate !== false;
        const historical = Boolean(options.historical);
        const dependencyBlocked = new Set([...getDependencyBlockedTaskIds(normalizedBoard), ...permanentBlockedIds(normalizedBoard, options.historical ? [{ ...boardRecord, data: normalizedBoard }] : state?.portfolioBoards || [], options.historical ? [] : state?.unloadedRelationSources?.flatMap((entry) => entry.relations))]);
        return (normalizedBoard.board.tasks || []).map((task, taskIndex) => ({
            boardIndex: (state?.portfolioBoards || []).findIndex((board) => board.id === boardRecord.id),
            boardId: boardRecord.id,
            taskId: task.id,
            taskIndex,
            boardTitle: historical ? normalizedBoard.board.settings.title : boardRecord.title,
            boardFileName: boardRecord.fileName,
            columnTitle: getWorkflow(normalizedBoard, task).states.find((state) => state.id === task.status)?.name || task.status,
            canMutate,
            historical,
            manuallyBlocked: Boolean(task.blocked), dependencyBlocked: dependencyBlocked.has(task.id),
            boardData: normalizedBoard,
            task: { ...normalizeTask(task, { workflow: getWorkflow(normalizedBoard, task) }), blocked: Boolean(task.blocked) || dependencyBlocked.has(task.id) }
        }));
    });
}

/** Shared Sprint-participation row builder used by both Table Sprint rosters and Roadmap Sprint scopes. */
export function buildSprintRosterRows({
    participation,
    boardData,
    sourceRows,
    board,
    state,
    scopedTasks,
    historical = false,
    allowMutation = false
}: {
    participation: SprintParticipation;
    boardData: BoardData;
    sourceRows: readonly PortfolioRow[];
    board?: BoardRecord | null;
    state?: SelectorState;
    scopedTasks?: readonly Task[];
    historical?: boolean;
    allowMutation?: boolean;
}): PortfolioRow[] {
    const context = participation.boardData;
    const members = scopedTasks ? [...scopedTasks] : participation.members;
    const byId = new Map(sourceRows.map((row) => [row.taskId, row]));
    const fallbackBoardId = board?.id || sourceRows[0]?.boardId || '';
    const fallbackBoardTitle = board?.title || boardData.board.settings.title;
    const fallbackBoardFileName = board?.fileName || sourceRows[0]?.boardFileName || '';
    const boardIndex = board && state?.portfolioBoards
        ? state.portfolioBoards.findIndex((entry) => entry.id === board.id)
        : (sourceRows[0]?.boardIndex ?? 0);

    let frozenDependencies: Set<number> | null = null;
    if (members.some((task) => !participation.isCurrent(task.id) || !byId.has(task.id))) {
        // Keep blockers outside the Sprint roster available in its consultation context.
        const blockingContext: BoardData = {
            ...context,
            board: {
                ...context.board,
                tasks: [...new Map([...boardData.board.tasks, ...context.board.tasks].map((task) => [task.id, task])).values()]
            }
        };
        const boardRecords = board
            ? [{ ...board, data: blockingContext }]
            : (state?.portfolioBoards || []);
        frozenDependencies = new Set([
            ...getDependencyBlockedTaskIds(blockingContext),
            ...permanentBlockedIds(blockingContext, boardRecords)
        ]);
    }

    return members.map((task): PortfolioRow => {
        const current = byId.get(task.id);
        const isCurrent = participation.isCurrent(task.id);
        const isHistorical = historical || !isCurrent || !current || Boolean(current.historical);
        const manuallyBlocked = isCurrent && current ? Boolean(current.manuallyBlocked) : Boolean(task.blocked);
        const dependencyBlocked = isCurrent && current && current.dependencyBlocked !== undefined
            ? Boolean(current.dependencyBlocked)
            : Boolean(frozenDependencies?.has(task.id));
        const resolvedTask = isCurrent && current ? current.task : { ...task, blocked: manuallyBlocked || dependencyBlocked };
        return {
            boardIndex: current?.boardIndex ?? boardIndex,
            boardId: current?.boardId || fallbackBoardId,
            boardTitle: current?.boardTitle || fallbackBoardTitle,
            boardFileName: current?.boardFileName || fallbackBoardFileName,
            taskIndex: current?.taskIndex ?? -1,
            taskId: task.id,
            columnTitle: (isCurrent && current?.columnTitle) || getWorkflow(context, task).states.find((entry) => entry.id === task.status)?.name || task.status,
            canMutate: allowMutation && Boolean(current?.canMutate) && isCurrent && !current?.historical && !historical,
            historical: isHistorical,
            liveDetails: !historical && Boolean(current && !current.historical),
            manuallyBlocked,
            dependencyBlocked,
            boardData: context,
            task: resolvedTask
        };
    });
}
