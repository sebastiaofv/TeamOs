import type { WorkflowKind } from '@/domain/types';
import { useAppStore } from '@/features/portfolio/state/store';
import { getSelectedPortfolioTimelineView } from '@/features/portfolio/queries/portfolioTimelineViews';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { getWorkflow } from '@/domain/workflow';
import { hiddenBoardStates } from '@/domain/boardView';
import { useI18n } from '@/shared/i18n';
import { useShallow } from 'zustand/react/shallow';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';

export function BoardColumnOptions({ mode }: { mode: WorkflowKind }) {
    const state = useAppStore(useShallow((value) => ({ portfolioBoards: value.portfolioBoards, selectedPortfolioBoardId: value.selectedPortfolioBoardId,
        selectedPortfolioViewMode: value.selectedPortfolioViewMode, portfolioTimelineSelection: value.portfolioTimelineSelection,
        projectIdentityByBoardId: value.projectIdentityByBoardId })));
    const { t } = useI18n();
    const hidden = state.selectedPortfolioViewMode !== 'board' || !state.selectedPortfolioBoardId;
    const { setPortfolioBoardColumnVisibility } = portfolioActions;
    const board = state.portfolioBoards.find((record) => record.id === state.selectedPortfolioBoardId);
    if (hidden || !board) return null;
    const preview = getSelectedPortfolioTimelineView(state);
    const data = preview?.isPreview ? preview.projectedBoard || board.data : board.data;
    const hiddenIds = hiddenBoardStates(data, mode);
    const canEdit = isBoardWritableForIdentity(board, state.projectIdentityByBoardId) && !preview?.isPreview;
    const states = getWorkflow(data, mode).states;
    const hasHidden = states.some((item) => hiddenIds.has(item.id));
    const resetColumns = async () => {
        for (const item of states) {
            if (hiddenIds.has(item.id)) await setPortfolioBoardColumnVisibility(board.id, item.id, true, mode);
        }
    };
    return <fieldset className="board-column-options">
        <div className="board-column-options-head">
            <legend>{t('board.columns')}</legend>
            <span className="filter-scope-pill is-shared">{t('toolbar.scopeShared')}</span>
            {canEdit && hasHidden && <button type="button" className="btn-text" onClick={() => void resetColumns()}>{t('toolbar.resetColumns')}</button>}
        </div>
        <div>
            <p>{t('board.columnsHint')}</p>
            {states.map((item) => <label key={item.id}>
                <input type="checkbox" checked={!hiddenIds.has(item.id)} disabled={!canEdit} onChange={(event) => void setPortfolioBoardColumnVisibility(board.id, item.id, event.target.checked, mode)} />
                <span>{item.name}</span>
            </label>)}
        </div>
    </fieldset>;
}
