import { openTableSprintActions, confirmWorkitemChanges, gotoApp, showTimeline, seedPortfolioBoards, readSavedBoard, waitForBoardWrites, portfolioCard, openTaskEditor, renameTaskViaEditor, setTimelineSlider, answerAppMessage, selectTableView,
  installControlledPortfolioWriter, openProjectPicker, selectPortfolioBoard, toggleLanguage, toggleTheme } from '../support/portfolio';
import { test, expect } from '@playwright/test';
import { loadV1Fixture } from '../support/v1Fixtures';

test.describe('timeline', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
  });

  for (const width of [390, 1280]) test(`event filters use themed panels and validate dates at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await seedPortfolioBoards(page, [{ id: 'events', title: 'Events', hasHandle: true,
      tasks: [{ id: 1, title: 'Before', status: 'backlog' }] }], { selectedBoardId: 'events' });
    await renameTaskViaEditor(page, 'Before', 'After');
    await showTimeline(page);
    if (width === 390) {
      await page.locator('#appSettingsBtn').click();
      await page.getByRole('radio', { name: 'Modern' }).check();
      await page.keyboard.press('Escape');
      await toggleTheme(page);
      await page.getByRole('button', { name: 'Filters', exact: true }).click();
    }
    const panel = page.locator('#portfolioTimelinePanel');
    const trigger = panel.getByRole('button', { name: /Event types/ });
    await trigger.press('Enter');
    const menu = page.getByRole('dialog', { name: 'Event types' });
    await expect(menu).toBeInViewport({ ratio: 0.99 });
    await expect(menu).toHaveCSS('background-color', await panel.locator('.timeline-controls').evaluate(el => getComputedStyle(el).backgroundColor));
    const project = menu.getByRole('checkbox', { name: 'Project and settings' });
    await project.check();
    await expect(panel.getByRole('article')).toHaveCount(1);
    await menu.getByRole('checkbox', { name: 'Comments' }).check();
    await expect(trigger).toContainText('2');
    await menu.getByRole('button', { name: 'Reset' }).click();
    await expect(project).not.toBeChecked();
    await expect(panel.getByRole('article')).toHaveCount(2);
    await menu.getByRole('button', { name: 'Done' }).click();
    await expect(trigger).toBeFocused();
    const from = panel.getByLabel('From', { exact: true });
    const through = panel.getByLabel('Through', { exact: true });
    await expect(from).toHaveCSS('border-style', 'solid');
    await expect(from).toHaveCSS('border-width', '1px');
    await from.fill('31022026');
    await through.focus();
    await expect(panel.getByText(/Enter a valid date/)).toBeVisible();
    await from.fill('02012026');
    await through.fill('01012026');
    await expect(panel.getByRole('alert')).toContainText('end date');
    await from.fill('01012026');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(through).toHaveValue('01/01/2026');
    await panel.getByRole('button', { name: 'Clear filters' }).click();
    await expect(through).toHaveValue('');
    await expect(panel.getByRole('article')).toHaveCount(2);
  });

  test('restore retry writes a single event and keeps the selected point in the journal', async ({ page }) => {
    await seedPortfolioBoards(page, [{ id: 'retry', title: 'Retry restore', hasHandle: true,
      tasks: [{ id: 1, title: 'Earlier', status: 'backlog' }] }], { selectedBoardId: 'retry' });
    await renameTaskViaEditor(page, 'Earlier', 'Now');
    await waitForBoardWrites(page);
    await showTimeline(page);
    await installControlledPortfolioWriter(page, { boardId: 'retry', failWrites: 1 });
    await page.locator('.timeline-slider').press('Home');
    await page.locator('[data-action="timeline-restore"]').click();
    await answerAppMessage(page, { button: 'Restore this state' });
    await expect(page.locator('.timeline-preview-banner')).toHaveCount(0);
    await openProjectPicker(page);
    const picker = page.locator('.header-project-picker');
    await expect(picker).toContainText('Save failed');
    await picker.getByRole('button', { name: 'Retry', exact: true }).click();
    await waitForBoardWrites(page);
    await expect(picker).not.toContainText('Save failed');
    const { board, extensions: { timeline } } = await readSavedBoard(page, 'retry');
    expect(board.tasks[0].title).toBe('Earlier');
    expect(timeline.events).toHaveLength(3);
    expect(timeline.events.at(-1)).toMatchObject({ kind: 'board.restored', meta: { fromEventId: timeline.events[0].id, origin: 'manual' } });
  });

  for (const width of [390, 1280]) test(`reader preview follows the selected point through Dashboard and ends on project switch at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = loadV1Fixture('tests/fixtures/manual/us-6');
    await seedPortfolioBoards(page, [
      { id: 'past', title: fixture.board.settings.title, hasHandle: false, tasks: fixture.board.tasks, extensions: fixture.extensions },
      { id: 'other', title: 'Different project', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'past' });
    await showTimeline(page);
    const panel = page.locator('#portfolioTimelinePanel');
    if (width === 390) {
      await panel.getByRole('button', { name: 'Filters', exact: true }).click();
      await expect(panel.locator('.timeline-filters')).toBeVisible();
      await panel.getByRole('button', { name: 'Filters', exact: true }).click();
    }
    await panel.locator('.timeline-event-item').first().locator('.timeline-disclosure').press('Space');
    await expect(panel.locator('.timeline-effect').first()).toBeVisible();
    await panel.locator('.timeline-slider').press('Home');
    await expect(page.locator('[data-action="timeline-restore"]')).toHaveCount(0);
    await page.locator('[data-view-mode="dashboard"]').click();
    await page.locator('.dashboard-range-field').click();
    const end = page.getByLabel('End date', { exact: true });
    await expect(end).toBeDisabled();
    await expect(end).toHaveValue(fixture.extensions.timeline.events[0].at.slice(0, 10).split('-').reverse().join('/'));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Back to Timeline' }).click();
    await expect(panel.locator('.timeline-slider')).toHaveValue('0');
    await page.locator('#appSettingsBtn').click();
    await page.getByRole('radio', { name: 'Modern' }).check();
    await page.keyboard.press('Escape');
    await toggleTheme(page);
    await toggleLanguage(page);
    await expect(page.locator('.timeline-preview-banner')).toContainText('Voltar ao presente');
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await selectPortfolioBoard(page, 'Different project');
    await expect(page.locator('.timeline-preview-banner')).toHaveCount(0);
    await selectPortfolioBoard(page, fixture.board.settings.title);
    await expect(page.locator('.timeline-preview-banner')).toHaveCount(0);
  });

  test('bulk sprint timeline event reconstructs sprint assignments in timeline preview', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
      id: 'alpha',
      hasHandle: true,
      title: 'Alpha',
      tasks: [
        { id: 1, title: 'Task A', status: 'backlog' },
        { id: 2, title: 'Task B', status: 'to-do' }
      ]
    }], { selectedBoardId: 'alpha' });

    await page.locator('[data-view-mode="table"]').click();
    await selectTableView(page, 'unplanned');
    for (const id of [1, 2]) await page.locator(`#workitemsTable [data-task-id="${id}"] input[type="checkbox"]`).check();
    await openTableSprintActions(page);
    await page.locator('#tableCreateSprint').click();
    await page.fill('#roadmapEntityTitle', 'Sprint 12');
    await page.fill('#roadmapEntityStartDate', '01/04/2026');
    await page.fill('#roadmapEntityEndDate', '14/04/2026');
    await page.getByRole('button', { name: 'Save Item' }).click();
  await confirmWorkitemChanges(page);

    await expect(page.locator('#roadmapEntityModal')).toBeHidden();
    // A later edit makes the bulk sprint event (index 1) historical, so the
    // preview below is reconstructed from the timeline rather than live state.
    await page.locator('[data-view-mode="board"]').click();
    await renameTaskViaEditor(page, 'Task A', 'Task A later');
    await waitForBoardWrites(page, 2);

    const saved = await readSavedBoard(page, 'alpha');
    expect(saved.extensions.roadmap.sprints.map((entry: any) => entry.id)).toEqual(['sprint-12']);
    expect(saved.board.tasks.every((task: any) => task.sprintId === 'sprint-12')).toBeTruthy();

    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    // Historical cards on the board only select on click, so read the replayed
    // state from the roadmap view: sprint rows and how many tasks each links.
    const viewMode = (mode: string) => page.locator(`#portfolioViewModeToggle [data-view-mode="${mode}"]`).click();
    const sprintRowsAt = async (index: number) => {
      await viewMode('board');
      await setTimelineSlider(page, index);
      await expect(page.locator('.timeline-preview-banner.active')).toContainText('Historical preview');
      await viewMode('roadmap');
      const rows = page.locator('#portfolioRoadmapView .roadmap-row[data-roadmap-kind="sprint"]');
      const titles = (await rows.locator('.roadmap-row-title').allTextContents()).map((text) => text.trim());
      const usage = await rows.locator('.roadmap-disclosure-btn').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('title')));
      return { titles, usage };
    };

    expect(await sprintRowsAt(0)).toEqual({ titles: [], usage: [] });
    expect(await sprintRowsAt(1)).toEqual({ titles: ['Sprint 12'], usage: ['2 of 2 associated workitems'] });
  });

  test('roadmap timeline replays CRUD changes and cleared refs in historical preview state', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
      id: 'alpha',
      hasHandle: true,
      title: 'Alpha',
      tasks: [{ id: 1, title: 'Task A', status: 'to-do', milestoneId: 'm1' }],
      extensions: {
        roadmap: {
          version: 1,
          milestones: [{ id: 'm1', title: 'Alpha', dueDate: '2026-04-15' }],
          phases: [],
          sprints: []
        }
      }
    }], { selectedBoardId: 'alpha' });

    await page.getByRole('button', { name: 'Roadmap' }).click();
    await page.getByRole('button', { name: 'Add Milestone' }).click();
    await page.locator('#roadmapEntityTitle').fill('Beta');
    await page.locator('#roadmapEntityDate').fill('01/05/2026');
    await page.getByRole('button', { name: 'Save Item' }).click();
  await confirmWorkitemChanges(page);

    await page.locator('.milestone-annotation[data-roadmap-id="beta"]').click();
    await page.locator('#milestoneWorkitemsModal').getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('#roadmapEntityTitle').fill('Beta Renamed');
    await page.getByRole('button', { name: 'Save Item' }).click();
  await confirmWorkitemChanges(page);

    await page.locator('#milestoneWorkitemsModal .modal-close').click();
    await page.locator('.milestone-annotation[data-roadmap-id="m1"]').click();
    await page.locator('#milestoneWorkitemsModal .modal-header .task-transfer-menu > button').click();
    await page.locator('#milestoneWorkitemsModal').getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#appMessageSelection')).toHaveValue('0');
    await answerAppMessage(page, { button: 'Confirm' });

    await expect.poll(async () => (await readSavedBoard(page, 'alpha')).extensions.timeline?.events?.map((event: any) => event.kind))
      .toEqual(['board.baseline', 'roadmap.updated', 'roadmap.updated', 'roadmap.updated']);

    const viewMode = (mode: string) => page.locator(`#portfolioViewModeToggle [data-view-mode="${mode}"]`).click();
    // Moves the timeline to `index`, then reads the replayed state the way a user
    // sees it in the roadmap view: milestone rows and how many tasks each links.
    // Task A is the only task, so the counts show where its milestone ref points.
    const replayedStateAt = async (index: number) => {
      await viewMode('board');
      await setTimelineSlider(page, index);
      await viewMode('roadmap');
      const rows = page.locator('#portfolioRoadmapView .milestone-annotation');
      const titles = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')!.split(' · ')[0]));
      const usage: string[] = [];
      for (let index = 0; index < await rows.count(); index++) {
        await rows.nth(index).click();
        usage.push(String(await page.locator('#milestoneWorkitemsModal tbody tr[data-task-id]').count()));
        await page.locator('#milestoneWorkitemsModal .modal-close').click();
      }
      return { titles, usage };
    };

    await viewMode('board');
    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    expect(await replayedStateAt(1)).toEqual({ titles: ['Alpha', 'Beta'], usage: ['1', '0'] });
    expect(await replayedStateAt(2)).toEqual({ titles: ['Alpha', 'Beta Renamed'], usage: ['1', '0'] });
    expect(await replayedStateAt(3)).toEqual({ titles: ['Beta Renamed'], usage: ['0'] });
  });

  test('task edits create timeline events in extensions.timeline', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'tl1',
        title: 'Timeline Project',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Original title', status: 'backlog' }]
      }
    ], { selectedBoardId: 'tl1' });

    await expect(page.locator('#portfolioTimelinePanel')).toBeHidden();

    await openTaskEditor(page, 'Original title');
    await page.locator('#taskName').fill('Updated title');
    await page.locator('#taskDescription').fill('Updated description');
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const board = { data: JSON.parse(window.__portfolioDiskByBoardId.tl1.text) };
      return {
        timeline: board?.data?.extensions?.timeline || null,
        writes: window.__portfolioTestWrites || []
      };
    });

    expect(result.timeline).toBeTruthy();
    expect(result.timeline.version).toBe(1);
    expect(result.timeline.events.map((event: any) => event.kind)).toEqual(['board.baseline', 'task.updated']);
    expect(result.timeline.events[1].changes.title.before).toBe('Original title');
    expect(result.timeline.events[1].changes.title.after).toBe('Updated title');
    expect(result.timeline.events[1].changes.description.after).toBe('Updated description');
    expect(result.writes.length).toBeGreaterThan(0);
    expect(result.writes.at(-1)!.text).toContain('"timeline"');
    expect(result.writes.at(-1)!.text).toContain('"task.updated"');
  });

  test('task saves keep timeline pinned to latest state', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'tl3',
        title: 'Timeline Latest Project',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Original title', status: 'backlog' }]
      }
    ], { selectedBoardId: 'tl3' });

    await renameTaskViaEditor(page, 'Original title', 'Phase 1');

    // Explicitly select the latest event (index 1 of baseline + one update).
    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();
    await setTimelineSlider(page, 1);
    await page.locator('[data-view-mode="board"]').click();
    await expect(page.getByRole('button', { name: 'Create workitem', exact: true })).toHaveCount(1);

    await renameTaskViaEditor(page, 'Phase 1', 'Phase 2');

    await expect(page.locator('.timeline-preview-banner.active')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create workitem', exact: true })).toHaveCount(1);

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.locator('#taskName').fill('Created from latest');
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#detailTitle')).toHaveText('Created from latest');
    await page.locator('#taskDetailModalCloseBtn').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await expect(page.locator('.timeline-preview-banner.active')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create workitem', exact: true })).toHaveCount(1);
    await expect(portfolioCard(page, 'Created from latest')).toBeVisible();

    await showTimeline(page);
    const sliderRow = page.locator('#portfolioTimelinePanel .timeline-slider-row');
    await expect(sliderRow.getByRole('button', { name: 'Latest' })).toBeVisible();
    await expect(sliderRow.getByRole('button', { name: 'Restore this state' })).toHaveCount(0);

    await expect.poll(async () => (await readSavedBoard(page, 'tl3')).extensions.timeline?.events?.length || 0).toBe(4);
    await expect(page.locator('#portfolioTimelinePanel .timeline-summary-row')).toContainText('Event 4 / 4');
    await expect(page.locator('#portfolioTimelinePanel .timeline-event-item.active')).toHaveAttribute('data-event-index', '3');
  });

  test('timeline slider previews historical state and restore persists it', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'tl2',
        title: 'Timeline Restore Project',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Original title', status: 'backlog' }]
      }
    ], { selectedBoardId: 'tl2' });

    await expect(page.locator('#portfolioTimelinePanel')).toBeHidden();

    await renameTaskViaEditor(page, 'Original title', 'Phase 1');
    await renameTaskViaEditor(page, 'Phase 1', 'Phase 2');

    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    await setTimelineSlider(page, 0);

    await expect(page.locator('.timeline-preview-banner.active')).toContainText('Historical preview');
    await page.locator('[data-view-mode="board"]').click();
    await expect(portfolioCard(page, 'Original title')).toBeVisible();
    await expect(portfolioCard(page, 'Phase 2')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create workitem', exact: true })).toHaveCount(0);

    await page.locator('[data-action="timeline-restore"]').click();
    await answerAppMessage(page, { button: 'Cancel', expectText: /Timeline Restore Project/ });
    await expect(page.locator('.timeline-preview-banner')).toBeVisible();
    await page.locator('[data-action="timeline-restore"]').click();
    await answerAppMessage(page, { button: 'Restore this state' });

    await expect(page.locator('.timeline-preview-banner.active')).toHaveCount(0);
    await expect(portfolioCard(page, 'Original title')).toBeVisible();
    await expect(portfolioCard(page, 'Phase 2')).toHaveCount(0);

    await expect.poll(() => page.evaluate(() => (window.__portfolioTestWrites || []).at(-1)?.text || '')).toContain('"board.restored"');
    const saved = await readSavedBoard(page, 'tl2');
    expect(saved.board.tasks.find((task: any) => task.id === 1)?.title).toBe('Original title');
    expect(saved.extensions.timeline.events.map((event: any) => event.kind)).toEqual(['board.baseline', 'task.updated', 'task.updated', 'board.restored']);
  });

  test('timeline slider supports continuous dragging across multiple events', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'tl4',
        title: 'Timeline Drag Project',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Phase 0', status: 'backlog' }]
      }
    ], { selectedBoardId: 'tl4' });

    let previousTitle = 'Phase 0';
    for (const title of ['Phase 1', 'Phase 2', 'Phase 3']) {
      await renameTaskViaEditor(page, previousTitle, title);
      previousTitle = title;
    }

    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    const slider = page.locator('#portfolioTimelinePanel .timeline-slider');
    const box = await slider.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width - 4, box!.y + (box!.height / 2));
    await page.mouse.down();
    await page.mouse.move(box!.x + 4, box!.y + (box!.height / 2), { steps: 20 });

    const panel = page.locator('#portfolioTimelinePanel');
    const activeEvent = panel.locator('.timeline-event-item.active');
    await expect(activeEvent).toHaveAttribute('data-event-index', '0');
    await expect(panel.locator('.timeline-summary-row')).toContainText('Event 1 / 4');
    const activeSummary = (await activeEvent.locator('.timeline-event-summary').textContent())!.trim();
    await expect(panel.locator('.timeline-event-detail-title')).toHaveText(activeSummary);

    await page.mouse.up();

    await expect(activeEvent).toHaveAttribute('data-event-index', '0');
    await page.locator('[data-view-mode="board"]').click();
    await expect(portfolioCard(page, 'Phase 0')).toBeVisible();
    await expect(portfolioCard(page, 'Phase 3')).toHaveCount(0);
  });

  test('clicking a timeline event preserves the event list scroll position', async ({ page }) => {
    // 24 real edits build a timeline long enough for the event list to scroll.
    test.setTimeout(90_000);
    await seedPortfolioBoards(page, [
      {
        id: 'tl4',
        title: 'Timeline Scroll Project',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Original title', status: 'backlog' }]
      }
    ], { selectedBoardId: 'tl4' });

    let previousTitle = 'Original title';
    for (let index = 1; index <= 24; index += 1) {
      const nextTitle = `Phase ${index}`;
      await renameTaskViaEditor(page, previousTitle, nextTitle);
      previousTitle = nextTitle;
    }

    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    const result = await page.evaluate(async () => {
      const list = document.querySelector('#portfolioTimelinePanel .timeline-event-list');
      if (!list) {
        throw new Error('Timeline event list not found.');
      }

      list.scrollTop = Math.max(0, list.scrollHeight - list.clientHeight - 48);
      const target = Array.from(list.querySelectorAll('.timeline-event-item')).find((button) => (
        (button as HTMLElement).offsetTop >= list.scrollTop
        && (button as HTMLElement).offsetTop + (button as HTMLElement).offsetHeight <= list.scrollTop + list.clientHeight
        && !button.classList.contains('active')
      ));

      if (!target) {
        throw new Error('No visible timeline event item available for click.');
      }

      const beforeScrollTop = list.scrollTop;
      const targetIndex = Number((target as HTMLElement).dataset.eventIndex);
      target.querySelector<HTMLButtonElement>('[data-action="timeline-select-event"]')!.click();

      await new Promise(requestAnimationFrame);
      const nextList = document.querySelector('#portfolioTimelinePanel .timeline-event-list');
      const activeItem = document.querySelector('#portfolioTimelinePanel .timeline-event-item.active');
      return {
        beforeScrollTop,
        afterScrollTop: nextList ? nextList.scrollTop : null,
        targetIndex,
        selectedIndex: activeItem ? Number((activeItem as HTMLElement).dataset.eventIndex) : null
      };
    });

    expect(result.selectedIndex).toBe(result.targetIndex);
    expect(Math.abs((result.afterScrollTop ?? 0) - result.beforeScrollTop)).toBeLessThanOrEqual(1);
  });

  test('timeline panel follows the published historical selection', async ({ page }) => {
    await seedPortfolioBoards(page, [{
      id: 'timeline-react',
      title: 'React Timeline',
      hasHandle: true,
      tasks: [{ id: 1, title: 'Original title', status: 'backlog' }]
    }], { selectedBoardId: 'timeline-react' });

    await renameTaskViaEditor(page, 'Original title', 'Phase 1');
    await renameTaskViaEditor(page, 'Phase 1', 'Phase 2');
    await showTimeline(page);
    await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();

    await setTimelineSlider(page, 0);
    const panel = page.locator('#portfolioTimelinePanel');
    await expect(page.locator('.timeline-preview-banner.active')).toContainText('Historical preview');
    await expect(panel.locator('.timeline-summary-row')).toContainText('Event 1 / 3');
    await expect(panel.locator('.timeline-event-item.active')).toHaveAttribute('data-event-index', '0');
    await expect(panel.locator('.timeline-event-detail-title')).toHaveText('Baseline snapshot created');
    await expect(page.locator('[data-action="timeline-restore"]')).toBeVisible();

    await panel.locator('[data-action="timeline-latest"]').click();
    await expect(page.locator('.timeline-preview-banner.active')).toHaveCount(0);
    await expect(panel.locator('.timeline-summary-row')).toContainText('Event 3 / 3');
    await expect(panel.locator('.timeline-event-item.active')).toHaveAttribute('data-event-index', '2');
    await expect(panel.locator('.timeline-event-detail-title')).toContainText('Task updated: Phase 2');
  });
});
