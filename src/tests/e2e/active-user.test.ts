import { test, expect } from '@playwright/test';
import {
  gotoApp,
  seedPortfolioBoards,
  selectPortfolioBoard,
  openProjectPicker,
  portfolioCard,
  readSavedBoard,
  waitForBoardWrites,
  mockNewProjectFlow
} from '../support/portfolio';

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
});

test('propagates Active User across loaded projects, stays visible in All, and auto-enters Reader Mode on read-only mismatches', async ({ page }) => {
  await expect(page.locator('#activeUserBtn')).toHaveCount(0);

  await seedPortfolioBoards(page, [{
    id: 'p1',
    title: 'Alpha',
    hasHandle: true,
    members: ['Ana', 'Vicente'],
    tasks: [{ id: 1, title: 'Alpha task', status: 'to-do' }]
  }], { identify: false });

  const identity = page.locator('#projectIdentityModal');
  await expect(identity).toBeVisible();
  await identity.getByRole('combobox').selectOption('Vicente');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  // Header shows Active User even in All view.
  await expect(page.locator('#activeUserBtn')).toBeVisible();
  await expect(page.locator('#activeUserBtn')).toContainText('Vicente');

  // Subsequent project with matching member (different case) links automatically without prompting.
  await seedPortfolioBoards(page, [{
    id: 'p2',
    title: 'Beta',
    hasHandle: true,
    members: ['Bruno', 'vicente'],
    tasks: [{ id: 1, title: 'Beta task', status: 'to-do' }]
  }], { identify: false });
  await expect(identity).toHaveCount(0);

  // Subsequent read-only project without Vicente auto-enters Reader Mode without prompting.
  await seedPortfolioBoards(page, [{
    id: 'ro',
    title: 'Archive',
    hasHandle: false,
    members: ['Carla'],
    tasks: [{ id: 1, title: 'Archive task', status: 'to-do' }]
  }], { identify: false });
  await expect(identity).toHaveCount(0);

  // Popover shows "Working as" and deduplicated members across loaded projects.
  await page.locator('#activeUserBtn').click();
  const panel = page.locator('#activeUserPanel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Working as');
  await expect(panel.locator('.active-user-option')).toHaveText(['ANAna', 'BRBruno', 'CACarla', 'VIVicente']);
  await expect(panel.locator('.active-user-option.active')).toContainText('Vicente');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('handles missing member in subsequent writable projects: create, link differently-spelled member, or Reader Mode with later join', async ({ page }) => {
  await seedPortfolioBoards(page, [{
    id: 'p1',
    title: 'Alpha',
    hasHandle: true,
    members: ['Vicente'],
    tasks: [{ id: 1, title: 'Alpha task', status: 'to-do' }]
  }], { identify: false });

  const identity = page.locator('#projectIdentityModal');
  await identity.getByRole('combobox').selectOption('Vicente');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  // 1) Missing member -> Create "Vicente" in Beta
  await seedPortfolioBoards(page, [{
    id: 'p2',
    title: 'Beta',
    hasHandle: true,
    members: ['Ana'],
    tasks: [{ id: 1, title: 'Beta task', status: 'to-do' }]
  }], { identify: false });
  await expect(identity).toBeVisible();
  await expect(identity).toHaveAttribute('data-identity-mode', 'missing-member');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);
  await waitForBoardWrites(page);
  const savedBeta = await readSavedBoard(page, 'p2');
  expect(savedBeta.extensions.project.members.map((m: { name: string }) => m.name)).toContain('Vicente');

  // 2) Missing member -> Link to existing "Vicente Silva" in Gamma
  await seedPortfolioBoards(page, [{
    id: 'p3',
    title: 'Gamma',
    hasHandle: true,
    members: ['Rui', 'Vicente Silva'],
    tasks: [{ id: 1, title: 'Gamma task', status: 'to-do' }]
  }], { identify: false });
  await expect(identity).toBeVisible();
  await expect(identity.locator('.identity-suggestion')).toContainText('Vicente Silva');
  await expect(identity.locator('input[value="create"]')).toBeChecked();
  await identity.getByRole('radio', { name: /Link to an existing project member/ }).check();
  await expect(identity.locator('#projectIdentityMember option:checked')).toHaveText('Vicente Silva');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  await selectPortfolioBoard(page, 'Gamma');
  await expect(page.locator('#activeUserBtn')).toContainText('Vicente');
  await page.locator('#activeUserBtn').click();
  await expect(page.locator('#activeUserPanel')).toContainText('In this project: Vicente Silva');
  await page.keyboard.press('Escape');
  await page.getByRole('checkbox', { name: 'Active Sprints only' }).uncheck();
  await portfolioCard(page, 'Gamma task').click();
  await page.getByRole('tab', { name: 'Comments', exact: true }).click();
  await expect(page.locator('.comment-posting-as')).toContainText('Vicente Silva');
  await page.locator('#taskDetailModalCloseBtn').click();

  // 3) Missing member -> Continue in Reader Mode in Delta, verify read-only, then join later
  await seedPortfolioBoards(page, [{
    id: 'p4',
    title: 'Delta',
    hasHandle: true,
    members: ['Marta'],
    tasks: [{ id: 1, title: 'Delta task', status: 'to-do' }]
  }], { identify: false });
  await expect(identity).toBeVisible();
  await identity.getByRole('radio', { name: /Continue in Reader mode/ }).check();
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  await selectPortfolioBoard(page, 'Delta');
  await expect(page.locator('.portfolio-reader-notice')).toBeVisible();
  await expect(page.locator('.portfolio-reader-notice')).toContainText('Reader mode');
  await expect(page.locator('#portfolioAddTaskBtn')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Active Sprints only' }).uncheck();
  await portfolioCard(page, 'Delta task').click();
  await page.getByRole('tab', { name: 'Comments', exact: true }).click();
  await expect(page.locator('.comment-posting-as')).toHaveCount(0);
  await page.getByRole('tab', { name: /^Attachments/ }).click();
  await expect(page.locator('#taskAttachmentsAddBtn')).toHaveCount(0);
  await page.locator('#taskDetailModalCloseBtn').click();
  expect(await page.evaluate(() => window.__portfolioTestWrites)).toEqual([]);

  // Join project via the Reader Mode banner button -> creates Vicente and restores editability
  await page.locator('.portfolio-reader-notice').getByRole('button', { name: 'Join this project', exact: true }).click();
  await expect(identity).toBeVisible();
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);
  await waitForBoardWrites(page);
  await expect(page.locator('.portfolio-reader-notice')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Active Sprints only' }).uncheck();
  await portfolioCard(page, 'Delta task').click();
  await page.getByRole('tab', { name: 'Comments', exact: true }).click();
  await expect(page.locator('.comment-posting-as')).toContainText('Vicente');
});

test('switches Active User from header, keeps Active User when all projects close, and pre-populates New Project', async ({ page }) => {
  await seedPortfolioBoards(page, [
    { id: 'p1', title: 'Alpha', hasHandle: true, members: ['Ana', 'Vicente'], tasks: [{ id: 1, title: 'Task 1', status: 'to-do' }] },
    { id: 'p2', title: 'Beta', hasHandle: true, members: ['Vicente'], tasks: [{ id: 1, title: 'Task 2', status: 'to-do' }] }
  ], { identify: false });

  // Single initial dialog with union of members from both boards.
  const identity = page.locator('#projectIdentityModal');
  await expect(identity).toBeVisible();
  await identity.getByRole('combobox').selectOption('Vicente');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  // Switch Active User to Ana: Alpha matches automatically, Beta prompts for missing member.
  await page.locator('#activeUserBtn').click();
  await page.locator('#activeUserPanel .active-user-option').filter({ hasText: 'Ana' }).click();
  await expect(page.locator('#activeUserBtn')).toContainText('Ana');
  await expect(identity).toBeVisible();
  await expect(identity).toContainText('Beta');
  await identity.getByRole('radio', { name: /Continue in Reader mode/ }).check();
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  // New Project pre-populates Ana in members list.
  await mockNewProjectFlow(page, { fileName: 'fresh.board.json' });
  await page.locator('#newProjectBtn').click();
  await expect(page.locator('#projectSettingsModal')).toBeVisible();
  await expect(page.locator('#projectSettingsModal input[value="Ana"]')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // Remove both projects: Active User stays in header for the session.
  await openProjectPicker(page);
  await page.locator('.portfolio-chip').filter({ hasText: 'Alpha' }).getByRole('button', { name: 'Remove project' }).click();
  await openProjectPicker(page);
  await page.locator('.portfolio-chip').filter({ hasText: 'Beta' }).getByRole('button', { name: 'Remove project' }).click();
  await expect(page.locator('#portfolioEmptyState')).toBeVisible();
  await expect(page.locator('#activeUserBtn')).toContainText('Ana');
});

test('enters Reader Mode silently for an empty read-only project and compacts the header button on mobile', async ({ page }) => {
  await seedPortfolioBoards(page, [{
    id: 'ro-empty',
    title: 'Empty RO',
    hasHandle: false,
    members: [],
    tasks: [{ id: 1, title: 'Read only item', status: 'to-do' }]
  }], { identify: false });

  // No blocking dialog and no Active User set.
  await expect(page.locator('#projectIdentityModal')).toHaveCount(0);
  await expect(page.locator('#activeUserBtn')).toHaveCount(0);

  // Opening a writable project afterwards prompts normally.
  await seedPortfolioBoards(page, [{
    id: 'p1',
    title: 'Writable',
    hasHandle: true,
    members: ['Rui'],
    tasks: [{ id: 1, title: 'Editable item', status: 'to-do' }]
  }], { identify: false });
  const identity = page.locator('#projectIdentityModal');
  await expect(identity).toBeVisible();
  await identity.getByRole('combobox').selectOption('Rui');
  await identity.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(identity).toHaveCount(0);

  // Mobile viewport compacts trigger label while keeping icon button visible and clickable.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#activeUserBtn')).toBeVisible();
  await expect(page.locator('#activeUserBtn .active-user-name')).toBeHidden();
  await page.locator('#activeUserBtn').click();
  await expect(page.locator('#activeUserPanel')).toBeVisible();
  await expect(page.locator('#activeUserPanel')).toContainText('Rui');
});

test('asks project by project before adding a new name and resets identity on reload', async ({ page }) => {
  await seedPortfolioBoards(page, [
    { id: 'a', title: 'Alpha', hasHandle: true, members: ['Rui'] },
    { id: 'b', title: 'Beta', hasHandle: true, members: ['rui', 'Ana'] }
  ], { identify: false });
  const modal = page.locator('#projectIdentityModal');
  await expect(modal.locator('option')).toHaveText(['Select a member', 'Rui', 'Ana', 'Create a member']);
  await modal.locator('select').selectOption('@new');
  await modal.locator('#projectIdentityName').fill(' Sara ');
  await modal.locator('button').click();
  await expect(modal.locator('h2')).toContainText('Alpha');
  expect(await page.evaluate(() => window.__portfolioTestWrites)).toEqual([]);
  await modal.locator('button').click();
  await expect(modal.locator('h2')).toContainText('Beta');
  await modal.locator('input[value="reader"]').check();
  await modal.locator('button').click();
  await waitForBoardWrites(page);
  expect((await readSavedBoard(page, 'a')).extensions.project.members).toMatchObject([{ name: 'Rui' }, { name: 'Sara' }]);
  expect((await readSavedBoard(page, 'b')).extensions.project.members).toHaveLength(2);
  await expect(page.locator('#activeUserBtn')).toContainText('Sara');
  await page.reload();
  await expect(page.locator('#portfolioEmptyState')).toBeVisible();
  await expect(page.locator('#activeUserBtn')).toHaveCount(0);
});

test('read-only consultation never sets a session name and the header accepts another name', async ({ page }) => {
  await seedPortfolioBoards(page, [{ id: 'ro', title: 'Archive', hasHandle: false, members: ['Ana'] }], { identify: false });
  const modal = page.locator('#projectIdentityModal');
  await modal.locator('select').selectOption('@reader');
  await modal.locator('button').click();
  await expect(page.locator('#activeUserBtn')).toHaveCount(0);
  await seedPortfolioBoards(page, [{ id: 'a', title: 'Atlas', hasHandle: true, members: ['Rui'] }], { identify: false });
  await modal.locator('select').selectOption('Rui');
  await modal.locator('button').click();
  await page.locator('#activeUserBtn').click();
  await page.locator('.active-user-other-btn').click();
  await page.locator('#activeUserCustomName').fill('Marta');
  await page.locator('#activeUserCustomName').press('Enter');
  await expect(page.locator('#activeUserBtn')).toContainText('Marta');
  await expect(modal).toHaveCount(0);
  await waitForBoardWrites(page);
  expect((await readSavedBoard(page, 'a')).extensions.project.members).toMatchObject([{ name: 'Rui' }, { name: 'Marta' }]);
  await selectPortfolioBoard(page, 'Archive');
  await page.locator('#activeUserBtn').click();
  await expect(page.locator('#activeUserPanel')).toContainText('Reader mode');
  await expect(page.locator('.active-user-join-btn')).toHaveCount(0);
});
