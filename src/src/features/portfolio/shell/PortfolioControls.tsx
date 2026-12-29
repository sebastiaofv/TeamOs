import { FloatingPanel, Popover } from '@/shared/ui/FloatingPanel';
import { useRef, useState, type ReactNode } from 'react';
import { createNewProject, importPortfolioProjects } from '@/features/portfolio/projects/projectCommands';
import { useShallow } from 'zustand/react/shallow';
import type { BoardRecord, ProjectSaveState } from '@/features/portfolio/types';
import { useAppStore, type AppState } from '@/features/portfolio/state/store';
import {
    openAssignSprintFromSelection,
    openCreateSprintFromSelection,
    requestClosePortfolioBoard,
    retryPortfolioSave,
    selectPortfolioBoard,
    setPortfolioViewMode
} from '@/features/portfolio/commands/portfolioControls';
import { getRoadmapExtension } from '@/domain/roadmap';
import { projectSaveBadge } from '@/infrastructure/persistence/projectSaveLifecycle';
import { normalizePortfolioViewMode } from '@/domain/board';
import { getPortfolioBulkTaskIds, isBoardInHistoricalPreview } from '@/features/portfolio/queries/portfolioTimelineViews';
import { formatProjectPickerLabel } from '@/features/portfolio/queries/projectPicker';
import { useI18n } from '@/shared/i18n';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';

type ToolbarState = Pick<AppState, 'portfolioBoards' | 'selectedPortfolioBoardId' | 'selectedPortfolioViewMode'>;
type ChipState = Pick<AppState, 'portfolioBoards' | 'selectedPortfolioBoardId' | 'projectSaveStateById' | 'projectIdentityByBoardId'>;
type BulkState = Pick<AppState,
    | 'portfolioBoards'
    | 'selectedPortfolioBoardId'
    | 'selectedPortfolioViewMode'
    | 'portfolioBulkSelectionByBoardId'
    | 'portfolioTimelineSelection'
    | 'projectIdentityByBoardId'
>;

type ChipSaveUi = { status: string; text: string; title: string; canRetry: boolean };
type Translate = ReturnType<typeof useI18n>['t'];

function getChipSaveUiState(saveState: ProjectSaveState | undefined, t: Translate): ChipSaveUi {
    const badge = projectSaveBadge(saveState);
    switch (badge.kind) {
        case 'conflict':
            return { status: 'conflict', text: t('toolbar.conflict'), title: t('toolbar.externalChanges'), canRetry: false };
        case 'failed':
            return { status: 'error', text: t('toolbar.saveFailed'), title: badge.error || t('toolbar.saveFailedPeriod'), canRetry: true };
        case 'saving':
            return { status: 'saving', text: t('toolbar.saving'), title: t('toolbar.savingChanges'), canRetry: false };
        case 'unsaved':
            return { status: 'dirty', text: t('toolbar.unsaved'), title: t('toolbar.unsavedChanges'), canRetry: false };
        case 'unreachable':
            return { status: 'warning', text: t('toolbar.watchError'), title: badge.error || t('toolbar.watchErrorDescription'), canRetry: false };
        case 'reloaded':
        case 'merged':
            return { status: 'external', text: t('toolbar.externalUpdate'), title: t('toolbar.projectReloaded'), canRetry: false };
        case 'none':
            return { status: 'idle', text: '', title: '', canRetry: false };
    }
}

function getBulkViewModel(state: BulkState) {
    const boardId = state.selectedPortfolioBoardId || '';
    const board = state.portfolioBoards.find((record) => record.id === boardId) || null;
    const canShow = Boolean(boardId)
        && state.selectedPortfolioViewMode === 'board'
        && isBoardWritableForIdentity(board, state.projectIdentityByBoardId)
        && !isBoardInHistoricalPreview(state, boardId);
    const selectedIds = canShow ? getPortfolioBulkTaskIds(state, boardId) : [];
    const roadmap = canShow ? getRoadmapExtension(board?.data) : null;
    return {
        boardId,
        selectedCount: selectedIds.length,
        showActions: canShow && selectedIds.length > 0,
        hasExistingSprints: Array.isArray(roadmap?.sprints) && roadmap.sprints.length > 0
    };
}

function ToolbarContent({ state }: { state: ToolbarState }) {
    const { t } = useI18n();
    const viewMode = normalizePortfolioViewMode(state.selectedPortfolioViewMode);
    const views = [
        { mode: 'board', label: t('toolbar.board') },
        { mode: 'table', label: t('table.view') },
        { mode: 'roadmap', label: t('toolbar.roadmap') },
        { mode: 'control', label: t('control.view') },
        { mode: 'planner', label: t('toolbar.planner') },
        { mode: 'dashboard', label: t('dashboard.title') }
    ] as const;
    const singleBoard = !state.selectedPortfolioBoardId && state.portfolioBoards.length === 1 ? state.portfolioBoards[0] : null;
    return <nav className={`portfolio-view-toggle${state.portfolioBoards.length ? '' : ' hidden'}`} id="portfolioViewModeToggle" aria-label={t('toolbar.selectedProjectViewMode')}>
        {views.filter(({ mode }) => state.selectedPortfolioBoardId || mode === 'board' || mode === 'planner' || mode === 'roadmap').map(({ mode, label }) => {
            const active = viewMode === mode || mode === 'planner' && viewMode === 'calendar';
            return <button className={`btn${active ? ' active' : ''}`} type="button" key={mode} data-view-mode={mode}
                aria-pressed={active} onClick={() => setPortfolioViewMode(mode)}><WorkspaceIcon name={mode} />{label}</button>;
        })}
        {!state.selectedPortfolioBoardId && state.portfolioBoards.length > 0 && (
            singleBoard ? (
                <button
                    type="button"
                    className="btn-text toolbar-scope-shortcut"
                    onClick={() => selectPortfolioBoard(singleBoard.id)}
                >
                    {t('toolbar.openSingleProjectHint', { project: singleBoard.title || singleBoard.fileName })}
                </button>
            ) : (
                <span className="toolbar-scope-hint">{t('toolbar.selectProjectHint')}</span>
            )
        )}
    </nav>;
}

function ChipList({ state, expandedProducts, onProductToggle }: { state: ChipState; expandedProducts: Record<string, boolean>; onProductToggle: (key: string, open: boolean) => void }) {
    const { t } = useI18n();
    const { openProjectSettings } = portfolioActions;
    if (state.portfolioBoards.length === 0) {
        return <span className="empty-state-text">{t('toolbar.noProjectsLoaded')}</span>;
    }

    const renderBoard = (board: BoardRecord, grouped = false) => {
        const saveUi = getChipSaveUiState(state.projectSaveStateById.get(board.id), t);
        return (
            <span
                className={`portfolio-chip${state.selectedPortfolioBoardId === board.id ? ' active' : ''}`}
                key={board.id}
            >
                <button className="chip-link" type="button" title={board.title || board.fileName} data-action="select-board" data-board-id={board.id} aria-pressed={state.selectedPortfolioBoardId === board.id} onClick={(event) => { selectPortfolioBoard(board.id); const panel = event.currentTarget.closest<HTMLElement>('[popover]'); panel?.hidePopover(); }}>
                    {board.title || board.fileName}
                    {!isBoardWritableForIdentity(board, state.projectIdentityByBoardId) && <span className="chip-readonly-label"> ({t('toolbar.readOnly')})</span>}
                    {saveUi.text && <span className={`chip-save-state ${saveUi.status}`} title={saveUi.title}>{saveUi.status === 'saving' && <span className="save-spinner" aria-hidden="true" />} {saveUi.text}</span>}
                </button>
                <button className="chip-link chip-settings" type="button" data-action="project-settings" data-board-id={board.id}
                    aria-label={t('project.settingsFor', { name: board.title || board.fileName })} title={t('project.settings')}
                    aria-haspopup="dialog" onClick={() => { document.getElementById('projectPickerBtn')?.focus(); openProjectSettings(board.id); }}>
                    <WorkspaceIcon name="settings" />
                </button>
                {isBoardWritableForIdentity(board, state.projectIdentityByBoardId) && saveUi.canRetry && (
                    <button className="chip-link" type="button" title={t('toolbar.retrySave')} data-action="retry-save" data-board-id={board.id} onClick={() => retryPortfolioSave(board.id)}>{t('common.retry')}</button>
                )}
                <span className="chip-action-sep" aria-hidden="true" />
                <button className="chip-link chip-link-danger" type="button" aria-label={t('toolbar.removeProject')} title={`${t('toolbar.removeProject')} — ${t('toolbar.projectFolderKept')}`} data-action="remove-board" data-board-id={board.id} onClick={() => { void requestClosePortfolioBoard(board.id); }}>{grouped ? <WorkspaceIcon name="close" size={14} /> : t('toolbar.closeProject')}</button>
            </span>
        );
    };
    const groups: { key: string; product: string; boards: BoardRecord[] }[] = [];
    for (const board of state.portfolioBoards) {
        const product = board.data.extensions.project?.productName?.trim() || '';
        const key = product.toLowerCase();
        const group = product && groups.find((entry) => entry.product && entry.key === key);
        if (group) group.boards.push(board);
        else groups.push({ key: product ? key : board.id, product, boards: [board] });
    }
    return (
        <>
            <span className={`portfolio-chip${state.selectedPortfolioBoardId ? '' : ' active'}`}>
                <button className="chip-link" type="button" data-action="select-board" data-board-id="" aria-pressed={!state.selectedPortfolioBoardId} onClick={() => selectPortfolioBoard('')}>{t('toolbar.allProjects')}</button>
            </span>
            {groups.map((group) => group.product ? <ProductProjectMenu key={group.key} product={group.product}
                active={group.boards.some((board) => board.id === state.selectedPortfolioBoardId)} open={Boolean(expandedProducts[group.key])} onOpenChange={open => onProductToggle(group.key, open)}>
                {group.boards.map((board) => renderBoard(board, true))}
                <button type="button" className="product-create btn" onClick={() => { void createNewProject(group.product); }}>{t('header.newProject')}</button>
            </ProductProjectMenu> : group.boards.map((board) => renderBoard(board)))}
        </>
    );
}

function ProductProjectMenu({ product, active, children, open, onOpenChange }: { product: string; active: boolean; children: ReactNode; open: boolean; onOpenChange: (open: boolean) => void }) {
    return <details className={`product-project-menu${active ? ' active' : ''}`} open={open} onToggle={event => onOpenChange(event.currentTarget.open)}>
        <summary><span>{product}</span><span aria-hidden="true"><WorkspaceIcon name="chevronRight" /></span></summary>
        <div className="product-projects">{children}</div>
    </details>;
}

export function PortfolioToolbar() {
    const state = useAppStore(useShallow((state) => ({
        portfolioBoards: state.portfolioBoards,
        selectedPortfolioBoardId: state.selectedPortfolioBoardId,
        selectedPortfolioViewMode: state.selectedPortfolioViewMode
    })));
    const { t } = useI18n();
    return <section className="portfolio-toolbar" id="portfolioToolbar" aria-labelledby="portfolioToolbarTitle">
        <h2 className="sr-only" id="portfolioToolbarTitle">{t('toolbar.selectedProjectViewMode')}</h2>
        <ToolbarContent state={state} />
    </section>;
}

export function PortfolioProjectPicker() {
    const state = useAppStore(useShallow((state) => ({
        portfolioBoards: state.portfolioBoards,
        selectedPortfolioBoardId: state.selectedPortfolioBoardId,
        projectSaveStateById: state.projectSaveStateById,
        projectIdentityByBoardId: state.projectIdentityByBoardId,
    })));
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({});
    const panel = useRef<HTMLDivElement>(null);
    const selected = state.portfolioBoards.find((board) => board.id === state.selectedPortfolioBoardId);
    const label = formatProjectPickerLabel(selected, t('toolbar.allProjects'));
    const saveUi = selected && getChipSaveUiState(state.projectSaveStateById.get(selected.id), t);
    const attentionBoards = state.portfolioBoards
        .map((board) => ({ board, saveUi: getChipSaveUiState(state.projectSaveStateById.get(board.id), t) }))
        .filter(({ saveUi: ui }) => ['error', 'conflict', 'dirty', 'warning'].includes(ui.status));
    const otherAttentionBoards = attentionBoards.filter(({ board }) => board.id !== selected?.id);
    const worstAttention = otherAttentionBoards.find(({ saveUi: ui }) => ui.status === 'error')
        || otherAttentionBoards.find(({ saveUi: ui }) => ui.status === 'conflict')
        || otherAttentionBoards.find(({ saveUi: ui }) => ui.status === 'warning')
        || otherAttentionBoards[0];
    if (!state.portfolioBoards.length) return null;
    return <Popover.Root open={open} onOpenChange={setOpen}><div className="header-project-picker">
        <span className="toolbar-divider" aria-hidden="true" />
        <Popover.Trigger asChild><button id="projectPickerBtn" className="project-picker-trigger" type="button" data-project-count={state.portfolioBoards.length}
            aria-label={`${t('toolbar.projectSelection')}: ${label}`} title={label} aria-haspopup="dialog" aria-expanded={open}>
            <span>{label}</span><WorkspaceIcon name="chevronDown" />
        </button></Popover.Trigger>
        {saveUi?.text && <span className={`chip-save-state ${saveUi.status}`} title={saveUi.title} role={saveUi.status === 'error' || saveUi.status === 'conflict' ? 'alert' : 'status'}>{saveUi.status === 'saving' && <span className="save-spinner" aria-hidden="true" />}{saveUi.text}</span>}
        {worstAttention && (
            <button
                type="button"
                className={`header-attention-pill chip-save-state ${worstAttention.saveUi.status}`}
                role={worstAttention.saveUi.status === 'error' || worstAttention.saveUi.status === 'conflict' ? 'alert' : 'status'}
                title={otherAttentionBoards.map(({ board, saveUi: ui }) => `${board.title || board.fileName}: ${ui.text}`).join(' · ')}
                onClick={() => setOpen(true)}
            >
                <WorkspaceIcon name="alert" size={14} />
                <span>{otherAttentionBoards.length === 1
                    ? t('toolbar.attentionProjects', { count: 1 })
                    : t('toolbar.attentionProjectsPlural', { count: otherAttentionBoards.length })}</span>
            </button>
        )}
        <FloatingPanel ref={panel} align="start" className="project-picker-panel" id="portfolioBoardsChips" role="dialog" aria-label={t('toolbar.projectSelection')}
            onClick={(event) => { if ((event.target as Element).closest('button')) setOpen(false); }}
            onKeyDown={(event) => event.stopPropagation()}>
            {attentionBoards.length > 0 && (
                <section className="project-picker-attention" aria-label={t('toolbar.attentionHeading')}>
                    <div className="project-picker-attention-title">{t('toolbar.attentionHeading')}</div>
                    {attentionBoards.map(({ board, saveUi: ui }) => (
                        <div className="project-picker-attention-row" key={board.id}>
                            <button type="button" className="chip-link" onClick={() => selectPortfolioBoard(board.id)}>
                                <strong>{board.title || board.fileName}</strong>
                                <span className={`chip-save-state ${ui.status}`} title={ui.title}>{ui.text}</span>
                            </button>
                            {isBoardWritableForIdentity(board, state.projectIdentityByBoardId) && ui.canRetry && (
                                <button type="button" className="btn project-picker-retry-btn" onClick={() => retryPortfolioSave(board.id)}>{t('toolbar.retrySave')}</button>
                            )}
                        </div>
                    ))}
                </section>
            )}
            <ChipList state={state} expandedProducts={expandedProducts} onProductToggle={(key, open) => setExpandedProducts(current => current[key] === open ? current : { ...current, [key]: open })} />
            <div className="project-picker-footer-actions">
                <button type="button" className="btn" onClick={() => { void importPortfolioProjects(); }}><WorkspaceIcon name="folder" size={14} />{t('header.importProjects')}</button>
                <button type="button" className="btn" onClick={() => { void createNewProject(); }}><WorkspaceIcon name="plus" size={14} />{t('header.newProject')}</button>
            </div>
        </FloatingPanel>
    </div></Popover.Root>;
}

export function PortfolioBulkActions() {
    const state = useAppStore(useShallow((state) => ({
        portfolioBoards: state.portfolioBoards,
        selectedPortfolioBoardId: state.selectedPortfolioBoardId,
        selectedPortfolioViewMode: state.selectedPortfolioViewMode,
        portfolioBulkSelectionByBoardId: state.portfolioBulkSelectionByBoardId,
        portfolioTimelineSelection: state.portfolioTimelineSelection,
        projectIdentityByBoardId: state.projectIdentityByBoardId,
    })));
    const { boardId, selectedCount, showActions, hasExistingSprints } = getBulkViewModel(state);
    const { t } = useI18n();

    return (
        <div className={`portfolio-bulk-actions${showActions ? ' active' : ''}`} id="portfolioBulkActions">
            <div className="portfolio-bulk-actions-summary" id="portfolioBulkActionsSummary" role="status" aria-live="polite" aria-atomic="true">
                {selectedCount === 1
                    ? t('toolbar.tasksSelected', { count: selectedCount })
                    : t('toolbar.tasksSelectedPlural', { count: selectedCount })}
            </div>
            <div className="portfolio-bulk-actions-buttons">
                <button className="btn" type="button" id="portfolioBulkClearBtn" onClick={() => portfolioActions.clearPortfolioBulkSelection(boardId)}>{t('common.clear')}</button>
                <button
                    className={`btn${showActions && hasExistingSprints ? '' : ' hidden'}`}
                    type="button"
                    id="portfolioBulkAssignSprintBtn"
                    disabled={selectedCount === 0 || !hasExistingSprints}
                    onClick={() => openAssignSprintFromSelection(boardId)}
                >{t('toolbar.addToExistingSprint')}</button>
                <button
                    className="btn btn-primary"
                    type="button"
                    id="portfolioBulkCreateSprintBtn"
                    disabled={selectedCount === 0}
                    onClick={() => openCreateSprintFromSelection(boardId)}
                >{t('toolbar.createSprint')}</button>
            </div>
        </div>
    );
}
