import { useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useShallow } from 'zustand/react/shallow';
import { useSubmission } from '@/shared/hooks/useSubmission';
import type { BoardRecord } from '@/features/portfolio/types';
import { useAppStore } from '@/features/portfolio/state/store';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { useI18n } from '@/shared/i18n';
import { getIdentityPrompt, suggestedProjectMember, type IdentityPrompt } from './projectIdentityModel';
import { setSessionName, switchActiveUser, selectProjectMember, selectProjectsAsReader } from './projectIdentity';

export function ProjectIdentityDialog() {
    const { boards, name, bindings } = useAppStore(useShallow((state) => ({
        boards: state.portfolioBoards,
        name: state.activeUserName,
        bindings: state.projectIdentityByBoardId
    })));
    const prompt = getIdentityPrompt(boards, name, bindings);
    if (!prompt) return null;
    if (prompt.kind === 'initial') {
        return <InitialIdentityForm key={prompt.boards.map((board) => board.id).join(',')} prompt={prompt} />;
    }
    return <MissingMemberForm key={`${prompt.board.id}:${prompt.activeUserName}`} board={prompt.board} name={prompt.activeUserName} />;
}

function IdentityForm({ title, help, mode, canSubmit, submit, children }: {
    title: string;
    help: string;
    mode: 'initial' | 'missing-member';
    canSubmit: boolean;
    submit: () => Promise<void>;
    children: ReactNode;
}) {
    const { t } = useI18n();
    const { busy, run } = useSubmission();
    return <Dialog.Root open>
        <Dialog.Portal>
            <Dialog.Overlay className="modal active" id="projectIdentityModal" data-identity-mode={mode}>
                <Dialog.Content className="modal-content" aria-describedby="projectIdentityHelp"
                    onEscapeKeyDown={(event) => event.preventDefault()} onPointerDownOutside={(event) => event.preventDefault()}>
                    <form onSubmit={(event) => {
                        event.preventDefault();
                        if (canSubmit) void run(submit);
                    }}>
                        <div className="modal-header">
                            <Dialog.Title className="project-identity-title">{title}</Dialog.Title>
                        </div>
                        <fieldset className="modal-body" disabled={busy}>
                            <Dialog.Description id="projectIdentityHelp">{help}</Dialog.Description>
                            {children}
                        </fieldset>
                        <div className="modal-footer">
                            <button className="btn btn-primary" type="submit" disabled={busy || !canSubmit}>
                                {busy && <span className="save-spinner" aria-hidden="true" />}
                                {t('messages.confirm')}
                            </button>
                        </div>
                    </form>
                </Dialog.Content>
            </Dialog.Overlay>
        </Dialog.Portal>
    </Dialog.Root>;
}

function InitialIdentityForm({ prompt }: { prompt: Extract<IdentityPrompt, { kind: 'initial' }> }) {
    const { t } = useI18n();
    const [selection, setSelection] = useState('');
    const [name, setName] = useState('');
    const title = prompt.boards.length === 1 ? `${t('identity.title')} · ${prompt.boards[0].title}` : t('identity.title');
    // Keep names such as "@new" distinct from the two actions in the same list.
    const selectedName = prompt.memberNames.find((member) => member.replace(/^@/, '@@') === selection);
    const canSubmit = selection === '@new' ? Boolean(name.trim()) : selection === '@reader' || Boolean(selectedName);

    async function submit() {
        if (selection === '@reader') selectProjectsAsReader(prompt.boards.map((board) => board.id));
        else if (selectedName) switchActiveUser(selectedName);
        else await setSessionName(name, portfolioActions.addProjectMember);
    }

    return <IdentityForm mode="initial" title={title} help={t('identity.help')} canSubmit={canSubmit} submit={submit}>
        <div className="form-group">
            <label htmlFor="projectIdentityMember">{t('identity.member')}</label>
            <select id="projectIdentityMember" value={selection} onChange={(event) => setSelection(event.target.value)}>
                <option value="">{t('identity.choose')}</option>
                {prompt.memberNames.map((member) => <option key={member} value={member.replace(/^@/, '@@')}>{member}</option>)}
                {prompt.canCreate && <option value="@new">{t('identity.create')}</option>}
                {prompt.canConsultOnly && <option value="@reader">{t('identity.readerOnlyOption')}</option>}
            </select>
        </div>
        {selection === '@new' && <div className="form-group">
            <label htmlFor="projectIdentityName">{t('identity.name')}</label>
            <input id="projectIdentityName" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        </div>}
    </IdentityForm>;
}

type MissingMemberChoice = 'create' | 'link' | 'reader';

function MissingMemberForm({ board, name }: { board: BoardRecord; name: string }) {
    const { t } = useI18n();
    const members = board.data.extensions.project?.members || [];
    const suggestion = suggestedProjectMember(members, name);
    const [choice, setChoice] = useState<MissingMemberChoice>('create');
    const [linkedId, setLinkedId] = useState(suggestion?.id || '');
    const selectedId = members.some((member) => member.id === linkedId) ? linkedId : '';

    async function submit() {
        if (choice === 'reader') selectProjectsAsReader([board.id]);
        else if (choice === 'link') selectProjectMember(board.id, selectedId);
        else await portfolioActions.addProjectMember(board.id, name);
    }

    function radio(value: MissingMemberChoice) {
        return <input type="radio" name="missingMemberChoice" value={value} checked={choice === value} onChange={() => setChoice(value)} />;
    }

    return <IdentityForm mode="missing-member" title={`${t('identity.missingTitle')} · ${board.title}`}
        help={t('identity.missingHelp', { name, project: board.title })} canSubmit={choice !== 'link' || Boolean(selectedId)} submit={submit}>
        <fieldset className="identity-choice-group">
            <legend className="sr-only">{t('identity.missingLegend')}</legend>
            <label className={`identity-choice-option${choice === 'create' ? ' active' : ''}`}>
                {radio('create')}
                <span>
                    <strong>{t('identity.missingCreate', { name })}</strong>
                    <small>{t('identity.missingCreateHelp')}</small>
                </span>
            </label>
            {members.length > 0 && <div className={`identity-choice-option identity-choice-link${choice === 'link' ? ' active' : ''}`}>
                <label className="identity-choice-link-label">
                    {radio('link')}
                    <span>
                        <strong>{t('identity.missingLink')}</strong>
                        {suggestion && <small className="identity-suggestion">{t('identity.suggestion', { name: suggestion.name })}</small>}
                        <small>{t('identity.missingLinkHelp')}</small>
                    </span>
                </label>
                {choice === 'link' && <div className="form-group identity-link-select">
                    <label className="sr-only" htmlFor="projectIdentityMember">{t('identity.member')}</label>
                    <select id="projectIdentityMember" value={selectedId} onChange={(event) => setLinkedId(event.target.value)}>
                        <option value="">{t('identity.choose')}</option>
                        {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                </div>}
            </div>}
            <label className={`identity-choice-option${choice === 'reader' ? ' active' : ''}`}>
                {radio('reader')}
                <span>
                    <strong>{t('identity.missingReader')}</strong>
                    <small>{t('identity.missingReaderHelp')}</small>
                </span>
            </label>
        </fieldset>
    </IdentityForm>;
}
