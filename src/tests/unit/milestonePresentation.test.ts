import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateBoardData } from '../../src/domain/board';
import { serializeBoardDataFromObject } from '../../src/domain/serialize';
import { normalizeRoadmapExtension } from '../../src/domain/roadmap';
import { layoutMilestones, MILESTONE_MARKER_WIDTH, MILESTONE_COLORS, milestoneColor, nextMilestoneColor } from '../../src/domain/milestonePresentation';

describe('milestone colours and compatibility', () => {
    it.each([1, 2, 3, 4])('rejects legacy roadmap version %i', (version) => {
        const board = JSON.parse(readFileSync('tests/fixtures/manual/us-5.board.json', 'utf8'));
        board.extensions.roadmap.version = version;
        expect(normalizeRoadmapExtension(board.extensions.roadmap)).toBeNull();
    });
    it('round-trips the coloured board and rejects unsupported colours', () => {
        const board = JSON.parse(readFileSync('tests/fixtures/manual/us-5.board.json', 'utf8'));
        const saved = serializeBoardDataFromObject(board); validateBoardData(saved);
        expect(serializeBoardDataFromObject(saved).extensions.roadmap).toEqual(normalizeRoadmapExtension(board.extensions.roadmap));
        board.extensions.roadmap.milestones[0].color = 'invalid';
        expect(normalizeRoadmapExtension(board.extensions.roadmap)).toBeNull();
    });
    it('suggests an unused colour, honours repeats, and handles an exhausted palette and legacy colours', () => {
        const items = MILESTONE_COLORS.map((color, index) => ({ id: `${index}`, title: `${index}`, color }));
        expect(nextMilestoneColor(items.slice(0, 3))).toBe(MILESTONE_COLORS[3]);
        expect(nextMilestoneColor(items)).toBe(MILESTONE_COLORS[0]);
        expect(nextMilestoneColor([{ id: 'old', title: 'Old' }])).toBe(MILESTONE_COLORS[1]);
        expect(milestoneColor({ ...items[1], color: MILESTONE_COLORS[0] }, 1)).toBe(MILESTONE_COLORS[0]);
    });
});

describe('milestone annotation packing', () => {
    it('uses one lane for separated diamonds and adds lanes only for collisions', () => {
        expect(layoutMilestones([0, 20, 40, 60, 80, 100], 640).map(item => item.lane)).toEqual([0, 0, 0, 0, 0, 0]);
        expect(layoutMilestones([50, 50, 50], 640).map(item => item.lane)).toEqual([0, 1, 2]);
    });
    it.each([640, 960, 1280])('keeps same-day and adjacent diamonds apart at width %i', (width) => {
        const positions = [0, 1, 20, 21, 50, 51, 76, 77, 100, 100];
        const layout = layoutMilestones(positions, width);
        const boxes = layout.map((item, index) => ({ ...item, start: positions[index] * width / 100 - MILESTONE_MARKER_WIDTH / 2, end: positions[index] * width / 100 + MILESTONE_MARKER_WIDTH / 2 }));
        boxes.forEach((box, index) => {
            expect(box.start).toBeGreaterThanOrEqual(-MILESTONE_MARKER_WIDTH / 2); expect(box.end).toBeLessThanOrEqual(width + MILESTONE_MARKER_WIDTH / 2);
            boxes.slice(index + 1).filter((other) => other.lane === box.lane).forEach((other) => expect(box.end + 6 <= other.start || other.end + 6 <= box.start).toBe(true));
        });
    });
});
