import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProjectData } from '@/domain/board';
import { createPortfolioMutationActions } from '@/features/portfolio/commands/portfolioCommands';
import { resetPortfolioFilters } from '@/features/portfolio/commands/portfolioControls';
import { keepsDocsOpen, runPaletteAction } from '@/features/portfolio/palette/paletteActions';
import { loadRecentPaletteItems, rememberPaletteItem } from '@/features/portfolio/palette/recentItems';
import { useAppStore } from '@/features/portfolio/state/store';
import { createPortfolioRecord } from '@/infrastructure/persistence/projectStorage';
import { fromPartial } from '@total-typescript/shoehorn';

function seedBoard(boardId = 'app') {
    const data = createEmptyProjectData('App');
    data.extensions.project!.acronym = 'APP';
    data.extensions.project!.members = [{ id: 'm1', name: 'Ana' }];
    data.board.tasks = [
        fromPartial({ id: 7, permanentId: 'p-7', title: 'Write spec', status: 'to-do', type: 'task', assignees: [], tags: [], priority: 'medium', effort: null, blocked: false, dueDate: '' })
    ];
    const record = { ...createPortfolioRecord({ handle: fromPartial({ name: 'app.board.json' }), fileName: 'app.board.json', data }), id: boardId };
    useAppStore.setState({
        portfolioBoards: [record],
        selectedPortfolioBoardId: boardId,
        selectedPortfolioViewMode: 'board',
        appMode: 'workspace',
        activeDialog: null,
        undoToast: null
    });
    return createPortfolioMutationActions({
        store: useAppStore,
        enqueueSave: vi.fn(async () => true),
        markDirty: vi.fn(),
        alert: vi.fn(),
        confirm: vi.fn(async () => true),
        prompt: vi.fn(async () => 'Ana')
    });
}

afterEach(() => {
    resetPortfolioFilters();
    useAppStore.setState({
        portfolioBoards: [],
        selectedPortfolioBoardId: '',
        selectedPortfolioViewMode: 'board',
        appMode: 'workspace',
        activeDialog: null,
        selectedPortfolioCardRef: null,
        undoToast: null
    });
});

describe('keepsDocsOpen', () => {
    it('keeps documentation open only for actions that do not need the workspace', () => {
        expect(keepsDocsOpen({ type: 'command', id: 'open-palette-help' })).toBe(true);
        expect(keepsDocsOpen({ type: 'command', id: 'toggle-theme' })).toBe(true);
        expect(keepsDocsOpen({ type: 'openTask', boardId: 'app', taskId: 1 })).toBe(true);
        expect(keepsDocsOpen({ type: 'command', id: 'view-board' })).toBe(false);
        expect(keepsDocsOpen({ type: 'filterBoard', text: 'login' })).toBe(false);
    });
});

describe('runPaletteAction', () => {
    it('filters the board, switches views and opens documentation directly through store controls', async () => {
        const actions = seedBoard('web');
        await runPaletteAction({ type: 'filterBoard', text: 'login' }, { actions });
        expect(useAppStore.getState().portfolioFilters.search).toBe('login');

        await runPaletteAction({ type: 'command', id: 'view-planner' }, { actions });
        expect(useAppStore.getState().selectedPortfolioViewMode).toBe('planner');

        await runPaletteAction({ type: 'command', id: 'clear-board-filter' }, { actions });
        expect(useAppStore.getState().portfolioFilters.search).toBe('');

        await runPaletteAction({ type: 'openRoadmap', boardId: 'web' }, { actions });
        expect(useAppStore.getState().selectedPortfolioBoardId).toBe('web');
        expect(useAppStore.getState().selectedPortfolioViewMode).toBe('roadmap');

        await runPaletteAction({ type: 'command', id: 'open-palette-help' }, { actions });
        expect(useAppStore.getState().appMode).toBe('docs');
        expect(useAppStore.getState().docsTopicId).toBe('prod-palette');
    });

    it('moves a task and registers a working undo that restores its previous status', async () => {
        const actions = seedBoard('app');
        await runPaletteAction({ type: 'moveTask', boardId: 'app', taskId: 7, status: 'doing' }, { actions });
        await runPaletteAction({ type: 'moveTask', boardId: 'app', taskId: 7, status: 'ready-to-test' }, { actions });
        expect(useAppStore.getState().portfolioBoards[0].data.board.tasks[0].status).toBe('ready-to-test');
        const undo = useAppStore.getState().undoAction;
        expect(undo).toBeTypeOf('function');
        await undo!();
        expect(useAppStore.getState().portfolioBoards[0].data.board.tasks[0].status).toBe('doing');
    });

    it('does not offer undo when a move is refused by the workflow', async () => {
        const actions = seedBoard('app');
        await runPaletteAction({ type: 'moveTask', boardId: 'app', taskId: 7, status: 'done' }, { actions });
        expect(useAppStore.getState().undoToast).toBeNull();
    });

    it('creates a task and selects the newly created card', async () => {
        const actions = seedBoard('app');
        const fields = { title: 'New task', assignees: [], priority: null, tags: [], effort: null, dueDate: '' };
        await runPaletteAction({ type: 'createTask', boardId: 'app', fields }, { actions });
        const created = useAppStore.getState().portfolioBoards[0].data.board.tasks.find((task) => task.title === 'New task');
        expect(created).toBeDefined();
        expect(useAppStore.getState().selectedPortfolioCardRef).toEqual({ boardId: 'app', taskId: created!.id });
    });

    it('applies assignee, priority and Day Planner edits through real task actions', async () => {
        const actions = seedBoard('app');
        await runPaletteAction({ type: 'toggleAssignee', boardId: 'app', taskId: 7, name: 'Ana' }, { actions });
        await runPaletteAction({ type: 'setPriority', boardId: 'app', taskId: 7, priority: null }, { actions });
        await runPaletteAction({ type: 'planTask', boardId: 'app', taskId: 7, date: '2026-09-26', startMinutes: 840 }, { actions });
        const task = useAppStore.getState().portfolioBoards[0].data.board.tasks[0];
        expect(task.assignees).toEqual(['Ana']);
        expect(task.priority).toBeNull();
        expect(useAppStore.getState().portfolioBoards[0].data.extensions.dayPlanner?.blocks).toHaveLength(1);
    });
});

describe('recent palette items', () => {
    it('keeps the eight most recent unique keys, newest first', () => {
        const storage = new Map<string, string>();
        const store = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value); } };
        for (let i = 0; i < 10; i += 1) rememberPaletteItem(`task:web:${i}`, store);
        rememberPaletteItem('task:web:3', store);
        expect(loadRecentPaletteItems(store)).toEqual(['task:web:3', 'task:web:9', 'task:web:8', 'task:web:7', 'task:web:6', 'task:web:5', 'task:web:4', 'task:web:2']);
    });

    it('survives unavailable or corrupt storage', () => {
        const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
        expect(loadRecentPaletteItems(broken)).toEqual([]);
        expect(() => rememberPaletteItem('cmd:view-board', broken)).not.toThrow();
        expect(loadRecentPaletteItems({ getItem: () => '{not json', setItem: () => {} })).toEqual([]);
    });
});
