import { fromPartial } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';
import { createEmptyProjectData } from '@/domain/board';
import { createHistoryWriter, eventFromFile, eventToFile } from '@/domain/projectHistoryFormat';
import { ensureBoardTimelineBaseline, reconstructBoardStateFromTimeline } from '@/domain/timeline';
import { loadV1Fixture } from '../support/v1Fixtures';
import { normalizeTimelineEvent } from '@/domain/timelineSchema';
import { activityChanges, allActivity, filterActivity, operationEnd, restoreImpact, timelineOperations } from '@/domain/timelineActivity';
import type { BoardData, TimelineEvent } from '@/domain/types';

const event = (id: string, meta = {}, kind = 'task.status.changed'): TimelineEvent => ({
    id, kind, at: '2026-12-20T13:00:00Z', entityType: 'task', entityId: '23', summary: 'Updated', meta
});

describe('project activity', () => {
    it('replays CLI Sprint inheritance and the full parent cascade at each operation boundary', () => {
        const data = loadV1Fixture<BoardData>('tests/fixtures/manual/us-31');
        const { operations } = timelineOperations(data.extensions.timeline!.events);
        const inherited = operations.find(op => op.effects.some(effect => effect.event.meta?.allocationCause === 'inherited'))!;
        const allocated = reconstructBoardStateFromTimeline(data, inherited.end);
        const sprint = allocated.extensions.roadmap!.sprints[0].id;
        expect(allocated.board.tasks.map(task => task.sprintId)).toEqual([sprint, sprint]);
        const [cascade] = filterActivity(operations, { ...allActivity, origin: 'automation' });
        const point = reconstructBoardStateFromTimeline(data, cascade.operation.end);
        expect(point.board.tasks.map(task => task.status)).toEqual(['doing', 'doing']);
        expect(point.extensions.conversations?.entries).toEqual([]);
    });

    it('uses journal order, grouping only contiguous effects with an explicit operation ID', () => {
        const request = { operationId: 'action', author: 'Ana', memberId: 'a', origin: 'cli' };
        const events = [event('1'), event('2'), event('3', request),
            event('4', { ...request, automatic: true, automationOutcome: 'automatic' }),
            event('5', { ...request, automatic: true, automationOutcome: 'blocked' }, 'task.automation.blocked'),
            event('6', {}, 'board.reconciled'), { ...event('7', request), at: '2026-12-15T13:00:00Z' }];
        const { operations, authors } = timelineOperations(events);
        expect(authors.get('a')).toBe('Ana');
        expect(operations.map(op => op.end)).toEqual([0, 1, 4, 5, 6]);
        expect(operationEnd(events, 2)).toBe(4);
        const feed = filterActivity(operations, allActivity);
        expect(feed.map(row => row.matches.map(item => item.origin))).toEqual([['cli'], ['external'], ['cli', 'automation'], ['unknown'], ['unknown']]);
        const filtered = filterActivity(operations, { types: ['status', 'fields'], origin: 'automation', author: 'a', from: '2026-12-20', to: '2026-12-20' });
        expect(filtered).toHaveLength(1);
        expect(filtered[0].matches.map(item => item.index)).toEqual([3]);
        expect(filtered[0].operation.effects).toHaveLength(3);
        expect(filterActivity(operations, { ...allActivity, types: ['automation'] })[0].matches[1].attempt).toBe(true);
        expect(filterActivity(operations, { ...allActivity, author: 'a', origin: 'cli', to: '2026-12-15' })[0].operation.end).toBe(6);
    });

    it('explains v1 patches using adjacent states even after the live project changes again', () => {
        const data = createEmptyProjectData('Original');
        const timeline = ensureBoardTimelineBaseline(data)!;
        const writer = createHistoryWriter(undefined);
        eventToFile(timeline.events[0], writer);
        const after = structuredClone(timeline.events[0].snapshot!);
        after.board!.settings.title = 'Next';
        const stored = eventToFile({ ...event('edit'), kind: 'board.project.updated', entityType: 'board', entityId: 'board', snapshot: after }, writer);
        expect(stored.patch).toBeDefined();
        timeline.events.push(normalizeTimelineEvent(eventFromFile(stored))!);
        data.board.settings.title = 'Now';
        const item = timelineOperations(timeline.events).operations[1].effects[0];
        expect(activityChanges(data, item)).toContainEqual({ path: ['settings', 'title'], before: 'Original', after: 'Next' });
    });

    it('includes attachment metadata without inline content and retains unknown event kinds', () => {
        const added = { ...event('added', {}, 'task.updated'), changes: { attachments: { before: [], after: [
            { id: 'a', name: 'review.png', dataUrl: 'data:image/png;base64,private' }
        ] } } };
        const { operations } = timelineOperations([added, event('future', {}, 'future.change')]);
        const rows = activityChanges(createEmptyProjectData('Alpha'), operations[0].effects[0]);
        expect(JSON.stringify(rows)).toContain('review.png');
        expect(JSON.stringify(rows)).not.toContain('private');
        expect(filterActivity(operations, { ...allActivity, types: ['other'] })[0].operation.start).toBe(1);
    });

    it('counts changed entities once and names only closures reversed by a restore', () => {
        const closed = { sprintId: 'done', sprint: { title: 'Release' } };
        const current = fromPartial<BoardData>({ board: { tasks: [{ id: 1, title: 'Current' }, { id: 2 }] }, extensions: {
            projectControl: { records: [{ id: 'A' }] }, roadmap: { sprints: [{ id: 'done', status: 'done' }] }, sprintResults: { closures: [closed] }
        } });
        const target = fromPartial<BoardData>({ board: { tasks: [{ id: 1, title: 'Old' }] }, extensions: { roadmap: { sprints: [{ id: 'done', status: 'active' }] } } });
        expect(restoreImpact(current, target)).toEqual({ tasks: 2, control: 1, sprints: 1, closed: 'Release' });
        expect(restoreImpact(current, current).closed).toBe('');
    });
});
