import ExcelJS, { type Cell, type Worksheet } from 'exceljs';
import { EFFORT_BUCKETS } from '@/domain/constants';
import { columns, common, example, projectReferences, relationFields, specific, textFor, type ImportFile, type Sheet } from '@/domain/excel/schema';
import { MILESTONE_COLORS } from '@/domain/milestonePresentation';
import { getWorkflow } from '@/domain/workflow';
import type { BoardData } from '@/domain/types';

const font = { name: 'Arial', size: 11 };
const headings = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
const sheets = Object.keys(columns) as Sheet[];
const longText = new Set(['description', 'blocker_reason', ...Object.keys(specific)]);
const modes = ['inherit', 'none', 'explicit'];

function header(sheet: Worksheet, values: readonly string[], required: readonly string[] = []) {
    const row = sheet.getRow(1);
    row.height = 27;
    values.forEach((value, i) => {
        const col = sheet.getColumn(i + 1);
        col.width = longText.has(value) || value === 'title' ? 42 : Math.max(19, value.length + 7);
        col.font = font;
        col.numFmt = '@';
        col.alignment = { vertical: 'top', wrapText: true };
        const cell = row.getCell(i + 1);
        cell.value = value;
        cell.font = headings;
        cell.alignment = { vertical: 'middle', indent: 1 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: required.includes(value) ? 'FF09685F' : 'FF243854' } };
    });
}

export async function makeWorkbook(data?: BoardData, filled = false, pt = false) {
    const t = textFor(pt);
    const book = new ExcelJS.Workbook();
    const help = book.addWorksheet('Instruções');
    header(help, ['TeamOS', t('Import Excel  ·  v1', 'Importar Excel  ·  v1')]);
    help.getColumn(1).width = 23;
    help.getColumn(2).width = 98;
    const notes = [
        [t('Project', 'Projeto'), data?.board.settings.title || t('Any writable project', 'Qualquer projeto com escrita')],
        [t('Rows', 'Linhas'), t('Add one row per element below the headers. Keep references as text, including leading zeros. Sort entire rows together. Keep the same sheet and column names.', 'Adicione uma linha por elemento abaixo dos cabeçalhos. Use referências em texto, mantendo os zeros iniciais. Ordene linhas completas. Mantenha os nomes das folhas e das colunas.')],
        ['01   Roadmap', t('Fill green columns. Use phase with start_date and end_date (YYYY-MM-DD) for leaves, milestone with due_date. Leave parent dates empty.', 'Preencha as colunas verdes. Use phase com start_date e end_date (AAAA-MM-DD) nas folhas e milestone com due_date. Deixe vazias as datas dos pais.')],
        ['02   Work Items', t('Example: US1 | story | Sign in | EP1. Use a unique text ref per element, even across sheets. Type IDs of new parents or select existing references from Listas.', 'Exemplo: US1 | story | Iniciar sessão | EP1. Use uma ref única em texto por elemento, mesmo entre folhas. Escreva IDs de novos pais ou selecione referências existentes de Listas.')],
        [t('Planning', 'Planeamento'), t('Empty links inherit from the parent. Use none to opt out. Estimate Stories, Bugs or Tasks outside Stories and Bugs. Omit Sprints.', 'Ligações vazias herdam do pai. Use none para não herdar. Estime Stories, Bugs ou Tasks fora de Stories e Bugs. Omita Sprints.')],
        ['03   Relações', t('Example: TK1 | blocks | TK2. Use the same references even after sorting. At least one end must be new.', 'Exemplo: TK1 | blocks | TK2. Mantenha as referências ao ordenar. Pelo menos uma ponta tem de ser nova.')],
        ['04   Listas', t('Reference only. Separate participants, tags and PR links with |. Type \\| for a literal pipe and \\\\ for a backslash.', 'Apenas para consulta. Separe participantes, tags e links de PR com |. Escreva \\| para uma barra vertical e \\\\ para uma barra invertida.')],
        ['05   TeamOS', t('Save as .xlsx. Use values, not formulas. Hidden rows count. Choose Import Excel, review every sheet and confirm once. Repeating the import can create copies.', 'Guarde em .xlsx. Use valores sem fórmulas. Linhas ocultas contam. Escolha Importar Excel, reveja todas as folhas e confirme uma vez. Repetir a importação pode criar cópias.')]
    ];
    notes.forEach((note, i) => {
        const row = help.addRow(note);
        row.height = 48;
        row.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
        row.getCell(1).font = { ...font, bold: true, color: { argb: 'FF09685F' } };
        if (i % 2 === 0) row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF4F4' } }; });
    });
    const refs = data ? projectReferences(data) : [];
    const existing = (type: string) => refs.filter(r => type === 'workitem' ? typeof r.id === 'number' : r.type === type).map(r => r.ref);
    const project = data?.extensions.project;
    const members = project?.members.map(m => m.name) || [];
    const escapeListValue = (value: string) => value.replace(/[\\|]/g, '\\$&');
    const options: Record<string, readonly string[]> = {
        roadmap: ['phase', 'milestone'], work: ['epic', 'story', 'task', 'bug'], priority: ['high', 'medium', 'low'], effort: EFFORT_BUCKETS,
        color: MILESTONE_COLORS, mode: modes, blocked: ['true', 'false'], relation: ['blocks', 'blocked_by', 'related'],
        status: [...new Set([...getWorkflow(data, 'technical').states, ...getWorkflow(data, 'functional').states].map(s => s.name))],
        responsible: members, participants: members.map(escapeListValue), tags: project?.tags.map(escapeListValue) || [],
        phase_ref: existing('phase'), milestone_ref: existing('milestone'), workitem: existing('workitem')
    };
    for (const sheet of sheets) {
        const ws = book.addWorksheet(sheet, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
        const fields = columns[sheet];
        const rows = filled ? example[sheet] : [[]];
        ws.addTable({ name: `TeamOS${sheets.indexOf(sheet) + 1}`, ref: 'A1', headerRow: true,
            style: { theme: 'TableStyleLight9', showRowStripes: true }, columns: fields.map(name => ({ name, filterButton: true })),
            rows: rows.map(row => fields.map((_, i) => row[i] ?? null)) });
        header(ws, fields, sheet === 'Relações' ? relationFields : common);
        fields.forEach((field, i) => {
            // Some readers do not inherit column formatting for an empty table row.
            if (!filled) ws.getCell(2, i + 1).numFmt = '@';
            const key = field === 'type' ? sheet === 'Roadmap' ? 'roadmap' : 'work'
                : field === 'parent_ref' ? sheet === 'Roadmap' ? 'phase_ref' : 'workitem'
                    : ['source_ref', 'target_ref'].includes(field) ? 'workitem' : field.endsWith('_mode') ? 'mode' : field;
            if (!options[key]?.length) return;
            // Suggestions allow local IDs and project-specific values entered by hand.
            // ExcelJS exposes range validation on Worksheet at runtime only.
            const { dataValidations } = ws as Worksheet & { dataValidations: { add(range: string, rule: ExcelJS.DataValidation): void } };
            const letter = ws.getColumn(i + 1).letter;
            dataValidations.add(`${letter}2:${letter}1001`, { type: 'list', allowBlank: true, formulae: [`team_${key}`] });
        });
    }
    const catalog = book.addWorksheet('Listas', { views: [{ state: 'frozen', ySplit: 1 }] });
    header(catalog, ['project_id', 'reference', 'title', 'identity', ...Object.keys(options)]);
    catalog.getCell('A2').value = project?.id || '';
    catalog.getColumn(2).width = 36;
    catalog.getColumn(4).hidden = true;
    refs.forEach((ref, i) => {
        catalog.getCell(i + 2, 2).value = ref.ref;
        catalog.getCell(i + 2, 3).value = ref.title;
        catalog.getCell(i + 2, 4).value = ref.identity;
    });
    Object.entries(options).forEach(([key, values], i) => {
        const col = catalog.getColumn(i + 5);
        col.width = 28;
        values.forEach((value, j) => { catalog.getCell(j + 2, i + 5).value = value; });
        if (values.length) book.definedNames.add(`Listas!$${col.letter}$2:$${col.letter}$${values.length + 1}`, `team_${key}`);
    });
    return book.xlsx.writeBuffer();
}

export async function downloadWorkbook(data: BoardData | undefined, filled: boolean, pt: boolean) {
    const bytes = await makeWorkbook(data, filled, pt);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `TeamOS-import-${filled ? 'example' : data ? 'project' : 'template'}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stringValue(cell: Cell, field: string) {
    const v = cell.value;
    if (v == null) return '';
    if (v instanceof Date && field.endsWith('_date') && v.getTime() % 86400000 === 0) return v.toISOString().slice(0, 10);
    if (typeof v === 'object') {
        if ('richText' in v) return v.richText.map(part => part.text).join('');
        if ('hyperlink' in v) return field === 'pull_requests' ? v.hyperlink : v.text;
        return null;
    }
    return String(v);
}

export async function readWorkbook(buffer: ArrayBuffer, pt = false): Promise<ImportFile> {
    const t = textFor(pt);
    const identities = new Map<string, string>();
    const file: ImportFile = { rows: [], issues: [], identities };
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer, { ignoreNodes: ['dataValidations', 'conditionalFormatting', 'drawing', 'sheetProtection'] });
    const catalog = book.getWorksheet('Listas');
    file.projectId = catalog?.getCell('A2').text;
    catalog?.eachRow((row, i) => {
        const ref = row.getCell(2).text;
        if (i > 1 && ref) identities.set(ref, identities.has(ref) ? '' : row.getCell(4).text);
    });
    book.eachSheet(ws => {
        const sheet = ws.name as Sheet;
        if (['Listas', 'Instruções'].includes(sheet) || !ws.actualRowCount) return;
        const issue = (line: number, field: string, value: string, message: string) => file.issues.push({ sheet, line, field, value, message });
        if (!sheets.includes(sheet)) {
            issue(1, '', sheet, t('Unexpected sheet. Use Roadmap, Work Items or Relações.', 'Folha desconhecida. Use Roadmap, Work Items ou Relações.'));
            return;
        }
        const fields = new Map<number, string>();
        const seen = new Set<string>();
        ws.getRow(1).eachCell((cell, index) => {
            const name = stringValue(cell, '')?.trim() || '';
            if (!(columns[sheet] as string[]).includes(name) || seen.has(name)) issue(1, cell.address, name, t('Unknown or repeated column. Check the template.', 'Coluna desconhecida ou repetida. Consulte o modelo.'));
            else fields.set(index, name);
            seen.add(name);
        });
        for (const name of sheet === 'Relações' ? relationFields : common) if (!seen.has(name)) issue(1, name, '', t('Add this column.', 'Adicione esta coluna.'));
        ws.eachRow((row, line) => {
            if (line === 1) return;
            const cells: Record<string, string> = {};
            row.eachCell((cell, i) => {
                const field = fields.get(i);
                if (!field) { issue(line, cell.address, cell.text, t('Check the column heading.', 'Verifique o cabeçalho.')); return; }
                const raw = stringValue(cell, field);
                if (cell.isMerged || raw === null) issue(line, field, cell.address, t('Use unmerged cells without formulas or errors.', 'Use células separadas, sem fórmulas ou erros.'));
                else if ((field === 'ref' || field.endsWith('_ref')) && ['boolean', 'number'].includes(typeof cell.value)) {
                    issue(line, field, raw, t('Enter the reference as text to preserve every digit.', 'Introduza a referência como texto para preservar todos os algarismos.'));
                } else if (raw.trim()) cells[field] = longText.has(field) ? raw : raw.trim();
            });
            if (Object.keys(cells).length) file.rows.push({ sheet, line, cells });
        });
    });
    return file;
}
