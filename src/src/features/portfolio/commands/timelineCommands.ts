// Historical preview selection and restoration.

import type { BoardMutationContext } from './changePipeline';
import type { TaskActions } from './taskCommands';
import { TIMELINE_EXTENSION_KEY } from '@/domain/constants';

import { createBoardStateSnapshot } from '@/domain/serialize';
import { getBoardExtensionsObject } from '@/domain/extensions';
import { cloneSerializable } from '@/domain/serializable';
import { retainControlContext } from '@/domain/controlHistory';
import { getBoardTimelineData, recordBoardRestoreTimelineEvent } from '@/domain/timeline';

import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';
import { getSelectedPortfolioTimelineView } from '@/features/portfolio/queries/portfolioTimelineViews';

export function createTimelineActions(
    { getState, commitState, getBoardRecord, notifyPortfolioMutationUnavailable, runPortfolioBoardMutation }: BoardMutationContext,
    { closeTaskDetail, closeTaskEditor }: Pick<TaskActions, 'closeTaskDetail' | 'closeTaskEditor'>
) {
    function clearPortfolioTimelineSelection(options: { keepModals?: boolean } = {}) {
        commitState({ portfolioTimelineSelection: { boardId: '', eventIndex: null } });
        if (options.keepModals !== true) {
            closeTaskDetail();
            closeTaskEditor();
        }
    }

    function setPortfolioTimelineSelection(boardId: string, eventIndex: unknown) {
        const boardRecord = getBoardRecord(boardId);
        const timeline = getBoardTimelineData(boardRecord?.data);
        if (!boardRecord || !timeline || timeline.events.length === 0) {
            clearPortfolioTimelineSelection();
            return;
        }

        const maxIndex = timeline.events.length - 1;
        const nextIndex = Math.max(0, Math.min(maxIndex, Number(eventIndex)));
        commitState({ portfolioTimelineSelection: { boardId, eventIndex: nextIndex } });
        closeTaskDetail();
        closeTaskEditor();
    }

    function movePortfolioTimelineToLatest(boardId = getState().selectedPortfolioBoardId) {
        if (!boardId) {
            clearPortfolioTimelineSelection();
            return;
        }
        const boardRecord = getBoardRecord(boardId);
        const timeline = getBoardTimelineData(boardRecord?.data);
        if (!timeline || timeline.events.length === 0) {
            clearPortfolioTimelineSelection();
            return;
        }

        commitState({ portfolioTimelineSelection: { boardId, eventIndex: timeline.events.length - 1 } });
        closeTaskDetail();
        closeTaskEditor();
    }

    function setPortfolioTimelineExpanded(boardId: string, expanded: boolean) {
        if (!boardId) return;
        commitState({ portfolioTimelineExpandedByBoardId: {
            ...getState().portfolioTimelineExpandedByBoardId, [boardId]: Boolean(expanded)
        } });
    }

    async function restorePortfolioTimelineSelection(): Promise<boolean> {
        const view = getSelectedPortfolioTimelineView(getState());
        if (!view?.boardRecord || !view.projectedBoard) return false;
        if (!isBoardWritableForIdentity(view.boardRecord, getState().projectIdentityByBoardId)) {
            notifyPortfolioMutationUnavailable(view.boardRecord.id);
            return false;
        }
        const currentTimeline = getBoardTimelineData(view.boardRecord.data);
        if (!currentTimeline) return false;
        closeTaskDetail();
        closeTaskEditor();
        return runPortfolioBoardMutation(view.boardRecord.id, (_, draft) => {
            const current = draft.data;
            const conversations = cloneSerializable(draft.data.extensions.conversations);
            // Transfers are receipts of what really happened: a restore never forgets them.
            const transfers = cloneSerializable(current.extensions.projectTransfers);
            draft.data = createBoardStateSnapshot(view.projectedBoard);
            if (transfers) draft.data.extensions.projectTransfers = transfers;
            if (current.extensions.projectStorage) retainControlContext(draft.data, current);
            if (conversations) draft.data.extensions.conversations = conversations;
            getBoardExtensionsObject(draft.data, { create: true })[TIMELINE_EXTENSION_KEY] = cloneSerializable(currentTimeline);
            recordBoardRestoreTimelineEvent(draft.data, view.selectedEvent);
            return true;
        }, { allowHistorical: true });
    }
    return {
        clearPortfolioTimelineSelection,
        setPortfolioTimelineSelection,
        movePortfolioTimelineToLatest,
        setPortfolioTimelineExpanded,
        restorePortfolioTimelineSelection,
    };
}
