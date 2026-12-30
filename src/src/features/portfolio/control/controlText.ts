import { stripTextFormatting } from '@/domain/formattedText';
import type { ControlKind, ControlRecord } from '@/domain/projectControl';

export const CONTROL_TEXT_FIELDS = {
    risks: ['description', 'mitigationPlan', 'contingencyPlan', 'actualImpact'],
    decisions: ['description', 'rationale'],
    deliverables: ['description'],
    meetings: ['description', 'minutes']
} as const satisfies Record<ControlKind, readonly (keyof ControlRecord)[]>;

export type ControlTextField = typeof CONTROL_TEXT_FIELDS[ControlKind][number];

export function matchesControlSearch(record: ControlRecord, search: string) {
    if (!search) return true;
    const query = search.toLocaleLowerCase();
    return `${record.id} ${record.title}`.toLocaleLowerCase().includes(query)
        || CONTROL_TEXT_FIELDS[record.kind].some(key => stripTextFormatting(record[key]).toLocaleLowerCase().includes(query));
}
