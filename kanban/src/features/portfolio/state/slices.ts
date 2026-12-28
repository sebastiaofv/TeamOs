// The state is split by ownership so view behavior can stay separate from the
// persisted board model.

import type {
    BoardRecord,
    CalendarDisplayMode,
    CalendarView,
    CardRef,
    DialogName,
    DialogPropsByName,
    PortfolioFilters,
    PortfolioRow,
    PortfolioSortKey,
    PortfolioTimelineViewModel,
    PlannerMode,
    PortfolioViewMode,
    ProjectSaveState,
    RoadmapEntityMode,
    SortDir
} from '@/features/portfolio/types';
import type { TaskStatus, RoadmapKind, TaskRelationKind } from '@/domain/types';
import type { AppMessage } from '@/app/types';
import type { Language, Theme, ThemeStyle } from '@/shared/types/ui';
import type { TableSort } from '@/features/portfolio/table/tableQuery';
import type { ProjectIdentityMap } from '@/features/portfolio/projects/projectIdentityModel';
import { DEFAULT_PORTFOLIO_FILTERS } from '@/domain/portfolioFilters';

/** What the open task editor is doing. Lives exactly as long as the `taskEditor` dialog. */
export type TaskEditorContext =
    | { mode: 'edit'; boardId: string; taskId: number; returnToDetail?: DetailContext }
    | { mode: 'create'; boardId: string; status: TaskStatus; sprintId?: string; returnToDetail?: DetailContext; relatedTo?: { taskId: number; kind: TaskRelationKind } };
export type DetailContext = { boardId: string; taskId: number; readOnly: boolean; historyEventIndex?: number; returnToDetail?: DetailContext };
export type RoadmapEntityContext = { boardId: string; kind: RoadmapKind; itemId: string; mode: RoadmapEntityMode; unplannedTaskIds?: number[] };
export type TimelineSelection = { boardId: string; eventIndex: number | null };

export type PortfolioSlice = {
    portfolioBoards: BoardRecord[];
    // Session-only Active User and per-project identity bindings (never persisted).
    activeUserName: string | null;
    projectIdentityByBoardId: ProjectIdentityMap;
    // Session-only reference hints from closed files; never persisted outside project JSON.
    unloadedRelationSources: { projectId: string; relations: import('@/domain/permanentRelations').PermanentRelation[] }[];
    nextPortfolioProjectColorSeed: number;
    portfolioTasks: PortfolioRow[];
    portfolioVisibleRows: PortfolioRow[];
    selectedPortfolioBoardId: string;
    // Navigation memory for normalized product names, kept only for loaded projects.
    productProjectSelectionByKey: Record<string, string>;
    selectedPortfolioViewMode: PortfolioViewMode;
    portfolioFilters: PortfolioFilters;
    tableFiltersByScope: Record<string, import('@/features/portfolio/commands/portfolioControls').TableFilterState>;
    activeTableFilterScope: string;
    portfolioBoardActiveSprintsOnly: boolean;
    portfolioTableSortByBoardId: Record<string, TableSort>;
    portfolioSortKey: PortfolioSortKey;
    portfolioSortDir: SortDir;
    // Each dialog context lives exactly as long as its dialog; see DIALOG_CONTEXT in app/overlays/dialogs.ts.
    // `returnToDetail` chains form the back stack restored when the editor or a related detail closes.
    taskEditorContext: TaskEditorContext | null;
    portfolioDetailContext: DetailContext | null;
    roadmapEntityContext: RoadmapEntityContext | null;
    portfolioBulkSelectionByBoardId: Record<string, number[]>;
    selectedPortfolioCardRef: CardRef | null;
    hoveredPortfolioCardRef: CardRef | null;
    suppressPortfolioCardClickUntil: number;
    portfolioRoadmapMilestoneByBoardId: Record<string, string>;
    portfolioRoadmapExpandedRowsByBoardId: Record<string, Record<string, boolean>>;
    portfolioCalendarView: CalendarView;
    portfolioCalendarDisplayMode: CalendarDisplayMode;
    portfolioCalendarYear: number | null;
    portfolioCalendarMonth: number | null;
    // '' shows today; the planner date is view state and never saved to files.
    portfolioPlannerDate: string;
    portfolioPlannerMode: PlannerMode;
};

export type BoardSlice = {
    portfolioTimelineView: PortfolioTimelineViewModel | null;
    portfolioTimelineSelection: TimelineSelection;
    portfolioTimelineExpandedByBoardId: Record<string, boolean>;
};

export type UiSlice = {
    undoAction: (() => unknown) | null;
    undoToast: { message: string } | null;
    activeTheme: Theme;
    activeThemeStyle: ThemeStyle;
    activeLanguage: Language;
    activeDialog: DialogName | null;
    dialogProps: DialogPropsByName[DialogName] | null;
    appMessage: AppMessage | null;
    // Workspace or in-app documentation. Switching only swaps the main area;
    // the workspace stays mounted, so its selection, view and drafts survive.
    appMode: AppMode;
    // The documentation topic shown (and reopened) in docs mode.
    docsTopicId: string;
};

export type AppMode = 'workspace' | 'docs';

export type FilesSlice = {
    projectSaveStateById: Map<string, ProjectSaveState>;
};

export type AppState = PortfolioSlice & BoardSlice & UiSlice & FilesSlice;

export function createPortfolioSlice(): PortfolioSlice {
    return {
        portfolioBoards: [],
        activeUserName: null,
        projectIdentityByBoardId: {},
        unloadedRelationSources: [],
        nextPortfolioProjectColorSeed: 0,
        portfolioTasks: [],
        portfolioVisibleRows: [],
        selectedPortfolioBoardId: '',
        productProjectSelectionByKey: {},
        selectedPortfolioViewMode: 'board',
        portfolioTableSortByBoardId: {},
        portfolioBoardActiveSprintsOnly: true,
        portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS, statuses: [] },
        tableFiltersByScope: {},
        activeTableFilterScope: '',
        portfolioSortKey: 'priority',
        portfolioSortDir: 'asc',
        taskEditorContext: null,
        portfolioDetailContext: null,
        roadmapEntityContext: null,
        portfolioBulkSelectionByBoardId: {},
        selectedPortfolioCardRef: null,
        hoveredPortfolioCardRef: null,
        suppressPortfolioCardClickUntil: 0,
        portfolioRoadmapExpandedRowsByBoardId: {},
        portfolioRoadmapMilestoneByBoardId: {},
        portfolioCalendarView: 'year',
        portfolioCalendarDisplayMode: 'calendar',
        portfolioCalendarYear: null,
        portfolioCalendarMonth: null,
        portfolioPlannerDate: '',
        portfolioPlannerMode: 'day'
    };
}

export function createBoardSlice(): BoardSlice {
    return {
        portfolioTimelineView: null,
        portfolioTimelineSelection: { boardId: '', eventIndex: null },
        portfolioTimelineExpandedByBoardId: {}
    };
}

export function createUiSlice(): UiSlice {
    return {
        undoAction: null,
        undoToast: null,
        activeTheme: 'light',
        activeThemeStyle: 'classic',
        activeLanguage: 'en',
        activeDialog: null,
        dialogProps: null,
        // The open in-app alert/confirm/prompt (actions/appMessages.ts). Kept
        // apart from activeDialog so it can stack above an open dialog.
        appMessage: null,
        appMode: 'workspace',
        docsTopicId: ''
    };
}

export function createFilesSlice(): FilesSlice {
    return {
        projectSaveStateById: new Map()
    };
}
