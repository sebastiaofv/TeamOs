import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useAppStore } from '@/features/portfolio/state/store';
import { closeDialog, openDialog } from '@/app/overlays/dialogs';
import { useI18n, type TranslationKey } from '@/shared/i18n';
import { useReturnFocus } from '@/shared/ui/dialogs/useReturnFocus';
import type { MergeDecisions, ProjectConflict } from '@/domain/projectMerge';
import { projectStorage, type ProjectRecovery } from '@/infrastructure/persistence/projectStorage';
import { isInConflict, type ProjectSaveState } from '@/infrastructure/persistence/projectSaveLifecycle';
import { checkPortfolioFiles } from './projectCommands';
import { isBoardWritableForIdentity } from './projectIdentityModel';

export function ProjectFileNotices() {
    const boards = useAppStore((state) => state.portfolioBoards);
    const bindings = useAppStore((state) => state.projectIdentityByBoardId);
    const states = useAppStore((state) => state.projectSaveStateById);
    const [recoveries, setRecoveries] = useState<ProjectRecovery[]>([]);
    const [error, setError] = useState('');
    const [refusedId, setRefusedId] = useState('');
    const { t } = useI18n();
    const writable = boards.filter((board) => isBoardWritableForIdentity(board, bindings));
    const projectIds = JSON.stringify(writable.map((board) => board.data.extensions.project!.id));
    useEffect(() => {
        let active = true;
        void Promise.all((JSON.parse(projectIds) as string[]).map(projectStorage.listRecovery)).then((entries) => {
            if (active) setRecoveries(entries.flat());
        }).catch((error: unknown) => { if (active) setError(String(error)); });
        return () => { active = false; };
    }, [projectIds]);
    return <section className="project-file-notices" aria-live="polite">
        {error && <p role="alert">{t('conflict.recoveryError', { error })}</p>}
        {writable.map((board) => {
            const state = states.get(board.id);
            return <div key={board.id}>
                {isInConflict(state) && <aside className="project-conflict-notice">
                    <span>{t('conflict.paused', { project: board.title })}</span>
                    <button className="btn" onClick={() => { void checkPortfolioFiles(); openDialog('projectReconciliation', { boardId: board.id }); }}>{t('conflict.resolve')}</button>
                    <small>{t('conflict.recoveryHelp')}</small>
                </aside>}
                {state?.notice?.kind === 'merged' && state.notice.merge.changes.length > 0 && <details className="project-merge-notice">
                    <summary>{t('conflict.merged', { count: state.notice.merge.changes.length })} {t('conflict.details')}</summary>
                    <ul>{state.notice.merge.changes.map((path) => <li key={path}>{path}</li>)}</ul>
                </details>}
                {state?.recoveryError && <p role="alert">{t('conflict.recoveryError', { error: state.recoveryError })}</p>}
                {recoveries.filter((draft) => draft.projectId === board.data.extensions.project?.id).map((draft) => <aside className="project-conflict-notice" key={draft.id}>
                    <span>{t('conflict.recovery', { project: board.title, at: new Date(draft.at).toLocaleString() })}</span>
                    <button className="btn" disabled={projectStorage.hasUnsavedChanges(board.id)} onClick={() => {
                        if (!projectStorage.restoreRecovery(board.id, draft)) { setRefusedId(draft.id); return; }
                        setRecoveries((current) => current.filter((entry) => entry.id !== draft.id));
                        void checkPortfolioFiles();
                    }}>{t('conflict.restore')}</button>
                    {refusedId === draft.id && <p role="alert">{t('conflict.recoveryRefused')}</p>}
                    <button className="btn" onClick={() => { void projectStorage.discardRecovery(draft.id).then(() => setRecoveries((current) => current.filter((entry) => entry.id !== draft.id))).catch((error: unknown) => setError(String(error))); }}>{t('conflict.discard')}</button>
                </aside>)}
            </div>;
        })}
    </section>;
}

const FIELD_LABEL_KEYS: Record<string, TranslationKey> = {
    title: 'task.title',
    description: 'task.description',
    status: 'task.status',
    priority: 'task.priority',
    effort: 'task.effort',
    dueDate: 'task.due',
    blocked: 'task.blocked',
    blockerReason: 'task.blocker',
    responsible: 'task.responsible',
    assignees: 'task.assignees',
    tags: 'task.tags',
    storyPoints: 'task.storyPoints',
    checklist: 'task.todoList',
    phaseId: 'task.phase',
    milestoneId: 'task.milestone',
    sprintId: 'task.sprint'
};

function conflictLabel(conflict: ProjectConflict, tasks: { permanentId?: string; id: number; displayId?: string; title: string }[], t: (key: TranslationKey) => string): string {
    const task = tasks.find((item) => conflict.path.includes(`[${item.permanentId}]`));
    const rawField = conflict.path.split(']').slice(1).join(']').replace(/^\./, '');
    const fieldName = FIELD_LABEL_KEYS[rawField] ? t(FIELD_LABEL_KEYS[rawField]) : rawField;
    if (task) {
        const ref = task.displayId || `#${task.id}`;
        return fieldName ? `${fieldName} · ${ref} ${task.title}` : `${ref} ${task.title}`;
    }
    return fieldName || conflict.path;
}

function formatReadableConflictValue(data: unknown, missingText: string): string {
    if (data === undefined || data === null || data === '') return missingText;
    if (typeof data === 'string') return data;
    if (typeof data === 'number' || typeof data === 'boolean') return String(data);
    if (Array.isArray(data) && data.every((item) => typeof item === 'string')) return data.join(', ') || missingText;
    return JSON.stringify(data, (key, item: unknown) => key === 'dataUrl' ? '(image / attachment)' : item, 2);
}

function saveError(state: ProjectSaveState | undefined): string {
    if (state?.phase.kind === 'conflict' || state?.phase.kind === 'failed') return state.phase.error;
    return '';
}

function ReconciliationForm({ boardId }: { boardId: string }) {
    const board = useAppStore((state) => state.portfolioBoards.find((board) => board.id === boardId));
    const state = useAppStore((state) => state.projectSaveStateById.get(boardId));
    const [decisions, setDecisions] = useState<MergeDecisions>({});
    // `stillConflicting`: the last confirmation found new or changed conflicts.
    const [submit, setSubmit] = useState<'idle' | 'submitting' | 'stillConflicting'>('idle');
    const busy = submit === 'submitting';
    const { t } = useI18n();
    const conflicts = state?.phase.kind === 'conflict' ? state.phase.merge?.conflicts || [] : [];
    const remainingCount = conflicts.filter((conflict) => !decisions[conflict.key]).length;
    const all = (choice: 'local' | 'external') => setDecisions((current) => ({ ...current, ...Object.fromEntries(conflicts.map((conflict) => [conflict.key, choice])) }));
    const rawValue = (data: unknown) => data === undefined ? t('conflict.missing') : JSON.stringify(data, (key, item: unknown) => key === 'dataUrl' ? '(image / attachment)' : item, 2);
    const value = (data: unknown) => formatReadableConflictValue(data, t('conflict.missing'));
    return <>
        <div className="modal-header">
            <div><Dialog.Title className="modal-title">{t('conflict.title')} · {board?.title}</Dialog.Title>
                <Dialog.Description className="reconciliation-description">{t('conflict.help')}</Dialog.Description></div>
            <Dialog.Close className="modal-close" aria-label={t('common.close')}><WorkspaceIcon name="close" /></Dialog.Close>
        </div>
        <div className="modal-body">
            {conflicts.some((conflict) => conflict.reason === 'regression') && <p role="note">{t('conflict.regression')}</p>}
            <div className="reconciliation-actions">
                <button className="btn" disabled={busy} onClick={() => all('local')}>{t('conflict.allLocal')}</button>
                <button className="btn" disabled={busy} onClick={() => all('external')}>{t('conflict.allExternal')}</button>
            </div>
            {conflicts.map((conflict) => <fieldset className="reconciliation-conflict" key={conflict.key} disabled={busy}>
                <legend>{conflictLabel(conflict, board?.data.board.tasks || [], t)}</legend>
                {conflict.reason === 'integrity' && <p>{t('conflict.integrity', { error: conflict.message || '' })}</p>}
                <div className="reconciliation-values">
                    <div><strong>{t('conflict.base')}</strong><pre>{value(conflict.base)}</pre></div>
                    {(['local', 'external'] as const).map((side) => <label key={side} className={decisions[conflict.key] === side ? 'is-chosen' : undefined}>
                        <input type="radio" name={conflict.key} checked={decisions[conflict.key] === side} onChange={() => setDecisions((current) => ({ ...current, [conflict.key]: side }))} />
                        {t(side === 'local' ? 'conflict.local' : 'conflict.external')}
                        <pre>{value(conflict[side])}</pre>
                    </label>)}
                </div>
                <details className="reconciliation-raw">
                    <summary>{t('conflict.rawValues')}</summary>
                    <code>{conflict.path}</code>
                    <div className="reconciliation-raw-grid">
                        <pre>{rawValue(conflict.base)}</pre>
                        <pre>{rawValue(conflict.local)}</pre>
                        <pre>{rawValue(conflict.external)}</pre>
                    </div>
                </details>
            </fieldset>)}
        </div>
        {submit === 'stillConflicting' && <p className="reconciliation-description reconciliation-error" role="status">{saveError(state) || t('conflict.changed')}</p>}
        <div className="modal-footer workitem-detail-footer">
            <span className="reconciliation-pending-count" role="status">
                {remainingCount > 0 ? t('conflict.pendingDecisions', { count: remainingCount }) : t('conflict.allResolved')}
            </span>
            <div className="modal-footer-actions">
            <button className="btn" disabled={busy} onClick={() => closeDialog('projectReconciliation')}>{t('conflict.defer')}</button>
            <button className="btn btn-primary" disabled={busy || remainingCount > 0} onClick={async () => {
                setSubmit('submitting');
                let resolved = false;
                try { resolved = await projectStorage.resolveConflicts(boardId, decisions); }
                finally { setSubmit(resolved ? 'idle' : 'stillConflicting'); }
                if (resolved) closeDialog('projectReconciliation');
            }}>{t('conflict.confirm')}</button>
            </div>
        </div>
    </>;
}

export function ProjectReconciliationDialog() {
    const boardId = useAppStore((state) => state.activeDialog === 'projectReconciliation' ? (state.dialogProps as { boardId: string }).boardId : '');
    const focus = useReturnFocus();
    return <Dialog.Root open={Boolean(boardId)} onOpenChange={(open) => { if (!open) closeDialog('projectReconciliation'); }}>
        <Dialog.Portal><Dialog.Overlay className="modal active" id="projectReconciliationModal">
            <Dialog.Content className="modal-content reconciliation-dialog" {...focus}>
                {boardId && <ReconciliationForm key={boardId} boardId={boardId} />}
            </Dialog.Content>
        </Dialog.Overlay></Dialog.Portal>
    </Dialog.Root>;
}
