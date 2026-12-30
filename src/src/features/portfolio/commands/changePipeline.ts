// Deep change pipeline: owns workitem/board mutation execution, review builders,
// functional acceptance prompting, hierarchy automation cascades, per-session
// transfer locks, validation, store publication, and persistence handoff.

import type { WorkitemReview } from '@/app/types';
import { closeDialog, openDialog } from '@/app/overlays/dialogs';
import { showAlert, showChoice, showConfirm, showPrompt, type ConfirmOptions } from '@/app/overlays/appMessages';
import { validateBoardData } from '@/domain/board';
import { cloneBoardCurrentState } from '@/domain/boardMutation';
import { applyHierarchyAutomations, automationEffectKey, type AutomationEffect } from '@/domain/hierarchyAutomations';
import { ControlError } from '@/domain/projectControl';
import { assertUniqueProjectAcronym, isValidProjectAcronym, ProjectDataError } from '@/domain/projectData';
import { serializeBoardDataFromObject } from '@/domain/serialize';
import { workitemLabel } from '@/domain/taskIdentity';
import { appendTimelineEvent, captureTaskTimelineSnapshot, getBoardTimelineData, recordTaskTimelineEvent } from '@/domain/timeline';
import type { BoardData, Task } from '@/domain/types';
import { getWorkflow } from '@/domain/workflow';
import { assertAcceptance, assertWorkitemTransition, workitemType, WorkitemError } from '@/domain/workitems';
import { isBoardWritableForIdentity, isProjectReaderBinding, resolveProjectActor } from '@/features/portfolio/projects/projectIdentityModel';
import { isBoardInHistoricalPreview } from '@/features/portfolio/queries/portfolioTimelineViews';
import { canEditProjectWorkitems, projectAccessBlockers } from '@/features/portfolio/queries/projectAccess';
import { useAppStore, type AppStore } from '@/features/portfolio/state/store';
import type { BoardRecord, DialogName } from '@/features/portfolio/types';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { translateCurrent as t } from '@/shared/i18n';
import { applyWorkitemChange } from './workitemChanges';

export function workitemReviewRow(task: Task, field: string, from: string, to: string): WorkitemReview['rows'][number] {
    return { id: workitemLabel(task), type: workitemType(task), title: task.title, field, from, to };
}

export function statusName(data: BoardData, task: Task): string {
    return getWorkflow(data, task).states.find((state) => state.id === task.status)?.name || task.status;
}

export const reviewDecision = (id: string, label: string) => ({
    id,
    label,
    options: [
        { value: 'advance', label: t('automations.applyChange') },
        { value: 'keep', label: t('automations.keepCurrent') }
    ]
});

/** Shared completion validation and author confirmation for edits and transfers. */
export async function requestWorkitemAcceptance(
    data: BoardData,
    task: Task,
    prompt: NonNullable<BoardMutationOptions['prompt']>,
    selectedAuthor?: string,
    previousStatus?: string
): Promise<string | null> {
    assertAcceptance(data, task);
    const author = await prompt(
        t(selectedAuthor ? 'workitems.acceptAsQuestion' : 'workitems.acceptQuestion', { id: workitemLabel(task), title: task.title, author: selectedAuthor || '' })
        + (task.acceptanceCriteria ? `\n\n${task.acceptanceCriteria}` : task.expectedResult ? `\n\n${task.expectedResult}` : ''),
        selectedAuthor || '',
        {
            title: t('workitems.acceptance'),
            confirmLabel: t('workitems.accept'),
            required: true,
            readOnly: Boolean(selectedAuthor),
            workitems: { rows: [workitemReviewRow(task, t('task.status'), previousStatus || statusName(data, task), statusName(data, task))] }
        }
    );
    if (author === null) return null;
    if (!author.trim()) throw new WorkitemError('author');
    return selectedAuthor || author.trim();
}

/** One review for all possible cascades, followed by evaluation using only actual
 * decisions. Rejecting the review keeps the original child action intact. */
export function resolveHierarchyAutomations(
    data: BoardData,
    previous: BoardData,
    confirm: (text: string, options?: ConfirmOptions) => unknown
) {
    const previousTasks = new Map(previous.board.tasks.map((task) => [task.id, task]));
    const closures = new Set(previous.extensions.sprintResults?.closures.map((entry) => entry.sprintId));
    const hasNewClosure = data.extensions.sprintResults?.closures.some((entry) => !closures.has(entry.sprintId));
    if (!hasNewClosure && data.board.tasks.length === previous.board.tasks.length && data.board.tasks.every((task) => {
        const before = previousTasks.get(task.id);
        return before && before.status === task.status && before.parentId === task.parentId;
    })) return;

    const preview = applyHierarchyAutomations(cloneBoardCurrentState(data), previous, () => true);
    const rejectedPreview = preview.some((effect) => effect.mode === 'confirm')
        ? applyHierarchyAutomations(cloneBoardCurrentState(data), previous, () => false)
        : [];
    const proposals = [...new Map(
        [...preview, ...rejectedPreview]
            .filter((effect) => effect.mode === 'confirm' && effect.outcome !== 'blocked')
            .map((effect) => [automationEffectKey(effect), effect])
    ).values()];
    const reviewed = new Set(proposals.map(automationEffectKey));
    const state = (id: number, status: string) =>
        getWorkflow(data, data.board.tasks.find((task) => task.id === id)).states.find((entry) => entry.id === status)?.name || status;
    const rules = [...new Set(proposals.map((effect) => effect.rule))];

    const review = () => confirm(t('automations.reviewHelp'), {
        title: t('automations.reviewTitle'),
        cancelLabel: t('automations.keepAll'),
        workitems: {
            countSelection: true,
            rules: rules.map((rule) => ({ name: t(`automations.${rule}.name`), description: t(`automations.${rule}.description`) })),
            rows: [...new Set(proposals.map((effect) => effect.parentId))].map((parentId) => {
                const task = data.board.tasks.find((entry) => entry.id === parentId)!;
                const alternatives = proposals.filter((effect) => effect.parentId === parentId);
                return {
                    id: workitemLabel(task),
                    type: workitemType(task),
                    title: task.title,
                    field: t('task.status'),
                    from: state(task.id, task.status),
                    to: [...new Set(alternatives.map((effect) => state(task.id, effect.to)))].join(' / '),
                    selectionId: automationEffectKey(alternatives[0]),
                    selectionIds: alternatives.map(automationEffectKey),
                    rule: rules.length > 1 ? [...new Set(alternatives.map((effect) => t(`automations.${effect.rule}.name`)))].join(' / ') : undefined
                };
            })
        },
        selections: proposals.map((effect) => reviewDecision(
            automationEffectKey(effect),
            workitemLabel(data.board.tasks.find((entry) => entry.id === effect.parentId)!)
        ))
    });

    const notifyBlocked = (effects: AutomationEffect[]) => confirm(t('automations.blockedHelp'), {
        title: t('automations.reviewTitle'),
        informational: true,
        workitems: {
            rules: [...new Set(effects.map((effect) => effect.rule))].map((rule) => ({ name: t(`automations.${rule}.name`), description: t(`automations.${rule}.description`) })),
            rows: effects.map((effect) => {
                const task = data.board.tasks.find((entry) => entry.id === effect.parentId)!;
                return {
                    id: workitemLabel(task),
                    type: workitemType(task),
                    title: task.title,
                    field: t('task.status'),
                    from: state(task.id, effect.from),
                    to: state(task.id, effect.to),
                    rule: t(`automations.${effect.rule}.name`),
                    reason: t('automations.blockedReason')
                };
            })
        }
    });

    const apply = (decision: unknown) => {
        const before = cloneBoardCurrentState(data);
        const effects = applyHierarchyAutomations(data, previous, (effect) => {
            const key = automationEffectKey(effect);
            if (!reviewed.has(key)) return undefined;
            return decision === true || Boolean(decision && typeof decision === 'object' && (decision as Record<string, unknown>)[key] === 'advance');
        });
        for (const effect of effects) {
            const summary = t(`automations.history.${effect.outcome}`, {
                rule: t(`automations.${effect.rule}.name`),
                from: state(effect.parentId, effect.from),
                to: state(effect.parentId, effect.to)
            });
            const meta = {
                automatic: true,
                automationRule: effect.rule,
                automationOutcome: effect.outcome,
                causeTaskId: effect.taskId,
                cause: summary,
                proposedStatus: effect.to,
                previousStatus: effect.from
            };
            if (effect.outcome === 'rejected' || effect.outcome === 'blocked') {
                appendTimelineEvent(data, { kind: `task.automation.${effect.outcome}`, entityType: 'task', entityId: String(effect.parentId), summary, meta });
            } else {
                const event = recordTaskTimelineEvent(data, captureTaskTimelineSnapshot(before, effect.parentId), captureTaskTimelineSnapshot(data, effect.parentId));
                if (event) { event.meta = { ...event.meta, ...meta }; event.summary = summary; }
            }
        }
        const blocked = effects.filter((effect) => effect.outcome === 'blocked');
        if (blocked.length) return notifyBlocked(blocked);
    };

    if (proposals.length) return Promise.resolve(review()).then(apply);
    const result = apply(true);
    if (result) return Promise.resolve(result).then(() => {});
}

/** The same document check the save performs, before anything is published or
 * written to recovery storage. A restore replaces the project with an earlier
 * accepted version, so only the document check applies to it. */
export function assertPublishable(next: BoardData, previous: BoardData): void {
    validateBoardData(serializeBoardDataFromObject(next, { reuseTimeline: true }));
    const firstEvent = previous.extensions.timeline?.events.length || 0;
    if (!next.extensions.timeline?.events.slice(firstEvent).some((event) => event.kind === 'board.restored')) {
        assertWorkitemTransition(next, previous);
        const nextAcronym = next.extensions.project?.acronym;
        if (nextAcronym !== undefined && nextAcronym !== previous.extensions.project?.acronym && !isValidProjectAcronym(nextAcronym)) {
            throw new ProjectDataError('acronym');
        }
    }
}

export type BoardMutator = (data: BoardData, draft: BoardRecord) => boolean;
export type TaskMutator = (task: Task, draft: BoardRecord) => boolean;

export type BoardMutationOptions = {
    store?: AppStore;
    enqueueSave?: (boardRecord: BoardRecord | null) => Promise<unknown>;
    markDirty?: (boardId: string) => unknown;
    closeDialogFn?: (name?: DialogName) => void;
    openDialogFn?: typeof openDialog;
    alert?: (text: string, options?: { title?: string; workitems?: WorkitemReview }) => unknown;
    confirm?: (text: string, options?: ConfirmOptions) => unknown;
    choose?: typeof showChoice;
    prompt?: typeof showPrompt;
    onBoardChanged?: (boardId: string) => void;
};

type MutationOptions = { allowHistorical?: boolean; confirmSprintAllocation?: boolean; onMutated?: () => void; onCommitted?: () => void };

export function createBoardMutationContext({
    store = useAppStore,
    enqueueSave = projectStorage.enqueueSave,
    markDirty = projectStorage.markDirty,
    closeDialogFn = closeDialog,
    openDialogFn = openDialog,
    alert = showAlert,
    confirm = showConfirm,
    choose = showChoice,
    prompt = showPrompt,
    onBoardChanged = () => {}
}: BoardMutationOptions = {}) {
    const getState = store.getState;
    const commitState = store.setState;
    const lockedTransfers = new Set<string>();

    const getBoardRecord = (boardId: string): BoardRecord | null =>
        getState().portfolioBoards.find((board) => board.id === boardId) || null;

    const isTransferLocked = (boardId: string) => lockedTransfers.has(boardId);

    function lockTransfers(ids: string[]): () => void {
        if (ids.some((id) => lockedTransfers.has(id))) throw new Error('Transfer already running.');
        ids.forEach((id) => lockedTransfers.add(id));
        return () => ids.forEach((id) => lockedTransfers.delete(id));
    }

    function findPortfolioTaskSource(boardId: string, taskId: unknown): { boardRecord: BoardRecord; taskIndex: number; task: Task } | null {
        const boardRecord = getBoardRecord(boardId);
        if (!boardRecord) return null;
        const taskIndex = boardRecord.data.board.tasks.findIndex((task) => Number(task.id) === Number(taskId));
        return taskIndex < 0 ? null : { boardRecord, taskIndex, task: boardRecord.data.board.tasks[taskIndex] };
    }

    function projectActor(boardId: string) {
        const state = getState();
        return resolveProjectActor(state.portfolioBoards, state.projectIdentityByBoardId, boardId);
    }

    function isPortfolioBoardMutable(boardId: string): boolean {
        return isBoardWritableForIdentity(getBoardRecord(boardId), getState().projectIdentityByBoardId);
    }

    function canUsePortfolioTaskMutations(boardId: string, allowHistorical = false): boolean {
        const blockers = projectAccessBlockers(getState(), boardId, { transferLocked: isTransferLocked(boardId) });
        return canEditProjectWorkitems(allowHistorical ? blockers.filter((blocker) => blocker !== 'history') : blockers);
    }

    function notifyPortfolioMutationUnavailable(boardId: string): void {
        const state = getState();
        alert(isBoardInHistoricalPreview(state, boardId)
            ? t('messages.readOnlyHistorical')
            : isProjectReaderBinding(state.projectIdentityByBoardId, boardId) && getBoardRecord(boardId)?.handle
                ? t('messages.readOnlyReader')
                : t('messages.readOnlyProject'));
    }

    /** Single publication seam shared by ordinary mutations and cross-project transfers. */
    function publishPreparedBoard(
        boardId: string,
        data: BoardData,
        { checkTransitions = false, annotateActor = true }: { checkTransitions?: boolean; annotateActor?: boolean } = {}
    ): void {
        const previous = getBoardRecord(boardId);
        const firstEvent = previous?.data.extensions.timeline?.events.length || 0;
        const actor = projectActor(boardId);
        const added = data.extensions.timeline?.events.slice(firstEvent).filter(event => event.kind !== 'board.baseline') || [];
        for (const event of added) {
            event.meta = { ...event.meta, origin: 'manual', operationId: added[0].meta?.operationId || added[0].id };
            if (actor && (annotateActor || event.kind === 'board.restored')) {
                event.meta.author ||= actor.name;
                event.meta.memberId ||= actor.id;
            }
        }
        if (checkTransitions && previous) assertPublishable(data, previous.data);
        else validateBoardData(data);
        if (previous && data.extensions.project && data.extensions.project.acronym !== previous.data.extensions.project?.acronym) {
            assertUniqueProjectAcronym(
                data.extensions.project,
                getState().portfolioBoards.filter((board) => board.id !== boardId).flatMap((board) => board.data.extensions.project ? [board.data.extensions.project] : [])
            );
        }
        const state = getState();
        const timeline = getBoardTimelineData(data);
        const pinLatest = state.selectedPortfolioBoardId === boardId || state.portfolioTimelineSelection.boardId === boardId;
        commitState({
            portfolioBoards: state.portfolioBoards.map((board) => board.id === boardId ? { ...board, data, title: data.board.settings.title } : board),
            ...(pinLatest ? { portfolioTimelineSelection: { boardId, eventIndex: (timeline?.events.length || 1) - 1 } } : {})
        });
        markDirty(boardId);
        onBoardChanged(boardId);
    }

    async function runMutation(
        boardId: string,
        mutator: BoardMutator,
        { allowHistorical = false, confirmSprintAllocation = true, onMutated = () => {}, onCommitted = () => {} }: MutationOptions = {},
        taskId?: number
    ): Promise<boolean> {
        const current = getBoardRecord(boardId);
        if (!current) return false;
        const actor = projectActor(boardId);
        const canApply = () => canUsePortfolioTaskMutations(boardId, allowHistorical) && projectActor(boardId)?.id === actor?.id;
        if (!canApply()) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        const publish = async (draft: BoardRecord) => {
            publishPreparedBoard(boardId, draft.data, { checkTransitions: true, annotateActor: false });
            onMutated();
            const saved = Boolean(await enqueueSave(getBoardRecord(boardId)));
            if (!saved) return false;
            onCommitted();
            return true;
        };
        try {
            return await applyWorkitemChange(current, mutator, {
                actor,
                taskId,
                confirmSprintAllocation,
                isCurrent: () => getBoardRecord(boardId)?.data === current.data && canApply(),
                alert,
                confirm,
                prompt,
                publish
            });
        } catch (error) {
            alert(
                error instanceof ControlError ? t(`control.${error.code}`)
                    : error instanceof WorkitemError ? t(`workitems.error.${error.code}`)
                        : error instanceof ProjectDataError ? t(`project.error.${error.code}`)
                            : t('messages.portfolioUpdateFailed', { error: (error as Error).message })
            );
            return false;
        }
    }

    function runPortfolioBoardMutation(boardId: string, mutator: BoardMutator, options: MutationOptions = {}) {
        return runMutation(boardId, mutator, options);
    }

    function runPortfolioTaskMutation(boardId: string, taskId: unknown, mutator: TaskMutator, options: MutationOptions = {}): Promise<boolean> | false {
        if (!findPortfolioTaskSource(boardId, taskId)) return false;
        return runMutation(boardId, (data, draft) => {
            const task = data.board.tasks.find((entry) => entry.id === Number(taskId))!;
            return mutator(task, draft);
        }, options, Number(taskId));
    }

    return {
        getState,
        commitState,
        getBoardRecord,
        projectActor,
        findPortfolioTaskSource,
        isPortfolioBoardMutable,
        canUsePortfolioTaskMutations,
        notifyPortfolioMutationUnavailable,
        isTransferLocked,
        lockTransfers,
        publishPreparedBoard,
        runPortfolioBoardMutation,
        runPortfolioTaskMutation,
        alert,
        confirm,
        choose,
        prompt,
        closeDialogFn,
        openDialogFn,
        enqueueSave,
        markDirty,
        onBoardChanged
    };
}

export type BoardMutationContext = ReturnType<typeof createBoardMutationContext>;
