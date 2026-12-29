import { dashboardActivityLayout, isActivityWidget, type DashboardActivityLayout } from '@/domain/dashboardActivityLayout';
import {
    dashboardActiveSprints, dashboardControl, dashboardEpics, dashboardInProgress,
    dashboardMetrics, dashboardMilestones, dashboardOverviewPlanning, dashboardPeriodWorkitems,
    dashboardSnapshot, dashboardStatistics, dashboardTasks
} from '@/domain/dashboardReport';
import { permanentBlockedIds } from '@/domain/permanentRelations';
import { reconstructBoardStateFromTimeline } from '@/domain/timeline';
import type { BoardData } from '@/domain/types';
import { withWorkflowReadCache } from '@/domain/workflow';
import type { SelectorState } from './portfolioRowViews';
import { getSelectedPortfolioTimeline } from './portfolioTimelineViews';

// Each immutable store board owns a bounded set of projections. Replacing the
// board on edit, reload or history hydration invalidates its whole preview tree.
const MAX_CACHE_ENTRIES_PER_BOARD = 12;
function cachedProjection<Keys extends (string | number)[], Result>(compute: (data: BoardData, ...keys: Keys) => Result) {
    const cache = new WeakMap<BoardData, Map<string, Result>>();
    return (data: BoardData, ...keys: Keys) => {
        let entries = cache.get(data);
        if (!entries) {
            entries = new Map();
            cache.set(data, entries);
        }
        const key = keys.join('\u0000');
        if (entries.has(key)) return entries.get(key)!;
        const result = compute(data, ...keys);
        if (entries.size >= MAX_CACHE_ENTRIES_PER_BOARD) entries.clear();
        entries.set(key, result);
        return result;
    };
}

const previewAt = cachedProjection((data, index: number) => {
    const projected = reconstructBoardStateFromTimeline(data, index);
    const timeline = data.extensions.timeline!;
    return {
        ...projected,
        extensions: { ...projected.extensions, timeline: { ...timeline, events: timeline.events.slice(0, index + 1) } }
    };
});

// The activity period needs both the complete source prefix and the
// report-end snapshot. Keep its lazy cache with that exact pair.
const snapshotAt = cachedProjection((source, end: string, referenceDate: string) => {
    const snapshot = dashboardSnapshot(source, end, referenceDate);
    if (!snapshot) return null;
    const activity = cachedProjection((data, start: string) => ({
        period: dashboardPeriodWorkitems(source, data, '', start, end),
        current: dashboardInProgress(data)
    }));
    return { ...snapshot, activityFrom: (start: string) => activity(snapshot.data, start) };
});

const overviewAt = cachedProjection((data, end: string) => {
    const planning = dashboardOverviewPlanning(data, '', end);
    return {
        planning,
        milestones: dashboardMilestones(data, end, planning.milestones),
        statistics: dashboardStatistics(data, ''),
        epics: dashboardEpics(data)
    };
});
const periodOverview = cachedProjection((data, start: string, end: string) => ({
    sprints: dashboardActiveSprints(data, end, start),
    controls: dashboardControl(data, '', start, end)
}));

export type DashboardOverviewReport = NonNullable<ReturnType<typeof buildPortfolioDashboardContext>['overview']>;
export type DashboardOverviewActivity = NonNullable<DashboardOverviewReport['activity']>;

type DashboardOptions = {
    from: string;
    to: string;
    today: string;
    tab: 'overview' | 'sprintAnalytics';
    localLayout?: DashboardActivityLayout | null;
    autoClampHistorical?: boolean;
};

function subtractDaysIso(isoDate: string, days: number): string {
    const date = new Date(`${isoDate}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return isoDate;
    date.setUTCDate(date.getUTCDate() - days);
    return date.toISOString().slice(0, 10);
}

export function buildPortfolioDashboardContext(state: SelectorState, { from, to, today, tab, localLayout, autoClampHistorical = false }: DashboardOptions) {
    const timeline = getSelectedPortfolioTimeline(state);
    const board = timeline?.boardRecord;
    const historyUnavailable = Boolean(timeline?.isPreview && !timeline.timeline?.events[0]?.snapshot?.board);
    const sourceData = !board || historyUnavailable ? null
        : timeline?.isPreview ? previewAt(board.data, timeline.selectedIndex!) : board.data;
    const referenceDate = timeline?.isPreview ? timeline.selectedEvent!.at.slice(0, 10) : today;
    const rawEnd = to || referenceDate;
    const end = timeline?.isPreview && rawEnd > referenceDate ? referenceDate : rawEnd;
    const start = (autoClampHistorical || (timeline?.isPreview && !to)) && from > end
        ? subtractDaysIso(end, 7)
        : from;
    const invalidPeriod = start > end;
    const layout = localLayout ?? dashboardActivityLayout(board?.data.extensions.dashboardActivity);
    const snapshot = sourceData && tab === 'overview' && !invalidPeriod ? snapshotAt(sourceData, end, referenceDate) : null;
    const overview = board && sourceData && snapshot ? withWorkflowReadCache(() => {
        const { data } = snapshot;
        const visible = layout.order.filter((key) => !layout.hidden.includes(key));
        // Other projects can change without invalidating this project's history.
        const historical = timeline?.isPreview || end < today;
        const blocked = permanentBlockedIds(data,
            historical ? [{ id: board.id, data }] : (state?.portfolioBoards || []).map((project) =>
                project.id === board.id ? { ...project, data } : project),
            historical ? [] : (state?.unloadedRelationSources || []).flatMap((entry) => entry.relations));
        return {
            data, source: sourceData, visible, historyEventIndex: snapshot.index ?? undefined,
            metrics: dashboardMetrics(data, dashboardTasks(data), end, blocked),
            ...overviewAt(data, end),
            ...periodOverview(data, start, end),
            activity: visible.some(isActivityWidget) ? snapshot.activityFrom(start) : undefined
        };
    }) : null;

    return { timeline, historyUnavailable, sourceData, referenceDate, start, end, invalidPeriod, layout, overview };
}
