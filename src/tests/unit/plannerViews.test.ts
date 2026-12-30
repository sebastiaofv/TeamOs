import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';
import { createEmptyProjectData } from '../../src/domain/board';
import { newControlRecord, saveControlRecord } from '../../src/domain/projectControl';
import { createAppStore } from '../../src/features/portfolio/state/store';
import { buildPortfolioPlannerViewModel } from '../../src/features/portfolio/queries/portfolioPlannerViews';
import { DEFAULT_PORTFOLIO_FILTERS } from '../../src/domain/portfolioFilters';

function task(id: number, title: string, status = 'to-do', extra: Record<string, unknown> = {}) {
  return fromPartial({
    id, title, status, archived: false, description: '', assignees: [], tags: [], checklist: [],
    priority: null, effort: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...extra
  });
}

function board(id: string, title: string, tasks: any[], blocks: any[] = [], handle: unknown = {}) {
  const data = createEmptyProjectData(title);
  data.board.tasks.push(...tasks);
  if (blocks.length) data.extensions.dayPlanner = { version: 1, blocks };
  return { id, colorSeed: 0, handle, fileName: `${id}.json`, title, data };
}

function state(boards: any[], extra: Record<string, unknown> = {}) {
  return createAppStore(fromAny({
    portfolioBoards: boards,
    portfolioTimelineSelection: { boardId: '', eventIndex: null },
    ...extra
  })).getState();
}

const TODAY = '2026-09-25';
const ACTIVE = ['to-do', 'doing'] as const;

describe('buildPortfolioPlannerViewModel', () => {
  it('shows one day, defaulting to today, with blocks from every project', () => {
    const s = state([
      board('a', 'Alpha', [task(1, 'Write spec')], [{ id: 'x', taskId: 1, date: TODAY, start: '09:00', end: '10:30' }]),
      board('b', 'Bravo', [task(7, 'Fix bug', 'doing')], [
        { id: 'y', taskId: 7, date: TODAY, start: '10:00', end: '11:00' },
        { id: 'z', taskId: 7, date: '2026-09-24', start: '10:00', end: '11:00' }
      ])
    ]);
    const model = buildPortfolioPlannerViewModel(s, { today: TODAY, trayStatuses: ACTIVE });

    expect(model.mode).toBe('day');
    expect(model.date).toBe(TODAY);
    expect(model.days).toHaveLength(1);
    expect(model.days[0].isToday).toBe(true);
    expect(model.days[0].blocks.map((b) => [b.id, b.title, b.boardTitle, b.column, b.columns])).toEqual([
      ['x', 'Write spec', 'Alpha', 0, 2],
      ['y', 'Fix bug', 'Bravo', 1, 2]
    ]);
    expect(model.plannedMinutes).toBe(150);
    expect(model.capacityMinutes).toBe(8 * 60);
  });

  it('shows Monday–Friday in week mode', () => {
    const s = state([board('a', 'Alpha', [task(1, 'T')], [
      { id: 'mon', taskId: 1, date: '2026-09-21', start: '09:00', end: '09:15' },
      { id: 'sat', taskId: 1, date: '2026-09-26', start: '09:00', end: '09:15' }
    ])], { portfolioPlannerMode: 'week', portfolioPlannerDate: '2026-09-23' });
    const model = buildPortfolioPlannerViewModel(s, { today: TODAY, trayStatuses: ACTIVE });

    expect(model.days.map((d) => d.date)).toEqual(['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']);
    expect(model.days[0].blocks.map((b) => b.id)).toEqual(['mon']);
    expect(model.days[4].isToday).toBe(true);
    expect(model.capacityMinutes).toBe(5 * 8 * 60);
  });

  it('limits blocks to the selected project and skips blocks for missing tasks', () => {
    const a = board('a', 'Alpha', [task(1, 'A')], [{ id: 'x', taskId: 1, date: TODAY, start: '09:00', end: '10:00' }]);
    const b = board('b', 'Bravo', [task(2, 'B')], [{ id: 'y', taskId: 2, date: TODAY, start: '09:00', end: '10:00' }]);
    a.data.extensions.dayPlanner!.blocks.push({ id: 'ghost', taskId: 99, date: TODAY, start: '11:00', end: '12:00' });
    const model = buildPortfolioPlannerViewModel(state([a, b], { selectedPortfolioBoardId: 'a' }), { today: TODAY, trayStatuses: ACTIVE });
    expect(model.days[0].blocks.map((block) => block.id)).toEqual(['x']);
  });

  it('marks done and archived tasks, and read-only projects as not editable', () => {
    const s = state([board('a', 'Alpha', [
      task(1, 'Done one', 'done'),
      task(2, 'Archived one', 'to-do', { archived: true })
    ], [
      { id: 'd', taskId: 1, date: TODAY, start: '09:00', end: '10:00' },
      { id: 'r', taskId: 2, date: TODAY, start: '10:00', end: '11:00' }
    ], null)], { portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS, archive: 'all' } });
    const [done, archived] = buildPortfolioPlannerViewModel(s, { today: TODAY, trayStatuses: ACTIVE }).days[0].blocks;
    expect(done).toMatchObject({ done: true, archived: false, canEdit: false });
    expect(archived).toMatchObject({ done: false, archived: false });
  });

  it('builds tray groups from the visible rows filtered by status, flagging planned tasks', () => {
    const s = state([board('a', 'Alpha', [
      task(1, 'Planned', 'to-do'),
      task(2, 'Unplanned', 'doing'),
      task(3, 'Later', 'backlog')
    ], [{ id: 'x', taskId: 1, date: TODAY, start: '09:00', end: '10:00' }])]);
    const model = buildPortfolioPlannerViewModel(s, { today: TODAY, trayStatuses: ACTIVE });

    expect(model.trayGroups).toHaveLength(1);
    expect(model.trayGroups[0].boardTitle).toBe('Alpha');
    expect(model.trayGroups[0].items.map((item) => [item.title, item.planned, item.canDrag]).sort()).toEqual([
      ['Planned', true, true],
      ['Unplanned', false, true]
    ]);
  });

  it('applies shared status and roadmap filters to both scheduled blocks and the tray', () => {
    const s = state([board('a', 'Alpha', [
      task(1, 'Matching', 'doing', { phaseId: 'build', milestoneId: 'launch', sprintId: 's1' }),
      task(2, 'Other status', 'to-do', { phaseId: 'build', milestoneId: 'launch', sprintId: 's1' }),
      task(3, 'Other phase', 'doing', { phaseId: 'design', milestoneId: 'launch', sprintId: 's1' })
    ], [1, 2, 3].map((taskId) => ({ id: `b${taskId}`, taskId, date: TODAY, start: '09:00', end: '10:00' })))], {
      portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS, statuses: ['doing'], phaseId: 'build', milestoneId: 'launch', sprintId: 's1' }
    });
    const model = buildPortfolioPlannerViewModel(s, { today: TODAY, trayStatuses: ACTIVE });
    expect(model.days[0].blocks.map((block) => block.taskId)).toEqual([1]);
    expect(model.trayGroups[0].items.map((item) => item.taskId)).toEqual([1]);
    expect(model.plannedMinutes).toBe(60);
  });

  it('projects timed scheduled/held meetings into Day and Week views (including All projects), clips 07:00–21:00 while preserving real times, and applies Q11/Q18/Q19 rules', () => {
    const a = board('a', 'Alpha', [
      task(1, 'Morning work', 'doing', { priority: 'high', sprintId: 's1', responsible: 'Ana', assignees: ['Ana'] })
    ], [
      { id: 't1', taskId: 1, date: TODAY, start: '07:30', end: '08:00' }
    ]);
    a.data.extensions.project!.acronym = 'ALPH';
    a.data.extensions.project!.members.push({ id: 'ana', name: 'Ana' }, { id: 'bruno', name: 'Bruno' });
    a.data.extensions.roadmap = {
      version: 5,
      phases: [{ id: 'p1', title: 'Build', startDate: '2026-09-01', endDate: '2026-09-30' }],
      milestones: [{ id: 'm1', title: 'M1', dueDate: '2026-09-30' }],
      sprints: [{ id: 's1', title: 'Sprint 1', startDate: '2026-09-21', endDate: '2026-09-25' }]
    };

    // Q19 case: meeting 06:30–08:00 clipped to 07:00–08:00 (60m) + task 07:30–08:00 (30m) = 90m planned!
    saveControlRecord(a.data, {
      ...newControlRecord('meetings'),
      title: 'Early sync',
      status: 'scheduled',
      date: TODAY,
      startTime: '06:30',
      endTime: '08:00',
      owner: 'Bruno',
      assignees: ['Bruno'],
      related: { phaseIds: ['p1'], milestoneIds: ['m1'], controlRecordIds: [] }
    }, 'Bruno');

    // Out-of-window meeting (05:00–06:30): omitted from grid and adds 0 minutes.
    saveControlRecord(a.data, {
      ...newControlRecord('meetings'),
      title: 'Dawn call',
      status: 'scheduled',
      date: TODAY,
      startTime: '05:00',
      endTime: '06:30',
      owner: 'Ana',
      assignees: ['Ana']
    }, 'Ana');

    // Cancelled meeting: hidden from Day Planner.
    saveControlRecord(a.data, {
      ...newControlRecord('meetings'),
      title: 'Cancelled review',
      status: 'cancelled',
      date: TODAY,
      startTime: '11:00',
      endTime: '12:00',
      owner: 'Ana',
      assignees: ['Ana']
    }, 'Ana');

    const b = board('b', 'Bravo', []);
    b.data.extensions.project!.acronym = 'BRAV';
    b.data.extensions.project!.members.push({ id: 'ana', name: 'Ana' });
    // Held meeting with minute-precision time on another project in All projects view.
    saveControlRecord(b.data, {
      ...newControlRecord('meetings'),
      title: 'Client demo',
      status: 'held',
      date: TODAY,
      startTime: '10:05',
      endTime: '10:50',
      owner: 'Ana',
      assignees: ['Ana']
    }, 'Ana');

    // Unfiltered All Projects view: Q19 (60m clipped + 30m task = 90m) + 45m held meeting = 135m.
    const allModel = buildPortfolioPlannerViewModel(state([a, b]), { today: TODAY, trayStatuses: ACTIVE });
    const blocks = allModel.days[0].blocks;
    const early = blocks.find((block) => block.title === 'Early sync')!;
    const demo = blocks.find((block) => block.title === 'Client demo')!;
    expect(blocks.some((block) => block.title === 'Dawn call')).toBe(false);
    expect(blocks.some((block) => block.title === 'Cancelled review')).toBe(false);
    expect(early).toMatchObject({
      kind: 'meeting',
      recordId: 'ALPH-MT-1',
      start: '06:30',
      end: '08:00',
      startMinutes: 7 * 60,
      endMinutes: 8 * 60,
      rawDurationMinutes: 90,
      done: false,
      canEdit: false,
      columns: 2
    });
    expect(demo).toMatchObject({
      kind: 'meeting',
      recordId: 'BRAV-MT-1',
      boardTitle: 'Bravo',
      start: '10:05',
      end: '10:50',
      startMinutes: 10 * 60 + 5,
      endMinutes: 10 * 60 + 50,
      rawDurationMinutes: 45,
      done: true,
      canEdit: false
    });
    expect(allModel.plannedMinutes).toBe(60 + 30 + 45);

    // Q18: Filtering by participant Ana hides Bruno's Early sync and stops counting its 60m.
    const anaModel = buildPortfolioPlannerViewModel(state([a, b], {
      portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS, assignee: 'Ana' }
    }), { today: TODAY, trayStatuses: ACTIVE });
    expect(anaModel.days[0].blocks.map((block) => block.title)).toEqual(['Morning work', 'Client demo']);
    expect(anaModel.plannedMinutes).toBe(30 + 45);

    // Q11: Workitem-exclusive filters (Sprint, Priority) keep Meetings visible as schedule context.
    const sprintModel = buildPortfolioPlannerViewModel(state([a, b], {
      portfolioFilters: { ...DEFAULT_PORTFOLIO_FILTERS, sprintId: 's1', priority: 'low' }
    }), { today: TODAY, trayStatuses: ACTIVE });
    expect(sprintModel.days[0].blocks.map((block) => block.title)).toEqual(['Early sync', 'Client demo']);
    expect(sprintModel.plannedMinutes).toBe(60 + 45);
  });
});
