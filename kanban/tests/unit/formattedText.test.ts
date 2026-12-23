import { describe, expect, it } from 'vitest';
import {
    FORMATTED_TEXT_COLORS,
    applyBulletList,
    applyInlineFormat,
    applyTextColor,
    isFormattedTextColor,
    parseFormattedText,
    parseInlineFormattedText,
    stripTextFormatting
} from '../../src/domain/formattedText';

describe('formattedText parser', () => {
    it('returns empty array for empty string', () => {
        expect(parseFormattedText('')).toEqual([]);
        expect(parseInlineFormattedText('')).toEqual([]);
        expect(stripTextFormatting('')).toBe('');
    });

    it('preserves ordinary plain text and technical edge cases untouched', () => {
        const samples = [
            'Simple plain description',
            'foo_bar_baz',
            'C++',
            'Learn C++ and C++ basics',
            'Migrate from C++11 to C++20',
            '2 * 3 * 4',
            '5*3 + 2*4',
            'a - b = c',
            '-',
            '---',
            '-1',
            '[1] http://example.com/a_b*c',
            '****',
            '***',
            '** **',
            '++ ++',
            '~~ ~~'
        ];

        for (const sample of samples) {
            expect(parseFormattedText(sample), sample).toEqual([
                { kind: 'paragraph', lines: [[{ kind: 'text', text: sample }]] }
            ]);
            expect(stripTextFormatting(sample), sample).toBe(sample);
        }
    });

    it('parses bold, italic, underline, strikethrough and allowlisted colors', () => {
        expect(parseInlineFormattedText('**bold** *italic* ++under++ ~~gone~~ [color:red]alert[/color]')).toEqual([
            { kind: 'bold', children: [{ kind: 'text', text: 'bold' }] },
            { kind: 'text', text: ' ' },
            { kind: 'italic', children: [{ kind: 'text', text: 'italic' }] },
            { kind: 'text', text: ' ' },
            { kind: 'underline', children: [{ kind: 'text', text: 'under' }] },
            { kind: 'text', text: ' ' },
            { kind: 'strike', children: [{ kind: 'text', text: 'gone' }] },
            { kind: 'text', text: ' ' },
            { kind: 'color', color: 'red', children: [{ kind: 'text', text: 'alert' }] }
        ]);

        for (const color of FORMATTED_TEXT_COLORS) {
            expect(isFormattedTextColor(color)).toBe(true);
            expect(parseInlineFormattedText(`[color:${color}]ok[/color]`)).toEqual([
                { kind: 'color', color, children: [{ kind: 'text', text: 'ok' }] }
            ]);
        }
    });

    it('parses nested inline formatting cleanly', () => {
        expect(parseInlineFormattedText('***bold italic***')).toEqual([
            { kind: 'bold', children: [{ kind: 'italic', children: [{ kind: 'text', text: 'bold italic' }] }] }
        ]);
        expect(parseInlineFormattedText('**bold *and italic***')).toEqual([
            {
                kind: 'bold',
                children: [
                    { kind: 'text', text: 'bold ' },
                    { kind: 'italic', children: [{ kind: 'text', text: 'and italic' }] }
                ]
            }
        ]);
        expect(parseInlineFormattedText('*italic **and bold***')).toEqual([
            {
                kind: 'italic',
                children: [
                    { kind: 'text', text: 'italic ' },
                    { kind: 'bold', children: [{ kind: 'text', text: 'and bold' }] }
                ]
            }
        ]);
        expect(parseInlineFormattedText('[color:blue]**++highlighted++**[/color]')).toEqual([
            {
                kind: 'color',
                color: 'blue',
                children: [
                    { kind: 'bold', children: [{ kind: 'underline', children: [{ kind: 'text', text: 'highlighted' }] }] }
                ]
            }
        ]);
        expect(parseInlineFormattedText('++C++11++')).toEqual([
            { kind: 'underline', children: [{ kind: 'text', text: 'C++11' }] }
        ]);
        expect(parseInlineFormattedText('[color:red]a [color:green]b[/color] c[/color]')).toEqual([
            {
                kind: 'color',
                color: 'red',
                children: [
                    { kind: 'text', text: 'a ' },
                    { kind: 'color', color: 'green', children: [{ kind: 'text', text: 'b' }] },
                    { kind: 'text', text: ' c' }
                ]
            }
        ]);
    });

    it('falls back to plain text on unmatched delimiters, unknown colors and XSS payloads', () => {
        expect(isFormattedTextColor('javascript:alert(1)')).toBe(false);
        expect(isFormattedTextColor('#ff0000')).toBe(false);
        expect(isFormattedTextColor('red;background:url(x)')).toBe(false);

        const payloads = [
            '**unclosed bold',
            '*unclosed italic',
            '++unclosed underline',
            '~~unclosed strike',
            '[color:red]unclosed color',
            '[color:evil]bad[/color]',
            '[color:red;background:url(javascript:alert(1))]x[/color]',
            '<script>alert(1)</script>',
            '<img src=x onerror="alert(1)">',
            '<a href="javascript:alert(1)">click</a>'
        ];

        for (const payload of payloads) {
            expect(parseInlineFormattedText(payload), payload).toEqual([{ kind: 'text', text: payload }]);
        }

        // Raw HTML inside formatted tags stays escaped literal text inside the AST node.
        expect(parseInlineFormattedText('**<script>alert(1)</script>**')).toEqual([
            { kind: 'bold', children: [{ kind: 'text', text: '<script>alert(1)</script>' }] }
        ]);
    });

    it('bounds nesting depth safely against pathological input', () => {
        const deep = '[color:red]'.repeat(20) + 'core' + '[/color]'.repeat(20);
        expect(stripTextFormatting(deep)).toContain('core');
    });

    it('parses paragraphs, line breaks and bullet lists', () => {
        const input = 'Intro line 1\r\nIntro line 2\n\n- **First** item\n- [color:green]Second[/color] item\n\nClosing';
        expect(parseFormattedText(input)).toEqual([
            {
                kind: 'paragraph',
                lines: [
                    [{ kind: 'text', text: 'Intro line 1' }],
                    [{ kind: 'text', text: 'Intro line 2' }]
                ]
            },
            {
                kind: 'list',
                items: [
                    [{ kind: 'bold', children: [{ kind: 'text', text: 'First' }] }, { kind: 'text', text: ' item' }],
                    [{ kind: 'color', color: 'green', children: [{ kind: 'text', text: 'Second' }] }, { kind: 'text', text: ' item' }]
                ]
            },
            {
                kind: 'paragraph',
                lines: [[{ kind: 'text', text: 'Closing' }]]
            }
        ]);
        expect(stripTextFormatting(input)).toBe('Intro line 1\nIntro line 2\n\nFirst item\nSecond item\n\nClosing');
    });
});

describe('formattedText toolbar transforms', () => {
    it('wraps, unwraps and toggles inline formats on selections and collapsed carets', () => {
        const wrapped = applyInlineFormat({ value: 'Hello world', selectionStart: 6, selectionEnd: 11 }, 'bold');
        expect(wrapped).toEqual({ value: 'Hello **world**', selectionStart: 8, selectionEnd: 13 });

        // Clicking again unwraps the surrounding markers.
        const unwrapped = applyInlineFormat(wrapped, 'bold');
        expect(unwrapped).toEqual({ value: 'Hello world', selectionStart: 6, selectionEnd: 11 });

        // Selecting markers directly also unwraps.
        expect(applyInlineFormat({ value: 'Hello ++world++', selectionStart: 6, selectionEnd: 15 }, 'underline'))
            .toEqual({ value: 'Hello world', selectionStart: 6, selectionEnd: 11 });

        // Leading/trailing spaces stay outside the markers.
        expect(applyInlineFormat({ value: 'Hello world ', selectionStart: 5, selectionEnd: 12 }, 'strike'))
            .toEqual({ value: 'Hello ~~world~~ ', selectionStart: 8, selectionEnd: 13 });

        // Italic on bolded inner selection adds italic instead of unwrapping bold.
        expect(applyInlineFormat({ value: '**world**', selectionStart: 2, selectionEnd: 7 }, 'italic'))
            .toEqual({ value: '***world***', selectionStart: 3, selectionEnd: 8 });

        // Collapsed caret inserts empty pair and places caret inside; second click removes empty pair.
        const inserted = applyInlineFormat({ value: 'Hello ', selectionStart: 6, selectionEnd: 6 }, 'italic');
        expect(inserted).toEqual({ value: 'Hello **', selectionStart: 7, selectionEnd: 7 });
        expect(applyInlineFormat(inserted, 'italic')).toEqual({ value: 'Hello ', selectionStart: 6, selectionEnd: 6 });

        // Multiline selection wraps and unwraps each non-empty line cleanly.
        const multiWrap = applyInlineFormat({ value: 'One\n- Two', selectionStart: 0, selectionEnd: 9 }, 'bold');
        expect(multiWrap).toEqual({ value: '**One**\n- **Two**', selectionStart: 0, selectionEnd: 17 });
        expect(applyInlineFormat(multiWrap, 'bold')).toEqual({ value: 'One\n- Two', selectionStart: 0, selectionEnd: 9 });
    });

    it('toggles bullet list prefixes cleanly on single and multiple lines', () => {
        expect(applyBulletList({ value: '', selectionStart: 0, selectionEnd: 0 }))
            .toEqual({ value: '- ', selectionStart: 2, selectionEnd: 2 });

        const added = applyBulletList({ value: 'Alpha\nBeta\nGamma', selectionStart: 2, selectionEnd: 13 });
        expect(added.value).toBe('- Alpha\n- Beta\n- Gamma');
        expect(added.selectionStart).toBe(4);
        expect(added.selectionEnd).toBe(19);

        const removed = applyBulletList(added);
        expect(removed.value).toBe('Alpha\nBeta\nGamma');
        expect(removed.selectionStart).toBe(2);
        expect(removed.selectionEnd).toBe(13);
    });

    it('applies, switches and removes text colors cleanly', () => {
        const colored = applyTextColor({ value: 'Check status', selectionStart: 6, selectionEnd: 12 }, 'red');
        expect(colored).toEqual({ value: 'Check [color:red]status[/color]', selectionStart: 17, selectionEnd: 23 });

        // Switching to another color replaces the surrounding tag instead of nesting.
        const switched = applyTextColor(colored, 'blue');
        expect(switched).toEqual({ value: 'Check [color:blue]status[/color]', selectionStart: 18, selectionEnd: 24 });

        // Selecting same color toggles it off.
        expect(applyTextColor(switched, 'blue')).toEqual({ value: 'Check status', selectionStart: 6, selectionEnd: 12 });

        // Reset removes surrounding or enclosing color.
        expect(applyTextColor(switched, null)).toEqual({ value: 'Check status', selectionStart: 6, selectionEnd: 12 });
        expect(applyTextColor({ value: 'Check [color:green]status[/color]', selectionStart: 21, selectionEnd: 21 }, null))
            .toEqual({ value: 'Check status', selectionStart: 8, selectionEnd: 8 });

        // Collapsed caret inserts empty color token and places caret inside.
        const inserted = applyTextColor({ value: 'Note: ', selectionStart: 6, selectionEnd: 6 }, 'purple');
        expect(inserted).toEqual({ value: 'Note: [color:purple][/color]', selectionStart: 20, selectionEnd: 20 });
        expect(applyTextColor(inserted, 'purple')).toEqual({ value: 'Note: ', selectionStart: 6, selectionEnd: 6 });
    });
});
