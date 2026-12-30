import type { BoardData, WorkitemType } from '../types';
import { createProjectIdentity, projectNameKey } from '../projectData';
import { getWorkflow, workflowKind } from '../workflow';
import { listValues, projectReferences, textFor, type Choices, type Entry, type ImportFile, type Mapping } from './schema';

export function resolveImport(base: BoardData, data: BoardData, file: ImportFile, choices: Choices, pt: boolean) {
    const t = textFor(pt);
    const issues = [...file.issues];
    const mappings = new Map<string, Mapping>();
    const local = new Map<string, { type: string; id: number | string }>();
    const existing = projectReferences(base);
    const aliasKinds = new Map<string, string>();
    const project = data.extensions.project!;
    const catalog = base.extensions.project!;
    const report = ({ sheet, line, cells }: Omit<Entry, 'sheet'> & { sheet: string }, field: string, message: string, warning = false) => {
        issues.push({ sheet, line, field, message, value: cells[field] || cells.ref || '', warning });
    };
    function select(row: Entry, field: string, key: string, label: string, options: Mapping['options']) {
        mappings.set(key, { key, label, options });
        const value = choices.get(key);
        if (value && options.some(o => o.value === value)) return value;
        report(row, field, t('Choose a match in this project or correct the workbook.', 'Escolha a correspondência neste projeto ou corrija o Excel.'));
    }
    function reference(row: Entry, field: string, kind: 'workitem' | 'phase' | 'milestone') {
        const value = row.cells[field];
        if (!value) return;
        const result = local.get(value);
        if (result) {
            if (kind === 'workitem' ? typeof result.id === 'number' : result.type === kind) return result.id;
            report(row, field, t(`Expected ${kind}.`, `Indique ${kind}.`));
            return;
        }
        if (!value.startsWith('existing:') && !/^[A-Z]{1,4}-(EP|US|BG|TK)-\d+$/.test(value)) {
            report(row, field, t('Local reference missing. Add the row or correct its ref.', 'Referência local em falta. Adicione a linha ou corrija a ref.'));
            return;
        }
        const ref = value.startsWith('existing:') ? value : `existing:${value}`;
        if (aliasKinds.has(ref) && aliasKinds.get(ref) !== kind) {
            report(row, field, t('This reference is used for different kinds of items.', 'Esta referência identifica tipos de elementos incompatíveis.'));
            return;
        }
        aliasKinds.set(ref, kind);
        const candidates = existing.filter(r => kind === 'workitem' ? typeof r.id === 'number' : r.type === kind);
        const match = candidates.filter(r => r.ref === ref);
        if (match.length === 1 && file.projectId === project.id && file.identities?.get(ref) === match[0].identity) return match[0].id;
        const selection = select(row, field, `link:${ref}`, `${kind} · ${value}`, candidates.map(r => ({ value: r.ref, label: `${r.ref} · ${r.type} · ${r.title}` })));
        return candidates.find(r => r.ref === selection)?.id;
    }
    function list(row: Entry, field: string) {
        try { return listValues(row.cells[field]); }
        catch {
            report(row, field, t('Separate values with |. Escape only | and \\.', 'Separe valores com |. Escape apenas | e \\.'));
            return [];
        }
    }
    function memberOrTag(row: Entry, field: string, value: string) {
        if (!value) return '';
        const tag = field === 'tags';
        const names = tag ? catalog.tags : catalog.members.map(m => m.name);
        const key = projectNameKey(value);
        const found = names.filter(n => projectNameKey(n) === key);
        if (found.length === 1) return found[0];
        const kind = tag ? 'tag' : t('Member', 'Membro');
        const choice = select(row, field, `${tag ? 'tag' : 'member'}:${key}`, `${kind} · ${value}`, [
            ...names.map(n => ({ value: `use:${n}`, label: n })),
            { value: 'create', label: t('Create', 'Criar') }, { value: 'skip', label: t('Remove assignment', 'Remover associação') }
        ]);
        if (!choice || choice === 'skip') return '';
        if (choice !== 'create') return choice.slice(4);
        if (tag) {
            if (key.length > 30) { report(row, field, t('Limit tags to 30 characters.', 'Limite a tag a 30 caracteres.')); return ''; }
            if (!project.tags.includes(key)) project.tags.push(key);
            return key;
        }
        const created = project.members.find(m => projectNameKey(m.name) === key);
        if (created) return created.name;
        project.members.push({ id: createProjectIdentity('member'), name: value });
        return value;
    }
    function assignments(row: Entry) {
        const resolve = (field: string) => [...new Set(list(row, field).map(value => memberOrTag(row, field, value)).filter(Boolean))];
        const tags = resolve('tags');
        const assignees = resolve('participants');
        const responsible = memberOrTag(row, 'responsible', row.cells.responsible);
        if (tags.length > 10) report(row, 'tags', t('Use at most 10 tags.', 'Use no máximo 10 tags.'));
        if (responsible && !assignees.includes(responsible)) report(row, 'responsible', t('Added to participants.', 'Adicionado aos participantes.'), true);
        return { tags, assignees, responsible };
    }
    function status(row: Entry, type: WorkitemType) {
        const workflow = getWorkflow(base, { type });
        const value = row.cells.status;
        if (!value) return workflow.entryStateId;
        const kind = workflowKind({ type }, base);
        const matches = workflow.states.filter(s => projectNameKey(s.name) === projectNameKey(value) || s.id === value);
        if (matches.length === 1) return matches[0].id;
        return select(row, 'status', `${kind}:${value}`, `${kind} · ${value}`, workflow.states.map(s => ({ value: s.id, label: s.name }))) || workflow.entryStateId;
    }
    return { data, base, t, issues, mappings, local, report, reference, list, assignments, status };
}
export type Resolution = ReturnType<typeof resolveImport>;
