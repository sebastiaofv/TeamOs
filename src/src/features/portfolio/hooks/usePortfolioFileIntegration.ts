import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { needsCloseWarning } from '@/infrastructure/persistence/projectSaveLifecycle';
import { useAppStore } from '@/features/portfolio/state/store';
import { useEffect } from 'react';
import { PROJECT_FILE_WATCH_INTERVAL_MS } from '@/domain/constants';
import { checkPortfolioFiles } from '@/features/portfolio/projects/projectCommands';

// Window-level file integration: focus/visibility checks, unsaved-changes guard
// on unload, BroadcastChannel sync, and the polling watcher for external folder changes.
export function usePortfolioFileIntegration(): void {
    useEffect(() => {
        const handleFocus = () => { void checkPortfolioFiles(); };
        const handleVisibilityChange = () => {
            if (!document.hidden) void checkPortfolioFiles();
        };

        const unsubscribe = projectStorage.subscribeUpdates(handleFocus);
        const beforeUnload = (event: BeforeUnloadEvent) => {
            const saveStates = useAppStore.getState().projectSaveStateById;
            if (useAppStore.getState().portfolioBoards.some((board) => needsCloseWarning(saveStates.get(board.id)))) {
                event.preventDefault();
                event.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', beforeUnload);
        window.addEventListener('focus', handleFocus);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        const watchTimerId = setInterval(() => {
            if (!document.hidden) void checkPortfolioFiles();
        }, PROJECT_FILE_WATCH_INTERVAL_MS);
        void checkPortfolioFiles();

        return () => {
            unsubscribe();
            window.removeEventListener('beforeunload', beforeUnload);
            window.removeEventListener('focus', handleFocus);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            clearInterval(watchTimerId);
        };
    }, []);
}
