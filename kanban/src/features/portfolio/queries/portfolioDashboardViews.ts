// Dashboard view-model query seam: resolves live vs. historical snapshot,
// cross-project dependency blockers, active phase scope, and timeline context
// so PortfolioDashboard and DashboardOverview stay thin presentation modules.

import { dashboardSnapshot } from '@/domain/dashboardReport';
import { permanentBlockedIds } from '@/domain/permanentRelations';
import type { BoardData } from '@/domain/types';
import type { SelectorState } from './portfolioRowViews';
import { getSelectedPortfolioTimelineView, type PortfolioTimelineSelectionView } from './portfolioTimelineViews';

export type PortfolioDashboardContext = {
    timeline: PortfolioTimelineSelectionView | null;
    historyUnavailable: boolean;
    sourceData: BoardData | null;
    referenceDate: string;
    end: string;
    invalidPeriod: boolean;
    snapshot: { data: BoardData; index: number | null } | null;
    displayData: BoardData | undefined;
    activePhase: string;
    dependencyBlockedIds: ReadonlySet<number>;
};

export function buildPortfolioDashboardContext(
    state: SelectorState,
    { boardId, from, to, phaseId, today }: { boardId: string; from: string; to: string; phaseId: string; today: string }
): PortfolioDashboardContext {
    const timeline = getSelectedPortfolioTimelineView(state);
    const board = timeline?.boardRecord;
    const historyUnavailable = Boolean(timeline?.isPreview && !timeline.timeline?.events[0]?.snapshot?.board);
    const sourceData = historyUnavailable
        ? null
        : (timeline?.isPreview && timeline.projectedBoard && timeline.timeline
            ? {
                ...timeline.projectedBoard,
                extensions: {
                    ...timeline.projectedBoard.extensions,
                    timeline: { ...timeline.timeline, events: timeline.timeline.events.slice(0, timeline.selectedIndex! + 1) }
                }
            }
            : (board?.data || null));

    const referenceDate = timeline?.isPreview ? timeline.selectedEvent!.at.slice(0, 10) : today;
    const end = to || referenceDate;
    const invalidPeriod = from > end;
    const snapshot = sourceData && !invalidPeriod ? dashboardSnapshot(sourceData, end, referenceDate) : null;
    const displayData = snapshot?.data;
    const historicalContext = Boolean(timeline?.isPreview || end < today);
    const dependencyBlockedIds = displayData
        ? permanentBlockedIds(
            displayData,
            historicalContext
                ? [{ id: boardId, data: displayData }]
                : (state?.portfolioBoards || []).map((project) => project.id === boardId ? { ...project, data: displayData } : project),
            historicalContext ? [] : (state?.unloadedRelationSources || []).flatMap((entry) => entry.relations)
        )
        : new Set<number>();
    const activePhase = displayData?.extensions.roadmap?.phases.some((phase) => phase.id === phaseId) ? phaseId : '';

    return {
        timeline,
        historyUnavailable,
        sourceData,
        referenceDate,
        end,
        invalidPeriod,
        snapshot,
        displayData,
        activePhase,
        dependencyBlockedIds
    };
}
