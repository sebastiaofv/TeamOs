// Assemble the feature actions around one immutable board-write path.
import { createBoardMutationContext, type BoardMutationOptions } from './changePipeline';
import { createBoardInteractions } from './boardCommands';
import { createDashboardActions } from './dashboardCommands';
import { createExcelActions } from './excelCommands';
import { createTaskActions, type TaskActions } from './taskCommands';
import { createRoadmapActions } from './roadmapCommands';
import { createTimelineActions } from './timelineCommands';
import { createPlannerActions } from './plannerCommands';
import { createProjectSettingsActions } from './projectSettingsCommands';
import { createProjectTransferActions } from './projectTransferCommands';
import { createWorkitemExtensionActions } from './workitemExtensionsCommands';

export type { BoardMutationOptions } from './changePipeline';

export function createPortfolioMutationActions(options: BoardMutationOptions = {}) {
    const context = createBoardMutationContext({
        ...options,
        onBoardChanged: (boardId) => tasks.refreshTaskDetail(boardId)
    });
    const interactions = createBoardInteractions(
        context,
        (boardId, taskId, targetStatus) => tasks.movePortfolioTaskToStatus(boardId, taskId, targetStatus)
    );
    // Annotated: the callbacks above refer to `tasks` before it is created.
    const tasks: TaskActions = createTaskActions(context, interactions);
    const roadmap = createRoadmapActions(context, interactions);
    const timeline = createTimelineActions(context, tasks);
    const planner = createPlannerActions(context, tasks);
    const dashboard = createDashboardActions(context);
    const extensions = createWorkitemExtensionActions(context, tasks.movePortfolioTaskToStatus);
    const transfers = createProjectTransferActions(context);
    const settings = createProjectSettingsActions(context);
    return { ...dashboard, ...tasks, ...roadmap, ...timeline, ...planner, ...interactions, ...extensions, ...transfers, ...settings, ...createExcelActions(context) };
}

export type PortfolioMutationActions = ReturnType<typeof createPortfolioMutationActions>;

/** The application's actions. Tests build isolated sets with `createPortfolioMutationActions`. */
export const portfolioActions: PortfolioMutationActions = createPortfolioMutationActions();
