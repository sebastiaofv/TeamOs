import { Fragment, type ReactNode } from 'react';
import { parseFormattedText, type InlineNode } from '@/domain/formattedText';

function renderInlineNodes(nodes: readonly InlineNode[]): ReactNode[] {
    return nodes.map((node, index) => {
        if (node.kind === 'text') return <Fragment key={index}>{node.text}</Fragment>;
        const children = renderInlineNodes(node.children);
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
    const blocks = parseFormattedText(text);

    if (blocks.length === 0) {
        return <div id={id} className={classes}>{emptyText ?? ''}</div>;
    }

    return (
        <div id={id} className={classes}>
            {blocks.map((block, blockIndex) => (
                block.kind === 'heading' ? (
                    <h4 key={blockIndex} className={`formatted-heading formatted-heading-${block.level}`}>
                        {renderInlineNodes(block.content)}
                    </h4>
                ) : block.kind === 'list' ? (
                    <ul key={blockIndex}>
                        {block.items.map((item, itemIndex) => (
                            <li key={itemIndex}>{renderInlineNodes(item)}</li>
                        ))}
                    </ul>
                ) : (
                    <p key={blockIndex}>
                        {block.lines.map((line, lineIndex) => (
                            <Fragment key={lineIndex}>
                                {lineIndex > 0 && <br />}
                                {renderInlineNodes(line)}
                            </Fragment>
                        ))}
                    </p>
                )
            ))}
        </div>
    );
}
