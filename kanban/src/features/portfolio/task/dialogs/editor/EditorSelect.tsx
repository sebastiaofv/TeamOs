import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';

/** Keep the arrow inside the field, independently of native browser styling. */
export function EditorSelect(props: ComponentProps<'select'>) {
    return <span className="task-editor-select">
        <select {...props} />
        <ChevronDown className="task-editor-select-arrow" size={14} strokeWidth={2} aria-hidden="true" focusable="false" />
    </span>;
}
