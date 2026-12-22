// Dashboard view-model query seam: resolves live vs. historical snapshot,
// cross-project dependency blockers, active phase scope, and timeline context
// so PortfolioDashboard and DashboardOverview stay thin presentation modules.
// Also owns WeakMap-keyed memoization over immutable store BoardData objects so
// alternating views or Dashboard tabs reuses derived reports without leaking
// memory or mutating domain purity.

import {
    dashboardActiveSprints,
    dashboardInProgress,
    dashboardMilestones,
    dashboardOverviewPlanning,
    dashboardPeriodWorkitems,
    dashboardSnapshot
} from '@/domain/dashboardReport';
import { permanentBlockedIds } from '@/domain/permanentRelations';
import type { BoardData } from '@/domain/types';
import type { SelectorState } from './portfolioRowViews';
import { getSelectedPortfolioTimelineView, type PortfolioTimelineSelectionView } from './portfolioTimelineViews';

const MAX_CACHE_ENTRIES_PER_BOARD = 12;
function memoByBoard<T>(cache: WeakMap<BoardData, Map<string, T>>, data: BoardData, key: string, compute: () => T): T {
    let entries = cache.get(data);
    if (!entries) {
        entries = new Map();
        cache.set(data, entries);
    }
    if (entries.has(key)) return entries.get(key)!;
    if (entries.size >= MAX_CACHE_ENTRIES_PER_BOARD) entries.clear();
    const value = compute();
    entries.set(key, value);
    return value;
}

const snapshotCache = new WeakMap<BoardData, Map<string, ReturnType<typeof dashboardSnapshot>>>();
const planningCache = new WeakMap<BoardData, Map<string, ReturnType<typeof dashboardOverviewPlanning>>>();
const milestonesCache = new WeakMap<BoardData, Map<string, ReturnType<typeof dashboardMilestones>>>();
const sprintsCache = new WeakMap<BoardData, Map<string, ReturnType<typeof dashboardActiveSprints>>>();
const activityCache = new WeakMap<BoardData, WeakMap<BoardData, Map<string, DashboardOverviewActivity>>>();

export type DashboardOverviewActivity = {
    period: ReturnType<typeof dashboardPeriodWorkitems>;
    current: ReturnType<typeof dashboardInProgress>;
};

export function getCachedDashboardOverviewPlanning(data: BoardData, end: string) {
    return memoByBoard(planningCache, data, end, () => dashboardOverviewPlanning(data, '', end));
}

export function getCachedDashboardOverviewMilestones(
    data: BoardData,
    end: string,
    milestones: ReturnType<typeof dashboardOverviewPlanning>['milestones']
) {
    return memoByBoard(milestonesCache, data, end, () => dashboardMilestones(data, end, milestones));
}

export function getCachedDashboardOverviewSprints(data: BoardData, end: string, start: string) {
    return memoByBoard(sprintsCache, data, `${start}\u0000${end}`, () => dashboardActiveSprints(data, end, start));
}

export function getCachedDashboardOverviewActivity(source: BoardData, data: BoardData, start: string, end: string): DashboardOverviewActivity {
    let byEndData = activityCache.get(source);
    if (!byEndData) {
        byEndData = new WeakMap();
        activityCache.set(source, byEndData);
    }
    return memoByBoard(byEndData, data, `${start}\u0000${end}`, () => ({
        period: dashboardPeriodWorkitems(source, data, '', start, end),
        current: dashboardInProgress(data)
    }));
}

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
    const snapshot = sourceData && !invalidPeriod
        ? memoByBoard(snapshotCache, sourceData, `${end}\u0000${referenceDate}`, () => dashboardSnapshot(sourceData, end, referenceDate))
        : null;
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
