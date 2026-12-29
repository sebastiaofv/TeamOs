import { test, expect } from '@playwright/test';
import {
  answerAppMessage,
  gotoApp,
  installControlledPortfolioWriter,
  openProjectPicker,
  portfolioCard,
  seedPortfolioBoards,
} from '../support/portfolio';

test.describe('design system & UX refinements (US-47)', () => {
  test('F25: transfer review requires explicit decision per association and shows removal summary', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [
      {
        id: 'src',
        title: 'Source Project',
        hasHandle: true,
        extensions: { project: { version: 1, id: 'src', productName: 'Core', acronym: 'SRCP', description: '', status: 'active', members: [{ id: 'm1', name: 'Ana' }, { id: 'm2', name: 'ExternalOnly' }], tags: ['frontend', 'legacy-tag'] } },
        tasks: [{ id: 1, title: 'Transfer me', status: 'backlog', assignees: ['ExternalOnly'], assigneeIds: ['m2'], responsible: 'ExternalOnly', responsibleId: 'm2', tags: ['legacy-tag'] }],
      },
      {
        id: 'dst',
        title: 'Target Project',
        hasHandle: true,
        extensions: { project: { version: 1, id: 'dst', productName: 'Core', acronym: 'DSTP', description: '', status: 'active', members: [{ id: 'm1', name: 'Ana' }], tags: ['frontend'] } },
        tasks: [],
      },
    ], { selectedBoardId: 'src' });

    await portfolioCard(page, 'Transfer me').click();
    await page.locator('#taskDetailModal').getByLabel('Task actions', { exact: true }).click();
    await page.locator('#taskDetailModal').getByRole('menuitem', { name: 'Move to project…', exact: true }).click();
    await page.locator('#appMessageSelection').selectOption({ label: 'Target Project' });
    await page.locator('#appMessageConfirmBtn').click();

    const modal = page.locator('#appMessageModal');
    await expect(modal).toBeVisible();
    // Unmatched person and tag must start unselected, never pre-selected to remove.
    const memberSelect = modal.locator('select[data-field="member-0"]');
    const tagSelect = modal.locator('select[data-field="tag-0"]');
    await expect(memberSelect).toHaveValue('');
    await expect(tagSelect).toHaveValue('');
    await expect(modal.locator('#appMessageConfirmBtn')).toBeDisabled();
    await expect(modal.locator('#appMessageConfirmBtn')).toHaveText('Move to Target Project');

    await memberSelect.selectOption('__remove__');
    await tagSelect.selectOption('__remove__');
    await expect(modal.locator('.transfer-summary-removals')).toContainText(/2/);
    await expect(modal.locator('#appMessageConfirmBtn')).toBeEnabled();
    await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  test('F3: dirty task editor confirms before discarding on Escape, Keep editing preserves draft', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p1', title: 'Alpha', hasHandle: true, tasks: [] }], { selectedBoardId: 'p1' });

    // Clean editor closes immediately on Escape
    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#taskModal')).toHaveCount(0);

    // Dirty editor prompts and Keep editing keeps the draft intact
    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Important unsaved task');
    await page.keyboard.press('Escape');
    await expect(page.locator('#appMessageModal')).toContainText('Discard unsaved changes?');
    await answerAppMessage(page, { button: 'Keep editing' });
    await expect(page.locator('#taskModal')).toBeVisible();
    await expect(page.locator('#taskName')).toHaveValue('Important unsaved task');

    // Escape + Discard changes closes without saving
    await page.keyboard.press('Escape');
    await answerAppMessage(page, { button: 'Discard changes' });
    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('.portfolio-task-card')).toHaveCount(0);
  });

  test('F2 & F26: failed save stays visible in All projects and protects Close project', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Alpha', hasHandle: true, tasks: [{ id: 1, title: 'Card A', status: 'backlog' }] },
      { id: 'p2', title: 'Beta', hasHandle: true, tasks: [{ id: 1, title: 'Card B', status: 'backlog' }] },
    ], { selectedBoardId: 'p1' });
    await installControlledPortfolioWriter(page, { boardId: 'p1', failWrites: 1 });

    await portfolioCard(page, 'Card A').locator('.task-title').click();
    await page.locator('#detailStatusInput').selectOption('to-do');
    await expect(page.locator('#taskDetailModal .detail-save-status')).toContainText(/failed|not saved/i);
    await page.locator('#taskDetailModalCloseBtn').click();

    // Switch to All projects: global attention indicator stays visible
    await openProjectPicker(page);
    await page.locator('#portfolioBoardsChips').getByRole('button', { name: 'All projects', exact: true }).click();
    await expect(page.locator('.header-attention-pill')).toBeVisible();

    // Opening picker shows attention list and closing Alpha warns instead of closing silently
    await page.locator('.header-attention-pill').click();
    await expect(page.locator('.project-picker-attention')).toContainText('Alpha');
    await page.locator('#portfolioBoardsChips .portfolio-chip').filter({ hasText: 'Alpha' }).locator('[data-action="remove-board"]').click();
    await expect(page.locator('#appMessageModal')).toContainText(/Alpha/);
    await expect(page.locator('#appMessageModal')).toContainText(/disk/i);
    await expect(page.locator('#appMessageModal').getByRole('button', { name: 'Retry save', exact: true })).toBeVisible();
    await expect(page.locator('#appMessageModal').getByRole('button', { name: 'Close without saving', exact: true })).toBeVisible();
    await answerAppMessage(page, { button: 'Cancel' });
    await expect(page.locator('.header-attention-pill')).toBeVisible();
  });

  test('F7: Planner Day, Week and Calendar never show multiple active modes simultaneously', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p1', title: 'Alpha', hasHandle: true, tasks: [{ id: 1, title: 'Plan me', status: 'to-do' }] }], { selectedBoardId: 'p1' });

    await page.locator('[data-view-mode="planner"]').click();
    const modes = page.locator('.planner-mode-toggle button[aria-pressed="true"]');
    await expect(modes).toHaveCount(1);

    await page.locator('.planner-mode-toggle').getByRole('button', { name: 'Week', exact: true }).click();
    await expect(modes).toHaveCount(1);

    await page.locator('.planner-mode-toggle').getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(modes).toHaveCount(1);
    await expect(page.locator('.planner-mode-toggle').getByRole('button', { name: 'Day', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.planner-mode-toggle').getByRole('button', { name: 'Calendar', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('F6: mobile Roadmap keeps Finish Sprint unclipped and touch-sized at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
      id: 'p1',
      title: 'Mobile Roadmap',
      hasHandle: true,
      tasks: [{ id: 1, title: 'Sprint item', status: 'doing', sprintId: 's1' }],
      extensions: {
        roadmap: {
          version: 5,
          phases: [],
          milestones: [],
          sprints: [{ id: 's1', title: 'Sprint 14 - Checkout Mobile Polish', startDate: '2026-10-01', endDate: '2026-10-14', status: 'active' }],
        },
      },
    }], { selectedBoardId: 'p1' });

    await page.locator('[data-view-mode="roadmap"]').click();
    const finishBtn = page.getByRole('button', { name: 'Finish Sprint', exact: true });
    await expect(finishBtn).toBeVisible();
    const box = await finishBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});
