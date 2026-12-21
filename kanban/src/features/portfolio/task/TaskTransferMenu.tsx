import { ArrowRightToLine, Copy, Ellipsis } from 'lucide-react';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { useI18n } from '@/shared/i18n';
import { ActionMenu } from '@/shared/ui/ActionMenu';

export function TaskTransferMenu({ boardId, taskId, historical = false, allowDelete = false }: { boardId: string; taskId: number; historical?: boolean; allowDelete?: boolean }) {
    const { transferPortfolioTask, deletePortfolioTask } = portfolioActions;
    const { t } = useI18n();
    return <ActionMenu trigger={<button type="button" className="task-action-btn" aria-label={t('transfer.actions')} title={t('transfer.actions')}>
        <Ellipsis size={16} strokeWidth={2} aria-hidden="true" />
    </button>} actions={[
        ...(['copy', 'move'] as const).map(mode => ({ label: t(`transfer.${mode}`), disabled: historical,
            title: historical ? t('task.readOnlyHistorical') : undefined,
            icon: mode === 'copy'
                ? <Copy size={16} strokeWidth={1.6} aria-hidden="true" />
                : <ArrowRightToLine size={16} strokeWidth={1.6} aria-hidden="true" />,
            run: () => transferPortfolioTask(boardId, taskId, mode) })),
        ...(allowDelete ? [{ label: t('common.delete'), disabled: historical, run: () => deletePortfolioTask(boardId, taskId) }] : [])
    ]} />;
}
