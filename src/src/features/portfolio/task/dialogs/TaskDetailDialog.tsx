import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { buildTaskDetailViewModel } from '@/features/portfolio/commands/taskViewModels';
import { useProjectHistory } from '@/features/portfolio/hooks/useProjectHistory';
import { DetailSaveStatus, SaveIndicator } from '@/features/portfolio/projects/ProjectSaveStatus';
import { TaskTransferMenu } from '../TaskTransferMenu';
import { workitemLabelFor } from '@/domain/taskIdentity';
import { WorkitemTypeBadge } from '@/features/portfolio/task/WorkitemTypeBadge';
import { WorkitemHierarchy, WorkitemLineage } from './WorkitemHierarchy';
import { getWorkflow } from '@/domain/workflow';
import { WorkflowStateBadge } from '@/features/portfolio/task/WorkflowStateBadge';
import { isPlanningUnit, workitemType } from '@/domain/workitems';
import * as Dialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { TaskDetailFields, TaskDetailViewModel } from '@/features/portfolio/types';
import { useAppStore } from '@/features/portfolio/state/store';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { useReturnFocus } from '@/shared/ui/dialogs/useReturnFocus';
import { keepOpenOnUndoToast } from '@/shared/ui/dialogs/keepOpenOnUndoToast';
import { escapeAnswersAppMessage } from '@/shared/ui/dialogs/escapeAnswersAppMessage';
import { useI18n, type TranslationKey } from '@/shared/i18n';
import { TaskProperties } from './TaskProperties';
import { TaskConversation } from './TaskConversation';
import { TaskPullRequestLinks } from './PullRequestLinks';
import { TaskHistory } from './TaskHistory';
import { TaskAttachments } from './TaskAttachments';
import { TaskRelations } from '@/features/portfolio/task/dialogs/TaskRelations';
import { FormattedText } from '@/shared/ui/FormattedText';

const FIELD_ROWS: { label: TranslationKey; id: string; key: keyof TaskDetailFields }[] = [
    { label: 'task.responsible', id: 'detailResponsible', key: 'responsible' },
    { label: 'task.assignees', id: 'detailAssignees', key: 'assignees' },
    { label: 'task.tags', id: 'detailTags', key: 'tags' },
    { label: 'task.blocked', id: 'detailBlocked', key: 'blocked' },
    { label: 'task.blocker', id: 'detailBlockerReason', key: 'blockerReason' },
    { label: 'task.priority', id: 'detailPriority', key: 'priority' },
    { label: 'task.effort', id: 'detailEffort', key: 'effort' },
    { label: 'task.storyPoints', id: 'detailStoryPoints', key: 'storyPoints' },
    { label: 'task.status', id: 'detailStatus', key: 'status' },
    { label: 'task.created', id: 'detailCreatedAt', key: 'createdAt' },
    { label: 'task.updated', id: 'detailUpdatedAt', key: 'updatedAt' },
    { label: 'task.due', id: 'detailDueDate', key: 'dueDate' },
    { label: 'task.phase', id: 'detailPhase', key: 'phase' },
    { label: 'task.milestone', id: 'detailMilestone', key: 'milestone' },
    { label: 'task.sprint', id: 'detailSprint', key: 'sprint' }
];

export function TaskDetailDialog() {
    const { closeTaskDetail, editPortfolioTask } = portfolioActions;
    const open = useAppStore((s) => s.activeDialog === 'taskDetail');
    const initialVm = useAppStore((s) => (s.activeDialog === 'taskDetail' ? s.dialogProps as TaskDetailViewModel : null));
    const boards = useAppStore((state) => state.portfolioBoards);
    const unavailable = useAppStore((state) => state.unloadedRelationSources);
    // Disk saves can replace embedded attachments with references, and lazy
    // history hydration changes the projection without a user mutation.
    const vm = useMemo(() => {
        if (!initialVm || initialVm.historyEventIndex !== undefined) return initialVm;
        const boardRecord = boards.find((board) => board.id === initialVm.boardId);
        const taskIndex = boardRecord?.data.board.tasks.findIndex((task) => task.id === initialVm.taskId) ?? -1;
        if (!boardRecord || taskIndex < 0 || boardRecord.data === initialVm.sourceBoardData) return initialVm;
        return buildTaskDetailViewModel({ boardRecord, boardData: boardRecord.data, taskIndex, task: boardRecord.data.board.tasks[taskIndex] }, initialVm.taskId, initialVm.readOnly, undefined, boards, unavailable.flatMap((entry) => entry.relations));
    }, [initialVm, boards, unavailable]);
    const returnFocus = useReturnFocus();
    const bodyRef = useRef<HTMLDivElement>(null);
    const { t } = useI18n();

    useLayoutEffect(() => {
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
    }, [vm?.boardId, vm?.taskId, vm?.historyEventIndex]);

    return (
        <Dialog.Root open={open} onOpenChange={(next) => { if (!next) closeTaskDetail(); }}>
            <Dialog.Portal>
                <Dialog.Overlay className="modal active" id="taskDetailModal">
                    <Dialog.Content
                        className="modal-content workitem-modal"
                        aria-describedby={undefined}
                        onPointerDownOutside={keepOpenOnUndoToast}
                        onEscapeKeyDown={escapeAnswersAppMessage}
                        {...returnFocus}
                    >
                        <div className="modal-header workitem-modal-header">
                            <div className="workitem-heading">
                                <div className="workitem-eyebrow">{vm && <><WorkitemTypeBadge type={workitemType(vm.sourceBoardData.board.tasks.find((task) => task.id === vm.taskId) || {})} /><span className="workitem-eyebrow-id">{workitemLabelFor(vm.sourceBoardData, vm.taskId)}</span><span className="workitem-project" title={vm.sourceBoardData.board.settings.title}>{vm.sourceBoardData.board.settings.title}</span></>}</div>
                                <Dialog.Title className="workitem-title" id="detailTitle">{vm?.fields.title}</Dialog.Title>
                            </div>
                            <div className="workitem-header-actions">{vm && <SaveIndicator boardId={vm.boardId} />}{vm && <TaskTransferMenu boardId={vm.boardId} taskId={vm.taskId} allowDelete={!vm.readOnly} historical={vm.history?.historicalIndex !== undefined} />}{vm?.readOnly && <span className="workitem-readonly">{t('toolbar.readOnly')}</span>}
                                <Dialog.Close className="modal-close" id="taskDetailModalCloseBtn" aria-label={t('common.close')} title={t('common.close')}><WorkspaceIcon name="close" /></Dialog.Close>
                            </div>
                        </div>
                        <div className="modal-body" ref={bodyRef}>
                            {vm && <TaskDetailContent vm={vm} />}
                        </div>
                        <div className="modal-footer workitem-detail-footer">
                            {vm && !vm.readOnly && <DetailSaveStatus boardId={vm.boardId} />}
                            <div className="modal-footer-actions">
                                <Dialog.Close className="btn" id="taskDetailModalFooterCloseBtn">{t('common.close')}</Dialog.Close>
                                {vm && !vm.readOnly && <button className="btn btn-primary" id="taskDetailEditBtn" type="button" onClick={() => editPortfolioTask(vm.boardId, vm.taskId)}>{t('task.editFull')}</button>}
                            </div>
                        </div>
                    </Dialog.Content>
                </Dialog.Overlay>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

function TaskDetailContent({ vm }: { vm: TaskDetailViewModel }) {
    const tabs = [
        { id: 'details', label: 'history.details' },
        { id: 'relations', label: 'relations.title' },
        { id: 'attachments', label: 'task.attachments' },
        { id: 'comments', label: 'comments.title' },
        { id: 'pullRequests', label: 'pullRequests.title' },
        { id: 'history', label: 'history.title' }
    ] as const;
    const task = vm.sourceBoardData.board.tasks.find((entry) => entry.id === vm.taskId);
    const visibleTabs = workitemType(task || {}) === 'epic' ? tabs.filter((entry) => entry.id !== 'pullRequests') : tabs;
    const rawDescription = task?.description?.trim() ? vm.fields.description : '';
    const [tab, setTab] = useState<(typeof tabs)[number]['id']>('details');
    const { t } = useI18n();
    const historyLoad = useProjectHistory(vm.boardId, tab === 'history' || tab === 'comments');
    const relationCount = Object.values(vm.relations).reduce((count, entries) => count + entries.length, 0);
    function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? visibleTabs.length - 1
            : event.key === 'ArrowRight' ? (index + 1) % visibleTabs.length
                : event.key === 'ArrowLeft' ? (index + visibleTabs.length - 1) % visibleTabs.length : null;
        if (next === null) return;
        event.preventDefault(); setTab(visibleTabs[next].id);
        (event.currentTarget.parentElement?.querySelectorAll('button')[next] as HTMLButtonElement)?.focus();
    }
    return <>{historyLoad.loading && <p role="status" className="save-indicator"><span className="save-spinner" aria-hidden="true" />{t('history.loading')}</p>}{historyLoad.error && <p role="alert">{historyLoad.error} <button type="button" className="btn" onClick={historyLoad.retry}>{t('common.retry')}</button></p>}<div className="detail-tabs" role="tablist" aria-label={t('history.navigation')}>
        {visibleTabs.map((value, index) => <button key={value.id} id={`task-tab-${value.id}`} role="tab" type="button" aria-selected={tab === value.id} aria-controls={`task-panel-${value.id}`} tabIndex={tab === value.id ? 0 : -1} onKeyDown={(event) => navigate(event, index)} onClick={() => setTab(value.id)}>{t(value.label)}{value.id === 'relations' && relationCount > 0 && <span className="detail-tab-count" aria-hidden="true">{relationCount}</span>}</button>)}
    </div>
        <div role="tabpanel" id="task-panel-details" aria-labelledby="task-tab-details" tabIndex={0} hidden={tab !== 'details'}>
            <div className="workitem-overview">
                <div className="workitem-main">
                    <WorkitemLineage vm={vm} />
                    <section className="workitem-section workitem-description"><h3>{t('task.description')}</h3><FormattedText className="detail-value" id="detailDescription" text={rawDescription} emptyText="-" /></section>
                    <WorkitemHierarchy vm={vm} />
                    <TaskDetailList vm={vm} />
                </div>
                <aside className="workitem-sidebar" aria-label={t('workitems.properties')}>
                    <DetailProperties vm={vm} />
                </aside>
            </div>
        </div>
        <div role="tabpanel" id="task-panel-relations" aria-labelledby="task-tab-relations" tabIndex={0} hidden={tab !== 'relations'}>
            <TaskRelations key={`${vm.boardId}:${vm.taskId}`} vm={vm} />
        </div>
        <div role="tabpanel" id="task-panel-comments" aria-labelledby="task-tab-comments" tabIndex={0} hidden={tab !== 'comments'}>
            {tab === 'comments' && !historyLoad.loading && !historyLoad.error && vm.conversationContext && <TaskConversation key={`${vm.conversationContext.boardId}:${vm.conversationContext.task.id}:${vm.conversationContext.eventIndex ?? 'current'}`} context={vm.conversationContext} />}
        </div>
        <div role="tabpanel" id="task-panel-attachments" aria-labelledby="task-tab-attachments" tabIndex={0} hidden={tab !== 'attachments'}>
            {tab === 'attachments' && <TaskAttachments key={`${vm.boardId}:${vm.taskId}:${vm.historyEventIndex ?? 'current'}`} vm={vm} />}
        </div>
        <div role="tabpanel" id="task-panel-pullRequests" aria-labelledby="task-tab-pullRequests" tabIndex={0} hidden={tab !== 'pullRequests'}>
            {vm.pullRequestContext && <TaskPullRequestLinks key={`${vm.boardId}:${vm.taskId}`} {...vm.pullRequestContext} readOnly={vm.readOnly} />}
        </div>
        <div role="tabpanel" id="task-panel-history" aria-labelledby="task-tab-history" tabIndex={0} hidden={tab !== 'history'}>{tab === 'history' && !historyLoad.loading && !historyLoad.error && <TaskHistory key={vm.historyKey} history={vm.history} />}</div>
    </>;
}

function DetailProperties({ vm }: { vm: TaskDetailViewModel }) {
    const { t } = useI18n();
    const task = vm.sourceBoardData.board.tasks.find((task) => task.id === vm.taskId);
    if (task && !vm.readOnly) return <TaskProperties vm={vm} task={task} />;
    const epic = workitemType(task || {}) === 'epic';
    const state = task && getWorkflow(vm.sourceBoardData, task).states.find((state) => state.id === task.status);
    const groups = [
        { title: 'workitems.properties', fields: ['status', 'priority', 'effort', 'storyPoints', 'dueDate', 'blocked', 'blockerReason'] },
        { title: 'workitems.people', fields: ['responsible', 'assignees', 'tags'] },
        { title: 'roadmap.planning', fields: ['phase', 'milestone', 'sprint'] },
        { title: 'history.title', fields: ['createdAt', 'updatedAt'] }
    ] as const;
    return <>{groups.map((group) => <section className="workitem-property-group" key={group.title}>
        <h3>{t(group.title)}</h3>
        <dl className="detail-list">{group.fields.flatMap((key) => {
            if (epic && ['effort', 'sprint', 'storyPoints'].includes(key)) return [];
            if (key === 'storyPoints' && task && !isPlanningUnit(vm.sourceBoardData, task)) return [];
            const row = FIELD_ROWS.find((field) => field.key === key)!;
            return <div className={`detail-item detail-property-${key}`} key={key} hidden={(!vm.readOnly && group.title === 'roadmap.planning' && (key === 'phase' || key === 'milestone')) || (key === 'blockerReason' && vm.fields[key] === '-')}>
                <dt className="detail-label">{t(row.label)}</dt><dd className="detail-value" id={row.id}>{key === 'status' && state ? <WorkflowStateBadge state={state} /> : vm.fields[key]}</dd>
            </div>;
        })}</dl>
    </section>)}</>;
}

function TaskDetailList({ vm }: { vm: TaskDetailViewModel }) {
    const { t } = useI18n();
    const { toggleTaskDetailChecklistItem } = portfolioActions;
    return (
        <dl className="detail-list workitem-supporting-content">
            {workitemType(vm.sourceBoardData.board.tasks.find((task) => task.id === vm.taskId) || {}) === 'task' && <div className="detail-item workitem-section" hidden={!vm.checklist.length}>
                <dt className="detail-label">{t('task.todoList')} <span className="detail-tab-count">{vm.checklist.filter((item) => item.done).length}/{vm.checklist.length}</span></dt>
                <dd><ul className="detail-checklist" id="detailChecklist">
                    {vm.checklist.length === 0
                        ? <li className="detail-value">-</li>
                        : vm.checklist.map((item, index) => (
                            <li className={`detail-checklist-item ${item.done ? 'done' : ''}`} key={index}>
                                <label className="detail-checklist-label">
                                    <input
                                        type="checkbox"
                                        checked={item.done}
                                        disabled={vm.readOnly}
                                        onChange={(event) => void toggleTaskDetailChecklistItem(index, event.target.checked)}
                                        aria-label={t('editor.todoItem', { index: index + 1 })}
                                    />
                                    <span className="detail-checklist-text">{item.text}</span>
                                </label>
                            </li>
                        ))}
                </ul></dd>
            </div>}
        </dl>
    );
}
