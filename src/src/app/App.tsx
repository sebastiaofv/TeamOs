import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { ProjectIdentityDialog } from '@/features/portfolio/projects/ProjectIdentityDialog';
import { requestProjectIdentityResolution } from '@/features/portfolio/projects/projectIdentity';
import { isProjectReaderBinding } from '@/features/portfolio/projects/projectIdentityModel';
import { ProjectFileNotices, ProjectReconciliationDialog } from '@/features/portfolio/projects/ProjectReconciliation';
import { PendingProjectTransfers } from '@/features/portfolio/projects/PendingProjectTransfers';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { AppHeader } from '@/app/AppHeader';
import { ConversationDraftRecovery } from '@/features/portfolio/task/ConversationDraftRecovery';
import { AppMessageDialog } from '@/app/overlays/AppMessageDialog';
import { UndoToast } from '@/features/portfolio/shell/UndoToast';
import { PortfolioBulkActions, PortfolioToolbar } from '@/features/portfolio/shell/PortfolioControls';
import { PortfolioEmptyState } from '@/features/portfolio/shell/PortfolioEmptyState';
import { PortfolioBoard } from '@/features/portfolio/board/PortfolioBoard';
import { PortfolioTimeline } from '@/features/portfolio/timeline/PortfolioTimeline';
import { usePortfolioRuntime } from '@/features/portfolio/hooks/usePortfolioRuntime';
import { AppSettingsDialog } from '@/app/overlays/AppSettingsDialog';
import { useAppSettings } from '@/shared/hooks/useAppSettings';
import { useTheme } from '@/shared/hooks/useTheme';
import { usePortfolioFileIntegration } from '@/features/portfolio/hooks/usePortfolioFileIntegration';
import { closeDialog } from '@/app/overlays/dialogs';
import { cancelAppMessages } from '@/app/overlays/appMessages';
import { portfolioActions as actions, type PortfolioMutationActions } from '@/features/portfolio/commands/portfolioCommands';
import { useAppStore } from '@/features/portfolio/state/store';
import { useInitializeLanguage, useI18n } from '@/shared/i18n';

function lazyPreload<M, P extends object>(loader: () => Promise<M>, pick: (mod: M) => ComponentType<P>) {
    let resolved: ComponentType<P> | null = null;
    let promise: Promise<{ default: ComponentType<P> }> | null = null;
    const preload = () => {
        if (!promise) {
            promise = loader().then((mod) => {
                const Comp = pick(mod);
                resolved = Comp;
                return { default: Comp };
            });
        }
        return promise;
    };
    const Lazy = lazy(preload);
    function Component(props: P) {
        if (resolved) {
            const Resolved = resolved;
            return <Resolved {...props} />;
        }
        return <Lazy {...props} />;
    }
    return Object.assign(Component, { preload });
}

const DocsView = lazyPreload(() => import('@/app/docs/DocsView'), (m) => m.DocsView);
const ShortcutsDialog = lazyPreload(() => import('@/app/overlays/ShortcutsDialog'), (m) => m.ShortcutsDialog);
const CommandPalette = lazyPreload(() => import('@/features/portfolio/palette/CommandPalette'), (m) => m.CommandPalette);
const PortfolioDashboard = lazyPreload(() => import('@/features/portfolio/dashboard/PortfolioDashboard'), (m) => m.PortfolioDashboard);
const PortfolioControl = lazyPreload(() => import('@/features/portfolio/control/PortfolioControl'), (m) => m.PortfolioControl);
const PortfolioTable = lazyPreload(() => import('@/features/portfolio/table/PortfolioTable'), (m) => m.PortfolioTable);
const PortfolioRoadmap = lazyPreload(() => import('@/features/portfolio/roadmap/PortfolioRoadmap'), (m) => m.PortfolioRoadmap);
const PortfolioPlanner = lazyPreload(() => import('@/features/portfolio/planner/PortfolioPlanner'), (m) => m.PortfolioPlanner);
const ProjectControlDialog = lazyPreload(() => import('@/features/portfolio/control/ControlRecordDialog'), (m) => m.ProjectControlDialog);
const RoadmapEntityDialog = lazyPreload(() => import('@/features/portfolio/roadmap/RoadmapEntityDialog'), (m) => m.RoadmapEntityDialog);
const TaskDetailDialog = lazyPreload(() => import('@/features/portfolio/task/dialogs/TaskDetailDialog'), (m) => m.TaskDetailDialog);
const TaskEditorDialog = lazyPreload(() => import('@/features/portfolio/task/dialogs/TaskEditorDialog'), (m) => m.TaskEditorDialog);
const ProjectSettingsDialog = lazyPreload(() => import('@/features/portfolio/projects/ProjectSettingsDialog'), (m) => m.ProjectSettingsDialog);

// A dialog that fails to render is closed so keyboard shortcuts are not left
// suppressed by a dialog nobody can see.
function closeAllDialogs(actions: Pick<PortfolioMutationActions, 'closeTaskEditor' | 'closeTaskDetail' | 'closeRoadmapEntity'>) {
    cancelAppMessages();
    actions.closeTaskEditor();
    actions.closeTaskDetail();
    actions.closeRoadmapEntity();
    closeDialog();
}

function PortfolioReadOnlyNotice() {
    const board = useAppStore((state) => state.portfolioBoards.find((record) => record.id === state.selectedPortfolioBoardId));
    const projectIdentityByBoardId = useAppStore((state) => state.projectIdentityByBoardId);
    const { t } = useI18n();
    if (!board) return null;
    if (!board.handle) {
        return (
            <div className="portfolio-read-only-notice" role="note">
                <strong>{t('common.readOnlyProject')}</strong>
                <span>{board.title || board.fileName}: {t('messages.readOnlyProject')}</span>
            </div>
        );
    }
    if (!isProjectReaderBinding(projectIdentityByBoardId, board.id)) return null;
    return (
        <div className="portfolio-read-only-notice portfolio-reader-notice" role="note">
            <strong>{t('identity.readerMode')}</strong>
            <span>{board.title || board.fileName}: {t('messages.readOnlyReader')}</span>
            <button
                type="button"
                className="btn btn-compact reader-notice-action"
                onClick={() => requestProjectIdentityResolution(board.id)}
            >
                {t('identity.joinProject')}
            </button>
        </div>
    );
}

export function App() {
    usePortfolioRuntime();
    useInitializeLanguage();
    const { theme } = useTheme();
    const { showTimeline, setShowTimeline } = useAppSettings();
    const { t } = useI18n();
    const fileDropActive = usePortfolioFileIntegration();

    const viewMode = useAppStore((state) => state.selectedPortfolioViewMode);
    const hasBoards = useAppStore((state) => state.portfolioBoards.length > 0);
    const selectedBoardId = useAppStore((state) => state.selectedPortfolioBoardId);
    const roadmapActive = viewMode === 'roadmap';
    const plannerActive = hasBoards && (viewMode === 'planner' || viewMode === 'calendar');
    const dashboardActive = Boolean(selectedBoardId) && viewMode === 'dashboard';
    const controlActive = Boolean(selectedBoardId) && viewMode === 'control';
    const tableActive = Boolean(selectedBoardId) && viewMode === 'table';
    const docsOpen = useAppStore((state) => state.appMode === 'docs');
    const activeDialog = useAppStore((state) => state.activeDialog);

    // Warm code-split views and dialogs after first paint so initial load stays lean
    // while view switches and modals open without a Suspense flash.
    useEffect(() => {
        void Promise.all([
            DocsView.preload(), ShortcutsDialog.preload(), CommandPalette.preload(),
            PortfolioDashboard.preload(), PortfolioControl.preload(), PortfolioTable.preload(),
            PortfolioRoadmap.preload(), PortfolioPlanner.preload(), ProjectControlDialog.preload(),
            RoadmapEntityDialog.preload(), TaskDetailDialog.preload(), TaskEditorDialog.preload(),
            ProjectSettingsDialog.preload()
        ]);
    }, []);

    return (
        <>
            <a className="skip-link" href={docsOpen ? '#docsTopicTitle' : '#portfolioMain'}>{t('common.skipToContent')}</a>
            <AppHeader theme={theme} />
            {/* Hidden, not unmounted, while the documentation is open: the
                workspace keeps its selection, view, filters and drafts. */}
            <main className={`view${fileDropActive ? ' file-drop-active' : ''}`} id="portfolioView" aria-labelledby="appTitle" hidden={docsOpen}>
                <div className="view-main" id="portfolioMain" tabIndex={-1}>
                    {hasBoards && <PortfolioToolbar />}
                    <div className={`portfolio-board-wrap${hasBoards ? '' : ' is-empty'}${tableActive || controlActive ? ' table-active' : ''}${dashboardActive ? ' dashboard-active' : ''}`} id="portfolioBoardWrap">
                        <PortfolioReadOnlyNotice />
                        <ConversationDraftRecovery />
                        <ProjectFileNotices />
                        <PendingProjectTransfers />
                        {!hasBoards ? <PortfolioEmptyState /> : <>
                        {showTimeline && <PortfolioTimeline />}
                        <PortfolioBulkActions />
                        <PortfolioBoard hidden={roadmapActive || plannerActive || tableActive || dashboardActive || controlActive} />
                        <MountOnFirstOpen active={dashboardActive}><PortfolioDashboard hidden={!dashboardActive} /></MountOnFirstOpen>
                        <MountOnFirstOpen active={tableActive}><PortfolioTable hidden={!tableActive} /></MountOnFirstOpen>
                        <Suspense fallback={null}>
                            {controlActive && <PortfolioControl hidden={false} />}
                            {roadmapActive && <PortfolioRoadmap hidden={false} />}
                            {plannerActive && <PortfolioPlanner hidden={false} />}
                        </Suspense>
                        </>}
                    </div>
                </div>
                <div className="file-drop-overlay" id="portfolioDropOverlay" aria-hidden="true">{t('app.dropProjectFiles')}</div>
            </main>
            <MountOnFirstOpen active={docsOpen} fallback={<main className="docs-view" id="docsView" hidden={!docsOpen} />}>
                <DocsView />
            </MountOnFirstOpen>
            <ErrorBoundary name="Dialogs" onError={() => closeAllDialogs(actions)}>
                <AppSettingsDialog showTimeline={showTimeline} onShowTimelineChange={(visible) => {
                    if (!visible) actions.clearPortfolioTimelineSelection({ keepModals: true });
                    setShowTimeline(visible);
                }} />
                <MountOnFirstOpen active={activeDialog === 'shortcuts'}><ShortcutsDialog /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'commandPalette'}><CommandPalette /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'projectControl'}><ProjectControlDialog /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'taskDetail'}><TaskDetailDialog /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'roadmapEntity'}><RoadmapEntityDialog /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'taskEditor'}><TaskEditorDialog /></MountOnFirstOpen>
                <MountOnFirstOpen active={activeDialog === 'projectSettings'}><ProjectSettingsDialog /></MountOnFirstOpen>
                <ProjectIdentityDialog />
                <AppMessageDialog />
                <ProjectReconciliationDialog />
                <UndoToast />
            </ErrorBoundary>
        </>
    );
}

/** Defers loading until first activation, then stays mounted so Radix focus return and docs state survive round trips. */
function MountOnFirstOpen({ active, fallback = null, children }: { active: boolean; fallback?: ReactNode; children: ReactNode }) {
    const [mounted, setMounted] = useState(active);
    if (active && !mounted) setMounted(true);
    return mounted ? <Suspense fallback={fallback}>{children}</Suspense> : fallback;
}
