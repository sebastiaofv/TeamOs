// Deep Table projection module: owns columns, perspective filtering, filtering,
// stable sorting, hierarchy grouping/pagination, Sprint rosters, labels, and CSV export.

import { DEFAULT_PORTFOLIO_FILTERS, taskMatchesPortfolioFilters } from '@/domain/portfolioFilters';
import { getRoadmapItemTitle, getSprintStatus, type SprintCalendarStatus } from '@/domain/roadmap';
import { effortRank, priorityRank, taskScore } from '@/domain/scoring';
import { getSprintCatalog } from '@/domain/sprintCatalog';
import { workitemId, workitemLabel } from '@/domain/taskIdentity';
import { getDependencyBlockedTaskIds } from '@/domain/taskRelations';
import type { BoardData, Priority, RoadmapItem, SprintIdentity } from '@/domain/types';
import { getWorkflow, statusCategory } from '@/domain/workflow';
import {
    consultSprintParticipation,
    eligibleSprint,
    effectivePlanning,
    epicOf,
    hasPendingWork,
    isPlanningUnit,
    parentOf,
    validParent,
    workitemType,
    type SprintParticipation
} from '@/domain/workitems';
import { buildSprintRosterRows } from '@/features/portfolio/queries/portfolioRowViews';
import type { PortfolioFilters, PortfolioRow } from '@/features/portfolio/types';
import { buildCsv } from '@/infrastructure/browser/csv';
import type { TranslationKey } from '@/shared/i18n';

export type { SprintCalendarStatus } from '@/domain/roadmap';

export type TableView = 'hierarchy' | 'all' | 'unplanned' | 'sprints' | 'epics' | 'stories' | 'independent';

export type TableColumnId =
    | 'type' | 'epic' | 'story' | 'id' | 'title' | 'status' | 'assignees' | 'priority' | 'phase' | 'updatedAt'
    | 'milestone' | 'sprint' | 'dueDate' | 'createdAt' | 'blocked' | 'blockerReason'
    | 'dependencyBlocked' | 'effort' | 'tags' | 'archived' | 'responsible';

export const TABLE_COLUMNS: readonly TableColumnId[] = Object.freeze([
    'id', 'title', 'type', 'epic', 'story', 'status', 'assignees', 'priority', 'phase', 'updatedAt',
    'milestone', 'sprint', 'dueDate', 'createdAt', 'blocked', 'dependencyBlocked', 'blockerReason',
    'effort', 'tags', 'archived', 'responsible'
]);
export const DEFAULT_TABLE_COLUMNS: readonly TableColumnId[] = Object.freeze(['id', 'title', 'type', 'epic', 'story', 'status', 'assignees', 'priority', 'phase', 'updatedAt']);
export const ROADMAP_TABLE_COLUMNS: readonly TableColumnId[] = Object.freeze(['id', 'title', 'type', 'status', 'responsible', 'blocked', 'dependencyBlocked', 'updatedAt']);

export type TableSort = { column: TableColumnId | 'score'; direction: 'asc' | 'desc' };
export const DEFAULT_TABLE_SORT: TableSort = Object.freeze({ column: 'id', direction: 'asc' });

export type TableFilters = PortfolioFilters;
export const DEFAULT_TABLE_FILTERS = DEFAULT_PORTFOLIO_FILTERS;

export const COLUMN_LABELS: Record<TableColumnId, TranslationKey> = {
    type: 'workitems.type', epic: 'workitems.type.epic', story: 'workitems.type.story', id: 'table.id', title: 'task.title',
    status: 'task.status', assignees: 'task.assignees', priority: 'task.priority', phase: 'task.phase', updatedAt: 'task.updated',
    responsible: 'task.responsible', milestone: 'task.milestone', sprint: 'task.sprint', dueDate: 'task.due', createdAt: 'task.created',
    blocked: 'table.manuallyBlocked', dependencyBlocked: 'table.dependencyBlocked', blockerReason: 'task.blocker',
    effort: 'task.effort', tags: 'task.tags', archived: 'table.archived'
};

export const PRIORITY_LABELS: Record<Priority, TranslationKey> = {
    high: 'toolbar.high', medium: 'toolbar.medium', low: 'toolbar.low'
};

export type TableRowGroup = { row: PortfolioRow; children: TableRowGroup[] };
export type VisibleTableRow = { row: PortfolioRow; depth: number; hasChildren: boolean };

export type SprintTableRoster = {
    sprint: RoadmapItem;
    rows: PortfolioRow[];
    boardData: BoardData;
    source: 'current' | 'closure';
    participation?: SprintParticipation;
    identity?: SprintIdentity;
    closedAt?: string;
};

export type SprintTableGroup = SprintTableRoster & {
    status: SprintCalendarStatus;
    total: number;
    completed: number;
    cancelled: number;
    completeness: number | null;
    number: number;
    createdAt: string | null;
};

/** Perspective slice shared by PortfolioTable and unit tests. */
export function filterRowsForTableView(view: Exclude<TableView, 'sprints'>, boardData: BoardData, sourceRows: PortfolioRow[]): PortfolioRow[] {
    if (view === 'unplanned') return unplannedTableRows(sourceRows);
    if (view === 'hierarchy') return sourceRows;
    return sourceRows.filter((row) => {
        const type = workitemType(row.task);
        if (view === 'epics') return type === 'epic';
        if (view === 'stories') return type === 'story';
        if (view === 'independent') return isPlanningUnit(boardData, row.task) && type !== 'story';
        return type === 'task' || type === 'bug';
    });
}

/** Each populated filter is ANDed; statuses are ORed within their selection. */
export function filterTableRows(rows: PortfolioRow[], filters: TableFilters): PortfolioRow[] {
    return rows.filter((row) => taskMatchesPortfolioFilters(row.task, filters, row.boardData, row));
}

export function unplannedTableRows(rows: PortfolioRow[]): PortfolioRow[] {
    return rows.filter(({ task, boardData }) => (
        boardData
            ? isPlanningUnit(boardData, task) && hasPendingWork(boardData, task)
            : !['completed', 'cancelled'].includes(statusCategory(task.status, boardData, task))
    ) && (!task.sprintId || Boolean(boardData && !eligibleSprint(boardData, task.sprintId))));
}

/** Use recorded participation for both planning rows and their participating children. */
export function currentSprintRosters(boardData: BoardData, rows: PortfolioRow[]): SprintTableRoster[] {
    const identities = new Map(getSprintCatalog(boardData).entries.map((entry) => [entry.sprintId, entry]));
    return (boardData.extensions.roadmap?.sprints || []).map((sprint) => {
        const rosterSource = {
            ...boardData,
            board: { ...boardData.board, tasks: [...new Map([...rows.map((row) => row.task), ...boardData.board.tasks].map((task) => [task.id, task])).values()] }
        };
        const participation = consultSprintParticipation(rosterSource, sprint.id);
        const snapshot = participation.boardData;
        const rosterRows = buildSprintRosterRows({ participation, boardData, sourceRows: rows, allowMutation: true });
        const closure = boardData.extensions.sprintResults?.closures.find((entry) => entry.sprintId === sprint.id);
        return {
            sprint, boardData: snapshot, participation,
            source: closure ? 'closure' : 'current',
            rows: rosterRows, identity: identities.get(sprint.id),
            ...(closure ? { closedAt: closure.closedAt } : {})
        };
    });
}

export function buildSprintTableGroups(rosters: SprintTableRoster[], today: string): SprintTableGroup[] {
    return rosters.map((roster, index): SprintTableGroup => {
        const rows = [...new Map(roster.rows.map((row) => [row.taskId, row])).values()];
        const planningRows = rows.filter(({ task }) => isPlanningUnit(roster.boardData, task));
        const completed = planningRows.filter(({ task }) => statusCategory(task.status, roster.boardData, task) === 'completed').length;
        const cancelled = planningRows.filter(({ task }) => statusCategory(task.status, roster.boardData, task) === 'cancelled').length;
        const eligible = planningRows.length - cancelled;
        const status = roster.source === 'closure' ? 'done' : getSprintStatus(roster.sprint, today);
        return {
            ...roster,
            rows: roster.source === 'closure' ? rows.map((row) => ({ ...row, historical: true, canMutate: false, boardData: roster.boardData })) : rows,
            status, completed, cancelled, total: planningRows.length,
            completeness: eligible ? completed / eligible * 100 : null,
            number: roster.identity?.number ?? index + 1,
            createdAt: roster.identity?.createdAt ?? null
        };
    }).sort((a, b) => {
        const aCreated = a.createdAt ? Date.parse(a.createdAt) : -Infinity;
        const bCreated = b.createdAt ? Date.parse(b.createdAt) : -Infinity;
        return aCreated === bCreated ? b.number - a.number : bCreated - aCreated;
    });
}

/** Group after filtering/sorting: a matching descendant stays reachable when its parent is filtered out. */
export function groupTableRows(rows: PortfolioRow[], nested: boolean): TableRowGroup[] {
    const groups = rows.map((row): TableRowGroup => ({ row, children: [] }));
    const byId = new Map(groups.map((group) => [`${group.row.boardId}:${group.row.taskId}`, group]));
    const roots: TableRowGroup[] = [];
    for (const group of groups) {
        const { row } = group;
        const parent = nested && row.task.parentId != null ? byId.get(`${row.boardId}:${row.task.parentId}`) : undefined;
        if (parent && parent !== group && validParent(workitemType(row.task), parent.row.task)) parent.children.push(group);
        else roots.push(group);
    }
    return roots;
}

/** Pagination applies to complete root groups before expanding any number of hierarchy levels. */
export function visibleTableRows(groups: TableRowGroup[], expanded: ReadonlySet<number>, depth = 0): VisibleTableRow[] {
    return groups.flatMap(({ row, children }) => [
        { row, depth, hasChildren: children.length > 0 },
        ...(expanded.has(row.taskId) ? visibleTableRows(children, expanded, depth + 1) : [])
    ]);
}

/** Raw, unlocalized cells. Roadmap IDs are resolved only against this project. */
export function tableCellValue(row: PortfolioRow, column: TableColumnId, boardData: BoardData | null): string {
    const { task } = row;
    const roadmap = boardData?.extensions.roadmap;
    switch (column) {
        case 'blocked': return String(row.manuallyBlocked ?? (row.boardData || boardData)?.board.tasks.find((entry) => entry.id === task.id)?.blocked ?? task.blocked);
        case 'dependencyBlocked': return String(row.dependencyBlocked ?? ((row.boardData || boardData) ? getDependencyBlockedTaskIds((row.boardData || boardData)!).has(task.id) : false));
        case 'type': return workitemType(task);
        case 'epic': { const epic = boardData && epicOf(boardData, task); return epic ? `${workitemLabel(epic)} ${epic.title}` : ''; }
        case 'story': { const parent = boardData && parentOf(boardData, task); return parent && workitemType(parent) === 'story' ? `${workitemLabel(parent)} ${parent.title}` : ''; }
        case 'id': return workitemId(task);
        case 'phase': return getRoadmapItemTitle(roadmap, 'phases', boardData ? effectivePlanning(boardData, task, 'phaseId') : task.phaseId);
        case 'milestone': return getRoadmapItemTitle(roadmap, 'milestones', boardData ? effectivePlanning(boardData, task, 'milestoneId') : task.milestoneId);
        case 'sprint': return getRoadmapItemTitle(roadmap, 'sprints', task.sprintId);
        case 'assignees': return (task.assignees || []).join(', ');
        case 'tags': return (task.tags || []).join(', ');
        default: return task[column] == null ? '' : String(task[column]);
    }
}

const textCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function tableSortValue(row: PortfolioRow, column: TableSort['column'], boardData: BoardData | null): string | number | null {
    if (column === 'score') return taskScore(row.task);
    const value = tableCellValue(row, column, boardData);
    if (!value.trim()) return null;
    switch (column) {
        case 'id': return row.task.id;
        case 'status': return getWorkflow(boardData, row.task).states.findIndex((s) => s.id === row.task.status);
        case 'priority': return priorityRank(row.task.priority);
        case 'effort': return effortRank(row.task.effort);
        case 'blocked':
        case 'dependencyBlocked': return Number(value === 'true');
        case 'archived': return Number(row.task.archived);
        case 'createdAt':
        case 'updatedAt': {
            const timestamp = Date.parse(value);
            return Number.isNaN(timestamp) ? null : timestamp;
        }
        default: return value;
    }
}

/** Missing values stay last in both directions; equal values use ascending numeric ID. */
export function sortTableRows(
    rows: PortfolioRow[], column: TableSort['column'], direction: 'asc' | 'desc', boardData: BoardData | null
): PortfolioRow[] {
    const sign = direction === 'desc' ? -1 : 1;
    return rows.map((row) => ({ row, value: tableSortValue(row, column, boardData) }))
        .sort((a, b) => {
            if (a.value === null && b.value !== null) return 1;
            if (b.value === null && a.value !== null) return -1;
            const comparison = a.value === null || b.value === null ? 0
                : typeof a.value === 'number' && typeof b.value === 'number'
                    ? a.value - b.value : textCollator.compare(String(a.value), String(b.value));
            return comparison * sign || a.row.task.id - b.row.task.id
                || textCollator.compare(a.row.boardId, b.row.boardId);
        })
        .map(({ row }) => row);
}

/** Invalid/empty preferences fall back to defaults; valid ordering is preserved. */
export function normalizeTableColumns(value: unknown): TableColumnId[] {
    if (!Array.isArray(value)) return [...DEFAULT_TABLE_COLUMNS];
    const columns = value.filter((column): column is TableColumnId =>
        typeof column === 'string' && TABLE_COLUMNS.includes(column as TableColumnId));
    const unique = [...new Set(columns)];
    if (!unique.length) return [...DEFAULT_TABLE_COLUMNS];
    const missing = (['id', 'title'] as const).filter((column) => !unique.includes(column));
    return [...missing, ...unique];
}

export type TableCsvOptions = {
    separator?: ',' | ';';
    header?: (column: TableColumnId) => string;
    value?: (row: PortfolioRow, column: TableColumnId) => string;
};

/** Pass the entire filtered/sorted result, independent of selection or pagination. */
export function buildTableCsv(
    rows: PortfolioRow[], columns: readonly TableColumnId[], boardData: BoardData | null,
    options: TableCsvOptions = {}
): string {
    const separator = options.separator || ',';
    const header = options.header || ((column: TableColumnId) => column);
    const value = options.value || ((row: PortfolioRow, column: TableColumnId) => tableCellValue(row, column, boardData));
    return buildCsv([columns.map(header), ...rows.map((row) => columns.map((column) => value(row, column)))], separator);
}
