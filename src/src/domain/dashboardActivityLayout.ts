export const ACTIVITY_WIDGETS = ['activitySummary', 'activityDetails', 'started', 'completedInPeriod', 'currentlyInProgress', 'testing'] as const;
export type ActivityWidget = typeof ACTIVITY_WIDGETS[number];
export const DASHBOARD_WIDGETS = ['projectProgress', 'activePhases', 'milestones', 'activeSprint', 'epics', 'workitemStatus', ...ACTIVITY_WIDGETS, 'openRisks', 'deliverables', 'decisions'] as const;
export type DashboardWidget = typeof DASHBOARD_WIDGETS[number];
export type DashboardActivityLayout = { version: 2; order: DashboardWidget[]; hidden: DashboardWidget[] };

export function isActivityWidget(value: unknown): value is ActivityWidget {
    return ACTIVITY_WIDGETS.some((key) => key === value);
}
function isWidget(value: unknown): value is DashboardWidget {
    return DASHBOARD_WIDGETS.some((key) => key === value);
}

export function dashboardActivityLayout(value: unknown): DashboardActivityLayout {
    const config = value && typeof value === 'object' && 'version' in value && value.version === 2 ? value : null;
    const order = config && 'order' in config && Array.isArray(config.order) ? config.order.filter(isWidget) : [];
    const hidden = config && 'hidden' in config && Array.isArray(config.hidden) ? config.hidden.filter(isWidget) : [];
    return {
        version: 2,
        order: [...new Set([...order, ...DASHBOARD_WIDGETS])],
        hidden: config ? [...new Set(hidden)] : ['started', 'completedInPeriod', 'currentlyInProgress', 'testing']
    };
}
