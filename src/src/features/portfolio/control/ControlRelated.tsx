import { useState } from 'react';
import type { BoardData } from '@/domain/types';
import { controlRecords, type ControlKind, type ControlRelated as Related } from '@/domain/projectControl';
import { useI18n } from '@/shared/i18n';
import { openDialog } from '@/app/overlays/dialogs';
import { portfolioActions as actions } from '@/features/portfolio/commands/portfolioCommands';

export type ProjectElementOption = {
    key: 'phaseIds' | 'milestoneIds' | 'controlRecordIds' | 'meetingIds';
    id: string;
    label: string;
    controlKind?: ControlKind;
};

export function projectElementOptions(data: BoardData, options: { includeControlRecords?: boolean; includeMeetings?: boolean } = {}): ProjectElementOption[] {
    const records = controlRecords(data);
    return [
        ...(data.extensions.roadmap?.phases || []).map((item) => ({ key: 'phaseIds' as const, id: item.id, label: `${item.id} · ${item.title}` })),
        ...(data.extensions.roadmap?.milestones || []).map((item) => ({ key: 'milestoneIds' as const, id: item.id, label: `${item.id} · ${item.title}` })),
        ...(options.includeControlRecords
            ? records.filter((record) => record.kind !== 'meetings').map((record) => ({ key: 'controlRecordIds' as const, id: record.id, label: `${record.id} · ${record.title}`, controlKind: record.kind }))
            : []),
        ...(options.includeMeetings
            ? records.filter((record) => record.kind === 'meetings').map((record) => ({ key: 'meetingIds' as const, id: record.id, label: `${record.id} · ${record.title}`, controlKind: 'meetings' as const }))
            : [])
    ];
}
export function ControlRelated({
    boardId,
    data,
    kind,
    value,
    onChange,
    linkedMeetingIds,
    onLinkedMeetingsChange,
    onNavigate
}: {
    boardId: string;
    data: BoardData;
    kind?: ControlKind;
    value: Related;
    onChange?: (value: Related) => void;
    linkedMeetingIds?: string[];
    onLinkedMeetingsChange?: (ids: string[]) => void;
    onNavigate: () => void;
}) {
    const { t } = useI18n();
    const [search, setSearch] = useState('');
    const isMeeting = kind === 'meetings';
    const options = projectElementOptions(data, {
        includeControlRecords: isMeeting,
        includeMeetings: !isMeeting && linkedMeetingIds !== undefined
    });
    const sections = isMeeting
        ? (['phaseIds', 'milestoneIds', 'controlRecordIds'] as const)
        : (['phaseIds', 'milestoneIds'] as const);
    const currentList = (key: 'phaseIds' | 'milestoneIds' | 'controlRecordIds') => value[key] || [];
    const canEdit = Boolean(onChange || onLinkedMeetingsChange);
    return <section className="control-related">
        <h3>{t('control.related')}</h3>
        {canEdit && <label>{t('control.relatedSearch')}<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>}
        {sections.map((key) => <fieldset key={key}><legend>{t(`control.${key}`)}</legend>
            {options.filter((option) => option.key === key && (onChange || currentList(key).includes(option.id)) && option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((option) => {
                const list = currentList(key);
                const checked = list.includes(option.id);
                return <div className="control-relation" key={option.id}>
                    {onChange && <input type="checkbox" aria-label={option.label} checked={checked} onChange={() => onChange({ ...value, [key]: checked ? list.filter((id) => id !== option.id) : [...list, option.id] })} />}
                    <button type="button" className="control-link" onClick={() => {
                        if (option.key === 'controlRecordIds' && option.controlKind) {
                            openDialog('projectControl', { boardId, recordId: option.id, kind: option.controlKind });
                            return;
                        }
                        onNavigate();
                        actions.openRoadmapEntityModal(key === 'phaseIds' ? 'phases' : 'milestones', String(option.id), { boardId });
                    }}>{option.label}</button>
                </div>;
            })}
            {currentList(key).filter((id) => !options.some((option) => option.key === key && option.id === id)).map((id) => <div key={id}>{id} · {t('control.missing')}{onChange && <button type="button" className="btn" onClick={() => onChange({ ...value, [key]: currentList(key).filter((ref) => ref !== id) })}>{t('common.remove')}</button>}</div>)}
        </fieldset>)}
        {!isMeeting && linkedMeetingIds !== undefined && <fieldset key="meetingIds"><legend>{t('control.meetings')}</legend>
            {options.filter((option) => option.key === 'meetingIds' && (onLinkedMeetingsChange || linkedMeetingIds.includes(option.id)) && option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((option) => {
                const checked = linkedMeetingIds.includes(option.id);
                return <div className="control-relation" key={option.id}>
                    {onLinkedMeetingsChange && <input type="checkbox" aria-label={option.label} checked={checked} onChange={() => onLinkedMeetingsChange(checked ? linkedMeetingIds.filter((id) => id !== option.id) : [...linkedMeetingIds, option.id])} />}
                    <button type="button" className="control-link" onClick={() => {
                        openDialog('projectControl', { boardId, recordId: option.id, kind: 'meetings' });
                    }}>{option.label}</button>
                </div>;
            })}
            {linkedMeetingIds.filter((id) => !options.some((option) => option.key === 'meetingIds' && option.id === id)).map((id) => <div key={id}>{id} · {t('control.missing')}{onLinkedMeetingsChange && <button type="button" className="btn" onClick={() => onLinkedMeetingsChange(linkedMeetingIds.filter((ref) => ref !== id))}>{t('common.remove')}</button>}</div>)}
        </fieldset>}
    </section>;
}
