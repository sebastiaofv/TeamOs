import type { DashboardInspect, DashboardSelection } from './DashboardActivity';
import type { DashboardActivityLayout } from '@/domain/dashboardActivityLayout';
import { formatDate } from '@/domain/dates';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { FloatingPanel, Popover } from '@/shared/ui/FloatingPanel';
import { DateInput } from '@/shared/ui/DateInput';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RoadmapItem } from '@/domain/types';
import { SprintAnalyticsLoading } from './SprintAnalyticsLoading';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { SprintAnalytics } from './SprintAnalytics';
import { useProjectHistory } from '@/features/portfolio/hooks/useProjectHistory';
import { getSprintCatalog } from '@/domain/sprintCatalog';
import { DashboardOverview } from './DashboardOverview';
import { DashboardWidgetMenu } from './DashboardWidgetMenu';
import { useAppStore } from '@/features/portfolio/state/store';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';
import { buildPortfolioDashboardContext } from '@/features/portfolio/queries/portfolioDashboardViews';
import { navigateToRoadmapItem } from '@/features/portfolio/roadmap/roadmapTreeState';
import { portfolioActions as actions } from '@/features/portfolio/commands/portfolioCommands';
import { useI18n } from '@/shared/i18n';
import { useLocalToday } from '@/shared/hooks/useLocalToday';

function shiftIsoDate(isoDate: string, days: number): string {
    const date = new Date(`${isoDate}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return isoDate;
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function Dashboard({ boardId, hidden }: { boardId: string; hidden: boolean }) {
    const state = useAppStore(useShallow((value) => ({ portfolioBoards: value.portfolioBoards, selectedPortfolioBoardId: value.selectedPortfolioBoardId, portfolioTimelineSelection: value.portfolioTimelineSelection, unloadedRelationSources: value.unloadedRelationSources })));
    const today = useLocalToday();
    const { t } = useI18n();
    const [tab, setTab] = useState<'overview' | 'sprintAnalytics'>('overview');
    const historyLoad = useProjectHistory(boardId, !hidden && tab === 'sprintAnalytics');
    const [datesOpen, setDatesOpen] = useState(false);
    const [selectedSprint, setSelectedSprint] = useState('');
    const [drill, setDrill] = useState<DashboardSelection>(null);
    const [from, setFrom] = useState(() => shiftIsoDate(today, -7));
    const [to, setTo] = useState('');
    const [historicalRange, setHistoricalRange] = useState<{ eventIndex: number; from: string; to: string } | null>(null);
    const [localActivityLayout, setLocalActivityLayout] = useState<DashboardActivityLayout | null>(null);
    const previewEventIndex = state.portfolioTimelineSelection.boardId === boardId ? state.portfolioTimelineSelection.eventIndex : null;
    const isHistoricalPreview = useAppStore((value) => value.portfolioTimelineView?.isPreview === true);
    const activeFrom = isHistoricalPreview && historicalRange?.eventIndex === previewEventIndex ? historicalRange.from : from;
    const activeTo = isHistoricalPreview && historicalRange?.eventIndex === previewEventIndex ? historicalRange.to : to;
    const context = useMemo(
        () => hidden ? null : buildPortfolioDashboardContext(state, {
            from: activeFrom,
            to: activeTo,
            today,
            tab,
            localLayout: localActivityLayout,
            autoClampHistorical: isHistoricalPreview && historicalRange?.eventIndex !== previewEventIndex
        }),
        [hidden, state, activeFrom, activeTo, today, tab, localActivityLayout, isHistoricalPreview, historicalRange, previewEventIndex]
    );
    const timeline = context?.timeline || null;
    const board = timeline?.boardRecord;
    const data = context?.sourceData;
    const displayData = context?.overview?.data;
    const sprintOptions = useMemo(() => {
        if (!data || tab !== 'sprintAnalytics') return [];
        const items = new Map((data.extensions.roadmap?.sprints || []).map(sprint => [sprint.id, sprint]));
        for (const closure of data.extensions.sprintResults?.closures || []) items.set(closure.sprintId, closure.sprint);
        const numbers = new Map(getSprintCatalog(data).entries.map(entry => [entry.sprintId, entry.number]));
        return [...items.values()].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '') || (numbers.get(b.id) || 0) - (numbers.get(a.id) || 0));
    }, [data, tab]);
    const selectedSprintId = sprintOptions.some(sprint => sprint.id === selectedSprint) ? selectedSprint : '';
    const projectIdentityByBoardId = useAppStore((s) => s.projectIdentityByBoardId);
    const canSaveLayout = Boolean(isBoardWritableForIdentity(board, projectIdentityByBoardId) && !timeline?.isPreview);
    const changeActivityLayout = (layout: DashboardActivityLayout) => {
        setDrill(null);
        if (canSaveLayout) { setLocalActivityLayout(null); void actions.saveDashboardActivityLayout(boardId, layout); }
        else setLocalActivityLayout(layout);
    };
    // Changing source state invalidates a drilldown so old rows cannot masquerade as current data.
    const source = useRef(displayData);
    useEffect(() => { if (source.current !== displayData) { source.current = displayData; setDrill(current => current && 'kind' in current ? current : null); } }, [displayData]);
    if (hidden) return null;
    if (context?.historyUnavailable) return <section className="dashboard-panel"><p>{t('dashboard.noHistoryBaseline')}</p><button type="button" className="btn" onClick={() => actions.movePortfolioTimelineToLatest(boardId)}>{t('dashboard.current')}</button></section>;
    if (!context || !board || !data || !timeline) return null;
    const { end, start, referenceDate, invalidPeriod, layout, overview } = context;
    const updateFrom = (value: string) => {
        if (isHistoricalPreview && previewEventIndex !== null) setHistoricalRange({ eventIndex: previewEventIndex, from: value, to: activeTo });
        else setFrom(value);
        setDrill(current => current && 'kind' in current ? current : null);
    };
    const updateTo = (value: string) => {
        if (isHistoricalPreview && previewEventIndex !== null) setHistoricalRange({ eventIndex: previewEventIndex, from: start, to: value });
        else setTo(value);
        setDrill(current => current && 'kind' in current ? current : null);
    };
    const useEventWeek = () => {
        const nextFrom = shiftIsoDate(referenceDate, -7);
        if (isHistoricalPreview && previewEventIndex !== null) setHistoricalRange({ eventIndex: previewEventIndex, from: nextFrom, to: referenceDate });
        else { setFrom(nextFrom); setTo(referenceDate); }
        setDrill(null);
    };
    const inspect: DashboardInspect = (name, members, context = displayData || data) => setDrill({ name, tasks: members, data: context, historyEventIndex: context === displayData ? overview?.historyEventIndex : undefined });
    const openRoadmap = (kind: 'phases' | 'milestones' | 'sprints', item: RoadmapItem) => {
        if (overview?.historyEventIndex !== undefined) actions.setPortfolioTimelineSelection(boardId, overview.historyEventIndex);
        navigateToRoadmapItem(boardId, kind, item.id, displayData || data);
    };
    return <>
        <p className="sr-only dashboard-context" role="status">{timeline.isPreview ? t('dashboard.historical', { at: timeline.selectedEvent!.at }) : tab === 'overview' && end < today ? t('dashboard.asOf', { date: end }) : t('dashboard.current')}</p>
        <div className="dashboard-toolbar">
        <div className="dashboard-tabs" role="group" aria-label={t('dashboard.title')}>
            {(['overview', 'sprintAnalytics'] as const).map((value) => <button type="button" className={`btn${tab === value ? ' active' : ''}`} key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setDatesOpen(false); setDrill(null); }}>{t(`dashboard.${value}`)}</button>)}
        </div>
        <div className="dashboard-controls dashboard-filters">
            {tab === 'overview' ? <><DashboardWidgetMenu layout={layout} onChange={changeActivityLayout} shared={canSaveLayout} hidden={hidden} />
            <div className="dashboard-date-range"><span id="dashboardDatesLabel" className="sr-only">{t('dashboard.dateRange')}</span>
                <Popover.Root open={datesOpen && !hidden} onOpenChange={setDatesOpen}>
                    <Popover.Trigger asChild><button type="button" className="btn dashboard-range-field" aria-labelledby="dashboardDatesLabel dashboardDatesValue"><WorkspaceIcon name="planner" /><span id="dashboardDatesValue">{formatDate(start) || t('dashboard.na')} – {formatDate(end)}</span><WorkspaceIcon name="chevronDown" /></button></Popover.Trigger>
                    <FloatingPanel className="dashboard-range-panel" data-table-panel aria-labelledby="dashboardDatesLabel">
                        <label>{t('dashboard.startDate')}<DateInput aria-label={t('dashboard.startDate')} value={start} max={end} onChange={(event) => updateFrom(event.target.value)} /></label>
                        <label>{t('dashboard.endDate')}<DateInput disabled={isHistoricalPreview} aria-label={t('dashboard.endDate')} value={end} min={start} max={referenceDate} onChange={(event) => updateTo(event.target.value)} /></label>
                    </FloatingPanel>
                </Popover.Root>
            </div></> : <label className="dashboard-sprint-picker"><span className="sr-only">{t('roadmap.sprint')}</span><WorkspaceIcon name="runner" /><select aria-label={t('roadmap.sprint')} value={selectedSprintId} onChange={event => setSelectedSprint(event.target.value)}><option value="">{t('dashboard.allSprints')}</option>{sprintOptions.map(sprint => <option key={sprint.id} value={sprint.id}>{sprint.title}</option>)}</select></label>}
        </div></div>
        {tab === 'sprintAnalytics' ? historyLoad.loading && !projectStorage.isHistoryLoaded(boardId) ? <SprintAnalyticsLoading message={t('dashboard.analytics.loading.project')} /> : historyLoad.error ? <div role="alert"><p>{historyLoad.error}</p><button type="button" className="btn" onClick={historyLoad.retry}>{t('projects.loadHistory')}</button></div> : <SprintAnalytics boardId={boardId} data={data} selected={selectedSprintId} /> : invalidPeriod ? <div className="dashboard-invalid-period" role="alert"><p>{t('dashboard.invalidPeriod')}</p><button type="button" className="btn" onClick={useEventWeek}>{t('dashboard.useEventWeek')}</button></div> : !overview ? <p role="status">{t('dashboard.noHistoryBaseline')}</p> : <>
            <details className="dashboard-reporting-info"><summary aria-label={t('dashboard.reportingInfo')} title={t('dashboard.reportingInfo')}><WorkspaceIcon name="info" /></summary><p className="dashboard-note">{t('dashboard.periodNote', { date: end })}</p></details>
            <DashboardOverview report={overview} boardId={boardId} selection={drill} onSelect={setDrill} inspect={inspect} openRoadmap={openRoadmap} />
        </>}

    </>;
}

export function PortfolioDashboard({ hidden }: { hidden: boolean }) {
    const boardId = useAppStore((state) => state.selectedPortfolioBoardId);
    return <section id="portfolioDashboard" className={`portfolio-dashboard${hidden ? ' hidden' : ''}`} aria-label="Dashboard">{boardId && <Dashboard key={boardId} boardId={boardId} hidden={hidden} />}</section>;
}
