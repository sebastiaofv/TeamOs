import { useState } from 'react';
import { activityTypes, allActivity, origins, type ActivityFilter } from '@/domain/timelineActivity';
import { useI18n } from '@/shared/i18n';
import { DateInput } from '@/shared/ui/DateInput';
import { FloatingPanel, Popover } from '@/shared/ui/FloatingPanel';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';

type EventTypeSelection = ActivityFilter['types'];

function EventTypes({ types, change }: { types: EventTypeSelection; change: (types: EventTypeSelection) => void }) {
    const { t } = useI18n();
    return <Popover.Root>
        <Popover.Trigger asChild>
            <button type="button" className={`btn portfolio-filters-btn timeline-types-trigger${types.length ? ' has-active' : ''}`}>
                <WorkspaceIcon name="filters" className="portfolio-filters-icon" />{t('timeline.types')}
                {types.length > 0 && <span className="portfolio-filters-badge">{types.length}</span>}
                <WorkspaceIcon name="chevronDown" size={14} />
            </button>
        </Popover.Trigger>
        <Popover.Portal>
            <FloatingPanel className="portfolio-filters-panel timeline-types" align="start" aria-label={t('timeline.types')}>
                <div className="portfolio-filters-panel-head">
                    <h2>{t('timeline.types')}</h2>
                    <button className="btn-text" type="button" disabled={!types.length} onClick={() => change([])}>{t('toolbar.resetShort')}</button>
                </div>
                <div className="timeline-type-options">
                    {activityTypes.map(type => <label key={type}>
                        <input type="checkbox" checked={types.includes(type)} onChange={event => change(event.target.checked
                            ? [...types, type] : types.filter(entry => entry !== type))} />
                        {t(`timeline.${type}`)}
                    </label>)}
                </div>
                <div className="portfolio-filters-panel-foot">
                    <span role="status">{types.length ? t('table.selected', { count: types.length }) : t('common.all')}</span>
                    <Popover.Close className="btn">{t('toolbar.done')}</Popover.Close>
                </div>
            </FloatingPanel>
        </Popover.Portal>
    </Popover.Root>;
}

export function TimelineFilters({ value, authors, change }: {
    value: ActivityFilter; authors: Map<string, string>; change: (filter: ActivityFilter) => void;
}) {
    const { t } = useI18n();
    const { types, origin, author, from, to } = value;
    const [expanded, setExpanded] = useState(false);
    const [reset, setReset] = useState(0);
    const count = types.length + [origin, author, from, to].filter(Boolean).length;
    const invalidRange = !!to && from > to;
    const selected = types.map(type => t(`timeline.${type}`)).join(' · ');
    return <>
        <button type="button" className="btn portfolio-filters-btn timeline-filter-toggle" aria-expanded={expanded} aria-controls="timeline-filters" onClick={() => setExpanded(!expanded)}>
            <WorkspaceIcon name="filters" />{t('toolbar.filtersButton')}
            {count > 0 && <span className="portfolio-filters-badge">{count}</span>}
            <WorkspaceIcon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} />
        </button>
        <div id="timeline-filters" className={`timeline-filters${expanded ? ' expanded' : ''}`}>
            <div className="timeline-filter-actions">
                <EventTypes types={types} change={next => change({ ...value, types: next })} />
                <button type="button" className="btn-text timeline-clear" onClick={() => { change(allActivity); setReset(reset + 1); }}>{t('timeline.clear')}</button>
            </div>
            <label>{t('timeline.origin')}
                <select value={origin} className={origin ? 'changed' : ''} onChange={e => change({ ...value, origin: e.target.value as ActivityFilter['origin'] })}>
                    <option value="">{t('history.category.all')}</option>
                    {origins.map(option => <option key={option} value={option}>{t(`timeline.${option}`)}</option>)}
                </select>
            </label>
            <label>{t('timeline.author')}
                <select value={author} className={author ? 'changed' : ''} onChange={e => change({ ...value, author: e.target.value })}>
                    <option value="">{t('common.all')}</option>
                    {[...authors].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
            </label>
            {(['from', 'to'] as const).map(field => <label key={`${field}-${reset}`}>{t(field === 'from' ? 'timeline.start' : 'timeline.end')}
                <DateInput value={value[field]} className={value[field] ? 'changed' : ''} aria-invalid={invalidRange || undefined}
                    aria-describedby={invalidRange ? 'timeline-range-error' : 'timeline-date-hint'} onChange={e => change({ ...value, [field]: e.target.value })} />
            </label>)}
            <p className="timeline-date-hint" id="timeline-date-hint">{t('timeline.dateHint')}</p>
        </div>
        {invalidRange && <p className="timeline-range-error" role="alert" id="timeline-range-error">{t('roadmap.dateOrderInvalid')}</p>}
        {selected && <p className="timeline-selected-types" title={selected}>{selected}</p>}
    </>;
}
