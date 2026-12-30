import { Fragment, type ReactNode } from 'react';
import { parseFormattedText, type InlineNode } from '@/domain/formattedText';

type TextRenderer = (text: string) => ReactNode;

function renderInlineNodes(nodes: readonly InlineNode[], renderText?: TextRenderer): ReactNode[] {
    return nodes.map((node, index) => {
        if (node.kind === 'text') return <Fragment key={index}>{renderText ? renderText(node.text) : node.text}</Fragment>;
        const children = renderInlineNodes(node.children, renderText);
        if (node.kind === 'bold') return <strong key={index}>{children}</strong>;
        if (node.kind === 'italic') return <em key={index}>{children}</em>;
        if (node.kind === 'underline') return <u key={index}>{children}</u>;
        if (node.kind === 'strike') return <s key={index}>{children}</s>;
        return <span key={index} className={`rt-color-${node.color}`}>{children}</span>;
    });
}

/** Safe React renderer for lightweight formatted workitem text (no raw HTML). */
export function FormattedText({ text, id, className = '', emptyText }: {
    text: string;
    id?: string;
    className?: string;
    emptyText?: string;
}) {
    const classes = className ? `${className} formatted-text` : 'formatted-text';
    const content = renderFormattedContent(text);
    return <div id={id} className={classes}>{content.length ? content : emptyText ?? ''}</div>;
}

/** Render text leaves synchronously in document order, preserving their formatting. */
export function renderFormattedContent(text: string, renderText?: TextRenderer) {
    return parseFormattedText(text).map((block, blockIndex) => {
        if (block.kind === 'heading') return (
            <h4 key={blockIndex} className={`formatted-heading formatted-heading-${block.level}`}>
                {renderInlineNodes(block.content, renderText)}
            </h4>
        );
        if (block.kind === 'list') return (
            <ul key={blockIndex}>
                {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>{renderInlineNodes(item, renderText)}</li>
                ))}
            </ul>
        );
        return (
            <p key={blockIndex}>
                {block.lines.map((line, lineIndex) => (
                    <Fragment key={lineIndex}>
                        {lineIndex > 0 && <br />}
                        {renderInlineNodes(line, renderText)}
                    </Fragment>
                ))}
            </p>
        );
    });
}
