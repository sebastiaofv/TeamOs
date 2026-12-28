import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { useI18n } from '@/shared/i18n';
import { ActionMenu } from './ActionMenu';

export function DeleteMenu({ disabled, onDelete, label, buttonClassName = 'btn' }: { disabled?: boolean; onDelete: () => unknown; label?: string; buttonClassName?: string }) {
    const { t } = useI18n();
    const ariaLabel = label || t('transfer.actions');
    return <ActionMenu trigger={<button type="button" className={buttonClassName} aria-label={ariaLabel} title={ariaLabel}><WorkspaceIcon name="more" /></button>}
        actions={[{ label: t('common.delete'), disabled, run: onDelete }]} />;
}
