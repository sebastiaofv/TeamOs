import { effectivePlanning, epicOf, parentOf, workitemType } from './workitems';
import type { BoardData } from './types';
// Portfolio toolbar filters: the defaults and the rules for accepting a value.
// Used by the controls, the URL state, and the filtered-rows selector.

import type { PortfolioFilters } from '@/features/portfolio/types';
import type { Task, TaskStatus, LooseBoardData } from './types';
import type { ControlRecord } from './projectControl';
import { getRoadmapExtension } from './roadmap';
import { phaseDescendants } from './phaseTree';
import { EFFORT_BUCKETS } from './constants';
import { normalizeAssignee, normalizePortfolioBlockedFilter, taskAssignees } from './task';
import { getDependencyBlockedTaskIds } from './taskRelations';
import { matchesPeopleFilter } from './peopleFilters';
import { stripTextFormatting } from './formattedText';

export type PortfolioFilterName = keyof PortfolioFilters;

export const DEFAULT_PORTFOLIO_FILTERS: Readonly<PortfolioFilters> = Object.freeze({
    search: '',
    archive: 'all',
    blocked: 'all',
    manuallyBlocked: 'all',
    dependencyBlocked: 'all',
    assignee: '',
    responsible: '',
    priority: '',
    effort: '',
    statuses: [],
    phaseId: '',
    milestoneId: '',
    sprintId: '',
    epicId: '',
    storyId: ''
});

const PRIORITY_FILTER_VALUES: readonly PortfolioFilters['priority'][] = ['', 'high', 'medium', 'low'];
const EFFORT_FILTER_VALUES: readonly PortfolioFilters['effort'][] = ['', ...EFFORT_BUCKETS];

function includesValue<T>(values: readonly T[], value: unknown): value is T {
    return (values as readonly unknown[]).includes(value);
}

export function normalizePortfolioFilterValue<K extends PortfolioFilterName>(name: K, value: unknown): PortfolioFilters[K] {
    let normalized: PortfolioFilters[PortfolioFilterName];
    if (name === 'search') normalized = String(value ?? '');
    else if (name === 'archive') normalized = 'all';
    else if (name === 'blocked' || name === 'manuallyBlocked' || name === 'dependencyBlocked') normalized = normalizePortfolioBlockedFilter(value);
    else if (name === 'assignee' || name === 'responsible') normalized = normalizeAssignee(value);
    else if (name === 'priority') normalized = includesValue(PRIORITY_FILTER_VALUES, value) ? value : '';
    else if (name === 'effort') normalized = includesValue(EFFORT_FILTER_VALUES, value) ? value : '';
    else if (name === 'statuses') {
        const statuses = Array.isArray(value)
            ? [...new Set(value.filter((status): status is TaskStatus => typeof status === 'string' && Boolean(status.trim())))] : [];
        // Preserve unchanged selections so board edits do not reset pagination.
        normalized = Array.isArray(value) && statuses.length === value.length
            && statuses.every((status, index) => status === value[index]) ? value : statuses;
    }
    else if (name === 'phaseId' || name === 'milestoneId' || name === 'sprintId' || name === 'epicId' || name === 'storyId') normalized = typeof value === 'string' ? value.trim() : '';
    else normalized = DEFAULT_PORTFOLIO_FILTERS[name];
    return normalized as PortfolioFilters[K];
}

// Returns a complete filter object: missing keys get their default and every
// value is normalized.
export function normalizePortfolioFilterSet(filters: Partial<Record<PortfolioFilterName, unknown>> | null | undefined): PortfolioFilters {
    const current = { ...DEFAULT_PORTFOLIO_FILTERS, ...(filters || {}) };
    return Object.fromEntries(
        (Object.keys(DEFAULT_PORTFOLIO_FILTERS) as PortfolioFilterName[]).map((key) => [key, normalizePortfolioFilterValue(key, current[key])])
    ) as PortfolioFilters;
}

// The filters shown in the toolbar's Filters panel, in panel order. Search has
// its own box and is not one of them.
export const PANEL_PORTFOLIO_FILTERS = ['blocked', 'manuallyBlocked', 'dependencyBlocked', 'responsible', 'assignee', 'priority', 'effort', 'statuses', 'phaseId', 'milestoneId', 'sprintId', 'epicId', 'storyId'] as const;
export type PanelPortfolioFilterName = typeof PANEL_PORTFOLIO_FILTERS[number];

export function getActivePortfolioFilterNames(filters: Partial<Record<PortfolioFilterName, unknown>> | null | undefined): PanelPortfolioFilterName[] {
    const normalized = normalizePortfolioFilterSet(filters);
    return PANEL_PORTFOLIO_FILTERS.filter((name) => name === 'statuses'
        ? normalized.statuses.length > 0 : normalized[name] !== DEFAULT_PORTFOLIO_FILTERS[name]);
}

/** Shared by every view: filters are ANDed, selected statuses are ORed. */
export function taskMatchesPortfolioFilters(task: Task, filters: PortfolioFilters, data?: LooseBoardData | null, blocking?: { manuallyBlocked?: boolean; dependencyBlocked?: boolean }): boolean {
    if (filters.statuses.length && !filters.statuses.includes(task.status)) return false;
    if (!matchesPeopleFilter(taskAssignees(task), filters.assignee)) return false;
    if (!matchesPeopleFilter(task.responsible ? [task.responsible] : [], filters.responsible)) return false;
    const phaseId = data?.board ? effectivePlanning(data as BoardData, task, 'phaseId') : task.phaseId;
    const milestoneId = data?.board ? effectivePlanning(data as BoardData, task, 'milestoneId') : task.milestoneId;
    if (filters.phaseId === '__none__' ? Boolean(phaseId) : filters.phaseId && !phaseDescendants(getRoadmapExtension(data)?.phases || [], filters.phaseId).has(phaseId)) return false;
    if (filters.milestoneId === '__none__' ? Boolean(milestoneId) : filters.milestoneId && milestoneId !== filters.milestoneId) return false;
    if (filters.sprintId && task.sprintId !== filters.sprintId) return false;
    if (filters.epicId && (!data?.board || String(epicOf(data as BoardData, task)?.id || '') !== filters.epicId)) return false;
    if (filters.storyId && (!data?.board || workitemType(parentOf(data as BoardData, task) || {}) !== 'story' || String(task.parentId) !== filters.storyId)) return false;
    if (filters.priority && task.priority !== filters.priority) return false;
    if (filters.effort && task.effort !== filters.effort) return false;
    if (filters.blocked === 'blocked' && !task.blocked) return false;
    if (filters.blocked === 'unblocked' && task.blocked) return false;
    if (filters.manuallyBlocked && filters.manuallyBlocked !== 'all') {
        const manual = blocking?.manuallyBlocked ?? Boolean((data as BoardData | undefined)?.board?.tasks.find((entry) => entry.id === task.id)?.blocked ?? task.blocked);
        if ((filters.manuallyBlocked === 'blocked') !== manual) return false;
    }
    if (filters.dependencyBlocked && filters.dependencyBlocked !== 'all') {
        const dependency = blocking?.dependencyBlocked ?? (data?.board ? getDependencyBlockedTaskIds(data as BoardData).has(task.id) : false);
        if ((filters.dependencyBlocked === 'blocked') !== dependency) return false;
    }
    const search = filters.search.trim().toLowerCase();
    return !search || [String(task.id), task.displayId || '', task.title || '', task.description || '', stripTextFormatting(task.description || ''), workitemType(task), ...(data?.board ? [parentOf(data as BoardData, task), epicOf(data as BoardData, task)].flatMap((item) => item ? [String(item.id), item.title] : []) : [])]
        .some((value) => value.toLowerCase().includes(search));
}

/** Compatible portfolio filters for projected Meetings in the Day Planner.
 * Workitem-exclusive filters (priority, effort, blocked, task statuses, sprint,
 * epic, story) intentionally leave Meetings visible as schedule context. */
export function meetingMatchesPortfolioFilters(record: ControlRecord, filters: PortfolioFilters, data?: LooseBoardData | null): boolean {
    if (record.kind !== 'meetings') return false;
    if (!matchesPeopleFilter(record.owner ? [record.owner] : [], filters.responsible)) return false;
    if (!matchesPeopleFilter(record.assignees || [], filters.assignee)) return false;
    if (filters.phaseId === '__none__') {
        if (record.related.phaseIds.length > 0) return false;
    } else if (filters.phaseId) {
        const descendants = phaseDescendants(getRoadmapExtension(data)?.phases || [], filters.phaseId);
        if (!record.related.phaseIds.some((id) => descendants.has(id))) return false;
    }
    if (filters.milestoneId === '__none__') {
        if (record.related.milestoneIds.length > 0) return false;
    } else if (filters.milestoneId && !record.related.milestoneIds.includes(filters.milestoneId)) {
        return false;
    }
    const search = filters.search.trim().toLowerCase();
    if (!search) return true;
    return [
        record.id,
        record.title,
        record.description,
        stripTextFormatting(record.description || ''),
        record.minutes,
        stripTextFormatting(record.minutes || ''),
        record.owner,
        ...(record.assignees || []),
        ...(record.externalParticipants || [])
    ].some((value) => value.toLowerCase().includes(search));
}
