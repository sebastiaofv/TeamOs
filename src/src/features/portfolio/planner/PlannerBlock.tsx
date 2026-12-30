import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { PLANNER_SLOT_MINUTES, formatPlannerDuration, type PlannerGestureMode } from '@/domain/dayPlanner';
import type { PlannerBlockView } from '@/features/portfolio/queries/portfolioPlannerViews';
import { useI18n } from '@/shared/i18n';
import { plannerMinutesToPx } from './plannerGeometry';

export type PlannerBlockHandlers = {
    onSelect: (block: PlannerBlockView) => void;
    onOpen: (block: PlannerBlockView) => void;
    onRemove: (block: PlannerBlockView) => void;
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>, block: PlannerBlockView) => void;
    onGestureStart: (event: PointerEvent<HTMLElement>, block: PlannerBlockView, mode: PlannerGestureMode) => void;
};

export function PlannerBlock({ block, selected, dragging, handlers }: {
    block: PlannerBlockView;
    selected: boolean;
    dragging: boolean;
    handlers: PlannerBlockHandlers;
}) {
    const { t } = useI18n();
    const isMeeting = block.kind === 'meeting';
    const top = plannerMinutesToPx(block.startMinutes);
    const height = Math.max(18, plannerMinutesToPx(block.endMinutes) - top);
    const compact = block.endMinutes - block.startMinutes <= PLANNER_SLOT_MINUTES;
    const style = {
        top: `${top + 1}px`,
        height: `${height - 2}px`,
        left: `calc(${(block.column / block.columns) * 100}% + 4px)`,
        width: `calc(${100 / block.columns}% - 8px)`,
        '--planner-block-bg': block.color.bg,
        '--planner-block-border': block.color.border,
        '--planner-block-text': block.color.text
    } as CSSProperties;
    const className = ['planner-block',
        isMeeting && 'planner-block-meeting',
        selected && 'selected', dragging && 'dragging', block.done && 'done',
        block.archived && 'archived', !block.canEdit && !isMeeting && 'read-only'].filter(Boolean).join(' ');

    const durationText = formatPlannerDuration(block.rawDurationMinutes);
    const label = compact ? `${isMeeting ? 'MT ' : ''}${block.title} ${block.start}–${block.end}`
        : `${isMeeting ? 'MT ' : ''}${block.title} ${block.start}–${block.end} · ${durationText} · ${block.boardTitle}`;
    return <div className={`planner-block-position${dragging ? ' dragging' : ''}`} style={style}>
        <div
            className={className}
            style={{ inset: 0 }}
            role="button"
            tabIndex={0}
            data-block-id={block.id}
            data-block-kind={block.kind}
            {...(block.recordId ? { 'data-meeting-id': block.recordId } : {})}
            aria-label={label}
            aria-description={isMeeting
                ? t('planner.meetingBlockLabel', { id: block.displayId || '', title: block.title, start: block.start, end: block.end, project: block.boardTitle })
                : t('planner.blockLabel', { title: block.title, start: block.start, end: block.end, project: block.boardTitle })}
            onClick={() => handlers.onSelect(block)}
            onDoubleClick={() => { if (!isMeeting) handlers.onOpen(block); }}
            onKeyDown={(event) => handlers.onKeyDown(event, block)}
            onPointerDown={(event) => { if (!isMeeting) handlers.onGestureStart(event, block, 'move'); }}
        >
            {block.canEdit && !isMeeting && <span className="planner-block-handle top" aria-hidden="true" onPointerDown={(event) => handlers.onGestureStart(event, block, 'resize-start')} />}
            <span className="planner-block-title">
                {isMeeting && <span className="planner-meeting-badge" aria-hidden="true">MT</span>}
                {block.title}{' '}
                {compact && <span className="planner-block-meta"> {block.start}–{block.end}</span>}
            </span>
            {!compact && (
                <span className="planner-block-meta">
                    {block.start}–{block.end} · {durationText} · {block.boardTitle}
                </span>
            )}
            {block.canEdit && !isMeeting && <span className="planner-block-handle bottom" aria-hidden="true" onPointerDown={(event) => handlers.onGestureStart(event, block, 'resize-end')} />}
        </div>
        {block.canEdit && !isMeeting && (
            <button
                className="planner-block-remove"
                type="button"
                aria-label={t('planner.removeBlock', { title: block.title })}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); handlers.onRemove(block); }}
            ><WorkspaceIcon name="close" /></button>
        )}
    </div>;
}
