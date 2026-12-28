import type { PortfolioViewMode } from '@/features/portfolio/types';

export const DEFAULT_DOCS_TOPIC = 'start-what';
export const PALETTE_DOCS_TOPIC = 'prod-palette';

// The topic that explains each workspace view, for contextual help.
export const VIEW_DOCS_TOPIC: Record<PortfolioViewMode, string> = {
    board: 'wf-board',
    table: 'views-table',
    roadmap: 'plan-roadmap',
    calendar: 'plan-calendar',
    planner: 'plan-day',
    dashboard: 'views-dashboard',
    control: 'views-control'
};

export const SKILL_SLUGS = ['board', 'discover', 'plan-project', 'meeting', 'health', 'prioritize', 'refine',
    'sprint-plan', 'daily', 'sprint-review', 'control', 'report', 'handoff', 'release'] as const;

export const DOCS_TOPIC_IDS: ReadonlySet<string> = new Set([
    'start-what', 'start-layout', 'start-first-project', 'start-first-flow',
    'agile-principles', 'agile-backlog', 'agile-decomposition', 'agile-sprints',
    'agile-execution', 'agile-review', 'agile-rules',
    'projects-products', 'projects-settings', 'projects-people', 'projects-tags', 'projects-transfers',
    'wi-types', 'wi-hierarchy', 'wi-fields', 'wi-acceptance', 'wi-dependencies', 'wi-collab',
    'wf-two', 'wf-states', 'wf-editing', 'wf-board', 'wf-automation',
    'plan-roadmap', 'plan-sprints', 'plan-inheritance', 'plan-calendar', 'plan-day',
    'views-choose', 'views-table', 'views-dashboard', 'views-control', 'views-filters',
    'files-open', 'files-saving', 'files-external', 'files-history',
    'prod-palette', 'prod-shortcuts', 'prod-settings',
    'skills-overview', 'skills-install', 'skills-how-it-works', 'skills-reference',
    'skills-first', 'skills-context', 'skills-guides', 'skills-privacy', 'skills-support', 'skills-technical',
    ...SKILL_SLUGS.map(slug => `skills-${slug}`),
    'ex-walkthrough', 'ex-faq'
]);

export function isKnownDocsTopic(topicId: string): boolean {
    return DOCS_TOPIC_IDS.has(topicId);
}
