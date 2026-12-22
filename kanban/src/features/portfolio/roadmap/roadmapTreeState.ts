// Encapsulates Roadmap tree/row expansion, ancestor reveal, and milestone
// navigation so callers never manipulate raw inverted string keys directly.

import { isRoadmapProjectVisible } from '@/domain/roadmap';
import type { BoardData, RoadmapItem } from '@/domain/types';
import { updatePortfolioUrlState } from '@/features/portfolio/commands/portfolioNavigation';
import { useAppStore } from '@/features/portfolio/state/store';

export type RoadmapExpansionMap = Record<string, boolean>;
export type RoadmapWorkAreaKind = 'phases' | 'sprints';

export const ROADMAP_PROJECT_KEY = 'project';
export const roadmapPhaseTreeKey = (phaseId: string) => `tree:${phaseId}`;
export const roadmapWorkAreaKey = (kind: RoadmapWorkAreaKind, itemId: string) =>
    `${kind === 'sprints' ? 'sprint' : 'phase'}:${itemId}`;

export function isProjectExpanded(expanded: RoadmapExpansionMap | undefined): boolean {
    return Boolean(expanded?.[ROADMAP_PROJECT_KEY]);
}

export function isPhaseTreeCollapsed(expanded: RoadmapExpansionMap | undefined, phaseId: string): boolean {
    return expanded?.[roadmapPhaseTreeKey(phaseId)] !== false;
}

export function isWorkAreaExpanded(expanded: RoadmapExpansionMap | undefined, kind: RoadmapWorkAreaKind, itemId: string): boolean {
    return Boolean(expanded?.[roadmapWorkAreaKey(kind, itemId)]);
}

export function toggleRoadmapExpansion(expanded: RoadmapExpansionMap | undefined, key: string): RoadmapExpansionMap {
    const current = expanded || {};
    return { ...current, [key]: !(current[key] ?? key.startsWith('tree:')) };
}

export function revealPhaseAncestors(
    expanded: RoadmapExpansionMap | undefined,
    phases: readonly RoadmapItem[],
    startParentId: string | null | undefined
): RoadmapExpansionMap {
    const next: RoadmapExpansionMap = { ...(expanded || {}) };
    let parentId = startParentId || '';
    const visited = new Set<string>();
    while (parentId && !visited.has(parentId)) {
        visited.add(parentId);
        next[roadmapPhaseTreeKey(parentId)] = false;
        parentId = phases.find((phase) => phase.id === parentId)?.parentId || '';
    }
    return next;
}

export function selectRoadmapMilestone(boardId: string, milestoneId: string): void {
    useAppStore.setState((state) => ({
        portfolioRoadmapMilestoneByBoardId: { ...state.portfolioRoadmapMilestoneByBoardId, [boardId]: milestoneId }
    }));
}

/** Reuse Roadmap consultation, including opening collapsed ancestors and milestone details. */
export function navigateToRoadmapItem(boardId: string, kind: 'phases' | 'milestones' | 'sprints', itemId: string, data: BoardData): void {
    if (kind === 'milestones') selectRoadmapMilestone(boardId, itemId);
    else {
        const phases = data.extensions.roadmap?.phases || [];
        const item = data.extensions.roadmap?.[kind].find((entry) => entry.id === itemId);
        const current = useAppStore.getState().portfolioRoadmapExpandedRowsByBoardId[boardId];
        const expanded = {
            ...revealPhaseAncestors(current, phases, item?.parentId),
            [roadmapWorkAreaKey(kind, itemId)]: true
        };
        useAppStore.setState((state) => ({
            portfolioRoadmapExpandedRowsByBoardId: { ...state.portfolioRoadmapExpandedRowsByBoardId, [boardId]: expanded }
        }));
    }
    useAppStore.setState({ selectedPortfolioViewMode: 'roadmap' });
    updatePortfolioUrlState();
}

export function setAllRoadmapProjectsExpanded(expanded: boolean, boardId?: string): void {
    useAppStore.setState((state) => {
        const rows = { ...state.portfolioRoadmapExpandedRowsByBoardId };
        for (const board of state.portfolioBoards) {
            if (boardId ? board.id !== boardId : !isRoadmapProjectVisible(board.data.extensions.project?.status)) continue;
            rows[board.id] = { ...rows[board.id], ...(!boardId ? { [ROADMAP_PROJECT_KEY]: expanded } : {}) };
            if (!expanded) {
                for (const key of Object.keys(rows[board.id])) {
                    if (/^(phase|sprint):/.test(key)) rows[board.id][key] = false;
                }
            }
            for (const phase of board.data.extensions.roadmap?.phases || []) {
                rows[board.id][roadmapPhaseTreeKey(phase.id)] = !expanded;
            }
        }
        return { portfolioRoadmapExpandedRowsByBoardId: rows };
    });
}
