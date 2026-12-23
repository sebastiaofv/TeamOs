import { describe, expect, it, vi } from 'vitest';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import { createEmptyProjectData } from '@/domain/board';
import { normalizeTask } from '@/domain/task';
import { buildTaskDraft } from '@/domain/taskDraft';
import { createAppStore } from '@/features/portfolio/state/store';
import { createPortfolioMutationActions } from '@/features/portfolio/commands/portfolioCommands';
import type { TaskDetailViewModel, TaskEditorViewModel } from '@/features/portfolio/types';

function setup() {
    const data = createEmptyProjectData('Project', 'PRJ');
    data.board.tasks = [normalizeTask({ id: 1, title: 'Epic', type: 'epic', effort: null })];
    const store = createAppStore({ portfolioBoards: [{ id: 'p', title: 'Project', colorSeed: 0, fileName: 'p.json', handle: fromPartial({}), data }], selectedPortfolioBoardId: '', selectedPortfolioViewMode: 'board' });
    const alert = vi.fn();
    const actions = createPortfolioMutationActions({ store, alert, confirm: vi.fn(async () => true), markDirty: vi.fn(), enqueueSave: vi.fn(async () => true),
        openDialogFn: (name, props) => store.setState({ activeDialog: name, dialogProps: props }),
        closeDialogFn: (name) => { if (!name || name === store.getState().activeDialog) store.setState({ activeDialog: null, dialogProps: null }); }
    });
    const save = async (title: string) => {
        const vm: TaskEditorViewModel = fromAny(store.getState().dialogProps!);
        await actions.saveTask(buildTaskDraft({ ...vm.initial, title }));
    };
    return { actions, store, save, alert };
}

describe('Creation detail navigation', () => {
    it('unwinds existing links, preserves the chain on refresh and does not stack the same item twice', async () => {
        const { actions, store, save } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story'); await save('Story');
        actions.openPortfolioCreateChildTask('p', 2, 'task'); await save('Task');
        actions.closeTaskDetail(); actions.closeTaskDetail(); actions.closeTaskDetail();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioTaskDetails('p', 2);
        actions.openPortfolioTaskDetails('p', 3);
        actions.openPortfolioTaskDetails('p', 3);
        await actions.setPortfolioTaskProperties('p', 3, { priority: 'high' });
        expect(store.getState().portfolioDetailContext?.returnToDetail?.taskId).toBe(2);
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(1);
        actions.closeTaskDetail(); expect(store.getState().activeDialog).toBeNull();
    });

    it('skips a deleted intermediate workitem when unwinding existing links', async () => {
        const { actions, store, save } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story'); await save('Story');
        actions.openPortfolioCreateChildTask('p', 2, 'task'); await save('Task');
        actions.closeTaskDetail(); actions.closeTaskDetail();
        actions.openPortfolioTaskDetails('p', 2);
        actions.openPortfolioTaskDetails('p', 3);
        store.setState((state) => ({ portfolioBoards: state.portfolioBoards.map((board) => ({ ...board, data: { ...board.data, board: { ...board.data.board, tasks: board.data.board.tasks.filter((task) => task.id !== 2) } } })) }));
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(1);
        actions.closeTaskDetail(); expect(store.getState().activeDialog).toBeNull();
    });

    it('opens the created workitem and unwinds Task → Story → Epic without changing the underlying portfolio view', async () => {
        const { actions, store, save, alert } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story');
        await save('Story');
        expect(alert).not.toHaveBeenCalled();
        expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        expect(store.getState().activeDialog).toBe('taskDetail');
        actions.openPortfolioCreateChildTask('p', 2, 'task');
        await save('Task');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(3);
        expect(store.getState().portfolioDetailContext?.returnToDetail?.returnToDetail?.taskId).toBe(1);
        await actions.setPortfolioTaskProperties('p', 3, { priority: 'high' });
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(1);
        actions.closeTaskDetail(); expect(store.getState().activeDialog).toBeNull();
        expect(store.getState().portfolioDetailContext).toBeNull();
        expect(store.getState().selectedPortfolioBoardId).toBe('');
        expect(store.getState().selectedPortfolioViewMode).toBe('board');
    });
    it('keeps the return chain after cancelling child creation and editing a nested item', async () => {
        const { actions, store, save } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story'); await save('Story');
        actions.openPortfolioCreateChildTask('p', 2, 'task'); actions.closeTaskEditor();
        expect(store.getState().portfolioBoards[0].data.board.tasks).toHaveLength(2);
        expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        actions.editPortfolioTask('p', 2); await save('Edited story');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(1);
    });
    it('opens a standalone created workitem and skips a deleted return target', async () => {
        const standalone = setup();
        standalone.actions.openPortfolioCreateTaskModal('p', 'backlog'); await standalone.save('Standalone');
        expect(standalone.store.getState().portfolioDetailContext?.taskId).toBe(2);
        standalone.actions.closeTaskDetail(); expect(standalone.store.getState().activeDialog).toBeNull();
        const { actions, store, save } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateRelatedTask('p', 1, 'related'); await save('Related item');
        store.setState((state) => ({ portfolioBoards: state.portfolioBoards.map((board) => ({ ...board, data: { ...board.data, board: { ...board.data.board, tasks: board.data.board.tasks.filter((task) => task.id !== 1) } } })) }));
        actions.closeTaskDetail(); expect(store.getState().activeDialog).toBeNull();
    });

    it('returns to workitem details after saving an edit opened from top-level detail or directly', async () => {
        const { actions, store, save } = setup();
        const detailTitle = () => (fromAny(store.getState().dialogProps!) as TaskDetailViewModel).fields.title;
        actions.openPortfolioTaskDetails('p', 1);
        actions.editPortfolioTask('p', 1);
        expect(store.getState().activeDialog).toBe('taskEditor');
        await save('Updated epic from detail');
        expect(store.getState().activeDialog).toBe('taskDetail');
        expect(store.getState().taskEditorContext).toBeNull();
        expect(store.getState().portfolioDetailContext).toEqual({ boardId: 'p', taskId: 1, readOnly: false });
        expect(detailTitle()).toBe('Updated epic from detail');
        actions.closeTaskDetail();
        expect(store.getState().activeDialog).toBeNull();
        expect(store.getState().portfolioDetailContext).toBeNull();

        // Direct edit (without prior detail modal, e.g., from board/table/roadmap/shortcut)
        actions.editPortfolioTask('p', 1);
        expect(store.getState().activeDialog).toBe('taskEditor');
        await save('Updated epic directly');
        expect(store.getState().activeDialog).toBe('taskDetail');
        expect(store.getState().portfolioDetailContext).toEqual({ boardId: 'p', taskId: 1, readOnly: false });
        expect(detailTitle()).toBe('Updated epic directly');
        actions.closeTaskDetail();
        expect(store.getState().activeDialog).toBeNull();
    });

    it('preserves a deep Epic -> Story -> Task returnToDetail chain across repeated edits and saves', async () => {
        const { actions, store, save } = setup();
        const detailTitle = () => (fromAny(store.getState().dialogProps!) as TaskDetailViewModel).fields.title;
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story'); await save('Story');
        actions.openPortfolioCreateChildTask('p', 2, 'task'); await save('Task');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(3);

        actions.editPortfolioTask('p', 3);
        await save('Task v2');
        expect(store.getState().activeDialog).toBe('taskDetail');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(3);
        expect(store.getState().portfolioDetailContext?.returnToDetail?.taskId).toBe(2);
        expect(store.getState().portfolioDetailContext?.returnToDetail?.returnToDetail?.taskId).toBe(1);
        expect(detailTitle()).toBe('Task v2');

        // Editing a second time must not duplicate task 3 on the return stack
        actions.editPortfolioTask('p', 3);
        await save('Task v3');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(3);
        expect(store.getState().portfolioDetailContext?.returnToDetail?.taskId).toBe(2);
        expect(detailTitle()).toBe('Task v3');

        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        actions.closeTaskDetail(); expect(store.getState().portfolioDetailContext?.taskId).toBe(1);
        actions.closeTaskDetail(); expect(store.getState().activeDialog).toBeNull();
    });

    it('keeps the editor open when validation fails while editing', async () => {
        const { actions, store, alert } = setup();
        actions.openPortfolioTaskDetails('p', 1);
        actions.editPortfolioTask('p', 1);
        const vm: TaskEditorViewModel = fromAny(store.getState().dialogProps!);
        const result = await actions.saveTask(buildTaskDraft({ ...vm.initial, blocked: true, blockerReason: '' }));
        expect(result).toEqual({ focusField: 'blockerReason' });
        expect(alert).toHaveBeenCalled();
        expect(store.getState().activeDialog).toBe('taskEditor');
        expect(store.getState().taskEditorContext).toEqual({ mode: 'edit', boardId: 'p', taskId: 1 });
    });

    it('preserves Cancel behavior when editing from top-level detail, directly, or from a nested chain', async () => {
        const { actions, store, save } = setup();
        // Cancel edit opened from top-level detail closes completely
        actions.openPortfolioTaskDetails('p', 1);
        actions.editPortfolioTask('p', 1);
        actions.closeTaskEditor();
        expect(store.getState().activeDialog).toBeNull();
        expect(store.getState().portfolioDetailContext).toBeNull();

        // Cancel edit opened directly closes completely
        actions.editPortfolioTask('p', 1);
        actions.closeTaskEditor();
        expect(store.getState().activeDialog).toBeNull();

        // Cancel edit opened from nested detail restores the nested detail and its parent chain
        actions.openPortfolioTaskDetails('p', 1);
        actions.openPortfolioCreateChildTask('p', 1, 'story'); await save('Story');
        actions.editPortfolioTask('p', 2);
        actions.closeTaskEditor();
        expect(store.getState().activeDialog).toBe('taskDetail');
        expect(store.getState().portfolioDetailContext?.taskId).toBe(2);
        expect(store.getState().portfolioDetailContext?.returnToDetail?.taskId).toBe(1);
    });
});
