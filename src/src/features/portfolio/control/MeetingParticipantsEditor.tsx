import { useState } from 'react';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { useI18n } from '@/shared/i18n';
import { EditorSelect } from '@/features/portfolio/task/dialogs/editor/EditorSelect';

export function MeetingParticipantsEditor({
    assignees,
    externalParticipants,
    pool,
    onChangeAssignees,
    onRemoveInternal,
    onChangeExternal
}: {
    assignees: string[];
    externalParticipants: string[];
    pool: string[];
    onChangeAssignees: (next: string[]) => void;
    onRemoveInternal: (index: number) => unknown;
    onChangeExternal: (next: string[]) => void;
}) {
    const { t } = useI18n();
    const [selectedMember, setSelectedMember] = useState('');
    const [externalInput, setExternalInput] = useState('');
    const available = pool.filter((name) => !assignees.includes(name));
    const addInternal = () => {
        if (!available.includes(selectedMember)) return;
        onChangeAssignees([...assignees, selectedMember]);
        setSelectedMember('');
    };
    const addExternal = () => {
        const trimmed = externalInput.trim();
        if (!trimmed || trimmed.length > 120) return;
        if (externalParticipants.some((entry) => entry.toLowerCase() === trimmed.toLowerCase())) {
            setExternalInput('');
            return;
        }
        onChangeExternal([...externalParticipants, trimmed]);
        setExternalInput('');
    };
    const removeExternal = (index: number) => {
        onChangeExternal(externalParticipants.filter((_, idx) => idx !== index));
    };
    const isEmpty = assignees.length === 0 && externalParticipants.length === 0;

    return (
        <div className="assignee-editor" id="controlMeetingParticipantsEditor" aria-labelledby="controlParticipantsLabel">
            <div className="assignee-editor-list" id="controlMeetingParticipantItems">
                {isEmpty && <div className="assignee-editor-empty">{t('editor.noAssignees')}</div>}
                {assignees.map((name, index) => (
                    <div className="assignee-editor-row" key={`member:${name}`}>
                        <span>{name}</span>
                        <button
                            type="button"
                            className="assignee-editor-remove"
                            aria-label={`${t('editor.removeAssignee')}: ${name}`}
                            onClick={() => { void onRemoveInternal(index); }}
                        ><WorkspaceIcon name="close" /></button>
                    </div>
                ))}
                {externalParticipants.map((name, index) => (
                    <div className="assignee-editor-row" key={`external:${name.toLowerCase()}`}>
                        <span>{name}<span className="control-participant-badge">{t('control.externalBadge')}</span></span>
                        <button
                            type="button"
                            className="assignee-editor-remove"
                            aria-label={`${t('editor.removeAssignee')}: ${name}`}
                            onClick={() => removeExternal(index)}
                        ><WorkspaceIcon name="close" /></button>
                    </div>
                ))}
            </div>
            <div className="assignee-editor-add">
                <EditorSelect
                    id="controlMeetingMemberSelect"
                    aria-label={t('editor.addAssigneePlaceholder')}
                    value={selectedMember}
                    onChange={(event) => setSelectedMember(event.target.value)}
                >
                    <option value="">{t('common.choose')}</option>
                    {available.map((name) => <option key={name} value={name}>{name}</option>)}
                </EditorSelect>
                <button type="button" className="btn" id="controlMeetingMemberAddBtn" disabled={!selectedMember} onClick={addInternal}>{t('common.add')}</button>
            </div>
            <div className="control-external-add">
                <input
                    id="controlMeetingExternalInput"
                    type="text"
                    maxLength={120}
                    aria-label={t('control.externalParticipants')}
                    placeholder={t('control.addExternalPlaceholder')}
                    value={externalInput}
                    onChange={(event) => setExternalInput(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            addExternal();
                        }
                    }}
                />
                <button type="button" className="btn" id="controlMeetingExternalAddBtn" disabled={!externalInput.trim()} onClick={addExternal}>{t('common.add')}</button>
            </div>
            <p>{t('control.externalParticipantsHelp')}</p>
        </div>
    );
}
