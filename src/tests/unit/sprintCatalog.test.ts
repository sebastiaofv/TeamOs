import { describe, expect, it } from 'vitest';
import { createEmptyProjectData, validateBoardData } from '../../src/domain/board';
import { serializeBoardDataFromObject } from '../../src/domain/serialize';
import { registerSprintCreation } from '../../src/domain/sprintCatalog';

describe('sprint creation identities', () => {
  it('assigns monotonic creation numbers and preserves sprint identities across save/reopen', () => {
    const data = createEmptyProjectData('Sprints');
    data.extensions.roadmap = { version: 5, phases: [], milestones: [], sprints: [] };
    expect(registerSprintCreation(data, 's1', '2026-10-01T09:00:00Z')).toEqual({ sprintId: 's1', number: 1, createdAt: '2026-10-01T09:00:00Z' });
    data.extensions.roadmap.sprints.push({ id: 's1', title: 'Sprint 1', startDate: '2026-10-01', endDate: '2026-10-14' });
    expect(registerSprintCreation(data, 's2', '2026-10-15T09:00:00Z')).toEqual({ sprintId: 's2', number: 2, createdAt: '2026-10-15T09:00:00Z' });
    data.extensions.roadmap.sprints.push({ id: 's2', title: 'Sprint 2', startDate: '2026-10-15', endDate: '2026-10-28' });
    const saved = serializeBoardDataFromObject(data);
    validateBoardData(saved);
    saved.extensions.roadmap!.sprints.reverse();
    saved.extensions.roadmap!.sprints[0].title = 'Renamed';
    const reopened = serializeBoardDataFromObject(JSON.parse(JSON.stringify(saved)));
    validateBoardData(reopened);
    expect(reopened.extensions.sprintCatalog).toEqual(saved.extensions.sprintCatalog);
    expect(registerSprintCreation(reopened, 's3', '2026-10-29T09:00:00Z').number).toBe(3);
  });

  it.each([
    { version: 2, lastNumber: 0, entries: [] },
    { version: 1, lastNumber: -1, entries: [] },
    { version: 1, lastNumber: 1, entries: [{ sprintId: 's1', number: 2, createdAt: null }] },
    { version: 1, lastNumber: 1, entries: [{ sprintId: 's1', number: 1, createdAt: 'invalid' }] },
    { version: 1, lastNumber: 2, entries: [{ sprintId: 's1', number: 1, createdAt: null }, { sprintId: 's2', number: 1, createdAt: null }] }
  ])('rejects malformed or unsupported sprint catalog data on import: %j', (sprintCatalog) => {
    const board = createEmptyProjectData('Invalid');
    const input = { ...board, extensions: { sprintCatalog } };
    expect(() => validateBoardData(input)).toThrow(/sprintCatalog/);
    expect(() => serializeBoardDataFromObject(input)).toThrow(/sprintCatalog/);
  });
});
