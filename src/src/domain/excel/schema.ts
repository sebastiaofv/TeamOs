import type { BoardData } from '../types';
import { workitemLabel } from '../taskIdentity';
import { workitemType } from '../workitems';

export const common = ['ref', 'type', 'title'] as const;
export const relationFields = ['source_ref', 'relation', 'target_ref'] as const;
export const specific = {
    objective: 'objective', scope: 'scope', business_value: 'businessValue', acceptance_criteria: 'acceptanceCriteria',
    steps_to_reproduce: 'stepsToReproduce', expected_result: 'expectedResult', actual_result: 'actualResult', environment: 'environment'
} as const;
export const columns = {
    Roadmap: [...common, 'parent_ref', 'start_date', 'end_date', 'due_date', 'color', 'objective'],
    'Work Items': [...common, 'parent_ref', 'phase_ref', 'milestone_ref', 'status', 'story_points', 'priority', 'effort', 'due_date',
        'responsible', 'participants', 'tags', 'description', 'blocked', 'blocker_reason', 'phase_mode', 'milestone_mode', 'pull_requests', ...Object.keys(specific)],
    Relações: [...relationFields]
};
export type Sheet = keyof typeof columns;
export type Entry = { sheet: Sheet; line: number; cells: Record<string, string> };
export type Issue = { sheet: string; line: number; field: string; value: string; message: string; warning?: boolean };
export type ImportFile = { rows: Entry[]; issues: Issue[]; projectId?: string; identities?: Map<string, string> };
export type Choices = Map<string, string>;
export type Mapping = { key: string; label: string; options: { value: string; label: string }[] };
export type Text = (en: string, pt: string) => string;
export const textFor = (pt: boolean): Text => (en, portuguese) => pt ? portuguese : en;

export function projectReferences(data: BoardData) {
    const roadmap = data.extensions.roadmap;
    return [
        ...data.board.tasks.map(task => ({ id: task.id, type: workitemType(task), ref: `existing:${workitemLabel(task)}`, title: task.title, identity: task.permanentId || task.createdAt })),
        ...(['phase', 'milestone'] as const).flatMap(type => (roadmap?.[`${type}s`] || []).map(item => ({
            id: item.id, type, ref: `existing:${type}:${item.id}`, title: item.title, identity: item.title
        })))
    ];
}

export const example: Record<Sheet, string[][]> = {
    Roadmap: [['PH1', 'phase', 'MVP', '', '2027-01-04', '2027-01-29'], ['MS1', 'milestone', 'MVP pronto', '', '', '', '2027-01-29']],
    'Work Items': [
        ['TK1', 'task', 'Desenhar formulário', 'US1'], ['TK2', 'task', 'Testar acesso', 'US1'],
        ['US1', 'story', 'Iniciar sessão', 'EP1', '', '', '', '5'], ['EP1', 'epic', 'Acesso de clientes', '', 'PH1', 'MS1'],
        ['BG1', 'bug', 'Sessão expira cedo', '', 'PH1', 'MS1'], ['TK3', 'task', 'Corrigir expiração', 'BG1']
    ],
    Relações: [['TK1', 'blocks', 'TK2'], ['US1', 'related', 'BG1']]
};

export function listValues(input: string): string[] {
    if (!input) return [];
    const values: string[] = [];
    let value = '', escaped = false;
    for (const char of input) {
        if (escaped) {
            if (char !== '|' && char !== '\\') throw new Error('escape');
            value += char;
            escaped = false;
        } else if (char === '\\') escaped = true;
        else if (char === '|') { values.push(value.trim()); value = ''; }
        else value += char;
    }
    values.push(value.trim());
    if (escaped || values.some(v => !v)) throw new Error('list');
    return values;
}
