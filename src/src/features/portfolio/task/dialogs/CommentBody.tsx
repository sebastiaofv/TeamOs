import { Fragment } from 'react';
import { commentImageLayout, FORMATTED_COMMENT_PREFIX } from '@/domain/commentContent';
import type { Attachment } from '@/domain/types';
import { useI18n } from '@/shared/i18n';
import { renderFormattedContent } from '@/shared/ui/FormattedText';
import { AttachmentImage } from './AttachmentMedia';

function renderLinks(text: string) {
    return text.split(/(https?:\/\/[^\s<>]+)/gi).map((part, index) => {
        if (index % 2 === 0) return part;
        try {
            const url = new URL(part);
            if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
                return <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>;
            }
        } catch { /* Invalid links stay literal. */ }
        return part;
    });
}

export function CommentBody({ comment, onZoom }: {
    comment: { id: string; text: string; images: Attachment[] };
    onZoom: (image: Attachment) => void;
}) {
    const { t } = useI18n();
    const gallery = (images: Attachment[]) => images.map(image => <span className="comment-image" key={image.id}>
        <button type="button" onClick={() => onZoom(image)} aria-label={t('comments.enlarge', { name: image.name })}>
            <AttachmentImage src={image.dataUrl} mime={image.mime} alt={image.name} loading="lazy" />
        </button>
    </span>);
    if (!comment.id.startsWith(FORMATTED_COMMENT_PREFIX)) return <>
        {comment.text && <p className="comment-text">{renderLinks(comment.text)}</p>}
        {comment.images.length > 0 && <div className="comment-images">{gallery(comment.images)}</div>}
    </>;
    const layout = commentImageLayout(comment.images);
    const content = renderFormattedContent(comment.text, text => layout.parts(text).map((part, index) => (
        'images' in part ? <span className="comment-images" key={index}>{gallery(part.images)}</span>
            : <Fragment key={index}>{renderLinks(part.text)}</Fragment>
    )));
    const unplaced = layout.unplaced();
    return <div className="comment-text formatted-text">
        {content}
        {unplaced.length > 0 && <div className="comment-images">{gallery(unplaced)}</div>}
    </div>;
}
