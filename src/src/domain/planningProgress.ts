import { phaseDescendants } from './phaseTree';
import { controlRecords } from './projectControl';
import type { BoardData, Task } from './types';
import { effectivePlanning } from './workitems';
import { statusCategory } from './workflow';

function measure(data: BoardData, tasks: Iterable<Task>, parents: ReadonlySet<number> | null, pending: boolean) {
    let associated = 0, eligible = 0, completed = 0, cancelled = 0;
    for (const task of tasks) {
        associated++;
        if (parents?.has(task.id)) continue;
        const category = statusCategory(task.status, data, task);
        if (category === 'cancelled') {
            cancelled++;
            continue;
        }
        eligible++;
        if (category === 'completed') completed++;
    }
    const percent = eligible ? Math.min(pending ? 99 : 100, completed / eligible * 100) : null;
    return { associated, eligible, completed, cancelled, percent };
}

function parentIds(data: BoardData) {
    const parents = new Set<number>();
    for (const task of data.board.tasks) if (task.parentId != null) parents.add(task.parentId);
    return parents;
}

function unique(tasks: readonly Task[]) {
    return new Map(tasks.map((task) => [task.id, task])).values();
}

export function planningProgress(tasks: readonly Task[], data: BoardData, options: { leavesOnly?: boolean } = {}) {
    return measure(data, unique(tasks), options.leavesOnly === false ? null : parentIds(data), false);
}

export type PlanningProgress = ReturnType<typeof planningProgress>;

/** One read-only pass per live board or replay observation. A deliverable
 * stays pending until accepted or unlinked, even when it is cancelled. */
export function planningCompletion(data: BoardData) {
    const parents = parentIds(data);
    const pending = { phases: new Set<string>(), milestones: new Set<string>() };
    for (const record of controlRecords(data)) {
        if (record.kind !== 'deliverables' || record.status === 'accepted') continue;
        for (const id of record.related.phaseIds) pending.phases.add(id);
        for (const id of record.related.milestoneIds) pending.milestones.add(id);
    }

    function group(kind: 'phases' | 'milestones', id: string, tasks: readonly Task[]) {
        const awaitingAcceptance = kind === 'milestones' ? pending.milestones.has(id)
            : [...phaseDescendants(data.extensions.roadmap?.phases || [], id)].some((phase) => pending.phases.has(phase));
        const progress = measure(data, unique(tasks), parents, awaitingAcceptance);
        const open = awaitingAcceptance || progress.completed < progress.eligible
            || (kind === 'phases' ? progress.associated === 0 : progress.eligible === 0);
        return { progress, open };
    }

    // Group once per observation. Scanning the whole board for every milestone
    // or inherited parent makes long timeline replays prohibitively expensive.
    function completedMilestones(ids: ReadonlySet<string>) {
        const byId = new Map<number, Task>();
        for (const task of data.board.tasks) byId.set(task.id, task);
        const members = new Map<string, Task[]>();
        for (const task of byId.values()) {
            const id = effectivePlanning(data, task, 'milestoneId', byId);
            if (!ids.has(id)) continue;
            const tasks = members.get(id);
            if (tasks) tasks.push(task);
            else members.set(id, [task]);
        }
        const complete = new Set<string>();
        for (const { id } of data.extensions.roadmap?.milestones || []) {
            const tasks = members.get(id);
            if (tasks && measure(data, tasks, parents, pending.milestones.has(id)).percent === 100) complete.add(id);
        }
        return complete;
    }

    return { group, completedMilestones };
}
