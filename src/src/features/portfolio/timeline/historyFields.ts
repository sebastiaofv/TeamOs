import type { TranslationKey } from '@/shared/i18n';

export const FIELDS: Record<string, TranslationKey> = {
    transfer: 'history.transfer', title: 'task.title', description: 'task.description', status: 'task.status', assignees: 'task.assignees', responsible: 'task.responsible',
    tags: 'task.tags', priority: 'task.priority', effort: 'task.effort', storyPoints: 'task.storyPoints', dueDate: 'task.due', blocked: 'task.blocked', blockerReason: 'task.blocker',
    checklist: 'task.todoList', attachments: 'task.attachments', archived: 'table.archived', phaseId: 'task.phase', milestoneId: 'task.milestone', sprintId: 'task.sprint',
    planner: 'history.planner', relations: 'history.relations', existence: 'history.existence', pullRequests: 'history.pullRequests'
};
