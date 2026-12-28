import { useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { projectNameKey } from '@/domain/projectData';
import { useAppStore } from '@/features/portfolio/state/store';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { FloatingPanel, Popover } from '@/shared/ui/FloatingPanel';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { useI18n } from '@/shared/i18n';
import {
    collectWorkspaceMemberNames,
    isProjectReaderBinding,
    resolveProjectActor,
    userInitials
} from './projectIdentityModel';
import { useSubmission } from '@/shared/hooks/useSubmission';
import { requestProjectIdentityResolution, switchActiveUser, setSessionName } from './projectIdentity';

export function ActiveUserMenu() {
    const { activeUserName, boards, selectedBoardId, projectIdentityByBoardId } = useAppStore(useShallow((state) => ({
        activeUserName: state.activeUserName,
        boards: state.portfolioBoards,
        selectedBoardId: state.selectedPortfolioBoardId,
        projectIdentityByBoardId: state.projectIdentityByBoardId
    })));
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [customOpen, setCustomOpen] = useState(false);
    const [customName, setCustomName] = useState('');
    const { busy, run } = useSubmission();

    if (!activeUserName) return null;

    const selectedBoard = boards.find((board) => board.id === selectedBoardId) || null;
    const selectedIsReader = Boolean(selectedBoard && isProjectReaderBinding(projectIdentityByBoardId, selectedBoard.id));
    const selectedActor = selectedBoard ? resolveProjectActor(boards, projectIdentityByBoardId, selectedBoard.id) : undefined;
    const selectedMappedDifferentName = Boolean(
        selectedBoard
        && selectedActor
        && projectNameKey(selectedActor.name) !== projectNameKey(activeUserName)
    );
    const memberNames = collectWorkspaceMemberNames(boards, activeUserName, { sort: true });

    const resetCustom = () => {
        setCustomOpen(false);
        setCustomName('');
    };

    const handleOpenChange = (next: boolean) => {
        if (busy) return;
        setOpen(next);
        if (!next) resetCustom();
    };

    const handleSelectUser = (name: string) => {
        setOpen(false);
        resetCustom();
        if (projectNameKey(name) !== projectNameKey(activeUserName)) {
            switchActiveUser(name);
        }
    };

    const handleSubmitCustom = async (event: FormEvent) => {
        event.preventDefault();
        const trimmed = customName.trim();
        if (!trimmed || busy) return;
        if (projectNameKey(trimmed) === projectNameKey(activeUserName)) {
            setOpen(false);
            resetCustom();
            return;
        }
        if (await run(() => setSessionName(trimmed, portfolioActions.addProjectMember))) handleOpenChange(false);
    };

    return (
        <>
            <span className="toolbar-divider active-user-divider" aria-hidden="true" />
            <Popover.Root open={open} onOpenChange={handleOpenChange}>
                <Popover.Trigger asChild>
                    <button
                        id="activeUserBtn"
                        className={`btn active-user-trigger${selectedIsReader ? ' is-reader' : ''}`}
                        type="button"
                        aria-label={`${t('identity.workingAs')}: ${activeUserName}`}
                        title={`${t('identity.workingAs')}: ${activeUserName}`}
                        aria-haspopup="dialog"
                        aria-expanded={open}
                    >
                        <WorkspaceIcon name="user" />
                        <span className="active-user-name">{activeUserName}</span>
                    </button>
                </Popover.Trigger>
                <FloatingPanel
                    align="end"
                    className="active-user-panel"
                    id="activeUserPanel"
                    role="dialog"
                    aria-label={t('identity.workingAs')}
                    onKeyDown={(event) => event.stopPropagation()}
                >
                    <div className="active-user-panel-header">
                        <span className="active-user-panel-label">{t('identity.workingAs')}</span>
                        <strong className="active-user-current">{activeUserName}</strong>
                        {selectedIsReader && (
                            <div className="active-user-project-note is-reader">
                                <span>{t('identity.inThisProjectReader')}</span>
                                {selectedBoard?.handle && (
                                    <button
                                        type="button"
                                        className="btn btn-compact active-user-join-btn"
                                        onClick={() => {
                                            setOpen(false);
                                            resetCustom();
                                            requestProjectIdentityResolution(selectedBoard.id);
                                        }}
                                    >
                                        {t('identity.joinProject')}
                                    </button>
                                )}
                            </div>
                        )}
                        {selectedMappedDifferentName && selectedActor && (
                            <div className="active-user-project-note">
                                {t('identity.inThisProjectMember', { name: selectedActor.name })}
                            </div>
                        )}
                    </div>
                    <div className="active-user-list" role="group" aria-label={t('identity.switchUser')}>
                        {memberNames.map((name) => {
                            const isCurrent = projectNameKey(name) === projectNameKey(activeUserName);
                            return (
                                <button
                                    key={name}
                                    type="button"
                                    className={`active-user-option${isCurrent ? ' active' : ''}`}
                                    aria-pressed={isCurrent}
                                    disabled={busy}
                                    onClick={() => handleSelectUser(name)}
                                >
                                    <span className="active-user-avatar" aria-hidden="true">{userInitials(name)}</span>
                                    <span className="active-user-option-name">{name}</span>
                                    {isCurrent && <WorkspaceIcon name="check" className="active-user-check" size={15} />}
                                </button>
                            );
                        })}
                    </div>
                    <div className="active-user-footer">
                        {!customOpen ? (
                            <button
                                type="button"
                                className="active-user-other-btn"
                                onClick={() => setCustomOpen(true)}
                            >
                                <WorkspaceIcon name="plus" size={14} />
                                <span>{t('identity.switchOther')}</span>
                            </button>
                        ) : (
                            <form className="active-user-custom-form" onSubmit={(event) => { void handleSubmitCustom(event); }}>
                                <label className="sr-only" htmlFor="activeUserCustomName">{t('identity.name')}</label>
                                <input
                                    id="activeUserCustomName"
                                    autoFocus
                                    value={customName}
                                    disabled={busy}
                                    placeholder={t('identity.name')}
                                    onChange={(event) => setCustomName(event.target.value)}
                                />
                                <div className="active-user-custom-actions">
                                    <button
                                        type="button"
                                        className="btn btn-compact"
                                        disabled={busy}
                                        onClick={resetCustom}
                                    >
                                        {t('common.cancel')}
                                    </button>
                                    <button
                                        type="submit"
                                        className="btn btn-primary btn-compact"
                                        disabled={busy || !customName.trim()}
                                    >
                                        {busy && <span className="save-spinner" aria-hidden="true" />}
                                        {t('messages.confirm')}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </FloatingPanel>
            </Popover.Root>
        </>
    );
}
