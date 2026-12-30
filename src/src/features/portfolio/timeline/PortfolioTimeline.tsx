import { Fragment, memo, useCallback, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { useProjectHistory } from '../hooks/useProjectHistory';
import { useAppStore } from '../state/store';
import { portfolioActions as actions } from '../commands/portfolioCommands';
import { setPortfolioViewMode } from '../commands/portfolioControls';
import { formatDate, formatTimestamp } from '@/domain/dates';
import { allActivity, filterActivity, operationTrigger, timelineOperations, type Operation } from '@/domain/timelineActivity';
import { useI18n } from '@/shared/i18n';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { TimelineFilters } from './TimelineFilters';
import { ActivityDetail, effectSummary } from './ActivityDetail';
import { describeTimelineEvent } from './timelineEventText';
import type { BoardData } from '@/domain/types';
import type { PortfolioTimelineViewModel } from '../types';

function primary(operation: Operation) {
    return operation.effects.find(effect => effect.origin !== 'automation') || operation.effects[0];
}

const ActivityRow = memo(function ActivityRow({ result, selected, data, select, available }: {
    result: ReturnType<typeof filterActivity>[number]; selected: boolean; data: BoardData; select: (index: number) => void; available: boolean;
}) {
    const i18n = useI18n();
    const { t } = i18n;
    const [expanded, setExpanded] = useState(false);
    const { operation, matches } = result;
    const item = matches.find(effect => effect.origin !== 'automation') || matches[0];
    const { event } = item;
    const restore = event.kind === 'board.restored';
    const from = restore && data.extensions.timeline?.events.find(entry => entry.id === event.meta?.fromEventId);
    const matched = new Set(matches);
    const extra = operation.effects.filter(effect => !matched.has(effect));
    const id = `timeline-details-${operation.end}`;
    return <article className={`timeline-event-item${selected ? ' active' : ''}`} data-event-index={operation.end} aria-current={selected ? 'step' : undefined}>
        <div className="timeline-event-row">
            <button type="button" className="timeline-disclosure" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
                <WorkspaceIcon name={expanded ? 'chevronDown' : 'chevronRight'} />
                <span><span className="timeline-event-summary">{effectSummary(item, i18n)}</span>
                    <span className="timeline-meta"><time dateTime={event.at}>{formatTimestamp(event.at)}</time> · {item.author || t('history.unknown')} · {[...new Set(matches.map(effect => t(`timeline.${effect.origin}`)))].join(' · ')}
                        {matches.length > 1 && <> · {t('history.changeCount.other', { count: matches.length })}</>}
                    </span>
                    {restore && <span className="timeline-meta">{t('history.origin')}: {from ? `${formatTimestamp(from.at)} · ${describeTimelineEvent(from, i18n.language)}` : event.meta?.fromTimestamp ? formatTimestamp(event.meta.fromTimestamp) : t('history.unavailable')}</span>}
                </span>
            </button>
            <div className="timeline-row-actions">
                {restore && operation.start > 0 && <button className="btn" disabled={!available} onClick={() => select(operation.start - 1)}>{t('timeline.previous')}</button>}
                <button className={selected ? 'timeline-selected' : 'btn'} data-action="timeline-select-event" disabled={!available}
                    aria-disabled={selected || !available} onClick={() => { if (!selected) select(operation.end); }}>
                    <WorkspaceIcon name={selected ? 'check' : 'eye'} />{t(selected ? 'common.selected' : 'timeline.view')}
                </button>
            </div>
        </div>
        <div id={id} hidden={!expanded}>{expanded && <>
            {matches.map(effect => <ActivityDetail key={effect.index} item={effect} data={data} showHeading={operation.effects.length > 1} />)}
            {!!extra.length && <h4>{t('timeline.extra')}</h4>}
            {extra.map(effect => <ActivityDetail key={effect.index} item={effect} data={data} />)}
        </>}</div>
    </article>;
});

const pageSize = 60;
function Feed({ view, data }: { view: PortfolioTimelineViewModel; data: BoardData }) {
    const i18n = useI18n();
    const { t } = i18n;
    const events = view.timeline!.events;
    const { operations, authors } = useMemo(() => timelineOperations(events), [events]);
    const [filter, setFilter] = useState(allActivity);
    const results = useMemo(() => filterActivity(operations, filter), [operations, filter]);
    const [limit, setLimit] = useState(pageSize);
    const [offset, setOffset] = useState(0);
    const list = useRef<HTMLDivElement>(null);
    const position = operations.findIndex(op => op.end === view.selectedIndex);
    const selected = primary(operations[position]);
    const row = results.findIndex(result => result.operation.end === view.selectedIndex);
    const available = Boolean(events[0].snapshot?.board);
    const select = useCallback((index: number) => actions.setPortfolioTimelineSelection(view.boardId, index), [view.boardId]);
    const more = () => setLimit(count => count + pageSize);
    const summary = effectSummary(selected, i18n);
    const date = formatTimestamp(view.selectedEvent!.at);
    return <>
        <div className="timeline-controls">
            <div className="timeline-summary-row"><h2>{t('timeline.activity')}</h2>
                <span>{t('timeline.event', { current: position + 1, total: operations.length })}</span>
                <span className="timeline-event-detail-title" title={summary}>{summary}</span><time dateTime={view.selectedEvent!.at}>{date}</time>
            </div>
            {!available || operations.length === 1 ? <p role="status">{t(available ? 'timeline.baselineOnly' : 'timeline.gap')}</p> :
            <div className="timeline-slider-row">
                <input type="range" className="timeline-slider" min={0} max={operations.length - 1} value={position}
                    aria-label={t('timeline.sliderLabel', { board: view.boardTitle })} aria-valuetext={t('timeline.selectedEvent', { summary, date })}
                    onInput={e => select(operations[Number(e.currentTarget.value)].end)} />
                <button className="btn" data-action="timeline-latest" onClick={() => actions.movePortfolioTimelineToLatest(view.boardId)}>{t('common.latest')}</button>
            </div>}
            <TimelineFilters value={filter} authors={authors} change={next => { setFilter(next); setOffset(0); setLimit(pageSize); list.current?.scrollTo(0, 0); }} />
            <div className="timeline-count">
                <span role="status">{t('timeline.count', { shown: results.length, total: operations.length })}
                    {row < 0 && ` · ${t('timeline.selectedOutside')}`}
                </span>
                {row >= 0 && <button className="btn-text" onClick={() => {
                    if (row < offset || row >= limit) flushSync(() => {
                        setOffset(Math.max(0, row - pageSize));
                        setLimit(row + pageSize);
                    });
                    list.current?.querySelector<HTMLElement>('.active .timeline-disclosure')?.focus();
                }}>{t('timeline.locate')}</button>}
            </div>
        </div>
        <div className="timeline-event-list" ref={list} onScroll={e => {
            const el = e.currentTarget;
            if (limit < results.length && el.scrollHeight - el.scrollTop - el.clientHeight < 180) more();
        }}>
            {!results.length && <p className="timeline-message" role="status">{t('history.noMatches')}</p>}
            {offset > 0 && <button className="btn" onClick={() => setOffset(Math.max(0, offset - pageSize))}>{t('timeline.newer')}</button>}
            {results.slice(offset, limit).map((result, index) => {
                const day = result.matches[0].day;
                return <Fragment key={result.operation.effects[0].event.id}>
                    {(index === 0 || day !== results[offset + index - 1].matches[0].day) && <h3>{formatDate(day)}</h3>}
                    <ActivityRow result={result} selected={row === offset + index} data={data} select={select} available={available} />
                </Fragment>;
            })}
            {limit < results.length && <button className="btn" onClick={more}>{t('projects.moreEvents')}</button>}
        </div>
    </>;
}

export function PortfolioTimeline({ active }: { active: boolean }) {
    const view = useAppStore(state => state.portfolioTimelineView);
    const data = useAppStore(state => state.portfolioBoards.find(entry => entry.id === view?.boardId)?.data);
    const load = useProjectHistory(view?.boardId || '', active);
    const { language, t } = useI18n();
    const [visited, setVisited] = useState(active);
    if (active && !visited) setVisited(true);
    if (!view || !data || !visited && !view.isPreview) return null;
    return <>
        {view.isPreview && <div className="timeline-preview-banner active">
            <div role="status"><strong><WorkspaceIcon name="lock" size={14} />{t('timeline.historicalPreview')} · {t('timeline.only')}</strong>
                <span>{view.boardTitle} · {formatTimestamp(view.selectedEvent!.at)} · {describeTimelineEvent(operationTrigger(view.timeline!.events, view.selectedIndex!), language)}</span></div>
            {!active && <button className="btn" onClick={() => setPortfolioViewMode('timeline')}>{t('timeline.return')}</button>}
            {view.hasHandle && view.timeline?.events[0]?.snapshot?.board && <button className="btn" data-action="timeline-restore" onClick={() => actions.restorePortfolioTimelineSelection()}>{t('timeline.restoreState')}</button>}
            <button className="btn btn-primary" data-action="timeline-back-present" onClick={() => actions.movePortfolioTimelineToLatest(view.boardId)}>{t('timeline.backToPresent')}</button>
        </div>}
        <section id="portfolioTimelinePanel" className="timeline-panel" hidden={!active} aria-label={t('timeline.title')}>
            {load.error ? <div role="alert">{load.error} <button className="btn" onClick={load.retry}>{t('common.retry')}</button></div>
                : load.loading && !projectStorage.isHistoryLoaded(view.boardId) ? <p role="status"><span className="save-spinner" /> {t('history.loading')}</p>
                : view.timeline?.events.length ? <Feed key={view.boardId} data={data} view={view} /> : <p>{t('timeline.noEvents', { board: view.boardTitle })}</p>}
        </section>
    </>;
}
