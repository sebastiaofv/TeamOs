import { useRef, useState } from 'react';
import type { Attachment, BoardData } from '@/domain/types';
import type { ControlRecord } from '@/domain/projectControl';
import { calculateBoardAttachmentBytes, getAttachmentPreviewMime, normalizeAttachmentList } from '@/domain/attachments';
import { formatDateTime } from '@/domain/calendar';
import { formatFileSize } from '@/domain/util';
import { showConfirm } from '@/app/overlays/appMessages';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { useI18n } from '@/shared/i18n';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import { AttachmentImage, AttachmentDownload } from '@/features/portfolio/task/dialogs/AttachmentMedia';
import { AttachmentOpenLink } from '@/features/portfolio/task/dialogs/AttachmentOpenLink';
import { AttachmentsEditor } from '@/features/portfolio/task/dialogs/editor/AttachmentsEditor';

export function ControlAttachments({ boardId, data, recordId, attachments, readOnly, editing, author, onAuthorChange, onDraftChange, onSaved }: {
    boardId: string;
    data: BoardData;
    recordId?: string;
    attachments: Attachment[];
    readOnly: boolean;
    editing: boolean;
    author: string;
    onAuthorChange: (author: string) => void;
    onDraftChange: (next: Attachment[]) => void;
    onSaved: (record: ControlRecord) => void;
}) {
    const { t, language } = useI18n();
    const { setControlAttachments, prepareControlAttachmentWrite } = portfolioActions;
    const [busy, setBusy] = useState(false);
    const [picking, setPicking] = useState(false);
    const busyRef = useRef(false);
    const items = normalizeAttachmentList(attachments);

    async function handleChange(next: Attachment[]) {
        const uploadedBy = next.at(-1)?.uploadedBy?.trim();
        if (uploadedBy) onAuthorChange(uploadedBy);
        if (editing || !recordId) {
            onDraftChange(next);
            return;
        }
        await setControlAttachments(boardId, recordId, next, items, uploadedBy || author, onSaved);
    }

    async function remove(id: string, name: string) {
        if (readOnly || picking || busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        try {
            if (await showConfirm(t('attachments.removeQuestion', { name }), { title: t('task.attachments'), confirmLabel: t('common.remove'), danger: true })) {
                const next = items.filter((item) => item.id !== id);
                if (editing || !recordId) onDraftChange(next);
                else await setControlAttachments(boardId, recordId, next, items, author, onSaved);
            }
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    return <div className="detail-attachments" id="controlAttachments">
        {!readOnly && <AttachmentsEditor
            boardId={boardId}
            value={items}
            showList={false}
            disabled={busy}
            onBusyChange={setPicking}
            beforePick={() => prepareControlAttachmentWrite(boardId, recordId)}
            onChange={handleChange}
            otherAttachmentBytes={calculateBoardAttachmentBytes(data, { excludeControlId: recordId })}
        />}
        {items.length === 0 ? <p className="detail-attachments-empty">{t('editor.noAttachmentsYet')}</p>
            : <table className="attachment-table" aria-label={t('task.attachments')}>
                <thead><tr>
                    <th scope="col">{t('attachments.uploadedAt')}</th>
                    <th scope="col">{t('attachments.name')}</th>
                    <th scope="col">{t('attachments.uploadedBy')}</th>
                    <th scope="col">{t('attachments.actions')}</th>
                </tr></thead>
                <tbody>{items.map((item) => {
                    const isImage = item.kind === 'image';
                    const subLabel = `${formatFileSize(item.sizeBytes)}${item.mime ? ` • ${item.mime}` : ''}`;
                    return <tr className="detail-attachment-item" key={item.id}>
                        <td><time dateTime={item.createdAt}>{formatDateTime(item.createdAt, language === 'pt' ? 'pt-PT' : undefined)}</time></td>
                        <td><div className="attachment-table-file">
                            {isImage ? <AttachmentImage className="detail-attachment-thumb" alt="" src={item.dataUrl} mime={item.mime} /> : <span className="attachment-editor-icon">{t('common.file')}</span>}
                            <div className="detail-attachment-meta"><div className="detail-attachment-name">{item.name}</div><div className="detail-attachment-sub">{subLabel}</div></div>
                        </div></td>
                        <td>{item.uploadedBy || t('attachments.unknownAuthor')}</td>
                        <td><div className="attachment-table-actions">
                            <div className="attachment-preview-actions">
                                <AttachmentOpenLink className="detail-attachment-open attachment-open" dataUrl={item.dataUrl} previewMime={getAttachmentPreviewMime(item)} />
                                <AttachmentDownload className="detail-attachment-download attachment-download" href={item.dataUrl} download={item.name || 'attachment'} aria-label={`${t('common.download')} ${item.name}`}>{t('common.download')}</AttachmentDownload>
                            </div>
                            {!readOnly && <button type="button" className="attachment-remove-btn" disabled={busy || picking} aria-label={t('editor.removeAttachment', { name: item.name })} onClick={() => void remove(item.id, item.name)}><WorkspaceIcon name="close" /></button>}
                        </div></td>
                    </tr>;
                })}</tbody>
            </table>}
    </div>;
}
