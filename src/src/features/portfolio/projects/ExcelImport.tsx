import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { closeDialog, openDialog } from '@/app/overlays/dialogs';
import { openDocs } from '@/app/docs/docsMode';
import { prepareImport, type ImportReview } from '@/domain/excel/prepareImport';
import { textFor, type Choices, type ImportFile } from '@/domain/excel/schema';
import { workitemLabel } from '@/domain/taskIdentity';
import { projectStorage } from '@/infrastructure/persistence/projectStorage';
import { useSubmission } from '@/shared/hooks/useSubmission';
import { useI18n } from '@/shared/i18n';
import { useReturnFocus } from '@/shared/ui/dialogs/useReturnFocus';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { confirmed, type Confirmation } from '../commands/excelCommands';
import { portfolioActions } from '../commands/portfolioCommands';
import { projectAccessBlockers } from '../queries/projectAccess';
import { useAppStore } from '../state/store';
import type { BoardRecord } from '../types';
import { resolveProjectActor } from './projectIdentityModel';
import { ExcelDownloads } from './ExcelDownloads';
import { ExcelPreview } from './ExcelPreview';

export function ExcelImport({ boardId }: { boardId: string }) {
    const board = useAppStore(s => s.portfolioBoards.find(b => b.id === boardId));
    const actor = useAppStore(s => resolveProjectActor(s.portfolioBoards, s.projectIdentityByBoardId, boardId));
    const writable = useAppStore(s => !projectAccessBlockers(s, boardId).length);
    const open = useAppStore(s => s.activeDialog === 'excelImport' && (s.dialogProps as { boardId: string })?.boardId === boardId);
    const title = useI18n().language === 'pt' ? 'Importar Excel' : 'Import Excel';
    if (!board) return null;
    return <>
        {writable && actor && <button className="btn excel-open" type="button" aria-label={title} title={title} aria-haspopup="dialog" onClick={() => openDialog('excelImport', { boardId })}>
            <WorkspaceIcon name="excel" /><span>{title}</span></button>}
        {open && <ImportDialog board={board} authorId={actor?.id || ''} author={actor?.name || ''} writable={writable && !!actor} />}
    </>;
}

type Stage = { kind: 'choose' } | { kind: 'review' | 'pending' | 'saved'; review: ImportReview; confirmation: Confirmation };

function ImportDialog({ board, authorId, author, writable }: { board: BoardRecord; authorId: string; author: string; writable: boolean }) {
    const { language, t: label } = useI18n();
    const pt = language === 'pt';
    const t = textFor(pt);
    const focus = useReturnFocus();
    const { run, busy, isRunning } = useSubmission();
    const [stage, setStage] = useState<Stage>({ kind: 'choose' });
    const [error, setError] = useState('');
    const choosing = stage.kind === 'choose';
    const reviewing = stage.kind === 'review';
    const saved = stage.kind === 'saved';
    const stale = reviewing && (stage.review.base !== board.data || stage.confirmation.authorId !== authorId);
    const close = () => { if (!isRunning()) closeDialog('excelImport'); };
    function preview(file: ImportFile, choices: Choices = new Map()) {
        setError('');
        setStage({ kind: 'review', review: prepareImport(board.data, file, choices, pt), confirmation: { authorId, accepted: new Set(), warnings: false } });
    }
    function read(file: File) {
        void run(async () => {
            setStage({ kind: 'choose' });
            setError('');
            if (!/\.xlsx$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
                setError(t('Choose a .xlsx workbook up to 10 MB.', 'Escolha um ficheiro .xlsx até 10 MB.'));
                return;
            }
            try {
                const { readWorkbook } = await import('@/infrastructure/browser/excelWorkbook');
                preview(await readWorkbook(await file.arrayBuffer(), pt));
            } catch { setError(t('Cannot read this workbook. Use the template and save as .xlsx without a password.', 'Não foi possível ler o ficheiro. Use o modelo e guarde em .xlsx sem palavra-passe.')); }
        });
    }
    function submit() {
        void run(async () => {
            if (!writable || stale || choosing || saved) return;
            setError('');
            try {
                const result = reviewing ? await portfolioActions.importExcel(board.id, stage.review, stage.confirmation)
                    : await projectStorage.enqueueSave(board) ? 'saved' : 'pending';
                if (result === 'saved' || result === 'pending') setStage({ ...stage, kind: result });
                else setError(t('Check project access and review the file again.', 'Verifique o acesso ao projeto e reveja o ficheiro.'));
            } catch (e) { setError(`${t('Could not import', 'Não foi possível importar')}: ${String(e)}`); }
        });
    }
    const blocked = !reviewing || !confirmed(stage.review, stage.confirmation) || stale;
    return <Dialog.Root open onOpenChange={next => { if (!next) close(); }}><Dialog.Portal><Dialog.Overlay className="modal active" id="excelImportModal">
        <Dialog.Content className={`modal-content excel-dialog${choosing ? ' excel-start' : ''}`} {...focus}>
            <div className="modal-header">
                <div><Dialog.Title className="modal-title">{t('Import Excel', 'Importar Excel')} · {board.title}</Dialog.Title>
                    <Dialog.Description>{saved ? t('Import saved to the project.', 'Importação gravada no projeto.') : t('Roadmap, Workitems and relations in one .xlsx file.', 'Roadmap, Workitems e relações num só ficheiro .xlsx.')}</Dialog.Description></div>
                <Dialog.Close className="modal-close" aria-label={label('common.close')} disabled={busy}><WorkspaceIcon name="close" /></Dialog.Close>
            </div>
            <div className="modal-body" aria-busy={busy}>
                {choosing && <><p>{t('The project template includes existing IDs, people, tags and statuses. Fill in the sheets you need, then select the saved file.', 'O modelo do projeto inclui IDs existentes, pessoas, tags e estados. Preencha as folhas necessárias e selecione o ficheiro guardado.')}</p>
                    <ExcelDownloads data={board.data} /></>}
                {(choosing || reviewing) && <label className="excel-file">{t('Workbook', 'Ficheiro Excel')}
                    <input type="file" accept=".xlsx" disabled={busy || !writable} onClick={e => { e.currentTarget.value = ''; }} onChange={e => { const file = e.target.files?.[0]; if (file) read(file); }} />
                </label>}
                {busy && <p role="status">{t('Processing…', 'A processar…')}</p>}
                {error && <p role="alert">{error}</p>}
                {!writable && !saved && <p role="alert">{t('Write access required.', 'É necessário acesso de escrita.')}</p>}
                {stale && !busy && <p role="alert">{t('The project changed. Review it again.', 'O projeto mudou. Volte a rever.')} <button className="btn" onClick={() => preview(stage.review.file)}>{t('Refresh review', 'Atualizar revisão')}</button></p>}
                {stage.kind === 'pending' && <p role="alert">{t('The full batch is in local changes. Saving was not confirmed. Retry without reimporting.', 'O lote completo está nas alterações locais. A gravação não foi confirmada. Repita a gravação sem voltar a importar.')}</p>}
                {reviewing && !stale && <fieldset className="excel-resolution" disabled={busy || !writable}>
                    {[...stage.review.mappings.values()].map(({ key, label, options }) => <label key={key}>{label}
                        <select value={stage.review.choices.get(key) || ''} onChange={e => preview(stage.review.file, new Map(stage.review.choices).set(key, e.target.value))}>
                            <option value="">{t('Choose…', 'Selecionar…')}</option>
                            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select></label>)}
                    {stage.review.issues.map((issue, i) => <p className={issue.warning ? 'excel-warning' : 'excel-error'} key={i}>
                        <strong>{issue.warning ? t('Warning', 'Aviso') : t('Error', 'Erro')} · {issue.sheet} {issue.line || ''} · {issue.field}</strong> {issue.value} — {issue.message}</p>)}
                </fieldset>}
                {!choosing && <ExcelPreview review={stage.review} boardId={board.id} saved={saved} />}
                {reviewing && !stale && <fieldset className="excel-confirm" disabled={busy || !writable}>
                    {stage.review.acceptance.map(task => <label key={task.id}><input type="checkbox" checked={stage.confirmation.accepted.has(task.id)} onChange={e => {
                        const accepted = new Set(stage.confirmation.accepted);
                        if (e.target.checked) accepted.add(task.id); else accepted.delete(task.id);
                        setStage({ ...stage, confirmation: { ...stage.confirmation, accepted } });
                    }} /><span>{t('I confirm functional acceptance as', 'Confirmo a aceitação funcional como')} {author}: {workitemLabel(task)} · {task.title}<small>{task.acceptanceCriteria || task.expectedResult}</small></span></label>)}
                    {stage.review.issues.some(i => i.warning) && <label><input type="checkbox" checked={stage.confirmation.warnings} onChange={e => setStage({ ...stage, confirmation: { ...stage.confirmation, warnings: e.target.checked } })} />
                        {t('I reviewed the warnings and their impact.', 'Revi os avisos e o respetivo impacto.')}</label>}
                </fieldset>}
            </div>
            <div className="modal-footer">
                {choosing && <button className="excel-link" disabled={busy} onClick={() => openDocs('projects-excel')}>{t('Import guide', 'Guia de importação')}</button>}
                <button className="btn" disabled={busy} onClick={close}>{label(saved || stage.kind === 'pending' ? 'common.close' : 'common.cancel')}</button>
                {reviewing && <button className="btn btn-primary" disabled={busy || !writable || blocked} onClick={submit}>{t('Import', 'Importar')}</button>}
                {stage.kind === 'pending' && <button className="btn btn-primary" disabled={busy || !writable} onClick={submit}>{label('common.retry')}</button>}
            </div>
        </Dialog.Content>
    </Dialog.Overlay></Dialog.Portal></Dialog.Root>;
}
