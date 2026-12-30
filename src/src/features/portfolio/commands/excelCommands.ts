import { prepareImport, type ImportReview } from '@/domain/excel/prepareImport';
import { createBoardStateSnapshot } from '@/domain/serialize';
import { annotateTimelineOperation } from '@/domain/taskHistory';
import { appendTimelineEvent, createTimelineEventId } from '@/domain/timeline';
import { projectAccessBlockers } from '../queries/projectAccess';
import type { BoardRecord } from '../types';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import type { BoardMutationContext } from './changePipeline';

export type Confirmation = { authorId: string; warnings: boolean; accepted: Set<number> };

export function confirmed(review: ImportReview, confirmation: Confirmation) {
    return !review.issues.some(issue => !issue.warning || !confirmation.warnings)
        && review.acceptance.every(task => confirmation.accepted.has(task.id));
}

// Import establishes initial states. Running the editor's transition automations
// would change reviewed states, and would generate extra Tasks for supplied Bugs.
export function createExcelActions(ctx: BoardMutationContext, checkDisk = (board: BoardRecord) => projectStorage.enqueueSave(board, { checkOnly: true })) {
    async function importExcel(boardId: string, review: ImportReview, confirmation: Confirmation) {
        const current = ctx.getBoardRecord(boardId);
        const actor = ctx.projectActor(boardId);
        function ready() {
            return ctx.getState().selectedPortfolioBoardId === boardId && ctx.getBoardRecord(boardId)?.data === review.base
                && ctx.projectActor(boardId)?.id === confirmation.authorId && !ctx.isTransferLocked(boardId)
                && !projectAccessBlockers(ctx.getState(), boardId).length;
        }
        if (!actor || !current || !ready() || !confirmed(review, confirmation)) return 'stale';
        if (!await checkDisk(current)) return 'unavailable';
        if (!ready()) return 'stale';
        const latest = prepareImport(current.data, review.file, review.choices, review.pt);
        if (!confirmed(latest, confirmation)) return 'stale';
        const { data, created, relations, roadmap, acceptance } = latest;
        const at = new Date().toISOString();
        for (const task of acceptance) task.acceptance = { author: actor.name, at, local: true };
        const taskIds = [...created.keys()];
        const roadmapIds = [...roadmap.values()].map(item => item.id);
        const first = data.extensions.timeline!.events.length;
        const event = appendTimelineEvent(data, {
            at, kind: 'board.workitems.updated', entityType: 'board', entityId: data.extensions.project!.id,
            summary: `${review.pt ? 'Importação Excel' : 'Excel import'} · Roadmap: ${roadmap.size} · Workitems: ${created.size} · ${review.pt ? 'Relações' : 'Relations'}: ${relations.length}`,
            meta: { taskIds, roadmapIds, relationCount: relations.length, origin: 'manual', author: actor.name, memberId: actor.id },
            snapshot: createBoardStateSnapshot(data)
        });
        if (!event) return 'unavailable';
        annotateTimelineOperation(current.data, data, first, createTimelineEventId());
        const release = ctx.lockTransfers([boardId]);
        try {
            ctx.publishPreparedBoard(boardId, data, { checkTransitions: true });
            // The save queue retains a complete failed draft in recovery. A retry
            // writes that same draft, never applying the import a second time.
            try { return await ctx.enqueueSave(ctx.getBoardRecord(boardId)) ? 'saved' : 'pending'; }
            catch { return 'pending'; }
        } finally { release(); }
    }
    return { importExcel };
}
