import { test, expect } from '@playwright/test';
import { gotoApp, seedPortfolioBoards, selectPortfolioBoard, answerAppMessage, readSavedBoard, portfolioCard, waitForBoardWrites, openProjectSettingsFromPicker } from '../support/portfolio';

test('legacy configuration preserves existing IDs and new workitems share permanent typed IDs', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', acronym: null, title: 'Checkout', hasHandle: true, tasks: [{ id: 1201, title: 'Legacy task' }] }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Legacy task').click(); await page.locator('#taskDetailEditBtn').click();
    await expect(page.locator('#workitemType')).toBeDisabled();
    await page.keyboard.press('Escape');
    for (const [index, type] of ['epic', 'story', 'task', 'bug'].entries()) {
        await page.keyboard.press('ControlOrMeta+k');
        await page.locator('#commandPaletteInput').fill(`+ New ${type} type:${type}`);
        await page.locator('.palette-item').first().click();
        if (index === 0) await answerAppMessage(page, { expectText: 'unique acronym', input: 'chck' });
        await expect.poll(async () => (await readSavedBoard(page, 'p')).board.tasks.length).toBe(index + (type === 'bug' ? 3 : 2));
    }
    const saved = await readSavedBoard(page, 'p');
    expect(saved.board.tasks.map((task: { id: number; displayId?: string }) => task.displayId || String(task.id))).toEqual(['1201', 'CHCK-EP-1202', 'CHCK-US-1203', 'CHCK-TK-1204', 'CHCK-BG-1205', 'CHCK-TK-1206']);
    await expect(portfolioCard(page, 'New task')).toContainText('CHCK-TK-1204');
    await portfolioCard(page, 'New task').dblclick();
    await expect(page.locator('#taskDetailModal')).toContainText('CHCK-TK-1204');
    await page.keyboard.press('Escape');
    await openProjectSettingsFromPicker(page, 'Checkout');
    await expect(page.getByLabel('Project Acronym', { exact: true })).toHaveValue('CHCK');
    await expect(page.getByLabel('Project Acronym', { exact: true })).toHaveAttribute('maxlength', '4');
    await expect(page.getByLabel('Project Acronym', { exact: true })).toHaveAttribute('minlength', '4');
    await page.getByLabel('Project Acronym', { exact: true }).fill('paym');
    await page.locator('#projectName').fill('Payments');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toBeHidden();
    await waitForBoardWrites(page);
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#commandPaletteInput').fill('CHCK-TK-1204');
    await expect(page.locator('.palette-item').filter({ hasText: 'New task' })).toContainText('New task');
    await expect(page.locator('.palette-item').filter({ hasText: 'New task' })).toContainText('CHCK-TK-1204');
    await page.keyboard.press('Escape');
    const renamed = await readSavedBoard(page, 'p');
    await page.reload();
    await seedPortfolioBoards(page, [{ id: 'reopen', title: 'Payments', hasHandle: true, tasks: renamed.board.tasks, extensions: renamed.extensions }], { selectedBoardId: 'reopen' });
    await expect(portfolioCard(page, 'New task')).toContainText('CHCK-TK-1204');
    await page.keyboard.press('ControlOrMeta+k'); await page.locator('#commandPaletteInput').fill('+ Another task');
    await page.locator('.palette-item').first().click();
    await expect.poll(async () => (await readSavedBoard(page, 'reopen')).board.tasks.at(-1).displayId).toBe('PAYM-TK-1207');
});

test('legacy settings reject an acronym already assigned to another open project', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'a', acronym: null, title: 'Alpha', hasHandle: true }, { id: 'b', acronym: null, title: 'Beta', hasHandle: true }]);
    for (const title of ['Alpha', 'Beta']) {
        await openProjectSettingsFromPicker(page, title);
        await page.getByLabel('Project Acronym', { exact: true }).fill('ABCD');
        await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
        if (title === 'Beta') {
            await answerAppMessage(page, { expectText: 'another open project' });
            await expect(page.locator('#projectSettingsModal')).toBeVisible();
            await page.getByLabel('Project Acronym', { exact: true }).fill('BETA');
            await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
        }
        await expect(page.locator('#projectSettingsModal')).toBeHidden();
    }
});

test('project settings and acronym prompts enforce exactly 4 letters while keeping legacy 1-3 letter projects working', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [
        { id: 'legacy3', acronym: 'CHK', title: 'Legacy Three', hasHandle: true, tasks: [{ id: 1, displayId: 'CHK-TK-1', title: 'Existing legacy workitem' }] },
        { id: 'unconfigured', acronym: null, title: 'Unconfigured', hasHandle: true }
    ], { selectedBoardId: 'legacy3' });

    // Legacy 3-letter project opens, creates workitems, and allows saving unrelated settings changes
    await expect(portfolioCard(page, 'Existing legacy workitem')).toContainText('CHK-TK-1');
    await openProjectSettingsFromPicker(page, 'Legacy Three');
    await expect(page.locator('#projectAcronym')).toHaveValue('CHK');
    await page.locator('#projectDescription').fill('Updated description');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toBeHidden();
    await waitForBoardWrites(page);
    expect((await readSavedBoard(page, 'legacy3')).extensions.project.acronym).toBe('CHK');

    // Changing the legacy acronym requires exactly 4 letters (rejects 1, 2, 3 letters; caps input at 4)
    await openProjectSettingsFromPicker(page, 'Legacy Three');
    for (const short of ['A', 'AB', 'PAY']) {
        await page.locator('#projectAcronym').fill(short);
        await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.locator('#projectSettingsModal')).toBeVisible();
    }
    await page.locator('#projectAcronym').fill('ABCDE');
    await expect(page.locator('#projectAcronym')).toHaveValue('ABCD');
    await page.locator('#projectAcronym').fill('PAYM');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toBeHidden();
    await waitForBoardWrites(page);
    expect((await readSavedBoard(page, 'legacy3')).extensions.project.acronym).toBe('PAYM');

    // Prompt for a project without acronym rejects 1-3 and 5 letters and accepts 4 letters
    await selectPortfolioBoard(page, 'Unconfigured');
    for (const invalid of ['A', 'AB', 'ABC', 'ABCDE']) {
        await page.keyboard.press('ControlOrMeta+k');
        await page.locator('#commandPaletteInput').fill('+ Task needing acronym');
        await page.locator('.palette-item').first().click();
        await answerAppMessage(page, { expectText: 'exactly 4 letters', input: invalid });
        await answerAppMessage(page, { expectText: 'exactly 4 letters' });
        expect((await readSavedBoard(page, 'unconfigured')).board.tasks).toHaveLength(0);
    }
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#commandPaletteInput').fill('+ Task with four letters');
    await page.locator('.palette-item').first().click();
    await answerAppMessage(page, { expectText: 'exactly 4 letters', input: 'unco' });
    await expect.poll(async () => (await readSavedBoard(page, 'unconfigured')).board.tasks.at(-1)?.displayId).toBe('UNCO-TK-1');
});
