import { useMemo } from 'react';
import { getComments } from '@/domain/comments';
import { AUTOMATION_RULES } from '@/domain/hierarchyAutomations';
import { controlRecords } from '@/domain/projectControl';
import { activityChanges, type ActivityEffect } from '@/domain/timelineActivity';
import type { BoardData, TimelineEvent } from '@/domain/types';
import { formatTimestamp } from '@/domain/dates';
import { openDialog } from '@/app/overlays/dialogs';
import { useAppStore } from '../state/store';
import { portfolioActions } from '../commands/portfolioCommands';
import { getSelectedPortfolioTimelineView } from '../queries/portfolioTimelineViews';
import { useI18n } from '@/shared/i18n';
import { FIELDS } from './historyFields';
import { describeTimelineEvent, describeTimelineEventKind } from './timelineEventText';

type I18n = ReturnType<typeof useI18n>;

function fieldName(key: string, { t }: I18n) {
    return Object.hasOwn(FIELDS, key) ? t(FIELDS[key]) : key.replace(/([a-z])([A-Z])/g, '$1 $2');
}

function valueText(value: unknown, field: string, side: 'before' | 'after', event: TimelineEvent, { t }: I18n): string {
    if (value == null || value === '') return '—';
    if (Array.isArray(value)) return value.map(v => valueText(v, field, side, event, { t } as I18n)).join(', ') || '—';
    if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no');
    const labels = event.meta?.labels as Record<string, Record<string, Record<string, string>>> | undefined;
    const statuses = event.meta?.statusLabels as Record<string, string> | undefined;
    const label = (field === 'status' && statuses?.[String(value)]) || labels?.[side]?.[field]?.[String(value)];
    const text = typeof label === 'string' ? label : String(value);
    return /data:[^,]*;base64,/i.test(text) ? t('history.detailsUnavailable') : text;
}

export function effectSummary({ event }: ActivityEffect, i18n: I18n) {
    const { language, t } = i18n;
    const { meta, changes, kind } = event;
    const prefix = event.entityType === 'task' ? `${meta?.displayId || event.snapshot?.displayId || `#${event.entityId}`} · ` : '';
    const rule = AUTOMATION_RULES.find(key => key === meta?.automationRule);
    const outcome = meta?.automationOutcome;
    if (kind === 'task.comment.published') return prefix + t('history.commentPublished');
    if (rule && (outcome === 'approved' || outcome === 'automatic' || outcome === 'rejected' || outcome === 'blocked')) {
        return prefix + t(`automations.history.${outcome}`, { rule: t(`automations.${rule}.name`),
            from: valueText(meta?.previousStatus, 'status', 'before', event, i18n), to: valueText(meta?.proposedStatus, 'status', 'after', event, i18n) });
    }
    const text = describeTimelineEvent(event, language);
    const summary = text.startsWith(`${kind}:`) ? describeTimelineEventKind(kind, language) + text.slice(kind.length)
        : text && text !== kind ? text : describeTimelineEventKind(kind, language);
    if (outcome === 'failed' || outcome === 'unchanged') return `${prefix}${summary} · ${t(outcome === 'failed' ? 'timeline.failed' : 'timeline.noChange')}`;
    if (meta?.action === 'done' && meta.roadmapKind === 'sprints') return `${summary} · ${t('timeline.sprintClose')}`;
    if (changes?.status) return `${prefix}${summary} · ${valueText(changes.status.before, 'status', 'before', event, i18n)} → ${valueText(changes.status.after, 'status', 'after', event, i18n)}`;
    if (changes?.sprintId && meta?.allocationCause) return `${prefix}${summary} · ${t(meta.allocationCause === 'inherited' ? 'timeline.inherited' : 'timeline.removed')}`;
    const fields = Object.keys(changes || {}).filter(field => Object.hasOwn(FIELDS, field));
    return prefix + summary + (fields.length && kind === 'task.updated' ? ` · ${fields.map(field => fieldName(field, i18n)).join(', ')}` : '');
}

function EntityLink({ event }: { event: TimelineEvent }) {
    const { t } = useI18n();
    const view = useAppStore(state => getSelectedPortfolioTimelineView(state)?.projectedBoard);
    const boardId = useAppStore(state => state.selectedPortfolioBoardId);
    if (!view) return null;
    if (event.entityType === 'task') {
        const task = view.board.tasks.find(task => task.id === Number(event.entityId));
        return task ? <button className="btn btn-compact" onClick={() => portfolioActions.openPortfolioTaskDetails(boardId, task.id)}>{task.displayId || `#${task.id}`} · {task.title}</button> : <span>{t('timeline.missing')}</span>;
    }
    if (!event.meta?.controlId) return null;
    const record = controlRecords(view).find(item => item.id === event.meta?.controlId);
    return record ? <button className="btn btn-compact" onClick={() => openDialog('projectControl', { boardId, recordId: record.id, kind: record.kind })}>{record.id} · {record.title}</button> : <span>{t('timeline.missing')}</span>;
}

export function ActivityDetail({ item, data }: { item: ActivityEffect; data: BoardData }) {
    const i18n = useI18n();
    const { t } = i18n;
    const { event, origin, author } = item;
    const changes = useMemo(() => activityChanges(data, item), [data, item]);
    const comment = typeof event.meta?.commentId === 'string' && getComments(data).find(entry => entry.id === event.meta?.commentId);
    return <section className="timeline-effect">
        <strong>{effectSummary(item, i18n)}</strong>
        <div className="timeline-meta">{formatTimestamp(event.at)} · {author || t('history.unknown')} · {t(`timeline.${origin}`)}
            {typeof event.meta?.causeTaskId === 'number' && <> · {t('timeline.trigger', { id: event.meta.causeTaskId })}</>}
        </div>
        <EntityLink event={event} />
        {comment ? <p>{comment.text}</p> : null}
        {changes.length ? <table><thead><tr><th>{t('history.details')}</th><th>{t('common.before')}</th><th>{t('common.after')}</th></tr></thead>
            <tbody>{changes.map(({ path, before, after }, index) => <tr key={index}>
                <th scope="row">{path.map(key => fieldName(key, i18n)).join(' / ')}</th>
                <td>{valueText(before, path.at(-1)!, 'before', event, i18n)}</td>
                <td>{valueText(after, path.at(-1)!, 'after', event, i18n)}</td>
            </tr>)}</tbody></table> : !comment && <p>{t(item.attempt ? 'timeline.noChange' : 'timeline.noDiff')}</p>}
    </section>;
}
