import type { BoardData, Task, TimelineEventInput } from '@/domain/types';
import type { AutomationEffect } from '@/domain/hierarchyAutomations';
import { buildTaskTimelineEvent } from '@/domain/timeline';

/** Record rule effects separately from the triggering edit, within its operation. */
export function automationEvents(data: BoardData, previous: Task[], effects: AutomationEffect[]): TimelineEventInput[] {
    return effects.map(effect => {
        const { parentId, taskId, rule, outcome, from, to } = effect;
        const applied = outcome === 'approved' || outcome === 'automatic';
        const change = applied && buildTaskTimelineEvent(previous.find(task => task.id === parentId), data.board.tasks.find(task => task.id === parentId));
        return {
            ...(change || { kind: `task.automation.${outcome}`, entityType: 'task', entityId: String(parentId) }),
            summary: `${rule} (${outcome}): ${from} → ${to}`,
            meta: { automatic: true, automationRule: rule, automationOutcome: outcome, causeTaskId: taskId, previousStatus: from, proposedStatus: to }
        };
    });
}
