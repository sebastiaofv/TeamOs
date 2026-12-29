import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { useBoardColumnLayout } from './useBoardColumnLayout';
import { boardKeyboardCoordinates } from './boardKeyboardCoordinates';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { pointerOrKeyboardCollision } from '@/shared/ui/dragCollision';
import { PortfolioQueryControls } from '@/features/portfolio/shell/PortfolioQueryControls';
import { resetPortfolioFilters, setPortfolioFilter } from '@/features/portfolio/commands/portfolioControls';
import { getActivePortfolioFilterNames } from '@/domain/portfolioFilters';
import { useLocalToday } from '@/shared/hooks/useLocalToday';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
    DndContext,
    DragOverlay,
    KeyboardSensor,
    MouseSensor,
    TouchSensor,
    useDraggable,
    useDroppable,
    useSensor,
    useSensors,
    type Active,
    type Announcements,
    type DragEndEvent,
    type UniqueIdentifier
} from '@dnd-kit/core';
import { useShallow } from 'zustand/react/shallow';
import type { BoardColumn, WorkflowCategory } from '@/domain/types';
import type { PortfolioRow } from '@/features/portfolio/types';
import { useAppStore, type AppState } from '@/features/portfolio/state/store';
import { portfolioActions as actions } from '@/features/portfolio/commands/portfolioCommands';
import { isBoardInHistoricalPreview } from '@/features/portfolio/queries/portfolioTimelineViews';
import { PortfolioTaskCard, sameTaskCardState, type TaskCardState } from '@/features/portfolio/task/TaskCard';
import { useI18n, translateCurrent } from '@/shared/i18n';
import { buildPortfolioBoardView } from '@/features/portfolio/queries/portfolioBoardView';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';

export { PortfolioTaskCard } from '@/features/portfolio/task/TaskCard';
export type { CardDrag, TaskCardState } from '@/features/portfolio/task/TaskCard';

type BoardViewState = TaskCardState & Pick<AppState, 'portfolioVisibleRows' | 'projectIdentityByBoardId'>;

function columnTitle(column: BoardColumn, t: ReturnType<typeof useI18n>['t']): string {
    if (column.status === 'backlog' && ['backlog', 'Backlog'].includes(column.title)) return t('board.backlog');
    if (column.status === 'to-do' && ['to-do', 'To Do'].includes(column.title)) return t('board.toDo');
    if (column.status === 'doing' && ['in progress', 'In progress', 'Doing'].includes(column.title)) return t('board.doing');
    if (column.status === 'done' && ['done', 'Done'].includes(column.title)) return t('board.done');
    return column.title;
}

const cardDragId = (item: PortfolioRow) => `${item.boardId}:${item.taskId ?? item.task.id}`;

const draggedTitle = (active: Active | null) => active?.data.current?.title || translateCurrent('common.task');
const BOARD_DRAG_ANNOUNCEMENTS: Announcements = {
    onDragStart: ({ active }) => translateCurrent('drag.pickedUp', { title: draggedTitle(active) }),
    onDragOver: ({ active, over }) => (over
        ? translateCurrent('drag.over', { title: draggedTitle(active), target: over.data.current?.title || '' })
        : translateCurrent('drag.notOverColumn', { title: draggedTitle(active) })),
    onDragEnd: ({ active, over }) => (over
        ? translateCurrent('drag.droppedIn', { title: draggedTitle(active), target: over.data.current?.title || '' })
        : translateCurrent('drag.dropped', { title: draggedTitle(active) })),
    onDragCancel: ({ active }) => translateCurrent('drag.movingCancelled', { title: draggedTitle(active) })
};

const DraggableTaskCard = memo(function DraggableTaskCard({ item, state }: { item: PortfolioRow; state: TaskCardState }) {
    const canDrag = Boolean(item.canMutate) && !item.historical;
    const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
        id: cardDragId(item),
        data: {
            boardId: item.boardId,
            taskId: Number(item.taskId ?? item.task.id),
            status: item.task.status,
            title: item.task.title
        },
        attributes: { role: 'group', roleDescription: 'draggable task', tabIndex: 0 },
        disabled: !canDrag
    });
    return <PortfolioTaskCard item={item} state={state} drag={{ setNodeRef, listeners, attributes, isDragging }} />;
}, (before, after) => before.item === after.item && sameTaskCardState(before.state, after.state, after.item));

// Highlights only when the dragged card would change status here.
function DroppableColumnBody({ column, children }: { column: BoardColumn; children: ReactNode }) {
    const { setNodeRef, isOver, active } = useDroppable({
        id: `column:${column.status}`,
        data: { status: column.status, title: column.title }
    });
    const highlight = isOver && active?.data.current?.status !== column.status;
    return (
        <div
            ref={setNodeRef}
            className={`portfolio-column-body${highlight ? ' drag-over' : ''}`}
            id={`portfolio-${column.status}-column`}
            data-status={column.status}
        >
            {children}
        </div>
    );
}

function PortfolioBoardView({ state }: { state: BoardViewState }) {
    const { t } = useI18n();
    const today = useLocalToday();
    const activeSprintsOnly = useAppStore((state) => state.portfolioBoardActiveSprintsOnly);
    const setActiveSprintsOnly = (value: boolean) => useAppStore.setState({ portfolioBoardActiveSprintsOnly: value });
    const [mode, setMode] = useState<'technical' | 'functional'>('technical');
    const [activeCardId, setActiveCardId] = useState<UniqueIdentifier | null>(null);
    const [mobileSelectedStatus, setMobileSelectedStatus] = useState<string | null>(null);
    const reducedMotion = useReducedMotion();
    const sensors = useSensors(
        // A short move before dragging keeps clicks on the card working.
        useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
        // Touch waits for a brief press, so swiping still scrolls the board.
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
        // The same card can be picked up without a pointer or touch device.
        useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates, scrollBehavior: reducedMotion ? 'auto' : 'smooth' })
    );

    const rows = Array.isArray(state.portfolioVisibleRows) ? state.portfolioVisibleRows : [];
    const selectedBoard = state.portfolioBoards.find((board) => board.id === state.selectedPortfolioBoardId);
    const { portfolioBoards, selectedPortfolioBoardId, portfolioVisibleRows, portfolioFilters, portfolioTimelineSelection } = state;
    const { columns, buckets } = useMemo(() => buildPortfolioBoardView({ portfolioBoards, selectedPortfolioBoardId, portfolioVisibleRows, portfolioFilters, portfolioTimelineSelection }, mode, { activeSprintsOnly, today }),
        [portfolioBoards, selectedPortfolioBoardId, portfolioVisibleRows, portfolioFilters, portfolioTimelineSelection, mode, activeSprintsOnly, today]);
    const unfilteredSprintView = useMemo(() => activeSprintsOnly && !portfolioFilters.sprintId
        ? buildPortfolioBoardView({ portfolioBoards, selectedPortfolioBoardId, portfolioVisibleRows, portfolioFilters, portfolioTimelineSelection }, mode, { activeSprintsOnly: false, today })
        : null,
        [portfolioBoards, selectedPortfolioBoardId, portfolioVisibleRows, portfolioFilters, portfolioTimelineSelection, mode, activeSprintsOnly, today]);
    const visibleCount = columns.reduce((sum, col) => sum + (buckets[col.status]?.length || 0), 0);
    const unfilteredSprintCount = unfilteredSprintView
        ? unfilteredSprintView.columns.reduce((sum, col) => sum + (unfilteredSprintView.buckets[col.status]?.length || 0), 0)
        : visibleCount;
    const hiddenByActiveSprints = Math.max(0, unfilteredSprintCount - visibleCount);
    const filtersActive = Boolean(portfolioFilters.search?.trim()) || getActivePortfolioFilterNames(portfolioFilters).length > 0;
    const layout = useBoardColumnLayout(columns.length);
    const activeRow = activeCardId ? rows.find((row) => cardDragId(row) === activeCardId) : null;

    // Smart initial mobile column: prefer an in-progress column with tasks,
    // else the first column with tasks, else the first column. Once the user
    // picks a column explicitly, keep their choice while that column exists.
    const defaultMobileStatus = useMemo(() => {
        const activeNonEmpty = columns.find((col) => (buckets[col.status]?.length || 0) > 0 && ['in-progress', 'testing', 'to-do'].includes(col.category));
        if (activeNonEmpty) return activeNonEmpty.status;
        const firstNonEmpty = columns.find((col) => (buckets[col.status]?.length || 0) > 0);
        return firstNonEmpty?.status ?? columns[0]?.status ?? '';
    }, [columns, buckets]);
    const effectiveMobileStatus = mobileSelectedStatus && columns.some((col) => col.status === mobileSelectedStatus)
        ? mobileSelectedStatus
        : defaultMobileStatus;

    const canAddTasks = Boolean(state.selectedPortfolioBoardId)
        && isBoardWritableForIdentity(selectedBoard, state.projectIdentityByBoardId)
        && !isBoardInHistoricalPreview(state, state.selectedPortfolioBoardId);

    const finishDrag = () => {
        setActiveCardId(null);
        actions.endPortfolioCardDrag();
    };
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        finishDrag();
        const card = active.data.current;
        const status = over?.data.current?.status;
        if (card && status && status !== card.status) {
            if (state.selectedPortfolioBoardId) void actions.dropPortfolioTaskOnColumn(card.boardId, card.taskId, status);
            else void actions.movePortfolioTaskToCategory(card.boardId, card.taskId, (({ doing: 'in-progress', done: 'completed' } as Record<string, string>)[status] || status) as WorkflowCategory);
        }
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={pointerOrKeyboardCollision}
            accessibility={{ announcements: BOARD_DRAG_ANNOUNCEMENTS }}
            onDragStart={({ active }) => setActiveCardId(active.id)}
            onDragEnd={onDragEnd}
            onDragCancel={finishDrag}
        >
            <div className="workitem-board-shell">
                <div className="workitem-board-toolbar" role="group" aria-label={t('workitems.type')}>
                    <div className="workitem-board-perspective">
                        {(['technical', 'functional'] as const).map((value) => <button className={`btn${mode === value ? ' active' : ''}`} type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{t(`workitems.${value}`)}</button>)}
                    </div>
                    <div className="workitem-board-actions">
                        <PortfolioQueryControls boardMode={mode} visibleCount={visibleCount} />
                        <label className="board-active-sprints"><input type="checkbox" checked={activeSprintsOnly && !state.portfolioFilters.sprintId} onChange={(event) => { setActiveSprintsOnly(event.target.checked); if (event.target.checked) setPortfolioFilter('sprintId', ''); }} />{t('board.activeSprintsOnly')}</label>
                        <span className="toolbar-divider" aria-hidden="true" />
                        {canAddTasks && <button className="btn btn-primary board-create-btn" aria-label={t('table.create')} title={t('table.create')} type="button" onClick={() => actions.openPortfolioCreateTaskModal(state.selectedPortfolioBoardId, 'backlog', { preferredType: mode === 'functional' ? 'story' : 'task' })}><WorkspaceIcon name="plus" /></button>}
                    </div>
                </div>
                {columns.length > 0 && visibleCount === 0 && (hiddenByActiveSprints > 0 || filtersActive) && (
                    <div className="board-empty-context" role="status">
                        {hiddenByActiveSprints > 0 ? (
                            <>
                                <span>{t('board.outsideActiveSprints', { count: hiddenByActiveSprints })}</span>
                                <button type="button" className="btn" onClick={() => setActiveSprintsOnly(false)}>{t('board.showAllTasks')}</button>
                            </>
                        ) : (
                            <>
                                <span>{t('board.noMatchingTasks')}</span>
                                <button type="button" className="btn" onClick={() => resetPortfolioFilters()}>{t('toolbar.clearAllFilters')}</button>
                            </>
                        )}
                    </div>
                )}
                {columns.length > 1 && (
                    <div className="board-mobile-columns" role="tablist" aria-label={t('board.mobileColumnSelect')}>
                        {columns.map((column) => {
                            const count = (buckets[column.status] || []).length;
                            const title = columnTitle(column, t);
                            const isSelected = column.status === effectiveMobileStatus;
                            return (
                                <button
                                    key={column.status}
                                    type="button"
                                    role="tab"
                                    className={`board-mobile-column-pill${isSelected ? ' active' : ''}`}
                                    aria-selected={isSelected}
                                    onClick={() => {
                                        setMobileSelectedStatus(column.status);
                                        document.querySelector(`.portfolio-column[data-status="${column.status}"]`)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', inline: 'start', block: 'nearest' });
                                    }}
                                >
                                    <span>{title}</span>
                                    <span className="board-mobile-column-count">{count}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
                <div ref={layout.ref} className={`workitem-board-columns${layout.compact ? ' is-compact' : ''}`}>
                    {!columns.length && <p className="board-columns-empty" role="status">{t('board.allColumnsHidden')}</p>}
                    {columns.map((column) => {
                        const items = buckets[column.status] || [];
                        const title = columnTitle(column, t);
                        const categoryLabel = t(`workflow.${column.category}`);
                        const showCategory = categoryLabel.trim().toLowerCase() !== title.trim().toLowerCase();
                        const isMobileActive = column.status === effectiveMobileStatus;
                        return <section className={`portfolio-column${items.length ? '' : ' is-empty'}${isMobileActive ? ' is-mobile-active' : ''}`} data-status={column.status} key={column.status}>
                            <div className="portfolio-column-header"><h2 className="column-title" id={`portfolio-${column.status}-heading`}>{title}{showCategory && <small className="column-category">{categoryLabel}</small>}</h2><span className="column-count">{items.length}</span></div>
                            <DroppableColumnBody column={{ ...column, title }}>
                                {items.length ? items.map((item) => <DraggableTaskCard item={item} state={state} key={cardDragId(item)} />) : <p className="empty-state">{t('common.noTasks')}</p>}
                            </DroppableColumnBody>
                        </section>;
                    })}
                </div>
            </div>
            {/* In a portal, so the column's scroll area never clips the card being dragged. */}
            {createPortal(
                <DragOverlay dropAnimation={null}>
                    {activeRow && <PortfolioTaskCard item={activeRow} state={state} overlay />}
                </DragOverlay>,
                document.body
            )}
        </DndContext>
    );
}

function ConnectedBoard() {
    const state = useAppStore(useShallow((state) => ({
        portfolioBoards: state.portfolioBoards,
        selectedPortfolioBoardId: state.selectedPortfolioBoardId,
        portfolioFilters: state.portfolioFilters,
        portfolioBulkSelectionByBoardId: state.portfolioBulkSelectionByBoardId,
        selectedPortfolioCardRef: state.selectedPortfolioCardRef,
        suppressPortfolioCardClickUntil: state.suppressPortfolioCardClickUntil,
        portfolioTimelineSelection: state.portfolioTimelineSelection,
        portfolioVisibleRows: state.portfolioVisibleRows,
        projectIdentityByBoardId: state.projectIdentityByBoardId,
    })));
    return state.portfolioBoards.length ? <PortfolioBoardView state={state} /> : null;
}

export function PortfolioBoard({ hidden }: { hidden: boolean }) {
    return (
        <div className={`portfolio-board-grid${hidden ? ' hidden' : ''}`} id="portfolioBoard">
            {!hidden && <ConnectedBoard />}
        </div>
    );
}
