import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { createEmptyProjectData } from '../../src/domain/board';
import { createAppStore } from '../../src/features/portfolio/state/store';
import type { BoardRecord } from '../../src/features/portfolio/types';
import {
  collectWorkspaceMemberNames,
  getIdentityPrompt,
  isBoardWritableForIdentity,
  isProjectReaderBinding,
  reconcileProjectIdentities,
  resolveProjectActor,
  suggestedProjectMember,
  userInitials
} from '../../src/features/portfolio/projects/projectIdentityModel';

function makeBoard(
  id: string,
  title: string,
  members: { id: string; name: string }[],
  { writable = true, taskTitle }: { writable?: boolean; taskTitle?: string } = {}
): BoardRecord {
  const data = createEmptyProjectData(title);
  data.extensions.project!.id = `project-${id}`;
  data.extensions.project!.members = members;
  if (taskTitle) {
    data.board.tasks.push(fromPartial({
      id: 1,
      permanentId: `wi-${id}-1`,
      title: taskTitle,
      status: 'to-do',
      assignees: [],
      assigneeIds: [],
      responsible: '',
      responsibleId: '',
      tags: [],
      priority: null,
      effort: null,
      dueDate: '',
      description: '',
      checklist: [],
      attachments: [],
      blocked: false,
      blockerReason: '',
      archived: false,
      phaseId: '',
      milestoneId: '',
      sprintId: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }));
  }
  return fromPartial<BoardRecord>({
    id,
    title,
    fileName: `${id}.board.json`,
    handle: writable ? {} : null,
    data
  });
}

describe('project identity model', () => {
  it('only suggests an unambiguous spelling or full name and never binds it automatically', () => {
    const member = { id: 'm1', name: 'João Silva' };
    const board = makeBoard('p1', 'Alpha', [member]);
    expect(suggestedProjectMember([member], ' joao ')).toBe(member);
    expect(suggestedProjectMember([member], 'João S')).toBeUndefined();
    expect(suggestedProjectMember([member, { id: 'm2', name: 'João Santos' }], 'João')).toBeUndefined();
    expect(reconcileProjectIdentities([board], 'João', {})).toEqual({});
    expect(reconcileProjectIdentities([board], 'Joao Silva', {})).toEqual({});
  });

  it('collects deduplicated member names across loaded projects and preserves first display casing', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }, { id: 'm2', name: 'Ana' }]);
    const p2 = makeBoard('p2', 'Beta', [{ id: 'm3', name: 'vicente' }, { id: 'm4', name: 'Bruno' }]);
    expect(collectWorkspaceMemberNames([p1, p2])).toEqual(['Vicente', 'Ana', 'Bruno']);
    expect(collectWorkspaceMemberNames([p1, p2], null, { sort: true })).toEqual(['Ana', 'Bruno', 'Vicente']);
    expect(collectWorkspaceMemberNames([], 'Carlos')).toEqual(['Carlos']);
    expect(userInitials('Vicente Ferreira')).toBe('VF');
    expect(userInitials('Ana')).toBe('AN');
  });

  it('prompts once with the deduplicated union when multiple projects load before an Active User is set', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }, { id: 'm2', name: 'Ana' }]);
    const p2 = makeBoard('p2', 'Beta', [{ id: 'm3', name: 'VICENTE' }, { id: 'm4', name: 'Bruno' }]);
    const store = createAppStore({ portfolioBoards: [p1, p2] });

    const prompt = getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    );
    expect(prompt).toMatchObject({
      kind: 'initial',
      memberNames: ['Vicente', 'Ana', 'Bruno'],
      canCreate: true,
      canConsultOnly: false
    });
  });

  it('auto-enters Reader Mode for read-only projects with no members without setting Active User', () => {
    const roEmpty = makeBoard('ro1', 'ReadOnly Empty', [], { writable: false });
    const store = createAppStore({ portfolioBoards: [roEmpty] });

    expect(store.getState().activeUserName).toBeNull();
    expect(isProjectReaderBinding(store.getState().projectIdentityByBoardId, 'ro1')).toBe(true);
    expect(getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    )).toBeNull();

    // Loading a writable project afterwards still prompts "Who are you?"
    const writable = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Ana' }]);
    store.setState({ portfolioBoards: [roEmpty, writable] });
    expect(getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    )).toMatchObject({ kind: 'initial', memberNames: ['Ana'], canCreate: true });
  });

  it('auto-matches subsequent projects by normalized name and auto-enters Reader Mode on read-only mismatches', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }]);
    const store = createAppStore({ portfolioBoards: [p1], activeUserName: 'Vicente' });
    expect(resolveProjectActor(store.getState().portfolioBoards, store.getState().projectIdentityByBoardId, 'p1')).toEqual({ id: 'm1', name: 'Vicente' });

    const p2 = makeBoard('p2', 'Beta', [{ id: 'm2', name: '  vicente ' }]);
    const roNoMatch = makeBoard('ro2', 'Archive', [{ id: 'm3', name: 'Ana' }], { writable: false });
    const p3Missing = makeBoard('p3', 'Gamma', [{ id: 'm4', name: 'Bruno' }]);
    store.setState({ portfolioBoards: [p1, p2, roNoMatch, p3Missing] });

    expect(resolveProjectActor(store.getState().portfolioBoards, store.getState().projectIdentityByBoardId, 'p2')).toEqual({ id: 'm2', name: '  vicente ' });
    expect(isProjectReaderBinding(store.getState().projectIdentityByBoardId, 'ro2')).toBe(true);
    expect(getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    )).toMatchObject({ kind: 'missingMember', board: { id: 'p3' }, activeUserName: 'Vicente' });
  });

  it('keeps local member binding across local renames and re-prompts if the member is removed', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }]);
    const store = createAppStore({ portfolioBoards: [p1], activeUserName: 'Vicente' });
    expect(store.getState().projectIdentityByBoardId.p1).toEqual({ kind: 'member', memberId: 'm1' });

    // Local rename preserves memberId binding and leaves Active User unchanged.
    const renamed = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente Ferreira' }]);
    store.setState({ portfolioBoards: [renamed] });
    expect(store.getState().activeUserName).toBe('Vicente');
    expect(resolveProjectActor(store.getState().portfolioBoards, store.getState().projectIdentityByBoardId, 'p1')).toEqual({ id: 'm1', name: 'Vicente Ferreira' });

    // Removing the member drops the binding and triggers missingMember prompt.
    const removed = makeBoard('p1', 'Alpha', [{ id: 'm2', name: 'Ana' }]);
    store.setState({ portfolioBoards: [removed] });
    expect(store.getState().projectIdentityByBoardId.p1).toBeUndefined();
    expect(getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    )).toMatchObject({ kind: 'missingMember', board: { id: 'p1' }, activeUserName: 'Vicente' });
  });

  it('keeps Active User when all projects are closed and re-applies it when a project opens later', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }]);
    const store = createAppStore({ portfolioBoards: [p1], activeUserName: 'Vicente' });

    store.setState({ portfolioBoards: [] });
    expect(store.getState().activeUserName).toBe('Vicente');
    expect(store.getState().projectIdentityByBoardId).toEqual({});

    const p2 = makeBoard('p2', 'Beta', [{ id: 'm9', name: 'Vicente' }]);
    store.setState({ portfolioBoards: [p2] });
    expect(store.getState().projectIdentityByBoardId.p2).toEqual({ kind: 'member', memberId: 'm9' });
    expect(getIdentityPrompt(
      store.getState().portfolioBoards,
      store.getState().activeUserName,
      store.getState().projectIdentityByBoardId
    )).toBeNull();
  });

  it('re-resolves all open projects when switching Active User and updates row mutability in Reader Mode', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }, { id: 'm2', name: 'Ana' }], { taskTitle: 'Task A' });
    const p2 = makeBoard('p2', 'Beta', [{ id: 'm3', name: 'Vicente' }], { taskTitle: 'Task B' });
    const store = createAppStore({ portfolioBoards: [p1, p2], activeUserName: 'Vicente' });

    expect(store.getState().portfolioTasks.every((row) => row.canMutate)).toBe(true);

    // Switch Active User to Ana: p1 auto-binds to Ana, p2 becomes unbound.
    store.setState({ activeUserName: 'Ana', projectIdentityByBoardId: {} });
    expect(store.getState().projectIdentityByBoardId.p1).toEqual({ kind: 'member', memberId: 'm2' });
    expect(store.getState().projectIdentityByBoardId.p2).toBeUndefined();

    // Put p2 into Reader Mode: p2 becomes non-mutable while p1 remains mutable.
    store.setState((state) => ({
      projectIdentityByBoardId: { ...state.projectIdentityByBoardId, p2: { kind: 'reader' } }
    }));
    expect(isBoardWritableForIdentity(p2, store.getState().projectIdentityByBoardId)).toBe(false);
    expect(store.getState().portfolioTasks.find((row) => row.boardId === 'p1')?.canMutate).toBe(true);
    expect(store.getState().portfolioTasks.find((row) => row.boardId === 'p2')?.canMutate).toBe(false);
  });

  it('returns the same bindings object reference when reconciliation produces no changes', () => {
    const p1 = makeBoard('p1', 'Alpha', [{ id: 'm1', name: 'Vicente' }]);
    const first = reconcileProjectIdentities([p1], 'Vicente', {});
    const second = reconcileProjectIdentities([p1], 'Vicente', first);
    expect(second).toBe(first);
  });
});
