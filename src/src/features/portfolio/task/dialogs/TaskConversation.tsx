import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { FormattedTextField } from '@/shared/ui/FormattedTextField';
import { imageMarker, insertCommentImages, removeCommentImage } from '@/domain/commentContent';
import { CommentBody } from './CommentBody';
import { AttachmentImage, AttachmentDownload } from './AttachmentMedia';
import { formatTimestamp } from '@/domain/dates';
import { projectActor, useProjectIdentityRevision } from '@/features/portfolio/projects/projectIdentity';
import { controlRecords } from '@/domain/projectControl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Attachment, Task } from '@/domain/types';
import { COMMENT_IMAGE_LIMIT, COMMENT_TEXT_LIMIT, conversationWorkitemKey, validateCommentInput, visibleComments } from '@/domain/comments';
import { CommentError } from '@/domain/commentImages';
import { calculateBoardAttachmentBytes } from '@/domain/attachments';
import { ATTACHMENT_PROJECT_SOFT_TOTAL_BYTES } from '@/domain/constants';
import { useAppStore } from '@/features/portfolio/state/store';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { readCommentImage } from '@/infrastructure/browser/commentImages';
import { useI18n } from '@/shared/i18n';
import { discardConversationDraft, draftKey, getConversationDraft, lastCommentAuthor, rememberCommentAuthor, sessionDraftWorkitemKey, updateConversationDraft, useConversationDraftRevision } from '../conversationDrafts';

export type ConversationContext = { boardId: string; readOnly: boolean; eventIndex?: number } & ({ task: Task; controlId?: never } | { controlId: string; controlRecord?: import('@/domain/projectControl').ControlRecord; task?: never });

export function TaskConversation({ context }: { context: ConversationContext }) {
    const { t } = useI18n();
    const board = useAppStore((state) => state.portfolioBoards.find((item) => item.id === context.boardId));
    const { publishPortfolioComment, publishControlComment } = portfolioActions;
    useConversationDraftRevision();
    const [visible, setVisible] = useState(50);
    const [busy, setBusy] = useState(false);
    const [editingAuthor, setEditingAuthor] = useState(false);
    const authorInput = useRef<HTMLInputElement>(null);
    const busyRef = useRef(false);
    const [zoom, setZoom] = useState<Attachment | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const textarea = useRef<HTMLTextAreaElement>(null);
    const pendingCursor = useRef<number | null>(null);
    const [editorVersion, setEditorVersion] = useState(0);
    const list = useRef<HTMLOListElement>(null);
    const anchor = useRef<{ id: string; top: number } | null>(null);
    const record = context.controlId ? context.controlRecord || controlRecords(board?.data).find((item) => item.id === context.controlId) : undefined;
    const key = record ? `control:${record.id}:${record.createdAt}` : board && context.task ? conversationWorkitemKey(board.data, context.task, context.eventIndex) : null;
    const identity = key ? record ? key : sessionDraftWorkitemKey(key, context.task!) : '';
    const sessionKey = draftKey(context.boardId, identity);
    const stored = getConversationDraft(sessionKey);
    const draftContext = { projectId: context.boardId, taskId: record?.id || context.task!.id, workitemKey: identity, title: record?.title || context.task!.title };
    const rawDraft = stored || { ...draftContext, id: '', text: '', author: lastCommentAuthor(context.boardId), images: [] };
    useProjectIdentityRevision();
    const actor = projectActor(context.boardId);
    const draft = actor ? { ...rawDraft, author: actor.name } : rawDraft;
    const comments = record?.comments || (board && context.task ? visibleComments(board.data, context.task, context.eventIndex) : []);
    const shown = comments.slice(-visible).reverse();
    const people = [...new Set(board?.data.board.tasks.flatMap((task) => task.assignees) || [])];
    const update = (changes: Parameters<typeof updateConversationDraft>[2]) => updateConversationDraft(sessionKey, draftContext, changes);
    const discard = () => {
        discardConversationDraft(sessionKey);
        setEditorVersion(version => version + 1);
    };

    useLayoutEffect(() => {
        if (pendingCursor.current === null || draft.reading) return;
        const cursor = pendingCursor.current;
        pendingCursor.current = null;
        textarea.current?.focus();
        textarea.current?.setSelectionRange(cursor, cursor);
    }, [draft.reading, draft.text]);

    useEffect(() => {
        if (!zoom) return;
        // Native capture precedes both Radix and the app's document shortcuts.
        const isolateViewer = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); setZoom(null); }
            if (event.key !== 'Tab') event.stopPropagation();
        };
        window.addEventListener('keydown', isolateViewer, true);
        return () => window.removeEventListener('keydown', isolateViewer, true);
    }, [zoom]);

    useLayoutEffect(() => {
        if (!anchor.current) return;
        const element = Array.from(list.current?.children || []).find((item) => item.getAttribute('data-comment-id') === anchor.current!.id);
        const body = list.current?.closest('.modal-body');
        if (element && body) body.scrollTop += element.getBoundingClientRect().top - anchor.current.top;
        anchor.current = null;
    }, [visible]);

    async function addImages(files: File[]) {
        if (!files.length || draft.reading || busyRef.current || textarea.current?.hidden) return;
        const cursor = textarea.current?.selectionStart ?? draft.text.length;
        try {
            if (draft.images.length + files.length > COMMENT_IMAGE_LIMIT) throw new CommentError('count');
            const insertion = insertCommentImages(draft.text, cursor, draft.images.length, files.length);
            if (insertion.text.length > COMMENT_TEXT_LIMIT) throw new CommentError('length');
            update({ reading: true, error: undefined });
            const added: Attachment[] = [];
            for (const file of files) added.push(await readCommentImage(file));
            pendingCursor.current = insertion.cursor;
            update({ text: insertion.text, images: [...draft.images, ...added] });
        } catch (error) { update({ error: error instanceof CommentError ? error.code : 'format' }); }
        finally { update({ reading: false }); }
    }

    async function publish() {
        if (busyRef.current || draft.reading || context.readOnly || !key) return;
        if (!stored) { update({ error: 'body' }); return; }
        const input = { id: stored.id, author: draft.author, text: draft.text, images: draft.images };
        try { validateCommentInput(input); }
        catch (error) { update({ error: error instanceof CommentError ? error.code : 'record' }); return; }
        busyRef.current = true; setBusy(true);
        try {
            const publish = record ? (onApplied: () => void) => publishControlComment(context.boardId, record.id, input, onApplied) : (onApplied: () => void) => publishPortfolioComment(context.boardId, context.task!.id, input, onApplied);
            await publish(() => {
                rememberCommentAuthor(context.boardId, input.author.trim()); discard();
            });
        } finally { busyRef.current = false; setBusy(false); }
    }

    const totalBytes = calculateBoardAttachmentBytes(board?.data) + draft.images.reduce((sum, image) => sum + image.sizeBytes, 0);
    return <section className="task-conversation" aria-labelledby="taskConversationHeading">
        {!key && <p role="note">{t('comments.error.identity')}</p>}
        {!context.readOnly && key && <div className="comment-composer" onPaste={(event) => {
            const files = Array.from(event.clipboardData.files);
            if (files.length) { event.preventDefault(); void addImages(files); }
        }} onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void publish(); }
        }}>
            <div className="comment-composer-heading">
                <h3>{t('comments.addComment')}</h3>
                <div className="comment-posting-as">
                    <span>{t('comments.postingAs')} <strong>{draft.author || t('comments.author')}</strong></span><span aria-hidden="true">·</span>
                    {!actor && <button type="button" className="comment-change-author" aria-expanded={editingAuthor} aria-controls="commentAuthorEditor" onClick={() => {
                        setEditingAuthor(true);
                        requestAnimationFrame(() => authorInput.current?.focus());
                    }}>{t('comments.changeAuthor')}</button>}
                </div>
            </div>
            {!actor && editingAuthor && <div id="commentAuthorEditor" className="comment-author-editor">
                <label htmlFor="commentAuthor">{t('comments.author')}</label>
                <input ref={authorInput} id="commentAuthor" list="commentAuthorSuggestions" autoComplete="off" value={draft.author} onChange={(e) => { rememberCommentAuthor(context.boardId, e.target.value); update({ author: e.target.value, error: undefined }); }} onBlur={() => { if (draft.author.trim()) setEditingAuthor(false); }} onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); event.stopPropagation(); if (draft.author.trim()) { setEditingAuthor(false); document.getElementById('commentText')?.focus(); } }
                }} />
                <datalist id="commentAuthorSuggestions">{[...new Set(['Anonymous', ...people])].map((person) => <option key={person} value={person} />)}</datalist>
            </div>}
            <label className="sr-only" htmlFor="commentText">{t('comments.body')}</label>
            <FormattedTextField key={`${sessionKey}:${editorVersion}`} id="commentText" textareaRef={textarea}
                label={t('comments.body')} placeholder={t('comments.placeholder')} disabled={busy || draft.reading}
                value={draft.text} onChange={text => update({ text, error: undefined })}
                renderPreview={() => draft.text.trim() || draft.images.length
                    ? <CommentBody comment={draft} onZoom={setZoom} /> : t('editor.formatPreviewEmpty')} />
            <div className="comment-images comment-draft-images">{draft.images.map((image, index) => <div className="comment-image" key={image.id}>
                <AttachmentImage src={image.dataUrl} mime={image.mime} alt={image.name} />
                <span>{imageMarker(index)}</span>
                <button type="button" className="btn" disabled={busy || draft.reading} aria-label={t('comments.removeImage', { name: image.name })} onClick={() => update({ ...removeCommentImage(draft.text, draft.images, index), error: undefined })}>{t('common.remove')}</button>
            </div>)}</div>
            {draft.error && <p className="comment-error" role="alert">{t(`comments.error.${draft.error}`)}</p>}
            {totalBytes > ATTACHMENT_PROJECT_SOFT_TOTAL_BYTES && <p className="comment-warning" role="status">{t('comments.sizeWarning')}</p>}
            <div className="comment-actions">
                <button type="button" className="btn comment-add-images" disabled={busy || draft.reading} onClick={() => fileInput.current?.click()}>{t('comments.addImages')}</button>
                <button type="button" className="btn" disabled={busy || draft.reading} onClick={discard}>{t('comments.discard')}</button>
                <button type="button" className="btn btn-primary" disabled={busy || draft.reading} onClick={() => void publish()}>{t(draft.reading ? 'comments.reading' : 'comments.publish')}</button>
            </div>
            <p className="comment-note comment-input-help" aria-live="polite">{draft.text.length} / 10 000 · {t('comments.inputHelp')}</p>
            <p className="comment-note comment-image-limits">{t('comments.imageLimits', { count: draft.images.length })}</p>
            <input ref={fileInput} type="file" className="hidden" aria-label={t('comments.addImages')} accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; void addImages(files); }} />
        </div>}
        <div className="comment-list-heading"><h3 id="taskConversationHeading">{t('comments.title')} ({comments.length})</h3><span>{t('comments.newestFirst')}</span></div>
        {!comments.length && <p className="comment-empty">{t('comments.empty')}</p>}
        <ol className="comment-list" ref={list}>{shown.map((comment) => <li className="comment-publication" data-comment-id={comment.id} key={comment.id}>
            <header><strong>{comment.author.name}</strong><span>{t('comments.localAuthor')}</span><time dateTime={comment.at}>{formatTimestamp(comment.at)}</time></header>
            <CommentBody comment={comment} onZoom={setZoom} />
        </li>)}</ol>
        {comments.length > visible && <button className="btn comment-load-earlier" type="button" onClick={() => {
            const body = list.current?.closest<HTMLElement>('.modal-body');
            const items = list.current ? Array.from(list.current.children) as HTMLElement[] : [];
            if (body && items.length) {
                const viewTop = body.scrollTop;
                const viewBottom = viewTop + body.clientHeight;
                let low = 0; let high = items.length - 1; let reading: HTMLElement | undefined;
                while (low <= high) {
                    const mid = (low + high) >> 1;
                    const item = items[mid];
                    if (item.offsetTop + item.offsetHeight <= viewTop) low = mid + 1;
                    else { reading = item; high = mid - 1; }
                }
                if (reading && reading.offsetTop < viewBottom) {
                    anchor.current = { id: reading.getAttribute('data-comment-id') || '', top: reading.getBoundingClientRect().top };
                }
            }
            setVisible((count) => count + 50);
        }}>{t('comments.loadEarlier')}</button>}
        <details className="comment-record-note"><summary>{t('comments.recordInfo')}</summary><p className="comment-note">{t('comments.localNote')}</p></details>
        <Dialog.Root open={Boolean(zoom)} onOpenChange={(open) => { if (!open) setZoom(null); }}><Dialog.Portal><Dialog.Overlay className="modal active comment-image-overlay">
            <Dialog.Content className="modal-content comment-image-viewer" aria-describedby={undefined} onEscapeKeyDown={(event) => { event.preventDefault(); event.stopPropagation(); setZoom(null); }}>
                <div className="modal-header"><Dialog.Title className="modal-title">{zoom?.name || t('comments.image')}</Dialog.Title><Dialog.Close className="modal-close" aria-label={t('common.close')}><WorkspaceIcon name="close" /></Dialog.Close></div>
                {zoom && <div className="modal-body"><AttachmentImage src={zoom.dataUrl} mime={zoom.mime} alt={zoom.name} /><AttachmentDownload className="btn" href={zoom.dataUrl} download={zoom.name}>{t('common.download')}</AttachmentDownload></div>}
            </Dialog.Content>
        </Dialog.Overlay></Dialog.Portal></Dialog.Root>
    </section>;
}
