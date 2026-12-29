import { test, expect, type Page } from '@playwright/test';

import { gotoApp, seedPortfolioBoards, readSavedBoard, waitForBoardWrites, showTimeline, setTimelineSlider, portfolioCard, closeDialogBy, expectProjectCount, openTaskEditor, answerAppMessage, dragWithMouse, openProjectSettingsFromPicker } from '../support/portfolio';

test.describe('task editor', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
  });

  test('task form enforces blocker reason and attachment hard size', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Blocked task');
    await page.locator('#taskBlocked').check();
    await page.locator('#taskModal .btn-primary').click();

    await answerAppMessage(page, { expectText: 'Blocked tasks require a blocker reason.' });
    await expect(page.locator('#taskModal')).toBeVisible();
    await expect(page.locator('#taskBlockerReason')).toBeFocused();

    await page.locator('#taskBlockerReason').fill('Waiting');
    await page.locator('#taskModalSaveBtn').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await page.setInputFiles('#taskAttachmentsInput', {
      name: 'huge.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc((10 * 1024 * 1024) + 1)
    });

    await expect(page.locator('#taskAttachmentsWarnings')).toContainText('huge.bin exceeds the 10 MB limit.');
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(0);
  });

  test('blocked tasks require a blocker reason before save', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Blocked task');
    await page.locator('#taskBlocked').check();
    await page.locator('#taskModal .btn-primary').click();

    await answerAppMessage(page, { expectText: 'Blocked tasks require a blocker reason' });
    await expect(page.locator('#taskModal')).toBeVisible();

    const taskCount = await page.evaluate(() => JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.length);
    expect(taskCount).toBe(0);
  });

  test('task editor separates content from properties and groups blocked fields together', async ({ page }) => {
    await seedPortfolioBoards(page, [{ id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }], { selectedBoardId: 'p1' });
    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    const main = page.locator('#taskForm .workitem-main');
    const sidebar = page.locator('#taskForm .workitem-sidebar');
    await expect(main.locator('#taskName')).toBeVisible();
    await expect(main.locator('#taskDescription')).toBeVisible();
    await expect(sidebar.locator('#taskBlocked')).toBeVisible();
    expect(await sidebar.locator('#taskBlocked').evaluate((node) => Boolean(node.closest('.workitem-property-group')?.querySelector('#taskBlockerReason')))).toBe(true);
    const content = await main.boundingBox(), properties = await sidebar.boundingBox();
    expect(content!.x + content!.width).toBeLessThanOrEqual(properties!.x);
  });

  test('participants save in details while cards emphasize their blocker', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, members: ['Alex', 'Sam'], tasks: [] }
    ], { selectedBoardId: 'p1' });

    const assigneeAddButton = page.locator('#taskAssigneeEditor').getByRole('button', { name: 'Add' });
    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Investigate deploy issue');
    await page.locator('#taskAssigneeNewItem').selectOption('Alex');
    await assigneeAddButton.click();
    await page.locator('#taskAssigneeNewItem').selectOption('Sam');
    await assigneeAddButton.click();
    await page.locator('#taskBlocked').check();
    await page.locator('#taskBlockerReason').fill('Waiting for staging access');
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    const backlogColumn = page.locator('#portfolio-backlog-column');
    await expect(backlogColumn).toContainText('Investigate deploy issue');
    await expect(backlogColumn.locator('.task-card-owner select')).toContainText('Alex');
    await expect(backlogColumn.locator('select')).toContainText('Sam');
    await expect(backlogColumn.locator('.task-card-blocker')).toHaveCount(0);

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((t: any) => t.title === 'Investigate deploy issue');
      const writes = window.__portfolioTestWrites || [];
      const savedPayload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const savedTask = savedPayload?.board?.tasks?.find((t: any) => t.title === 'Investigate deploy issue');
      return {
        task: task ? { assignees: task.assignees, blocked: task.blocked, blockerReason: task.blockerReason } : null,
        savedTask: savedTask ? { assignees: savedTask.assignees, blocked: savedTask.blocked, blockerReason: savedTask.blockerReason } : null
      };
    });

    expect(result.task).toEqual({
      assignees: ['Alex', 'Sam'],
      blocked: true,
      blockerReason: 'Waiting for staging access'
    });
    expect(result.savedTask).toEqual({
      assignees: ['Alex', 'Sam'],
      blocked: true,
      blockerReason: 'Waiting for staging access'
    });
    await expect(page.locator('#detailTitle')).toHaveText('Investigate deploy issue');
    await expect(page.locator('#taskAssigneeItems')).toContainText('Alex');
    await expect(page.locator('#taskAssigneeItems')).toContainText('Sam');
  });

  test('assignee editor suggests board assignees and excludes ones already added', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [
          { id: 1, title: 'Task A', status: 'backlog', assignees: ['Alex'] },
          { id: 2, title: 'Task B', status: 'backlog', assignees: ['Sam'] }
        ]
      }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();

    let options = await page.locator('#taskAssigneeNewItem option').evaluateAll((items) => items.map((item) => (item as HTMLOptionElement).value).filter(Boolean));
    expect(options).toEqual(['Alex', 'Sam']);

    await page.locator('#taskAssigneeNewItem').selectOption('Alex');
    await page.locator('#taskAssigneeAddBtn').click();
    await expect(page.locator('#taskAssigneeItems .assignee-editor-row')).toHaveCount(1);

    options = await page.locator('#taskAssigneeNewItem option').evaluateAll((items) => items.map((item) => (item as HTMLOptionElement).value).filter(Boolean));
    expect(options).toEqual(['Sam']);

    await expect(page.locator('#taskAssigneeNewItem option[value="Alex"]')).toHaveCount(0);
    await expect(page.locator('#taskAssigneeAddBtn')).toBeDisabled();
    await expect(page.locator('#taskAssigneeItems .assignee-editor-row')).toHaveCount(1);
  });

  test('assignee editor selects curated replacements and removes existing assignees before save', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [
          { id: 1, title: 'Task A', status: 'backlog', assignees: ['Alex', 'Sam'] }
        ], members: ['Alex', 'Sam', 'Jamie']
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Task A');

    const rows = page.locator('#taskAssigneeItems .assignee-editor-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.locator('input')).toHaveCount(0);
    await rows.nth(0).getByRole('button', { name: 'Remove participant' }).click();
    await rows.nth(0).getByRole('button', { name: 'Remove participant' }).click();
    await page.locator('#taskAssigneeNewItem').selectOption('Jamie');
    await page.locator('#taskAssigneeAddBtn').click();

    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((entry: any) => entry.id === 1);
      const writes = window.__portfolioTestWrites || [];
      const savedPayload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const savedTask = savedPayload?.board?.tasks?.find((entry: any) => entry.id === 1);
      return {
        taskAssignees: task?.assignees || [],
        savedAssignees: savedTask?.assignees || []
      };
    });

    expect(result.taskAssignees).toEqual(['Jamie']);
    expect(result.savedAssignees).toEqual(['Jamie']);
    await expect(portfolioCard(page, 'Task A').locator('.task-tag-assignee')).toHaveCount(0);
    await expect(portfolioCard(page, 'Task A').locator('.task-card-owner select')).toContainText('Sam');
  });

  test('tags can be added on task create and remain in details without cluttering cards', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tags: ['bug', 'urgent'], tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Tagged task');
    await page.locator('#taskTagNewItem').selectOption('bug');
    await page.locator('#taskTagAddBtn').click();
    await page.locator('#taskTagNewItem').selectOption('urgent');
    await page.locator('#taskTagAddBtn').click();
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    const card = portfolioCard(page, 'Tagged task');
    await expect(card.locator('.task-tag-label')).toHaveCount(0);

    await expect(page.locator('#detailTitle')).toHaveText('Tagged task');
    await expect(page.locator('#taskTagItems')).toContainText('bug');
    await expect(page.locator('#taskTagItems')).toContainText('urgent');

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((t: any) => t.title === 'Tagged task');
      const writes = window.__portfolioTestWrites || [];
      const savedPayload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const savedTask = savedPayload?.board?.tasks?.find((t: any) => t.title === 'Tagged task');
      return {
        taskTags: task?.tags || [],
        savedTags: savedTask?.tags || []
      };
    });

    expect(result.taskTags).toEqual(['bug', 'urgent']);
    expect(result.savedTags).toEqual(['bug', 'urgent']);
  });

  test('tag editor prevents selecting duplicate curated tags', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tags: ['bug'], tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Dedup task');
    await page.locator('#taskTagNewItem').selectOption('bug');
    await page.locator('#taskTagAddBtn').click();
    await expect(page.locator('#taskTagNewItem option[value="bug"]')).toHaveCount(0);
    await expect(page.locator('#taskTagAddBtn')).toBeDisabled();
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((t: any) => t.title === 'Dedup task');
      return { tags: task?.tags || [] };
    });

    expect(result.tags).toEqual(['bug']);
  });

  test('tag editor enforces max count and settings enforce max tag length', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tags: Array.from({ length: 11 }, (_, index) => `tag${index}`), tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Limit task');

    for (let i = 0; i < 11; i++) {
      await page.locator('#taskTagNewItem').selectOption(`tag${i}`);
      await page.locator('#taskTagAddBtn').click();
    }

    await answerAppMessage(page, { expectText: 'at most 10 tags' });

    await page.locator('#taskModalCancelBtn').click();
    await openProjectSettingsFromPicker(page, 'Project One');
    await page.locator('#projectNewTag').fill('a'.repeat(31));
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Add tag', exact: true }).click();
    await expect(page.locator('#projectSettingsModal [role="alert"]')).toContainText('30 characters');
  });

  test('editing a task preloads and updates tags', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Edit tags task', status: 'backlog', tags: ['old'] }], tags: ['old', 'new']
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Edit tags task');

    await expect(page.locator('#taskTagItems')).toContainText('old');

    await page.locator('#taskTagItems .tag-editor-remove').click();
    await page.locator('#taskTagNewItem').selectOption('new');
    await page.locator('#taskTagAddBtn').click();
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((t: any) => t.id === 1);
      return { tags: task?.tags || [] };
    });

    expect(result.tags).toEqual(['new']);
  });

  test('due date input uses day/month/year input and saves ISO to JSON', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskDueDate')).toHaveAttribute('type', 'text');
    await page.locator('#taskName').fill('Date formatting task');
    await page.locator('#taskDueDate').fill('05/03/2026');
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    const card = portfolioCard(page, 'Date formatting task');
    await expect(card.locator('time')).toHaveCount(0);

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((t: any) => t.title === 'Date formatting task');
      const writes = window.__portfolioTestWrites || [];
      const savedPayload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const savedTask = savedPayload?.board?.tasks?.find((t: any) => t.title === 'Date formatting task');
      return {
        taskDueDate: task?.dueDate || '',
        savedDueDate: savedTask?.dueDate || ''
      };
    });

    expect(result.taskDueDate).toBe('2026-03-05');
    expect(result.savedDueDate).toBe('2026-03-05');

    await expect(page.locator('#detailTitle')).toHaveText('Date formatting task');
    await expect(page.locator('#detailDueDateInput')).toHaveValue('05/03/2026');
  });

  test('editing a task preloads the day/month/year input with the saved ISO value', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Bad date task', status: 'backlog', dueDate: '2026-03-05' }]
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Bad date task');
    await expect(page.locator('#modalTitle')).toHaveText('Edit Task');
    await expect(page.locator('#taskDueDate')).toHaveAttribute('type', 'text');
    await expect(page.locator('#taskDueDate')).toHaveValue('05/03/2026');
  });

  test('checklist items can be reordered in the task modal', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{
          id: 1,
          title: 'Checklist task',
          status: 'backlog',
          checklist: [
            { text: 'First', done: false },
            { text: 'Second', done: false },
            { text: 'Third', done: true }
          ]
        }]
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Checklist task');

    const checklistTexts = async () => page.locator('#taskChecklistItems .checklist-editor-row input[type="text"]').evaluateAll((nodes) => (
      nodes.map((node) => (node as HTMLInputElement).value)
    ));

    await expect.poll(checklistTexts).toEqual(['First', 'Second', 'Third']);

    await dragWithMouse(
      page,
      page.locator('#taskChecklistItems .checklist-editor-row').nth(2).locator('.checklist-editor-drag-handle'),
      page.locator('#taskChecklistItems .checklist-editor-row').nth(0),
      { targetPosition: { x: 10, y: 2 } }
    );

    await expect.poll(checklistTexts).toEqual(['Third', 'First', 'Second']);

    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const persistedChecklist = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((entry: any) => entry.id === 1);
      return (task?.checklist || []).map((item: any) => item.text);
    });

    expect(persistedChecklist).toEqual(['Third', 'First', 'Second']);
  });

  test.describe('checklist keyboard reordering', () => {
    test.beforeEach(async ({ page }) => {
      await seedPortfolioBoards(page, [
        {
          id: 'p1',
          title: 'Project One',
          hasHandle: true,
          tasks: [{
            id: 1,
            title: 'Checklist task',
            status: 'backlog',
            checklist: [
              { text: 'First', done: false },
              { text: 'Second', done: false },
              { text: 'Third', done: false }
            ]
          }]
        }
      ], { selectedBoardId: 'p1' });
      await openTaskEditor(page, 'Checklist task');
    });

    const checklistTexts = (page: Page) => page.locator('#taskChecklistItems .checklist-editor-row input[type="text"]').evaluateAll((nodes) => (
      nodes.map((node) => (node as HTMLInputElement).value)
    ));
    const handle = (page: Page, index: number) => page.locator('#taskChecklistItems .checklist-editor-row').nth(index).locator('.checklist-editor-drag-handle');
    // The keyboard sensor binds its listener on a timer; wait for that and the layout.
    const announced = async (page: Page, text: string) => {
      await expect(page.getByText(text, { exact: true })).toBeAttached();
      await page.evaluate(() => new Promise<void>((resolve) => {
        setTimeout(() => requestAnimationFrame(() => resolve()), 0);
      }));
    };

    test('Space picks an item up, arrow keys move it and Space drops it', async ({ page }) => {
      await handle(page, 2).focus();
      await page.keyboard.press('Space');
      // Picked up. (The pick-up announcement is replaced at once by an "over" one.)
      await expect(handle(page, 2)).toHaveAttribute('aria-pressed', 'true');
      await announced(page, 'Todo item 3 is over position 3.');
      await page.keyboard.press('ArrowUp');
      await announced(page, 'Todo item 3 is over position 2.');
      await page.keyboard.press('ArrowUp');
      await announced(page, 'Todo item 3 is over position 1.');
      await page.keyboard.press('Space');

      await expect.poll(() => checklistTexts(page)).toEqual(['Third', 'First', 'Second']);
    });

    test('Escape cancels the move and leaves the task editor open', async ({ page }) => {
      await handle(page, 2).focus();
      await page.keyboard.press('Space');
      // Picked up. (The pick-up announcement is replaced at once by an "over" one.)
      await expect(handle(page, 2)).toHaveAttribute('aria-pressed', 'true');
      await announced(page, 'Todo item 3 is over position 3.');
      await page.keyboard.press('ArrowUp');
      await announced(page, 'Todo item 3 is over position 2.');
      await page.keyboard.press('Escape');

      await announced(page, 'Moving Todo item 3 was cancelled.');
      await expect(page.locator('#taskModal')).toBeVisible();
      await expect.poll(() => checklistTexts(page)).toEqual(['First', 'Second', 'Third']);
    });
  });

  test('task modal assigns phase and milestone from roadmap selectors', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
      id: 'alpha',
      hasHandle: true,
      title: 'Alpha',
      tasks: [{ id: 1, title: 'Task A', status: 'to-do' }],
      extensions: {
        roadmap: {
          version: 1,
          milestones: [{ id: 'm1', title: 'Alpha', dueDate: '2026-04-15' }],
          phases: [{ id: 'p1', title: 'Foundation', startDate: '2026-04-01', endDate: '2026-04-30' }],
          sprints: []
        }
      }
    }], { selectedBoardId: 'alpha' });

    await portfolioCard(page, 'Task A').click(); await page.locator('#taskDetailEditBtn').click();
    await page.selectOption('#taskPhase', 'p1');
    await page.selectOption('#taskMilestone', 'm1');
    await page.getByRole('button', { name: 'Save Task' }).click();

    await waitForBoardWrites(page);
    const task = (await readSavedBoard(page, 'alpha')).board.tasks[0];
    expect(task.phaseId).toBe('p1');
    expect(task.milestoneId).toBe('m1');
  });

  test('task attachments save on the task and show in task details', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [{ id: 1, title: 'Task with file', status: 'backlog' }] }
    ], { selectedBoardId: 'p1' });

    await portfolioCard(page, 'Task with file').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await expect(page.locator('#taskAttachmentUploader')).toHaveAttribute('readonly', '');

    await page.setInputFiles('#taskAttachmentsInput', {
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello attachment')
    });

    await expect(page.locator('#detailAttachments')).toContainText('note.txt');
    await expect(page.locator('#detailAttachments .detail-attachment-download')).toHaveCount(1);
    await page.locator('#taskDetailModalCloseBtn').click();

    await waitForBoardWrites(page);
    const saved = await page.evaluate(() => {
      const writes = window.__portfolioTestWrites || [];
      const payload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const attachments = payload?.board?.tasks?.find((t: any) => t.id === 1)?.attachments || [];
      return {
        writeCount: writes.length,
        attachmentCount: attachments.length,
        attachmentName: attachments[0]?.name,
        attachmentMime: attachments[0]?.mime,
        uploadedBy: attachments[0]?.uploadedBy,
        uploadedAt: attachments[0]?.createdAt,
        legacyAttachmentMapPresent: Boolean(payload?.extensions?.teamOsKanban?.taskAttachments)
      };
    });

    expect(saved.writeCount).toBeGreaterThan(0);
    expect(saved.attachmentCount).toBe(1);
    expect(saved.attachmentName).toBe('note.txt');
    expect(saved.attachmentMime).toBe('text/plain');
    expect(saved.uploadedBy).toBe('Test user');
    expect(Number.isNaN(Date.parse(saved.uploadedAt))).toBe(false);
    expect(saved.legacyAttachmentMapPresent).toBe(false);

    await portfolioCard(page, 'Task with file').click();
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('#detailAttachments')).toBeHidden();
    await expect(page.locator('#task-panel-details')).not.toContainText('note.txt');
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    const table = page.getByRole('table', { name: 'Attachments', exact: true });
    await expect(table.getByRole('columnheader')).toHaveText(['Uploaded at', 'Attachment name', 'Uploaded by', 'Actions']);
    await expect(table.getByRole('row').nth(1)).toContainText('Test user');
    await expect(table.locator('time')).toHaveAttribute('datetime', saved.uploadedAt);
    await expect(page.locator('#detailAttachments')).toContainText('note.txt');
    await expect(page.locator('#detailAttachments .detail-attachment-download')).toHaveCount(1);
    const downloadPromise = page.waitForEvent('download');
    await table.getByRole('link', { name: 'Download note.txt', exact: true }).click();
    expect((await downloadPromise).suggestedFilename()).toBe('note.txt');

    await expect(page.locator('#taskAttachmentUploader')).toHaveValue('Test user');
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-posting-as select')).toHaveCount(0);
    await expect(page.locator('.comment-posting-as')).toContainText('Test user');
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await expect(page.locator('#taskAttachmentUploader')).toHaveValue('Test user');
    await expect(page.locator('#taskAttachmentUploader')).toHaveAttribute('readonly', '');
    await page.setInputFiles('#taskAttachmentsInput', { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('second file') });
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(2);
    await page.locator('#taskDetailModalCloseBtn').click();
    await waitForBoardWrites(page);
    const updated = await readSavedBoard(page, 'p1');
    expect(updated.board.tasks[0].attachments.map((item: { uploadedBy?: string }) => item.uploadedBy)).toEqual(['Test user', 'Test user']);
    expect(updated.board.tasks[0].attachments[0].createdAt).toBe(saved.uploadedAt);
    const firstUploadIndex = updated.extensions.timeline.events.findIndex((event: { changes?: { attachments?: { after: unknown[] } } }) => event.changes?.attachments?.after.length === 1);
    expect(firstUploadIndex).toBeGreaterThan(0);
    await showTimeline(page);
    await page.locator('#portfolioTimelinePanel .timeline-toggle-btn').click();
    await setTimelineSlider(page, firstUploadIndex);
    await portfolioCard(page, 'Task with file').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(1);
    await expect(page.locator('#detailAttachments')).toContainText('Test user');
    await expect(page.locator('#detailAttachments')).not.toContainText('second.txt');
    await expect(page.locator('#taskDetailEditBtn')).toHaveCount(0);
    await expect(page.locator('#taskAttachmentsAddBtn')).toHaveCount(0);
    await expect(page.locator('#detailAttachments button')).toHaveCount(0);
  });

  test('attachment tab supports empty workitems, keyboard navigation and legacy read-only files', async ({ page }) => {
    await seedPortfolioBoards(page, [{ id: 'p1', title: 'Project One', hasHandle: false, tasks: [
      { id: 1, title: 'Legacy file', status: 'backlog', attachments: [{ id: 'legacy', name: 'legacy.txt', mime: 'text/plain', kind: 'file', sizeBytes: 5, dataUrl: 'data:text/plain;base64,SGVsbG8=', createdAt: '2026-01-02T10:30:00.000Z' }] },
      { id: 2, title: 'No files', status: 'backlog' }
    ] }], { selectedBoardId: 'p1' });
    await portfolioCard(page, 'Legacy file').click();
    await page.getByRole('tab', { name: 'Relations', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Attachments', exact: true })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Attachments', exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Attachments', exact: true })).toContainText('Unknown');
    await expect(page.locator('#detailAttachments time')).toHaveAttribute('datetime', '2026-01-02T10:30:00.000Z');
    await expect(page.getByRole('link', { name: 'Download legacy.txt', exact: true })).toBeVisible();
    await expect(page.locator('#taskDetailEditBtn')).toHaveCount(0);
    await page.locator('#taskDetailModalCloseBtn').click();
    await portfolioCard(page, 'No files').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: 'Attachments', exact: true })).toContainText('No attachments yet.');
  });

  test('attachment picker caps attachments per task and saves the accepted ones', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Attachment limits');
    await page.locator('#taskModalSaveBtn').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();

    await page.setInputFiles('#taskAttachmentsInput', Array.from({ length: 11 }, (_, i) => ({
      name: `f${i + 1}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`file ${i + 1}`)
    })));

    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(10);
    await expect(page.locator('#taskAttachmentsWarnings')).toContainText('Attachment limit reached (10 per task).');

    await waitForBoardWrites(page);
    const saved = await readSavedBoard(page, 'p1');
    const task = saved.board.tasks.find((entry: any) => entry.title === 'Attachment limits');
    expect(task?.attachments).toHaveLength(10);
  });

  test('duplicate attachment uploads are skipped in the attachment tab', async ({ page }) => {
    // Exercise the busy state even when local file reads would finish immediately.
    await page.evaluate(() => {
      const read = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (blob) {
        setTimeout(() => read.call(this, blob), 150);
      };
    });
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [{ id: 1, title: 'Task with file', status: 'backlog' }] }
    ], { selectedBoardId: 'p1' });

    await portfolioCard(page, 'Task with file').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();

    const filePayload = {
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello attachment')
    };

    await page.setInputFiles('#taskAttachmentsInput', filePayload);
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(1);
    await expect(page.locator('#taskAttachmentsAddBtn')).toBeEnabled();
    await page.setInputFiles('#taskAttachmentsInput', filePayload);

    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(1);
    await expect(page.locator('#taskAttachmentsWarnings')).toContainText('already attached');

    await waitForBoardWrites(page);
    const result = await page.evaluate(() => {
      const task = JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks.find((entry: any) => entry.id === 1);
      const writes = window.__portfolioTestWrites || [];
      const savedPayload = writes.length ? JSON.parse(writes[writes.length - 1].text) : null;
      const savedTask = savedPayload?.board?.tasks?.find((entry: any) => entry.id === 1);
      return {
        taskAttachmentCount: task?.attachments?.length || 0,
        savedAttachmentCount: savedTask?.attachments?.length || 0
      };
    });

    expect(result.taskAttachmentCount).toBe(1);
    expect(result.savedAttachmentCount).toBe(1);
  });

  test('single-key shortcuts do not fire while typing in task modal inputs', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.evaluate(() => {
      window.__shortcutImportCalls = 0;
      window.showDirectoryPicker = async () => {
        window.__shortcutImportCalls += 1;
        throw new DOMException('Aborted', 'AbortError');
      };
    });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskModal')).toBeVisible();

    const name = page.locator('#taskName');
    await name.click();
    await page.keyboard.type('nix/');

    await expect(page.locator('#taskModal')).toBeVisible();
    await expect(name).toHaveValue('nix/');

    const result = await page.evaluate(() => ({
      importCalls: window.__shortcutImportCalls || 0
    }));
    await expectProjectCount(page, 1);
    expect(result.importCalls).toBe(0);
  });

  for (const method of ['Escape', 'close button', 'cancel button', 'overlay click']) {
    test(`task editor closes by ${method}, leaves the DOM and reopens empty`, async ({ page }) => {
      await seedPortfolioBoards(page, [
        { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
      ], { selectedBoardId: 'p1' });

      await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
      await expect(page.locator('#taskModal')).toBeVisible();
      await page.locator('#taskName').fill('Draft title');
      await page.locator('#taskChecklistNewItem').fill('Draft item');
      await page.locator('#taskChecklistNewItem').press('Enter');
      await expect(page.locator('#taskChecklistItems .checklist-editor-row')).toHaveCount(1);

      await closeDialogBy(page, 'taskModal', method);
      if (method !== 'cancel button') await answerAppMessage(page, { button: 'Discard changes' });
      await expect(page.locator('#taskModal')).toHaveCount(0);

      await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
      await expect(page.locator('#modalTitle')).toHaveText('New Task');
      await expect(page.locator('#taskName')).toHaveValue('');
      await expect(page.locator('#taskChecklistItems .checklist-editor-row')).toHaveCount(0);
    });
  }

  test('Ctrl+Enter in the task editor saves while typing in the description', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Saved by keyboard');
    await page.locator('#taskDescription').click();
    await page.keyboard.type('Typed description');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const tasks = await page.evaluate(() => JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks);
    expect(tasks.map((task: any) => task.title)).toEqual(['Saved by keyboard']);
    expect(tasks[0].description).toBe('Typed description');
  });

  test('checking Blocked focuses the blocker reason and unchecking clears it', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskBlocked').check();
    await expect(page.locator('#taskBlockerReason')).toBeFocused();
    await page.locator('#taskBlockerReason').fill('Waiting on API');

    await page.locator('#taskBlocked').uncheck();
    await expect(page.locator('#taskBlockerReasonWrap')).toBeHidden();
    await page.locator('#taskBlocked').check();
    await expect(page.locator('#taskBlockerReason')).toHaveValue('');
  });

  test('checklist editor removes the clicked row after another row was cleared', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{
          id: 1,
          title: 'Checklist task',
          status: 'backlog',
          checklist: [
            { text: 'First', done: false },
            { text: 'Second', done: false },
            { text: 'Third', done: false }
          ]
        }]
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Checklist task');
    const rows = page.locator('#taskChecklistItems .checklist-editor-row');
    await rows.nth(0).locator('input[type="text"]').fill('');
    await rows.nth(1).getByRole('button', { name: 'Remove todo item' }).click();
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#taskModal')).toBeHidden();

    await waitForBoardWrites(page);
    const texts = await page.evaluate(() => (
      JSON.parse(window.__portfolioDiskByBoardId.p1.text).board.tasks[0].checklist.map((item: any) => item.text)
    ));
    expect(texts).toEqual(['Third']);
  });

  test('assignee choices include members again after removing their assignment', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [
          { id: 1, title: 'Task A', status: 'backlog', assignees: ['Alex'] },
          { id: 2, title: 'Task B', status: 'backlog', assignees: ['Sam'] }
        ]
      }
    ], { selectedBoardId: 'p1' });

    await openTaskEditor(page, 'Task A');
    const suggestions = () => page.evaluate(() => (
      Array.from(document.querySelectorAll<HTMLOptionElement>('#taskAssigneeNewItem option')).map((option) => option.value).filter(Boolean)
    ));
    await expect.poll(suggestions).toEqual(['Sam']);

    await page.locator('#taskAssigneeItems .assignee-editor-remove').click();
    await expect.poll(suggestions).toEqual(['Alex', 'Sam']);
  });

  test('rejected uploads preserve existing attachments and allow removal from the tab', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{
          id: 1,
          title: 'Task with file',
          status: 'backlog',
          attachments: [{
            id: 'att_txt',
            name: 'notes.txt',
            mime: 'text/plain',
            sizeBytes: 16,
            kind: 'file',
            dataUrl: 'data:text/plain;base64,aGVsbG8gYXR0YWNobWVudA==',
            createdAt: '2026-02-26T00:00:00.000Z'
          }]
        }]
      }
    ], { selectedBoardId: 'p1' });

    await portfolioCard(page, 'Task with file').click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await page.setInputFiles('#taskAttachmentsInput', {
      name: 'huge.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc((10 * 1024 * 1024) + 1)
    });
    await expect(page.locator('#taskAttachmentsWarnings')).toContainText('huge.bin exceeds the 10 MB limit.');
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(1);
    expect((await readSavedBoard(page, 'p1')).board.tasks[0].attachments[0].name).toBe('notes.txt');

    await page.getByRole('button', { name: 'Remove attachment notes.txt' }).click();
    await answerAppMessage(page, { button: 'Remove' });
    await expect(page.locator('#detailAttachments tbody tr')).toHaveCount(0);
    await waitForBoardWrites(page);
    expect((await readSavedBoard(page, 'p1')).board.tasks[0].attachments).toEqual([]);
  });

  test('Escape answers only the app message and leaves the task editor open', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Blocked task');
    await page.locator('#taskBlocked').check();
    await page.locator('#taskModal .btn-primary').click();

    const message = page.locator('#appMessageModal');
    await expect(message).toBeVisible();
    await expect(page.locator('#appMessageConfirmBtn')).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(message).toHaveCount(0);
    await expect(page.locator('#taskModal')).toBeVisible();
    await expect(page.locator('#taskBlockerReason')).toBeFocused();
  });

  test('clicking Undo while the task editor is open keeps the editor open', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [{ id: 1, title: 'Archive me', status: 'backlog' }] }
    ], { selectedBoardId: 'p1' });

    const card = portfolioCard(page, 'Archive me');
    await card.hover();
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#commandPaletteInput').fill('to-do');
    await page.locator('.palette-item').first().click();
    await expect(page.locator('#undoToast')).toBeVisible();

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.locator('#undoBtn').click();

    await expect(page.locator('#undoToast')).toHaveCount(0);
    await expect(page.locator('#taskModal')).toBeVisible();
  });

  test('a new task lists the board tags as suggestions before any tag is added', async ({ page }) => {
    await seedPortfolioBoards(page, [
      { id: 'p1', title: 'Project One', hasHandle: true, tasks: [{ id: 1, title: 'Tagged', status: 'backlog', tags: ['bug', 'ui'] }] }
    ], { selectedBoardId: 'p1' });

    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (
      Array.from(document.querySelectorAll<HTMLOptionElement>('#taskTagNewItem option')).map((option) => option.value).filter(Boolean)
    ))).toEqual(['bug', 'ui']);
  });

  test('saving an edited workitem via button or Ctrl+Enter returns to its detail view with updated fields, while Cancel and Escape close the editor', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Project One',
        hasHandle: true,
        tasks: [{ id: 1, title: 'Initial title', description: 'Initial desc', status: 'to-do' }]
      }
    ], { selectedBoardId: 'p1' });

    // Save via Save button returns to detail view with updated fields
    await portfolioCard(page, 'Initial title').click();
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await page.locator('#taskDetailEditBtn').click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.locator('#taskName').fill('Saved via button');
    await page.locator('#taskDescription').fill('Updated description via button');
    await page.locator('#taskModalSaveBtn').click();

    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('#detailTitle')).toHaveText('Saved via button');
    await expect(page.locator('#detailDescription')).toHaveText('Updated description via button');

    // Save via Ctrl+Enter returns to detail view with updated fields
    await page.locator('#taskDetailEditBtn').click();
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.locator('#taskName').fill('Saved via shortcut');
    await page.locator('#taskDescription').click();
    await page.locator('#taskDescription').fill('Updated description via Ctrl+Enter');
    await page.keyboard.press('Control+Enter');

    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('#detailTitle')).toHaveText('Saved via shortcut');
    await expect(page.locator('#detailDescription')).toHaveText('Updated description via Ctrl+Enter');

    // Closing the detail modal afterwards closes completely (no duplicate back-stack entry)
    await page.locator('#taskDetailModalCloseBtn').click();
    await expect(page.locator('#taskDetailModal')).toHaveCount(0);

    // Direct edit from board shortcut ('e') also returns to detail view on Save
    await portfolioCard(page, 'Saved via shortcut').hover();
    await page.keyboard.press('e');
    await expect(page.locator('#taskModal')).toBeVisible();
    await page.locator('#taskName').fill('Edited from board shortcut');
    await page.locator('#taskModalSaveBtn').click();
    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('#detailTitle')).toHaveText('Edited from board shortcut');

    // Cancel and Escape still close the editor without saving or reopening top-level detail
    await page.locator('#taskDetailEditBtn').click();
    await page.locator('#taskName').fill('Discarded via cancel');
    await page.locator('#taskModalCancelBtn').click();
    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toHaveCount(0);

    await openTaskEditor(page, 'Edited from board shortcut');
    await page.locator('#taskName').fill('Discarded via Escape');
    await page.keyboard.press('Escape');
    await answerAppMessage(page, { button: 'Discard changes' });
    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toHaveCount(0);

    await waitForBoardWrites(page);
    const saved = await readSavedBoard(page, 'p1');
    expect(saved.board.tasks[0]).toMatchObject({
      title: 'Edited from board shortcut',
      description: 'Updated description via Ctrl+Enter'
    });
  });

  test('saving an edited nested workitem preserves the Epic -> Story -> Task returnToDetail chain', async ({ page }) => {
    await seedPortfolioBoards(page, [
      {
        id: 'p1',
        title: 'Hierarchy Project',
        hasHandle: true,
        tasks: [
          { id: 1, type: 'epic', title: 'Parent Epic', status: 'to-do' },
          { id: 2, type: 'story', title: 'Child Story', parentId: 1, status: 'to-do' },
          { id: 3, type: 'task', title: 'Nested Task', parentId: 2, status: 'to-do' }
        ]
      }
    ], { selectedBoardId: 'p1' });

    await page.locator('[data-view-mode="table"]').click();
    await page.locator('#workitemsTable tbody').getByRole('button', { name: 'Parent Epic', exact: true }).click();
    await expect(page.locator('#detailTitle')).toHaveText('Parent Epic');
    await page.locator('.workitem-hierarchy').getByRole('button', { name: 'Child Story', exact: true }).click();
    await expect(page.locator('#detailTitle')).toHaveText('Child Story');
    await page.locator('.workitem-hierarchy').getByRole('button', { name: 'Nested Task', exact: true }).click();
    await expect(page.locator('#detailTitle')).toHaveText('Nested Task');

    await page.locator('#taskDetailEditBtn').click();
    await page.locator('#taskName').fill('Nested Task Updated');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('#taskModal')).toHaveCount(0);
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('#detailTitle')).toHaveText('Nested Task Updated');

    // Unwind Task -> Story -> Epic -> Table
    await page.locator('#taskDetailModalFooterCloseBtn').click();
    await expect(page.locator('#detailTitle')).toHaveText('Child Story');
    await page.locator('#taskDetailModalFooterCloseBtn').click();
    await expect(page.locator('#detailTitle')).toHaveText('Parent Epic');
    await page.locator('#taskDetailModalFooterCloseBtn').click();
    await expect(page.locator('#taskDetailModal')).toHaveCount(0);
  });
});
