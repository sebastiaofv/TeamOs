import { Bookmark, Bug, SquareCheck, Zap, type LucideIcon } from 'lucide-react';
import type { WorkitemType } from '@/domain/types';
import { useI18n } from '@/shared/i18n';

const TYPE_ICONS: Record<WorkitemType, LucideIcon> = {
    epic: Zap,
    story: Bookmark,
    task: SquareCheck,
    bug: Bug
};

export function WorkitemTypeBadge({ type, iconOnly = false }: { type: WorkitemType; iconOnly?: boolean }) {
    const { t } = useI18n();
    const name = t(`workitems.type.${type}`);
    const Icon = TYPE_ICONS[type];
    if (iconOnly) return <span className="workitem-type workitem-type-icon" data-workitem-type={type} role="img" aria-label={name} title={name}>
        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
    </span>;
    return <span className="workitem-type" data-workitem-type={type}>{t(`workitems.type.${type}`)}</span>;
}
