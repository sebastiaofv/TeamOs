import type { Attachment } from './types';

// Opt in at creation. Existing literal text, including apparent markers, stays literal.
export const FORMATTED_COMMENT_PREFIX = 'comment-rt1-';
const marker = /\[image:(10|[1-9])\]/g;
export const imageMarker = (index: number) => `[image:${index + 1}]`;

export function insertCommentImages(text: string, cursor: number, imageCount: number, added: number) {
    // A caret inside a marker must not break the existing reference.
    for (const match of text.matchAll(marker)) {
        const end = match.index + match[0].length;
        if (match.index < cursor && cursor < end && Number(match[1]) <= imageCount) cursor = end;
    }
    const markers = Array.from({ length: added }, (_, i) => imageMarker(imageCount + i)).join('');
    return { text: text.slice(0, cursor) + markers + text.slice(cursor), cursor: cursor + markers.length };
}

export function removeCommentImage(text: string, images: Attachment[], index: number) {
    return {
        images: images.filter((_, i) => i !== index),
        text: text.replace(marker, (token, number) => {
            const i = Number(number) - 1;
            if (i === index) return '';
            return i > index && i < images.length ? imageMarker(i - 1) : token;
        })
    };
}

type CommentPart = { text: string } | { images: Attachment[] };

/** Visit the formatted text nodes in reading order, placing each local image once. */
export function commentImageLayout(images: Attachment[]) {
    const remaining = new Map(images.map((image, index) => [index + 1, image]));
    function parts(text: string): CommentPart[] {
        const result: CommentPart[] = [];
        let start = 0;
        for (const match of text.matchAll(marker)) {
            const number = Number(match[1]);
            const image = remaining.get(number);
            if (!image) continue;
            remaining.delete(number);
            if (start < match.index) result.push({ text: text.slice(start, match.index) });
            const last = result.at(-1);
            if (last && 'images' in last) last.images.push(image);
            else result.push({ images: [image] });
            start = match.index + match[0].length;
        }
        if (start < text.length) result.push({ text: text.slice(start) });
        return result;
    }
    return { parts, unplaced: () => [...remaining.values()] };
}
