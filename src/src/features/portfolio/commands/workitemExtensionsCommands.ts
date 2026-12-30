// Cohesive workitem-extension and project-control command module: owns comments,
// pull request links, workitem relations, workflow/column/automation mutations,
// and Project Control records around one BoardMutationContext.

import { setBoardColumnVisibility } from '@/domain/boardView';
import { CommentError } from '@/domain/commentImages';
import { buildComment, getComments, validateCommentInput, type CommentInput } from '@/domain/comments';
import { allPermanentRelations, assertPermanentGraph, referenceFor, relationPairKey } from '@/domain/permanentRelations';
import { controlRecords, deleteControlRecord, meetingsLinkedToControlRecord, parseProjectControl, saveControlRecord, syncControlRecordMeetings, type ControlRecord } from '@/domain/projectControl';
import { isValidProjectAcronym, ProjectDataError } from '@/domain/projectData';
import { parsePullRequestLinks, PullRequestLinkError } from '@/domain/pullRequests';
import { areSerializableValuesEqual, cloneSerializable } from '@/domain/serializable';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { workitemLabelFor } from '@/domain/taskIdentity';
import { getRelations, removeTaskRelation, setTaskRelation, TaskRelationError } from '@/domain/taskRelations';
import { appendTimelineEvent, recordTaskRelationsTimelineEvent } from '@/domain/timeline';
import type { TaskRelationKind, WorkflowCategory, WorkflowKind, WorkitemAutomation } from '@/domain/types';
import { formatFileSize, nowIso } from '@/domain/util';
import { ATTACHMENT_HARD_MAX_BYTES, ATTACHMENT_MAX_COUNT } from '@/domain/constants';
import { normalizeAttachmentList } from '@/domain/attachments';
import type { Attachment } from '@/domain/types';
import { allowedWorkflowDestinations, getWorkflow, statusCategory } from '@/domain/workflow';
import { WorkitemError } from '@/domain/workitems';
import { isBoardInHistoricalPreview } from '@/features/portfolio/queries/portfolioTimelineViews';
import { validateCommentImagePixels } from '@/infrastructure/browser/commentImages';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { translateCurrent } from '@/shared/i18n';
import { statusName, workitemReviewRow, type BoardMutationContext } from './changePipeline';

export function createWorkitemExtensionActions(
    context: BoardMutationContext,
    moveTask: (boardId: string, taskId: number, status: unknown) => Promise<boolean>
) {
    const {
        getState,
        projectActor,
        getBoardRecord,
        findPortfolioTaskSource,
        canUsePortfolioTaskMutations,
        notifyPortfolioMutationUnavailable,
        runPortfolioBoardMutation,
        runPortfolioTaskMutation,
        alert,
        confirm,
        choose,
        closeDialogFn
    } = context;

    // --- Comments ---
    const commentInFlight = new Set<string>();
    async function publishPortfolioComment(boardId: string, taskId: number, input: CommentInput, onApplied: () => void = () => {}): Promise<boolean> {
        input = { ...input, author: projectActor(boardId)?.name || input.author };
        const detail = getState().portfolioDetailContext;
        if (!canUsePortfolioTaskMutations(boardId) || (detail?.boardId === boardId && detail.taskId === taskId && detail.readOnly)) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        if (commentInFlight.has(input.id)) return false;
        commentInFlight.add(input.id);
        let applied = false;
        try {
            await projectStorage.ensureHistoryLoaded(boardId);
            validateCommentInput(input);
            for (const image of input.images) await validateCommentImagePixels(image);
            await runPortfolioBoardMutation(boardId, (data) => {
                const comment = buildComment(data, taskId, input, {
                    writable: Boolean(getBoardRecord(boardId)?.handle),
                    historical: isBoardInHistoricalPreview(getState(), boardId)
                });
                data.extensions.conversations = { version: 1, entries: [...getComments(data), comment] };
                appendTimelineEvent(data, {
                    id: comment.eventId,
                    at: comment.at,
                    kind: 'task.comment.published',
                    entityType: 'task',
                    entityId: String(taskId),
                    summary: `Comment published: ${workitemLabelFor(data, taskId)} · ${comment.author.name}`,
                    meta: { historyVersion: 1, operationId: comment.eventId, commentId: comment.id, workitemKey: comment.workitemKey, author: comment.author }
                });
                return true;
            }, { onMutated: () => { applied = true; onApplied(); } });
        } catch (error) {
            await alert(translateCurrent(`comments.error.${error instanceof CommentError ? error.code : 'record'}`));
        } finally {
            commentInFlight.delete(input.id);
        }
        return applied;
    }

    // --- Pull requests ---
    async function setPortfolioTaskPullRequests(boardId: string, taskId: number, input: unknown): Promise<boolean> {
        const detail = getState().portfolioDetailContext;
        if (!canUsePortfolioTaskMutations(boardId) || (detail?.boardId === boardId && detail.taskId === taskId && detail.readOnly)) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        const source = findPortfolioTaskSource(boardId, taskId);
        if (!source) return false;
        let links: string[];
        try { links = parsePullRequestLinks(input); }
        catch (error) { await alert(translateCurrent(`pullRequests.error.${error instanceof PullRequestLinkError ? error.code : 'invalid'}`)); return false; }
        if (areSerializableValuesEqual(source.task.pullRequests || [], links)) return true;
        let applied = false;
        await runPortfolioTaskMutation(boardId, taskId, (task) => {
            if (areSerializableValuesEqual(task.pullRequests || [], links)) return false;
            task.pullRequests = links;
            return true;
        }, { onMutated: () => { applied = true; } });
        return applied;
    }

    // --- Relations ---
    const relationReviewRows = (boardId: string, taskId: number, otherId: number, proposed: string) => {
        const data = getBoardRecord(boardId)?.data;
        const relation = data && getRelations(data).find((entry) => (entry.sourceId === taskId && entry.targetId === otherId) || (entry.sourceId === otherId && entry.targetId === taskId));
        const kind = relation?.kind === 'related' ? 'related' : relation?.sourceId === taskId ? 'blocks' : 'blockedBy';
        const current = relation ? translateCurrent(`relations.sentence.${kind}`, { a: workitemLabelFor(data, taskId), b: workitemLabelFor(data, otherId) }) : '—';
        return (data?.board.tasks.filter((task) => [taskId, otherId].includes(task.id)) || []).map((task) => workitemReviewRow(task, translateCurrent('relations.title'), current, proposed));
    };

    async function associatePortfolioTasks(boardId: string, taskId: number, otherId: number, kind: TaskRelationKind, replace = false) {
        if (replace && !(await confirm(
            translateCurrent('relations.replaceQuestion', { a: workitemLabelFor(getBoardRecord(boardId)?.data, taskId), b: workitemLabelFor(getBoardRecord(boardId)?.data, otherId) })
            + '\n\n'
            + translateCurrent(`relations.sentence.${kind}`, { a: workitemLabelFor(getBoardRecord(boardId)?.data, taskId), b: workitemLabelFor(getBoardRecord(boardId)?.data, otherId) }),
            { confirmLabel: translateCurrent('common.save'), workitems: { rows: relationReviewRows(boardId, taskId, otherId, translateCurrent(`relations.sentence.${kind}`, { a: workitemLabelFor(getBoardRecord(boardId)?.data, taskId), b: workitemLabelFor(getBoardRecord(boardId)?.data, otherId) })) } }
        ))) return false;
        return runPortfolioBoardMutation(boardId, (data) => {
            const before = cloneSerializable(getRelations(data));
            try {
                const board = getBoardRecord(boardId)!;
                const a = data.board.tasks.find((task) => task.id === taskId), b = data.board.tasks.find((task) => task.id === otherId);
                if (a?.permanentId && b?.permanentId) {
                    const source = referenceFor({ ...board, data }, a), target = referenceFor({ ...board, data }, b);
                    const key = relationPairKey({ source, target, kind: 'related' });
                    const graph = allPermanentRelations(getState().portfolioBoards, getState().unloadedRelationSources.flatMap((entry) => entry.relations));
                    if (graph.some((edge) => relationPairKey(edge) === key) && !before.some((edge) => (edge.sourceId === taskId && edge.targetId === otherId) || (edge.sourceId === otherId && edge.targetId === taskId))) throw new TaskRelationError('duplicate');
                    assertPermanentGraph([...graph.filter((edge) => relationPairKey(edge) !== key), { source: kind === 'blockedBy' ? target : source, target: kind === 'blockedBy' ? source : target, kind: kind === 'related' ? 'related' : 'blocks' }]);
                }
                setTaskRelation(data, taskId, otherId, kind, replace);
            } catch (error) {
                if (error instanceof TaskRelationError) throw new Error(translateCurrent(`relations.error.${error.code}`));
                throw error;
            }
            recordTaskRelationsTimelineEvent(data, taskId, before);
            return true;
        });
    }

    async function removePortfolioTaskRelation(boardId: string, taskId: number, otherId: number) {
        if (!(await confirm(
            translateCurrent('relations.removeQuestion', { a: workitemLabelFor(getBoardRecord(boardId)?.data, taskId), b: workitemLabelFor(getBoardRecord(boardId)?.data, otherId) }),
            { confirmLabel: translateCurrent('common.remove'), workitems: { rows: relationReviewRows(boardId, taskId, otherId, '—') } }
        ))) return false;
        return runPortfolioBoardMutation(boardId, (data) => {
            const before = cloneSerializable(getRelations(data));
            removeTaskRelation(data, taskId, otherId);
            if (getRelations(data).length === before.length) return false;
            recordTaskRelationsTimelineEvent(data, taskId, before);
            return true;
        });
    }

    // --- Workflow / Columns / Automations ---
    async function movePortfolioTaskToCategory(boardId: string, taskId: number, category: WorkflowCategory): Promise<boolean> {
        if (!canUsePortfolioTaskMutations(boardId)) { notifyPortfolioMutationUnavailable(boardId); return false; }
        const data = getBoardRecord(boardId)?.data;
        const task = data?.board.tasks.find((item) => item.id === taskId);
        if (!data || !task || statusCategory(task.status, data, task) === category) return false;
        const eligible = allowedWorkflowDestinations(data, task.status, category, task);
        if (!eligible.length) {
            await alert(translateCurrent('workflow.transitionDenied'), { workitems: { rows: [workitemReviewRow(task, translateCurrent('task.status'), statusName(data, task), getWorkflow(data, task).states.find((state) => state.category === category)?.name || category)] } });
            return false;
        }
        const target = eligible.length === 1 ? eligible[0].id : await choose(translateCurrent('workflow.chooseDestination'), eligible.map((state) => ({ value: state.id, label: state.name })), { workitems: { rows: [workitemReviewRow(task, translateCurrent('task.status'), statusName(data, task), eligible.map((state) => state.name).join(' / '))] } });
        if (!target) return false;
        if (getBoardRecord(boardId)?.data.board.tasks.find((item) => item.id === taskId)?.status !== task.status) return false;
        return moveTask(boardId, taskId, target);
    }

    function setPortfolioBoardColumnVisibility(boardId: string, stateId: string, visible: boolean, kind: WorkflowKind = 'technical') {
        return runPortfolioBoardMutation(boardId, (data) => {
            const before = cloneSerializable(data.extensions.boardView || { version: 1, hiddenStateIds: [] });
            if (!setBoardColumnVisibility(data, stateId, visible, kind)) return false;
            appendTimelineEvent(data, {
                kind: 'board.columns.visibility.changed', entityType: 'board', entityId: 'board',
                summary: translateCurrent('board.columnVisibilityChanged'),
                changes: { boardView: { before, after: cloneSerializable(data.extensions.boardView) } }
            });
            return true;
        });
    }

    function saveWorkitemAutomation(boardId: string, config: WorkitemAutomation, expected?: string) {
        return runPortfolioBoardMutation(boardId, (data) => {
            if (expected !== undefined && JSON.stringify(data.extensions.workitemAutomation ?? null) !== expected) throw new WorkitemError('stale');
            data.extensions.workitemAutomation = cloneSerializable(config);
            appendTimelineEvent(data, { kind: 'board.workitems.updated', entityType: 'board', entityId: 'board', summary: translateCurrent('workitems.automation'), snapshot: createBoardStateSnapshot(data) });
            return true;
        });
    }

    // --- Project Control ---
    async function saveProjectControl(boardId: string, input: ControlRecord, author: string, onApplied?: (record: ControlRecord) => void, acronym?: string, linkedMeetingIds?: readonly string[]) {
        author = projectActor(boardId)?.name || author;
        let savedRecord: ControlRecord | undefined;
        let unchanged = false;
        const applied = await runPortfolioBoardMutation(boardId, (data) => {
            const before = controlRecords(data).find((record) => record.id === input.id);
            if (before && before.updatedAt !== input.updatedAt) throw new Error(translateCurrent('control.stale'));
            if (!input.id && !data.extensions.project?.acronym) {
                const normalized = (acronym || '').trim().toUpperCase();
                if (!data.extensions.project || !isValidProjectAcronym(normalized)) throw new ProjectDataError('acronym');
                data.extensions.project.acronym = normalized;
            }
            const saved = saveControlRecord(data, input, author);
            const meetingsChanged = saved.kind !== 'meetings' && linkedMeetingIds !== undefined
                ? syncControlRecordMeetings(data, saved.id, linkedMeetingIds, author)
                : false;
            savedRecord = controlRecords(data).find((record) => record.id === saved.id) || saved;
            if (saved === before && !meetingsChanged) { unchanged = true; return false; }
            appendTimelineEvent(data, {
                kind: 'board.control.updated', entityType: 'board', entityId: saved.id,
                summary: `Project Control: ${saved.id} · ${saved.title}`,
                snapshot: createBoardStateSnapshot(data), meta: { author, controlId: saved.id }
            });
            return true;
        }, { onMutated: () => { if (savedRecord) onApplied?.(savedRecord); } });
        if (unchanged && savedRecord) onApplied?.(savedRecord);
        return applied || unchanged;
    }

    async function deleteProjectControl(boardId: string, recordId: string, options: { onApplied?: () => void } = {}): Promise<boolean> {
        const boardRecord = getBoardRecord(boardId);
        const allRecords = controlRecords(boardRecord?.data);
        const record = allRecords.find((item) => item.id === recordId);
        if (!boardRecord || !record) return false;
        if (!canUsePortfolioTaskMutations(boardId)) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        const typeLabel = translateCurrent(`control.type.${record.kind}`);
        const title = String(record.title || '').trim() || record.id;
        const roadmap = boardRecord.data.extensions.roadmap;
        const linkedControlNames = record.kind === 'meetings'
            ? (record.related.controlRecordIds || []).map((id) => {
                const target = allRecords.find((item) => item.id === id);
                return target ? `${target.id} · ${target.title}` : id;
            })
            : meetingsLinkedToControlRecord(boardRecord.data, record.id).map((meeting) => `${meeting.id} · ${meeting.title}`);
        const relatedNames = [
            ...record.related.phaseIds.map((id) => roadmap?.phases.find((phase) => phase.id === id)?.title || id),
            ...record.related.milestoneIds.map((id) => roadmap?.milestones.find((milestone) => milestone.id === id)?.title || id),
            ...linkedControlNames
        ];
        const impactParts: string[] = [];
        if (relatedNames.length) {
            impactParts.push(translateCurrent('control.deleteImpactRelated', { items: relatedNames.join(', ') }));
        }
        if (record.kind === 'deliverables' && record.status !== 'accepted' && (record.related.phaseIds.length || record.related.milestoneIds.length)) {
            impactParts.push(translateCurrent('control.deleteImpactGate'));
        }
        const impact = impactParts.length ? `\n\n${impactParts.join('\n\n')}` : '';
        const confirmed = await confirm(
            translateCurrent('control.deleteQuestion', { id: record.id, title }) + impact,
            {
                title: translateCurrent('control.deleteTitle', { type: typeLabel.toLowerCase() }),
                confirmLabel: translateCurrent('common.delete'),
                danger: true
            }
        );
        if (!confirmed) return false;

        const author = projectActor(boardId)?.name;
        return runPortfolioBoardMutation(boardId, (data) => {
            const removed = deleteControlRecord(data, recordId, author || 'System');
            appendTimelineEvent(data, {
                kind: 'board.control.deleted',
                entityType: 'board',
                entityId: removed.id,
                summary: `Project Control deleted: ${removed.id} · ${removed.title}`,
                snapshot: createBoardStateSnapshot(data),
                meta: { ...(author ? { author } : {}), controlId: removed.id }
            });
            return true;
        }, {
            onMutated: () => {
                const state = getState();
                const props = state.activeDialog === 'projectControl'
                    ? state.dialogProps as { boardId?: string; recordId?: string } | null
                    : null;
                if (props?.boardId === boardId && props.recordId === recordId) {
                    closeDialogFn('projectControl');
                }
                options.onApplied?.();
            }
        });
    }

    async function prepareControlAttachmentWrite(boardId: string, recordId?: string): Promise<boolean> {
        const board = getBoardRecord(boardId);
        if (!board?.handle || !canUsePortfolioTaskMutations(boardId) || (recordId && !controlRecords(board.data).some((item) => item.id === recordId))) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        try {
            const permission = await board.handle.requestPermission?.({ mode: 'readwrite' });
            if (permission !== undefined && permission !== 'granted') {
                await alert(translateCurrent('attachments.writePermissionDenied'));
                return false;
            }
            return true;
        } catch (error) {
            await alert(translateCurrent('messages.portfolioUpdateFailed', { error: (error as Error).message }));
            return false;
        }
    }

    async function setControlAttachments(boardId: string, recordId: string, value: Attachment[], expected: Attachment[], author: string, onApplied?: (record: ControlRecord) => void): Promise<boolean> {
        author = projectActor(boardId)?.name || author;
        if (!canUsePortfolioTaskMutations(boardId)) {
            notifyPortfolioMutationUnavailable(boardId);
            return false;
        }
        const attachments = normalizeAttachmentList(value);
        if (attachments.length > ATTACHMENT_MAX_COUNT || attachments.some((item) => item.sizeBytes > ATTACHMENT_HARD_MAX_BYTES)) {
            await alert(translateCurrent(attachments.length > ATTACHMENT_MAX_COUNT ? 'validation.attachmentCount' : 'validation.attachmentSize', { count: ATTACHMENT_MAX_COUNT, size: formatFileSize(ATTACHMENT_HARD_MAX_BYTES) }));
            return false;
        }
        let savedRecord: ControlRecord | undefined;
        return Boolean(await runPortfolioBoardMutation(boardId, (data) => {
            const before = controlRecords(data).find((record) => record.id === recordId);
            if (!before) throw new Error(translateCurrent('control.stale'));
            if (!areSerializableValuesEqual(before.attachments || [], expected)) throw new Error(translateCurrent('control.stale'));
            if (areSerializableValuesEqual(before.attachments || [], attachments)) return false;
            const saved = saveControlRecord(data, { ...before, attachments }, author);
            savedRecord = saved;
            appendTimelineEvent(data, {
                kind: 'board.control.updated', entityType: 'board', entityId: saved.id,
                summary: `Project Control: ${saved.id} · ${saved.title}`,
                snapshot: createBoardStateSnapshot(data), meta: { author, controlId: saved.id }
            });
            return true;
        }, { onMutated: () => { if (savedRecord) onApplied?.(savedRecord); } }));
    }

    async function publishControlComment(boardId: string, recordId: string, input: CommentInput, onApplied: () => void) {
        try {
            input = { ...input, author: projectActor(boardId)?.name || input.author };
            validateCommentInput(input);
            for (const image of input.images) await validateCommentImagePixels(image);
            return await runPortfolioBoardMutation(boardId, (data) => {
                const record = controlRecords(data).find((item) => item.id === recordId);
                if (!record) throw new Error(translateCurrent('control.stale'));
                if (record.comments.some((comment) => comment.id === input.id)) return false;
                const at = nowIso();
                record.comments.push({ id: input.id, at, author: { name: input.author.trim(), kind: 'local' }, text: input.text, images: input.images });
                record.history.push({ id: crypto.randomUUID(), at, author: input.author.trim(), changes: { comments: { before: record.comments.length - 1, after: record.comments.length } } });
                parseProjectControl(data.extensions.projectControl);
                appendTimelineEvent(data, {
                    kind: 'board.control.comment', entityType: 'board', entityId: recordId,
                    summary: `Project Control comment: ${recordId} · ${input.author.trim()}`,
                    snapshot: createBoardStateSnapshot(data), meta: { controlId: recordId, author: input.author.trim() }
                });
                return true;
            }, { onMutated: onApplied });
        } catch (error) {
            await alert(error instanceof Error ? error.message : translateCurrent('control.invalid'));
            return false;
        }
    }

    return {
        publishPortfolioComment,
        setPortfolioTaskPullRequests,
        associatePortfolioTasks,
        removePortfolioTaskRelation,
        movePortfolioTaskToCategory,
        setPortfolioBoardColumnVisibility,
        saveWorkitemAutomation,
        saveProjectControl,
        deleteProjectControl,
        prepareControlAttachmentWrite,
        setControlAttachments,
        publishControlComment
    };
}
