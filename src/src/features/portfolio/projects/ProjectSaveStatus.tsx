import type { ButtonHTMLAttributes } from 'react';
import { useAppStore } from '@/features/portfolio/state/store';
import { useI18n } from '@/shared/i18n';
import { canRetrySave, isProjectSaving, projectSaveBadge } from '@/infrastructure/persistence/projectSaveLifecycle';
import { isBoardWritableForIdentity } from '@/features/portfolio/projects/projectIdentityModel';
import { retryPortfolioSave } from '@/features/portfolio/commands/portfolioControls';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';

export function SaveIndicator({ boardId }: { boardId: string }) {
    const saving = useAppStore((state) => isProjectSaving(state.projectSaveStateById.get(boardId)));
    const { t } = useI18n();
    return saving ? <span role="status" className="save-indicator"><span className="save-spinner" aria-hidden="true" />{t('toolbar.saving')}</span> : null;
}

/**
 * Persistent save lifecycle status rendered inside detail dialogs.
 * Surfaces write failures, unsaved session changes, conflicts and unreachable
 * files with an immediate retry action when the project is writable.
 */
export function DetailSaveStatus({ boardId }: { boardId: string }) {
    const saveState = useAppStore((state) => state.projectSaveStateById.get(boardId));
    const writable = useAppStore((state) => {
        const board = state.portfolioBoards.find((entry) => entry.id === boardId);
        return isBoardWritableForIdentity(board, state.projectIdentityByBoardId);
    });
    const { t } = useI18n();
    const badge = projectSaveBadge(saveState);

    if (badge.kind === 'saving') {
        return <div className="detail-save-status is-saving" role="status"><span className="save-spinner" aria-hidden="true" /><span>{t('toolbar.savingChanges')}</span></div>;
    }
    if (badge.kind === 'failed') {
        return <div className="detail-save-status is-error" role="alert" title={badge.error || t('toolbar.saveFailedPeriod')}>
            <WorkspaceIcon name="alert" size={14} />
            <span>{t('toolbar.detailSaveFailed')}</span>
            {writable && canRetrySave(saveState) && <button type="button" className="btn detail-save-retry" onClick={() => retryPortfolioSave(boardId)}>{t('common.retry')}</button>}
        </div>;
    }
    if (badge.kind === 'conflict') {
        return <div className="detail-save-status is-conflict" role="alert">
            <WorkspaceIcon name="alert" size={14} />
            <span>{t('toolbar.detailSaveConflict')}</span>
        </div>;
    }
    if (badge.kind === 'unsaved') {
        return <div className="detail-save-status is-unsaved" role="status">
            <span>{t('toolbar.detailSaveUnsaved')}</span>
            {writable && canRetrySave(saveState) && <button type="button" className="btn detail-save-retry" onClick={() => retryPortfolioSave(boardId)}>{t('common.retry')}</button>}
        </div>;
    }
    if (badge.kind === 'unreachable') {
        return <div className="detail-save-status is-warning" role="alert" title={badge.error || t('toolbar.watchErrorDescription')}>
            <WorkspaceIcon name="alert" size={14} />
            <span>{t('toolbar.detailSaveUnreachable')}</span>
        </div>;
    }
    if (writable && saveState?.lastSavedAt) {
        return <div className="detail-save-status is-synced" role="status">
            <WorkspaceIcon name="check" size={14} />
            <span>{t('toolbar.detailSaved')}</span>
        </div>;
    }
    return null;
}

export function SaveButton({ boardId, busy = false, children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { boardId: string; busy?: boolean }) {
    const saving = useAppStore((state) => isProjectSaving(state.projectSaveStateById.get(boardId)));
    const { t } = useI18n();
    return <button {...props} disabled={disabled || busy || saving} aria-busy={busy || saving}>{(busy || saving) && <><span className="save-spinner" aria-hidden="true" /><span className="sr-only">{t('toolbar.saving')} · </span></>}{children}</button>;
}
