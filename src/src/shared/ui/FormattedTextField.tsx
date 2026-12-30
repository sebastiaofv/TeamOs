import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import {
    FORMATTED_TEXT_COLORS,
    applyBulletList,
    applyInlineFormat,
    applyTextColor,
    type FormattedTextColor,
    type InlineFormatAction
} from '@/domain/formattedText';
import { useI18n, type TranslationKey } from '@/shared/i18n';
import { FloatingPanel, Popover } from '@/shared/ui/FloatingPanel';
import { FormattedText } from '@/shared/ui/FormattedText';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';

const COLOR_LABEL_KEYS: Record<FormattedTextColor, TranslationKey> = {
    red: 'editor.color.red',
    orange: 'editor.color.orange',
    green: 'editor.color.green',
    blue: 'editor.color.blue',
    purple: 'editor.color.purple',
    muted: 'editor.color.muted'
};

type SavedSelection = { start: number; end: number };

export function FormattedTextField({
    id,
    label,
    value,
    onChange,
    textareaRef: externalRef,
    renderPreview,
    placeholder,
    maxLength,
    disabled = false,
    large = false
}: {
    id: string;
    label: string;
    value: string;
    onChange: (nextValue: string) => void;
    textareaRef?: RefObject<HTMLTextAreaElement | null>;
    renderPreview?: () => ReactNode;
    placeholder?: string;
    maxLength?: number;
    disabled?: boolean;
    large?: boolean;
}) {
    const { t } = useI18n();
    const localRef = useRef<HTMLTextAreaElement>(null);
    const textareaRef = externalRef ?? localRef;
    const savedSelectionRef = useRef<SavedSelection>({ start: value.length, end: value.length });
    const pendingSelectionRef = useRef<SavedSelection | null>(null);
    const restoreFocusToTextareaRef = useRef(false);
    const [colorOpen, setColorOpen] = useState(false);
    const [preview, setPreview] = useState(false);

    useLayoutEffect(() => {
        const pending = pendingSelectionRef.current;
        if (!pending || preview) return;
        pendingSelectionRef.current = null;
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus();
        textarea.setSelectionRange(pending.start, pending.end);
    }, [value, preview, textareaRef]);

    const captureSelection = (): SavedSelection => {
        const textarea = textareaRef.current;
        if (!textarea) return { start: value.length, end: value.length };
        const range = { start: textarea.selectionStart ?? value.length, end: textarea.selectionEnd ?? value.length };
        savedSelectionRef.current = range;
        return range;
    };

    const commitTransform = (next: { value: string; selectionStart: number; selectionEnd: number }) => {
        // Toolbar commands bypass the textarea's native length check.
        if (disabled || (maxLength !== undefined && next.value.length > maxLength && next.value.length > value.length)) return;
        savedSelectionRef.current = { start: next.selectionStart, end: next.selectionEnd };
        if (next.value === value) {
            const textarea = textareaRef.current;
            if (textarea && !preview) {
                textarea.focus();
                textarea.setSelectionRange(next.selectionStart, next.selectionEnd);
            }
            return;
        }
        pendingSelectionRef.current = { start: next.selectionStart, end: next.selectionEnd };
        onChange(next.value);
    };

    const runInline = (format: InlineFormatAction) => {
        if (preview) return;
        const { start, end } = captureSelection();
        commitTransform(applyInlineFormat({ value, selectionStart: start, selectionEnd: end }, format));
    };

    const runBulletList = () => {
        if (preview) return;
        const { start, end } = captureSelection();
        commitTransform(applyBulletList({ value, selectionStart: start, selectionEnd: end }));
    };

    const runColor = (color: FormattedTextColor | null) => {
        if (preview) return;
        const { start, end } = savedSelectionRef.current;
        const next = applyTextColor({ value, selectionStart: start, selectionEnd: end }, color);
        restoreFocusToTextareaRef.current = true;
        setColorOpen(false);
        commitTransform(next);
    };

    const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (!event.shiftKey && key === 'b') {
            event.preventDefault();
            runInline('bold');
        } else if (!event.shiftKey && key === 'i') {
            event.preventDefault();
            runInline('italic');
        } else if (!event.shiftKey && key === 'u') {
            event.preventDefault();
            runInline('underline');
        } else if (event.shiftKey && key === 'x') {
            event.preventDefault();
            runInline('strike');
        }
    };

    const togglePreview = () => {
        setColorOpen(false);
        setPreview((current) => {
            const next = !current;
            if (!next) {
                pendingSelectionRef.current = savedSelectionRef.current;
            } else {
                captureSelection();
            }
            return next;
        });
    };

    return (
        <div className={`rt-editor${large ? ' rt-editor-lg' : ''}`} data-field-id={id}>
            <div className="rt-toolbar" role="toolbar" aria-label={t('editor.formattingToolbar', { field: label })}>
                <button
                    type="button"
                    className="rt-toolbar-btn"
                    disabled={disabled || preview}
                    aria-label={t('editor.formatBold')}
                    title={`${t('editor.formatBold')} (Ctrl+B)`}
                    data-format-action="bold"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runInline('bold')}
                >
                    <WorkspaceIcon name="bold" size={14} />
                </button>
                <button
                    type="button"
                    className="rt-toolbar-btn"
                    disabled={disabled || preview}
                    aria-label={t('editor.formatItalic')}
                    title={`${t('editor.formatItalic')} (Ctrl+I)`}
                    data-format-action="italic"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runInline('italic')}
                >
                    <WorkspaceIcon name="italic" size={14} />
                </button>
                <button
                    type="button"
                    className="rt-toolbar-btn"
                    disabled={disabled || preview}
                    aria-label={t('editor.formatUnderline')}
                    title={`${t('editor.formatUnderline')} (Ctrl+U)`}
                    data-format-action="underline"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runInline('underline')}
                >
                    <WorkspaceIcon name="underline" size={14} />
                </button>
                <button
                    type="button"
                    className="rt-toolbar-btn"
                    disabled={disabled || preview}
                    aria-label={t('editor.formatStrikethrough')}
                    title={`${t('editor.formatStrikethrough')} (Ctrl+Shift+X)`}
                    data-format-action="strike"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runInline('strike')}
                >
                    <WorkspaceIcon name="strikethrough" size={14} />
                </button>
                <span className="rt-toolbar-divider" aria-hidden="true" />
                <button
                    type="button"
                    className="rt-toolbar-btn"
                    disabled={disabled || preview}
                    aria-label={t('editor.formatBulletList')}
                    title={t('editor.formatBulletList')}
                    data-format-action="list"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={runBulletList}
                >
                    <WorkspaceIcon name="list" size={14} />
                </button>
                <Popover.Root
                    open={colorOpen}
                    onOpenChange={(nextOpen) => {
                        if (nextOpen) {
                            captureSelection();
                            restoreFocusToTextareaRef.current = false;
                        }
                        setColorOpen(nextOpen);
                    }}
                >
                    <Popover.Trigger asChild>
                        <button
                            type="button"
                            className="rt-toolbar-btn"
                            disabled={disabled || preview}
                            aria-label={t('editor.formatColor')}
                            title={t('editor.formatColor')}
                            data-format-action="color"
                            onPointerDown={() => captureSelection()}
                        >
                            <WorkspaceIcon name="palette" size={14} />
                        </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                        <FloatingPanel
                            align="start"
                            sideOffset={6}
                            className="rt-color-popover"
                            role="dialog"
                            aria-label={t('editor.formatColorPalette')}
                            onEscapeKeyDown={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setColorOpen(false);
                            }}
                            onCloseAutoFocus={(event) => {
                                if (!restoreFocusToTextareaRef.current) return;
                                restoreFocusToTextareaRef.current = false;
                                event.preventDefault();
                                const textarea = textareaRef.current;
                                if (textarea && !preview) {
                                    const sel = savedSelectionRef.current;
                                    textarea.focus();
                                    textarea.setSelectionRange(sel.start, sel.end);
                                }
                            }}
                        >
                            <div className="rt-color-grid">
                                {FORMATTED_TEXT_COLORS.map((color) => (
                                    <button
                                        key={color}
                                        type="button"
                                        className="rt-color-swatch"
                                        data-color-choice={color}
                                        aria-label={t(COLOR_LABEL_KEYS[color])}
                                        title={t(COLOR_LABEL_KEYS[color])}
                                        onClick={() => runColor(color)}
                                    >
                                        <span className={`rt-color-swatch-dot rt-swatch-${color}`} aria-hidden="true" />
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                className="rt-color-reset"
                                data-color-choice="reset"
                                onClick={() => runColor(null)}
                            >
                                {t('editor.colorReset')}
                            </button>
                        </FloatingPanel>
                    </Popover.Portal>
                </Popover.Root>
                <button
                    type="button"
                    className="rt-toolbar-btn rt-toolbar-preview"
                    disabled={disabled}
                    aria-pressed={preview}
                    data-format-action="preview"
                    onClick={togglePreview}
                >
                    <WorkspaceIcon name={preview ? 'edit' : 'eye'} size={14} />
                    <span>{t(preview ? 'editor.formatEdit' : 'editor.formatPreview')}</span>
                </button>
            </div>
            <textarea
                ref={textareaRef}
                id={id}
                value={value}
                placeholder={placeholder}
                maxLength={maxLength}
                disabled={disabled}
                hidden={preview}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={handleTextareaKeyDown}
                onSelect={() => captureSelection()}
            />
            {preview && (
                <div
                    className="rt-preview"
                    role="region"
                    aria-label={t('editor.formatPreviewRegion', { field: label })}
                >
                    {renderPreview ? renderPreview() : <FormattedText text={value} emptyText={t('editor.formatPreviewEmpty')} />}
                </div>
            )}
        </div>
    );
}
