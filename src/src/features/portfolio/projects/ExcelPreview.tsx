import { effectivePlanning, workitemType } from '@/domain/workitems';
import { workitemLabel } from '@/domain/taskIdentity';
import { specific, textFor } from '@/domain/excel/schema';
import { getWorkflow } from '@/domain/workflow';
import type { ImportReview } from '@/domain/excel/prepareImport';
import { portfolioActions } from '../commands/portfolioCommands';
import { closeDialog } from '@/app/overlays/dialogs';

export function ExcelPreview({ review, boardId, saved }: { review: ImportReview; boardId: string; saved: boolean }) {
    const { data, base, tasks, created, generated, roadmap, relations, blocked } = review;
    const t = textFor(review.pt);
    const plan = data.extensions.roadmap;
    const project = data.extensions.project!;
    const members = project.members.slice(base.extensions.project!.members.length).map(m => m.name);
    const tags = project.tags.slice(base.extensions.project!.tags.length);
    const counts = new Map<string, number>();
    for (const row of roadmap.keys()) counts.set(row.cells.type, (counts.get(row.cells.type) || 0) + 1);
    for (const id of created.keys()) {
        const type = workitemType(tasks.get(id)!);
        counts.set(type, (counts.get(type) || 0) + 1);
    }
    const link = (text: string, navigate: () => void) => saved ? <button className="excel-link" onClick={() => { closeDialog('excelImport'); navigate(); }}>{text}</button> : text;
    return <section className="excel-preview">
        <h3>{saved ? t('Saved', 'Gravado') : t('Review', 'Revisão')} · {created.size + roadmap.size} {t('elements', 'elementos')} · {relations.length} {t('relations', 'relações')}</h3>
        <p>{[...counts].map(([key, count]) => `${key}: ${count}`).join(' · ')}</p>
        {members.length > 0 && <p>{t('New members', 'Novos membros')}: {members.join(', ')}</p>}
        {tags.length > 0 && <p>{t('New tags', 'Novas tags')}: {tags.join(', ')}</p>}
        {roadmap.size > 0 && <table><caption>Roadmap</caption><tbody>{[...roadmap].map(([row, item]) => {
            const parent = plan?.phases.find(p => p.id === item.parentId);
            return <tr key={row.cells.ref}><th>{row.cells.ref} · {row.cells.type}</th><td>{link(item.title, () => portfolioActions.openRoadmapEntityModal(row.cells.type === 'phase' ? 'phases' : 'milestones', item.id, { boardId }))}
                {parent && <small>{t('Parent', 'Pai')}: {parent.title} ({parent.id})</small>}{item.objective && <small>{item.objective}</small>}</td><td>{item.dueDate || `${item.startDate || '—'} – ${item.endDate || '—'}`}<small>{t('Colour', 'Cor')}: {item.color}</small></td></tr>;
        })}</tbody></table>}
        {created.size > 0 && <table><caption>Workitems</caption><tbody>{[...created].map(([id, row]) => {
            const task = tasks.get(id)!;
            const parent = tasks.get(task.parentId ?? -1);
            const status = getWorkflow(data, task).states.find(s => s.id === task.status)?.name;
            const details = Object.entries({ description: task.description, priority: task.priority, effort: task.effort,
                due_date: task.dueDate, pull_requests: task.pullRequests?.join('\n'),
                ...Object.fromEntries(Object.entries(specific).map(([field, key]) => [field, task[key]]))
            }).filter(([, value]) => value);
            const planning = (kind: 'phase' | 'milestone') => {
                const mode = task[`${kind}Mode`];
                const id = effectivePlanning(data, task, `${kind}Id`, tasks);
                const title = plan?.[`${kind}s`].find(item => item.id === id)?.title;
                const source = mode === 'inherit' ? t('inherited', 'herdada') : mode === 'explicit' ? t('explicit', 'explícita') : t('none', 'sem ligação');
                return `${kind === 'phase' ? 'Phase' : 'Milestone'}: ${title || '—'} (${source})`;
            };
            return <tr key={id}><th>{generated.has(id) ? t('Generated', 'Gerada') : row.cells.ref} · {task.type}<small>{workitemLabel(task)}</small></th>
                <td>{link(task.title, () => portfolioActions.openPortfolioTaskDetails(boardId, id))}<small>{status}{task.storyPoints != null && ` · ${task.storyPoints} SP`}</small>
                    {parent && <small>{t('Parent', 'Pai')}: {workitemLabel(parent)} · {parent.title}</small>}
                    {task.responsible && <small>{t('Responsible', 'Responsável')}: {task.responsible}</small>}
                    {!!task.assignees.length && <small>{t('Participants', 'Participantes')}: {task.assignees.join(', ')}</small>}
                    {!!task.tags.length && <small>Tags: {task.tags.join(', ')}</small>}
                    {task.blocked && <small>{t('Manual block', 'Bloqueio manual')}: {task.blockerReason}</small>}
                    {blocked.has(id) && <small>{t('Blocked by dependency', 'Bloqueado por dependência')}</small>}
                    {!!details.length && <details><summary>{t('Other fields', 'Outros campos')}</summary>
                        {details.map(([key, value]) => <small key={key}><strong>{key}</strong>: {value}</small>)}
                    </details>}
                </td><td>{planning('phase')}<small>{planning('milestone')}</small>{task.sprintId && <small>Sprint: {plan?.sprints.find(s => s.id === task.sprintId)?.title} ({t('inherited', 'herdado')})</small>}</td></tr>;
        })}</tbody></table>}
        {!!relations.length && <table><caption>{t('Relations', 'Relações')}</caption><tbody>{relations.map(row => {
            const edge = review.links.get(row);
            return <tr key={row.line}><th>{row.cells.source_ref}<small>{edge && tasks.get(edge.source)?.title}</small></th><td>{row.cells.relation}</td>
                <td>{row.cells.target_ref}<small>{edge && tasks.get(edge.target)?.title}</small></td></tr>;
        })}</tbody></table>}
    </section>;
}
