// Historical preview selection and restoration.

import type { BoardMutationContext } from './changePipeline';
import type { TaskActions } from './taskCommands';
import { TIMELINE_EXTENSION_KEY } from '@/domain/constants';

import { createBoardStateSnapshot } from '@/domain/serialize';
import { getBoardExtensionsObject } from '@/domain/extensions';
import { cloneSerializable } from '@/domain/serializable';
import { retainControlContext } from '@/domain/controlHistory';
import { getBoardTimelineData, recordBoardRestoreTimelineEvent } from '@/domain/timeline';
import { operationEnd, operationTrigger, restoreImpact } from '@/domain/timelineActivity';
import { getCurrentLanguage, translateCurrent as t } from '@/shared/i18n';
import { describeTimelineEvent } from '../timeline/timelineEventText';
import { formatDateTime } from '@/domain/calendar';

import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';
import { getSelectedPortfolioTimelineView } from '@/features/portfolio/queries/portfolioTimelineViews';

export function createTimelineActions(
    { getState, commitState, getBoardRecord, notifyPortfolioMutationUnavailable, runPortfolioBoardMutation, confirm, projectActor }: BoardMutationContext,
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
        if (!Number.isInteger(eventIndex) || !timeline.events[0].snapshot?.board) return;
        const nextIndex = operationEnd(timeline.events, Math.max(0, Math.min(maxIndex, Number(eventIndex))));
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

    async function restorePortfolioTimelineSelection(): Promise<boolean> {
        const view = getSelectedPortfolioTimelineView(getState());
        if (!view?.isPreview || !view.projectedBoard || !view.selectedEvent || !view.timeline?.events[0].snapshot?.board) return false;
        if (!isBoardWritableForIdentity(view.boardRecord, getState().projectIdentityByBoardId)) {
            notifyPortfolioMutationUnavailable(view.boardRecord.id);
            return false;
        }
        const events = view.timeline.events;
        let position = 0;
        for (let i = 0; i <= view.selectedIndex!; i = operationEnd(events, i) + 1) position++;
        const impact = restoreImpact(view.boardRecord.data, view.projectedBoard);
        const language = getCurrentLanguage();
        const actorId = projectActor(view.boardRecord.id)?.id;
        const message = t('timeline.confirm', { ...impact, board: view.boardRecord.title,
            date: formatDateTime(view.selectedEvent.at, language === 'pt' ? 'pt-PT' : 'en'),
            summary: describeTimelineEvent(operationTrigger(events, view.selectedIndex!), language), position });
        if (!await confirm(message + (impact.closed ? `\n\n${t('timeline.closed', impact)}` : ''), {
            title: t('timeline.restoreState'), confirmLabel: t('timeline.restoreState')
        })) return false;
        const latest = getSelectedPortfolioTimelineView(getState());
        if (latest?.boardRecord.data !== view.boardRecord.data || latest.selectedEvent?.id !== view.selectedEvent.id
            || projectActor(view.boardRecord.id)?.id !== actorId) return false;
        closeTaskDetail();
        closeTaskEditor();
        return runPortfolioBoardMutation(view.boardRecord.id, (_, draft) => {
            const current = draft.data;
            const conversations = cloneSerializable(draft.data.extensions.conversations);
            // Transfers are receipts of what really happened: a restore never forgets them.
            const transfers = cloneSerializable(current.extensions.projectTransfers);
            draft.data = createBoardStateSnapshot(view.projectedBoard);
            if (transfers) draft.data.extensions.projectTransfers = transfers;
            retainControlContext(draft.data, current);
            if (conversations) draft.data.extensions.conversations = conversations;
            getBoardExtensionsObject(draft.data, { create: true })[TIMELINE_EXTENSION_KEY] = current.extensions.timeline;
            recordBoardRestoreTimelineEvent(draft.data, view.selectedEvent);
            return true;
        }, { allowHistorical: true });
    }
    return {
        clearPortfolioTimelineSelection,
        setPortfolioTimelineSelection,
        movePortfolioTimelineToLatest,
        restorePortfolioTimelineSelection,
    };
}
