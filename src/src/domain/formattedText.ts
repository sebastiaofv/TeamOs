// Pure lightweight formatted-text parser, plain-text stripper and editor
// selection transforms. Produces a strict, allowlisted AST with zero HTML.

export const FORMATTED_TEXT_COLORS = ['red', 'orange', 'green', 'blue', 'purple', 'muted'] as const;
export type FormattedTextColor = (typeof FORMATTED_TEXT_COLORS)[number];

const COLOR_SET: ReadonlySet<string> = new Set(FORMATTED_TEXT_COLORS);

export function isFormattedTextColor(value: string): value is FormattedTextColor {
    return COLOR_SET.has(value);
}

export type InlineNode =
    | { kind: 'text'; text: string }
    | { kind: 'bold'; children: InlineNode[] }
    | { kind: 'italic'; children: InlineNode[] }
    | { kind: 'underline'; children: InlineNode[] }
    | { kind: 'strike'; children: InlineNode[] }
    | { kind: 'color'; color: FormattedTextColor; children: InlineNode[] };

export type BlockNode =
    | { kind: 'heading'; level: 1 | 2 | 3; content: InlineNode[] }
    | { kind: 'paragraph'; lines: InlineNode[][] }
    | { kind: 'list'; items: InlineNode[][] };

export type TextSelectionRange = {
    value: string;
    selectionStart: number;
    selectionEnd: number;
};

export type InlineFormatAction = 'bold' | 'italic' | 'underline' | 'strike';

const INLINE_MARKERS: Record<InlineFormatAction, string> = {
    bold: '**',
    italic: '*',
    underline: '++',
    strike: '~~'
};

const MAX_INLINE_DEPTH = 8;
const BULLET_LINE_RE = /^[ \t]*-[ \t]+(.+)$/;
const HEADING_LINE_RE = /^[ \t]*(#{1,3})[ \t]+(.+)$/;
const COLOR_OPEN_PREFIX = '[color:';
const COLOR_CLOSE = '[/color]';
const COLOR_OPEN_AT_START_RE = /^\[color:([a-z]+)\]/;
const COLOR_OPEN_AT_END_RE = /\[color:([a-z]+)\]$/;

function isWhitespace(ch: string | undefined): boolean {
    return ch !== undefined && /\s/.test(ch);
}

function isAlnum(ch: string | undefined): boolean {
    return ch !== undefined && /[a-zA-Z0-9]/.test(ch);
}

function findMatchingColorClose(input: string, fromIndex: number): number {
    let depth = 1;
    let pos = fromIndex;
    while (pos < input.length) {
        if (input.startsWith(COLOR_OPEN_PREFIX, pos)) {
            const match = COLOR_OPEN_AT_START_RE.exec(input.slice(pos, pos + 20));
            if (match && isFormattedTextColor(match[1])) {
                depth += 1;
                pos += match[0].length;
                continue;
            }
        }
        if (input.startsWith(COLOR_CLOSE, pos)) {
            depth -= 1;
            if (depth === 0) return pos;
            pos += COLOR_CLOSE.length;
            continue;
        }
        pos += 1;
    }
    return -1;
}

function findBoldClose(input: string, fromIndex: number): number {
    let pos = fromIndex + 1;
    while (pos < input.length - 1) {
        if (input[pos] === '*' && input[pos + 1] === '*') {
            let runEnd = pos + 2;
            while (runEnd < input.length && input[runEnd] === '*') runEnd += 1;
            const closeStart = runEnd - 2;
            if (closeStart > fromIndex && !isWhitespace(input[closeStart - 1])) {
                const inner = input.slice(fromIndex, closeStart);
                if (inner.length > 0 && !/^\*+$/.test(inner)) return closeStart;
            }
            pos = runEnd;
            continue;
        }
        pos += 1;
    }
    return -1;
}

function findItalicClose(input: string, fromIndex: number): number {
    let pos = fromIndex;
    while (pos < input.length) {
        if (input[pos] === '*') {
            if (input[pos + 1] === '*') {
                pos += 2;
                continue;
            }
            if (pos > fromIndex && !isWhitespace(input[pos - 1]) && !(isAlnum(input[pos - 1]) && isAlnum(input[pos + 1]))) {
                return pos;
            }
        }
        pos += 1;
    }
    return -1;
}

function findDoubleDelimiterClose(input: string, fromIndex: number, char: '+' | '~', rejectTrailingAlnum: boolean): number {
    let pos = fromIndex + 1;
    while (pos < input.length - 1) {
        if (input[pos] === char && input[pos + 1] === char) {
            if (
                input[pos + 2] !== char
                && !isWhitespace(input[pos - 1])
                && (!rejectTrailingAlnum || !isAlnum(input[pos + 2]))
            ) {
                return pos;
            }
            pos += 2;
            continue;
        }
        pos += 1;
    }
    return -1;
}

function parseInlineAtDepth(input: string, depth: number): InlineNode[] {
    if (!input) return [];
    if (depth >= MAX_INLINE_DEPTH) return [{ kind: 'text', text: input }];

    const nodes: InlineNode[] = [];
    let buffer = '';
    const flush = () => {
        if (!buffer) return;
        const last = nodes[nodes.length - 1];
        if (last && last.kind === 'text') last.text += buffer;
        else nodes.push({ kind: 'text', text: buffer });
        buffer = '';
    };

    let i = 0;
    while (i < input.length) {
        const ch = input[i];

        if (ch === '[' && input.startsWith(COLOR_OPEN_PREFIX, i)) {
            const match = COLOR_OPEN_AT_START_RE.exec(input.slice(i, i + 20));
            if (match && isFormattedTextColor(match[1])) {
                const openEnd = i + match[0].length;
                const closeIndex = findMatchingColorClose(input, openEnd);
                if (closeIndex > openEnd) {
                    flush();
                    nodes.push({
                        kind: 'color',
                        color: match[1],
                        children: parseInlineAtDepth(input.slice(openEnd, closeIndex), depth + 1)
                    });
                    i = closeIndex + COLOR_CLOSE.length;
                    continue;
                }
            }
        }

        if (ch === '*' && input[i + 1] === '*') {
            if (
                i + 2 < input.length
                && !isWhitespace(input[i + 2])
                && !(input[i + 2] === '*' && input[i + 3] === '*')
            ) {
                const closeIndex = findBoldClose(input, i + 2);
                if (closeIndex > i + 2) {
                    flush();
                    nodes.push({
                        kind: 'bold',
                        children: parseInlineAtDepth(input.slice(i + 2, closeIndex), depth + 1)
                    });
                    i = closeIndex + 2;
                    continue;
                }
            }
        }

        if (ch === '*' && input[i + 1] !== '*') {
            if (
                i + 1 < input.length
                && !isWhitespace(input[i + 1])
                && !(isAlnum(input[i - 1]) && isAlnum(input[i + 1]))
            ) {
                const closeIndex = findItalicClose(input, i + 1);
                if (closeIndex > i + 1) {
                    flush();
                    nodes.push({
                        kind: 'italic',
                        children: parseInlineAtDepth(input.slice(i + 1, closeIndex), depth + 1)
                    });
                    i = closeIndex + 1;
                    continue;
                }
            }
        }

        if (ch === '+' && input[i + 1] === '+') {
            if (
                i + 2 < input.length
                && !isWhitespace(input[i + 2])
                && input[i + 2] !== '+'
                && !isAlnum(input[i - 1])
            ) {
                const closeIndex = findDoubleDelimiterClose(input, i + 2, '+', true);
                if (closeIndex > i + 2) {
                    flush();
                    nodes.push({
                        kind: 'underline',
                        children: parseInlineAtDepth(input.slice(i + 2, closeIndex), depth + 1)
                    });
                    i = closeIndex + 2;
                    continue;
                }
            }
        }

        if (ch === '~' && input[i + 1] === '~') {
            if (
                i + 2 < input.length
                && !isWhitespace(input[i + 2])
                && input[i + 2] !== '~'
            ) {
                const closeIndex = findDoubleDelimiterClose(input, i + 2, '~', false);
                if (closeIndex > i + 2) {
                    flush();
                    nodes.push({
                        kind: 'strike',
                        children: parseInlineAtDepth(input.slice(i + 2, closeIndex), depth + 1)
                    });
                    i = closeIndex + 2;
                    continue;
                }
            }
        }

        buffer += ch;
        i += 1;
    }

    flush();
    return nodes;
}

export function parseInlineFormattedText(input: string): InlineNode[] {
    return parseInlineAtDepth(input, 0);
}

export function parseFormattedText(input: string): BlockNode[] {
    if (!input) return [];
    const normalized = input.replace(/\r\n?/g, '\n');
    const rawLines = normalized.split('\n');
    const blocks: BlockNode[] = [];
    let paragraphLines: InlineNode[][] = [];
    let listItems: InlineNode[][] = [];

    const flushParagraph = () => {
        if (paragraphLines.length === 0) return;
        blocks.push({ kind: 'paragraph', lines: paragraphLines });
        paragraphLines = [];
    };

    const flushList = () => {
        if (listItems.length === 0) return;
        blocks.push({ kind: 'list', items: listItems });
        listItems = [];
    };

    for (const line of rawLines) {
        if (line.trim() === '') {
            flushParagraph();
            flushList();
            continue;
        }
        const headingMatch = HEADING_LINE_RE.exec(line);
        if (headingMatch && headingMatch[2].trim().length > 0) {
            flushParagraph();
            flushList();
            blocks.push({ kind: 'heading', level: headingMatch[1].length as 1 | 2 | 3, content: parseInlineAtDepth(headingMatch[2].trim(), 0) });
            continue;
        }
        const bulletMatch = BULLET_LINE_RE.exec(line);
        if (bulletMatch && bulletMatch[1].trim().length > 0) {
            flushParagraph();
            listItems.push(parseInlineAtDepth(bulletMatch[1], 0));
            continue;
        }
        flushList();
        paragraphLines.push(parseInlineAtDepth(line, 0));
    }

    flushParagraph();
    flushList();
    return blocks;
}

function inlineToPlainText(nodes: readonly InlineNode[]): string {
    let out = '';
    for (const node of nodes) {
        out += node.kind === 'text' ? node.text : inlineToPlainText(node.children);
    }
    return out;
}

/** Extracts searchable plain text from formatted text without markers. */
export function stripTextFormatting(input: string): string {
    if (!input) return '';
    const blocks = parseFormattedText(input);
    if (blocks.length === 0) return input;
    return blocks.map((block) => (
        block.kind === 'heading'
            ? inlineToPlainText(block.content)
            : block.kind === 'paragraph'
                ? block.lines.map(inlineToPlainText).join('\n')
                : block.items.map(inlineToPlainText).join('\n')
    )).join('\n\n');
}

function isSelectionWrappedByMarker(selected: string, format: InlineFormatAction): boolean {
    const marker = INLINE_MARKERS[format];
    if (selected.length <= marker.length * 2) return false;
    if (!selected.startsWith(marker) || !selected.endsWith(marker)) return false;
    if (format === 'italic') {
        const startsDouble = selected.startsWith('**');
        const endsDouble = selected.endsWith('**');
        const startsTriple = selected.startsWith('***');
        const endsTriple = selected.endsWith('***');
        if (startsDouble && endsDouble && !(startsTriple && endsTriple)) return false;
    }
    return true;
}

function isSelectionSurroundedByMarker(value: string, start: number, end: number, format: InlineFormatAction): boolean {
    const marker = INLINE_MARKERS[format];
    const len = marker.length;
    if (start < len || end + len > value.length) return false;
    if (value.slice(start - len, start) !== marker || value.slice(end, end + len) !== marker) return false;
    if (format === 'italic') {
        const prevTwo = value.slice(Math.max(0, start - 2), start);
        const nextTwo = value.slice(end, end + 2);
        const prevThree = value.slice(Math.max(0, start - 3), start);
        const nextThree = value.slice(end, end + 3);
        if (prevTwo === '**' && nextTwo === '**' && !(prevThree === '***' && nextThree === '***')) return false;
    }
    return true;
}

function splitOuterWhitespace(text: string): { leading: string; core: string; trailing: string } {
    const leadingMatch = /^\s*/.exec(text);
    const leading = leadingMatch ? leadingMatch[0] : '';
    const rest = text.slice(leading.length);
    const trailingMatch = /\s*$/.exec(rest);
    const trailing = trailingMatch ? trailingMatch[0] : '';
    const core = rest.slice(0, rest.length - trailing.length);
    return { leading, core, trailing };
}

function toggleLineWithMarker(line: string, format: InlineFormatAction, mode: 'wrap' | 'unwrap'): string {
    if (!line.trim()) return line;
    const marker = INLINE_MARKERS[format];
    const bulletPrefix = /^([ \t]*-[ \t]+)(.*)$/.exec(line);
    const prefix = bulletPrefix ? bulletPrefix[1] : '';
    const body = bulletPrefix ? bulletPrefix[2] : line;
    const { leading, core, trailing } = splitOuterWhitespace(body);
    if (!core) return line;
    if (mode === 'unwrap') {
        if (!isSelectionWrappedByMarker(core, format)) return line;
        return `${prefix}${leading}${core.slice(marker.length, -marker.length)}${trailing}`;
    }
    if (isSelectionWrappedByMarker(core, format)) return line;
    return `${prefix}${leading}${marker}${core}${marker}${trailing}`;
}

/** Wraps or unwraps the active selection (or inserts an empty marker pair) for inline formatting. */
export function applyInlineFormat(state: TextSelectionRange, format: InlineFormatAction): TextSelectionRange {
    const marker = INLINE_MARKERS[format];
    const len = marker.length;
    const { value } = state;
    const start = Math.max(0, Math.min(state.selectionStart, value.length));
    const end = Math.max(start, Math.min(state.selectionEnd, value.length));

    if (start === end) {
        if (isSelectionSurroundedByMarker(value, start, end, format)) {
            const nextValue = value.slice(0, start - len) + value.slice(end + len);
            return { value: nextValue, selectionStart: start - len, selectionEnd: start - len };
        }
        const nextValue = value.slice(0, start) + marker + marker + value.slice(end);
        return { value: nextValue, selectionStart: start + len, selectionEnd: start + len };
    }

    const selected = value.slice(start, end);

    if (selected.includes('\n')) {
        const lines = selected.split('\n');
        const nonEmpty = lines.filter((line) => line.trim().length > 0);
        const allWrapped = nonEmpty.length > 0 && nonEmpty.every((line) => {
            const bulletMatch = /^[ \t]*-[ \t]+(.*)$/.exec(line);
            const { core } = splitOuterWhitespace(bulletMatch ? bulletMatch[1] : line);
            return isSelectionWrappedByMarker(core, format);
        });
        const transformed = lines.map((line) => toggleLineWithMarker(line, format, allWrapped ? 'unwrap' : 'wrap')).join('\n');
        const nextValue = value.slice(0, start) + transformed + value.slice(end);
        return { value: nextValue, selectionStart: start, selectionEnd: start + transformed.length };
    }

    if (isSelectionWrappedByMarker(selected, format)) {
        const inner = selected.slice(len, -len);
        const nextValue = value.slice(0, start) + inner + value.slice(end);
        return { value: nextValue, selectionStart: start, selectionEnd: start + inner.length };
    }

    if (isSelectionSurroundedByMarker(value, start, end, format)) {
        const nextValue = value.slice(0, start - len) + selected + value.slice(end + len);
        return { value: nextValue, selectionStart: start - len, selectionEnd: end - len };
    }

    const { leading, core, trailing } = splitOuterWhitespace(selected);
    if (!core) {
        const nextValue = value.slice(0, start) + marker + marker + value.slice(end);
        return { value: nextValue, selectionStart: start + len, selectionEnd: start + len };
    }

    const wrapped = `${leading}${marker}${core}${marker}${trailing}`;
    const nextValue = value.slice(0, start) + wrapped + value.slice(end);
    const nextStart = start + leading.length + len;
    return { value: nextValue, selectionStart: nextStart, selectionEnd: nextStart + core.length };
}

/** Toggles `- ` bullet prefixes on all lines covered by the selection. */
export function applyBulletList(state: TextSelectionRange): TextSelectionRange {
    const { value } = state;
    const start = Math.max(0, Math.min(state.selectionStart, value.length));
    const end = Math.max(start, Math.min(state.selectionEnd, value.length));

    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const effectiveEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
    const nextNewline = value.indexOf('\n', effectiveEnd);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;

    const block = value.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    const targetIndices = lines.length === 1
        ? [0]
        : lines.map((line, index) => (line.trim().length > 0 ? index : -1)).filter((index) => index >= 0);
    const indicesToEdit = targetIndices.length > 0 ? targetIndices : [0];
    const allBulleted = indicesToEdit.every((index) => /^[ \t]*- /.test(lines[index]));

    let firstLineDelta = 0;
    let totalDelta = 0;
    const nextLines = lines.map((line, index) => {
        if (!indicesToEdit.includes(index)) return line;
        if (allBulleted) {
            const replaced = line.replace(/^([ \t]*)- /, '$1');
            const delta = replaced.length - line.length;
            if (index === 0) firstLineDelta = delta;
            totalDelta += delta;
            return replaced;
        }
        if (/^[ \t]*- /.test(line)) return line;
        const replaced = `- ${line}`;
        if (index === 0) firstLineDelta = 2;
        totalDelta += 2;
        return replaced;
    });

    const transformed = nextLines.join('\n');
    const nextValue = value.slice(0, lineStart) + transformed + value.slice(lineEnd);
    const nextStart = start === end
        ? Math.max(lineStart, start + firstLineDelta)
        : Math.max(lineStart, start + firstLineDelta);
    const nextEnd = start === end
        ? nextStart
        : Math.max(nextStart, end + totalDelta);

    return { value: nextValue, selectionStart: nextStart, selectionEnd: nextEnd };
}

function stripColorTags(text: string): string {
    return text.replace(/\[color:(?:red|orange|green|blue|purple|muted)\]/g, '').replace(/\[\/color\]/g, '');
}

function findSurroundingColorTag(value: string, start: number, end: number): { color: FormattedTextColor; openStart: number; closeEnd: number } | null {
    const before = value.slice(0, start);
    const openMatch = COLOR_OPEN_AT_END_RE.exec(before);
    if (!openMatch || !isFormattedTextColor(openMatch[1])) return null;
    if (!value.startsWith(COLOR_CLOSE, end)) return null;
    return {
        color: openMatch[1],
        openStart: start - openMatch[0].length,
        closeEnd: end + COLOR_CLOSE.length
    };
}

function findEnclosingColorOnLine(value: string, caret: number): { color: FormattedTextColor; openStart: number; openEnd: number; closeStart: number; closeEnd: number } | null {
    const lineStart = value.lastIndexOf('\n', caret - 1) + 1;
    const nextNewline = value.indexOf('\n', caret);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;
    const line = value.slice(lineStart, lineEnd);
    const localCaret = caret - lineStart;

    let match: { color: FormattedTextColor; openStart: number; openEnd: number; closeStart: number; closeEnd: number } | null = null;
    let pos = 0;
    while (pos < line.length) {
        if (line.startsWith(COLOR_OPEN_PREFIX, pos)) {
            const open = COLOR_OPEN_AT_START_RE.exec(line.slice(pos, pos + 20));
            if (open && isFormattedTextColor(open[1])) {
                const openEnd = pos + open[0].length;
                const closeStart = findMatchingColorClose(line, openEnd);
                if (closeStart >= openEnd) {
                    const closeEnd = closeStart + COLOR_CLOSE.length;
                    if (localCaret >= pos && localCaret <= closeEnd) {
                        match = {
                            color: open[1],
                            openStart: lineStart + pos,
                            openEnd: lineStart + openEnd,
                            closeStart: lineStart + closeStart,
                            closeEnd: lineStart + closeEnd
                        };
                    }
                }
            }
        }
        pos += 1;
    }
    return match;
}

/** Applies, switches, or removes an allowlisted text color token around the selection. */
export function applyTextColor(state: TextSelectionRange, color: FormattedTextColor | null): TextSelectionRange {
    const { value } = state;
    const start = Math.max(0, Math.min(state.selectionStart, value.length));
    const end = Math.max(start, Math.min(state.selectionEnd, value.length));

    if (color === null) {
        const surrounding = findSurroundingColorTag(value, start, end);
        if (surrounding) {
            const inner = stripColorTags(value.slice(start, end));
            const nextValue = value.slice(0, surrounding.openStart) + inner + value.slice(surrounding.closeEnd);
            return { value: nextValue, selectionStart: surrounding.openStart, selectionEnd: surrounding.openStart + inner.length };
        }
        if (start === end) {
            const enclosing = findEnclosingColorOnLine(value, start);
            if (!enclosing) return state;
            const inner = value.slice(enclosing.openEnd, enclosing.closeStart);
            const nextValue = value.slice(0, enclosing.openStart) + inner + value.slice(enclosing.closeEnd);
            const openLen = enclosing.openEnd - enclosing.openStart;
            const nextCaret = Math.max(enclosing.openStart, Math.min(enclosing.openStart + inner.length, start - openLen));
            return { value: nextValue, selectionStart: nextCaret, selectionEnd: nextCaret };
        }
        const selected = value.slice(start, end);
        const cleaned = stripColorTags(selected);
        if (cleaned === selected) return state;
        const nextValue = value.slice(0, start) + cleaned + value.slice(end);
        return { value: nextValue, selectionStart: start, selectionEnd: start + cleaned.length };
    }

    const openTag = `[color:${color}]`;

    if (start === end) {
        const surrounding = findSurroundingColorTag(value, start, end);
        if (surrounding) {
            if (surrounding.color === color) {
                const nextValue = value.slice(0, surrounding.openStart) + value.slice(surrounding.closeEnd);
                return { value: nextValue, selectionStart: surrounding.openStart, selectionEnd: surrounding.openStart };
            }
            const nextValue = value.slice(0, surrounding.openStart) + openTag + COLOR_CLOSE + value.slice(surrounding.closeEnd);
            const caret = surrounding.openStart + openTag.length;
            return { value: nextValue, selectionStart: caret, selectionEnd: caret };
        }
        const nextValue = value.slice(0, start) + openTag + COLOR_CLOSE + value.slice(end);
        const caret = start + openTag.length;
        return { value: nextValue, selectionStart: caret, selectionEnd: caret };
    }

    const selected = value.slice(start, end);

    if (selected.includes('\n')) {
        const transformed = selected.split('\n').map((line) => {
            if (!line.trim()) return line;
            const bulletMatch = /^([ \t]*-[ \t]+)(.*)$/.exec(line);
            const prefix = bulletMatch ? bulletMatch[1] : '';
            const body = bulletMatch ? bulletMatch[2] : line;
            const { leading, core, trailing } = splitOuterWhitespace(body);
            if (!core) return line;
            const stripped = stripColorTags(core);
            return `${prefix}${leading}${openTag}${stripped}${COLOR_CLOSE}${trailing}`;
        }).join('\n');
        const nextValue = value.slice(0, start) + transformed + value.slice(end);
        return { value: nextValue, selectionStart: start, selectionEnd: start + transformed.length };
    }

    const selectedOpen = COLOR_OPEN_AT_START_RE.exec(selected);
    if (selectedOpen && isFormattedTextColor(selectedOpen[1]) && selected.endsWith(COLOR_CLOSE)) {
        const inner = selected.slice(selectedOpen[0].length, -COLOR_CLOSE.length);
        if (findMatchingColorClose(selected, selectedOpen[0].length) === selected.length - COLOR_CLOSE.length) {
            if (selectedOpen[1] === color) {
                const nextValue = value.slice(0, start) + inner + value.slice(end);
                return { value: nextValue, selectionStart: start, selectionEnd: start + inner.length };
            }
            const replaced = `${openTag}${inner}${COLOR_CLOSE}`;
            const nextValue = value.slice(0, start) + replaced + value.slice(end);
            return { value: nextValue, selectionStart: start + openTag.length, selectionEnd: start + openTag.length + inner.length };
        }
    }

    const surrounding = findSurroundingColorTag(value, start, end);
    if (surrounding) {
        if (surrounding.color === color) {
            const nextValue = value.slice(0, surrounding.openStart) + selected + value.slice(surrounding.closeEnd);
            return { value: nextValue, selectionStart: surrounding.openStart, selectionEnd: surrounding.openStart + selected.length };
        }
        const nextValue = value.slice(0, surrounding.openStart) + openTag + selected + COLOR_CLOSE + value.slice(surrounding.closeEnd);
        const nextStart = surrounding.openStart + openTag.length;
        return { value: nextValue, selectionStart: nextStart, selectionEnd: nextStart + selected.length };
    }

    const { leading, core, trailing } = splitOuterWhitespace(selected);
    if (!core) {
        const nextValue = value.slice(0, start) + openTag + COLOR_CLOSE + value.slice(end);
        const caret = start + openTag.length;
        return { value: nextValue, selectionStart: caret, selectionEnd: caret };
    }

    const cleanedCore = stripColorTags(core);
    const wrapped = `${leading}${openTag}${cleanedCore}${COLOR_CLOSE}${trailing}`;
    const nextValue = value.slice(0, start) + wrapped + value.slice(end);
    const nextStart = start + leading.length + openTag.length;
    return { value: nextValue, selectionStart: nextStart, selectionEnd: nextStart + cleanedCore.length };
}
