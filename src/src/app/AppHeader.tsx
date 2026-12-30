import teamosLogo from '@/assets/teamos-logo.svg';
import teamosLogoDark from '@/assets/teamos-logo-dark.svg';
import type { Theme } from '@/shared/types/ui';
import { closeDialog, openDialog } from '@/app/overlays/dialogs';
import { getActivePortfolioSearch } from '@/features/portfolio/commands/portfolioControls';
import { createNewProject, importPortfolioProjects } from '@/features/portfolio/projects/projectCommands';
import { useAppStore } from '@/features/portfolio/state/store';
import { closeDocs, DOCS_TOGGLE_ID, toggleDocs } from '@/app/docs/docsMode';
import { useI18n } from '@/shared/i18n';
import { PortfolioProjectPicker } from '@/features/portfolio/shell/PortfolioControls';
import { ActiveUserMenu } from '@/features/portfolio/projects/ActiveUserMenu';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { openCommandPalette, PALETTE_SHORTCUT_LABEL } from '@/features/portfolio/palette/openCommandPalette';

// One button, two states: a book opens the documentation; a back arrow with
// the destination view name returns to the workspace.
function DocsToggleButton() {
    const { t } = useI18n();
    const docsOpen = useAppStore((state) => state.appMode === 'docs');
    const hasProjects = useAppStore((state) => state.portfolioBoards.length > 0);
    const viewMode = useAppStore((state) => state.selectedPortfolioViewMode);
    const viewLabel = t(({
        board: 'toolbar.board',
        table: 'table.view',
        roadmap: 'toolbar.roadmap',
        control: 'control.view',
        planner: 'toolbar.planner',
        calendar: 'toolbar.calendar',
        timeline: 'timeline.title',
        dashboard: 'dashboard.title'
    } as const)[viewMode] || 'toolbar.board');
    const label = docsOpen ? (hasProjects ? t('docs.backToView', { view: viewLabel }) : t('docs.back')) : t('docs.open');
    return (
        <button
            className={`btn${docsOpen ? ' docs-back-btn active' : ' icon-btn'} docs-toggle-btn`}
            id={DOCS_TOGGLE_ID}
            type="button"
            aria-label={label}
            title={label}
            aria-controls={docsOpen ? 'docsView' : 'portfolioView'}
            data-docs-open={docsOpen ? 'true' : 'false'}
            onClick={() => toggleDocs()}
        >
            {docsOpen ? (
                <>
                    <WorkspaceIcon name="arrowLeft" className="docs-toggle-icon" />
                    <span>{label}</span>
                </>
            ) : (
                <WorkspaceIcon name="book" className="docs-toggle-icon" />
            )}
        </button>
    );
}

export function AppHeader({ theme }: { theme: Theme }) {
    const { t } = useI18n();
    const settingsOpen = useAppStore((state) => state.activeDialog === 'appSettings');
    const hasProjects = useAppStore((state) => state.portfolioBoards.length > 0);
    const search = useAppStore(getActivePortfolioSearch);
    return (
        <header className={`header${hasProjects ? ' has-projects' : ''}`}>
            <div className="header-identity">
                <h1 className="app-title" id="appTitle">
                    <img className="app-logo" src={theme === 'dark' ? teamosLogoDark : teamosLogo} alt="Teamos" width="128" height="32" />
                </h1>
                <PortfolioProjectPicker />
            </div>
            <div className="header-actions">
                <button className={`btn icon-btn header-search-btn${search ? ' has-value' : ''}`} id="portfolioSearchBtn" type="button"
                    aria-haspopup="dialog" aria-label={search ? `${t('palette.openButton')}: ${search}` : t('palette.openButton')}
                    title={`${t('palette.openButton')} (${PALETTE_SHORTCUT_LABEL})`} onClick={() => openCommandPalette()}><WorkspaceIcon name="search" /></button>
                <button className="btn icon-btn" id="openShortcutsBtn" type="button" aria-label={t('header.shortcuts')} title={t('header.shortcuts')} onClick={() => openDialog('shortcuts')}><WorkspaceIcon name="keyboard" /></button>
                <DocsToggleButton />
                <button
                    className="btn icon-btn app-settings-btn"
                    id="appSettingsBtn"
                    type="button"
                    aria-label={t('appSettings.title')}
                    title={t('appSettings.title')}
                    aria-haspopup="dialog"
                    aria-expanded={settingsOpen}
                    aria-controls={settingsOpen ? 'appSettingsModal' : undefined}
                    onClick={() => settingsOpen ? closeDialog('appSettings') : openDialog('appSettings')}
                >
                    <WorkspaceIcon name="gear" className="app-settings-icon" size={18} />
                </button>
                <span className="toolbar-divider" aria-hidden="true" />
                <button className="btn header-project-action" id="importProjectsBtn" type="button" onClick={() => { closeDocs(); void importPortfolioProjects(); }}><WorkspaceIcon name="folder" />{t('header.importProjects')}</button>
                <button className="btn btn-primary header-project-action" id="newProjectBtn" type="button" onClick={() => { closeDocs(); void createNewProject(); }}><WorkspaceIcon name="plus" />{t('header.newProject')}</button>
                <ActiveUserMenu />
            </div>
        </header>
    );
}
