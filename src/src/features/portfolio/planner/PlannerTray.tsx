import { useState, type CSSProperties } from 'react';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { workitemLabel } from '@/domain/taskIdentity';
import { useDraggable } from '@dnd-kit/core';
import type { TaskStatus } from '@/domain/types';
import type { PlannerTrayGroup, PlannerTrayItem } from '@/features/portfolio/queries/portfolioPlannerViews';
import { useI18n } from '@/shared/i18n';

export const PLANNER_TRAY_STATUSES: readonly TaskStatus[] = ['backlog', 'to-do', 'doing', 'testing', 'done'];

const STATUS_LABEL_KEYS = {
    backlog: 'board.backlog',
    'to-do': 'board.toDo',
    doing: 'board.doing',
    testing: 'workflow.testing',
    done: 'board.done'
} as const;

const PRIORITY_LABEL_KEYS = {
    high: 'toolbar.high',
    medium: 'toolbar.medium',
    low: 'toolbar.low'
} as const;

export const trayDragId = (item: PlannerTrayItem) => `tray:${item.boardId}:${item.taskId}`;

export function PlannerTrayCardBody({ item }: { item: PlannerTrayItem }) {
    const { t } = useI18n();
    const priorityLabel = item.priority ? t(PRIORITY_LABEL_KEYS[item.priority]) : '';
    return (
        <>
            <span className="planner-tray-card-title">{item.title}</span>
            <span className="planner-tray-card-meta">
                {item.priority && <span className={`planner-pill planner-pill-${item.priority}`}>{priorityLabel}</span>}
                <span>{workitemLabel({ id: item.taskId, displayId: item.displayId })}</span>
                {item.effort && <span>{t('planner.effortLabel', { effort: item.effort })}</span>}
                {!item.canDrag && <span>{t('planner.readOnlyTask')}</span>}
                {item.planned && <span className="planner-tray-card-planned"><WorkspaceIcon name="check" size={14} /> {t('planner.planned')}</span>}
            </span>
        </>
    );
}

function DraggablePlannerTrayCard({ item }: { item: PlannerTrayItem }) {
    const { t } = useI18n();
    const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
        id: trayDragId(item),
        data: { boardId: item.boardId, taskId: item.taskId, title: item.title },
        attributes: { roleDescription: t('planner.draggableTask') },
        disabled: !item.canDrag
    });
    return (
        <div
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            className={`planner-tray-card${item.planned ? ' planned' : ''}${isDragging ? ' dragging' : ''}`}
            data-task-id={item.taskId}
            aria-disabled={!item.canDrag}
            style={{ '--planner-project': item.color.border } as CSSProperties}
        >
            <PlannerTrayCardBody item={item} />
        </div>
    );
}

export function PlannerTray({
    groups,
    statuses,
    onToggleStatus,
    inheritedSearch = '',
    inheritedFilterCount = 0,
    hasInheritedFilters = false,
    ignoreBoardFilters = false,
    onToggleIgnoreBoardFilters,
    onClearBoardSearch
}: {
    groups: PlannerTrayGroup[];
    statuses: readonly TaskStatus[];
    onToggleStatus: (status: TaskStatus) => void;
    inheritedSearch?: string;
    inheritedFilterCount?: number;
    hasInheritedFilters?: boolean;
    ignoreBoardFilters?: boolean;
    onToggleIgnoreBoardFilters?: () => void;
    onClearBoardSearch?: () => void;
}) {
    const { t } = useI18n();
    const [mobileOpen, setMobileOpen] = useState(true);
    const totalTasks = groups.reduce((sum, group) => sum + group.items.length, 0);

    return (
        <aside className={`planner-tray${mobileOpen ? ' is-mobile-open' : ''}`} aria-label={t('planner.trayLabel')}>
            <button
                type="button"
                className="planner-tray-mobile-toggle"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((current) => !current)}
            >
                <span>{t('planner.tasksToPlan', { count: totalTasks })}</span>
                <WorkspaceIcon name={mobileOpen ? 'chevronDown' : 'chevronRight'} size={16} />
            </button>
            <div className="planner-tray-content">
                {hasInheritedFilters && (
                    <div className={`planner-inherited-filters${ignoreBoardFilters ? ' is-ignored' : ''}`} role="status">
                        <div className="planner-inherited-summary">
                            <span className="planner-inherited-label">{t('planner.fromBoardFilter')}</span>
                            {inheritedSearch && (
                                <span className="planner-inherited-tag">
                                    <span>{inheritedSearch}</span>
                                    {onClearBoardSearch && (
                                        <button type="button" aria-label={t('palette.clearSearch')} onClick={onClearBoardSearch}>×</button>
                                    )}
                                </span>
                            )}
                            {inheritedFilterCount > 0 && (
                                <span className="planner-inherited-tag">
                                    {t(inheritedFilterCount === 1 ? 'toolbar.filtersActiveCount' : 'toolbar.filtersActiveCountPlural', { count: inheritedFilterCount })}
                                </span>
                            )}
                        </div>
                        {onToggleIgnoreBoardFilters && (
                            <button type="button" className="btn-text" onClick={onToggleIgnoreBoardFilters}>
                                {t(ignoreBoardFilters ? 'planner.applyBoardFilters' : 'planner.ignoreBoardFilters')}
                            </button>
                        )}
                    </div>
                )}
                <div className="planner-tray-filters" role="group" aria-label={t('planner.statusFilterLabel')}>
                    {PLANNER_TRAY_STATUSES.map((status) => (
                        <button
                            key={status}
                            type="button"
                            className={`planner-chip${statuses.includes(status) ? ' active' : ''}`}
                            aria-pressed={statuses.includes(status)}
                            onClick={() => onToggleStatus(status)}
                        >{t(STATUS_LABEL_KEYS[status as keyof typeof STATUS_LABEL_KEYS])}</button>
                    ))}
                </div>
                <div className="planner-tray-list">
                    {groups.length === 0 && <p className="empty-state-text">{t('planner.noTasks')}</p>}
                    {groups.map((group) => (
                        <section className="planner-tray-group" key={group.boardId} aria-label={group.boardTitle}>
                            <h3 className="planner-tray-group-title">{group.boardTitle}</h3>
                            {group.items.map((item) => <DraggablePlannerTrayCard key={trayDragId(item)} item={item} />)}
                        </section>
                    ))}
                </div>
            </div>
        </aside>
    );
}
