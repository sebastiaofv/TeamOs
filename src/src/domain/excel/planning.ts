import { isMilestoneColor, nextMilestoneColor } from '../milestonePresentation';
import { isLeafPhase, recalculatePhaseDates } from '../phaseTree';
import { createEmptyRoadmapExtension, slugifyRoadmapEntityId } from '../roadmap';
import type { RoadmapItem } from '../types';
import type { Entry } from './schema';
import type { Resolution } from './resolution';

export function prepareRoadmap(ctx: Resolution, rows: Entry[]) {
    const { data, base, t, report, reference, local } = ctx;
    const items = new Map<Entry, RoadmapItem>();
    if (!rows.length) return items;
    const roadmap = data.extensions.roadmap ??= createEmptyRoadmapExtension();
    const { phases, milestones } = roadmap;
    for (const row of rows) {
        const c = row.cells;
        const phase = c.type === 'phase';
        const group = phase ? phases : milestones;
        if (c.color && !isMilestoneColor(c.color)) report(row, 'color', t('Choose a colour from Listas.', 'Escolha uma cor de Listas.'));
        for (const key of phase ? ['due_date'] : ['start_date', 'end_date', 'parent_ref']) {
            if (c[key]) report(row, key, t('Leave this field empty for this type.', 'Deixe este campo vazio para este tipo.'));
        }
        if (!phase && !c.due_date) report(row, 'due_date', t('Enter a Milestone date.', 'Indique a data da Milestone.'));
        const item: RoadmapItem = { id: slugifyRoadmapEntityId(c.title, group), title: c.title, color: c.color || nextMilestoneColor(group),
            objective: c.objective || '', ...(!phase ? { dueDate: c.due_date } : { startDate: c.start_date, endDate: c.end_date }) };
        group.push(item);
        items.set(row, item);
        local.set(c.ref, { type: c.type, id: item.id });
    }
    const byId = new Map<string, Entry>();
    for (const [row, item] of items) {
        if (row.cells.type !== 'phase') continue;
        byId.set(item.id, row);
        const parent = reference(row, 'parent_ref', 'phase');
        if (typeof parent === 'string') {
            item.parentId = parent;
            if (base.board.tasks.some(task => task.phaseId === parent)) report(row, 'parent_ref', t('This Phase has assigned Workitems. Move them first.', 'Esta Phase tem Workitems associados. Mova-os primeiro.'));
        }
    }
    let valid = true;
    for (const [id, row] of byId) {
        const { start_date: start, end_date: end } = row.cells;
        if (((!start || !end) && isLeafPhase(phases, id)) || (start && end && start > end)) {
            report(row, !start ? 'start_date' : 'end_date', t('Enter a valid start and end in chronological order.', 'Indique início e fim por ordem cronológica.'));
            valid = false;
        }
        const visited = new Set<string>();
        let current: Entry | undefined = row;
        while (current) {
            if (visited.has(current.cells.ref)) {
                report(row, 'parent_ref', t('Remove the Phase cycle.', 'Remova o ciclo de Phases.'));
                valid = false;
                break;
            }
            visited.add(current.cells.ref);
            current = byId.get(items.get(current)!.parentId || '');
        }
    }
    if (!valid) return items;
    recalculatePhaseDates(phases);
    for (const phase of phases) {
        const row = byId.get(phase.id);
        const range = `${phase.title}: ${phase.startDate} – ${phase.endDate}`;
        if (row) {
            if ((row.cells.start_date && row.cells.start_date !== phase.startDate) || (row.cells.end_date && row.cells.end_date !== phase.endDate)) {
                report(row, 'start_date', t('Use the calculated range: ', 'Use o intervalo calculado: ') + range);
            }
        } else {
            const before = base.extensions.roadmap?.phases.find(p => p.id === phase.id);
            if (before && (phase.startDate !== before.startDate || phase.endDate !== before.endDate)) {
                ctx.issues.push({ sheet: 'Roadmap', line: 0, field: 'parent_ref', value: `${before.startDate} – ${before.endDate}`, message: range, warning: true });
            }
        }
    }
    return items;
}
