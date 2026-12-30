import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import AxeBuilder from '@axe-core/playwright';
import { fixtureTree, mockFolderPicker, readFolderJson } from '../support/folderProjects';
import { gotoApp, identifyOpenProjects, installControlledPortfolioWriter, mutateExternalBoardFile, openProjectPicker, readSavedBoard, seedPortfolioBoards, selectPortfolioBoard, showTimeline, standaloneUrl, toggleLanguage } from '../support/portfolio';

const example = '../test-board/excel/TeamOS-import-example.xlsx';
const title = 'US-25 Alpha — attachments and comments';

for (const style of ['classic', 'modern']) for (const theme of ['light', 'dark']) {
    test(`Excel: keyboard, layout and accessibility ${style}/${theme}`, async ({ page }, testInfo) => {
        await page.addInitScript(({ style, theme }) => {
            localStorage.setItem('teamOsKanbanThemeStyle', style);
            localStorage.setItem('teamOsKanbanTheme', theme);
        }, { style, theme });
        await gotoApp(page);
        await seedPortfolioBoards(page, [{ id: 'p', title: 'Customer access', hasHandle: true }], { selectedBoardId: 'p' });
        if (style === 'modern') await toggleLanguage(page);
        const modal = page.locator('#excelImportModal');
        const open = page.locator('.excel-open');
        await open.focus();
        await page.keyboard.press('Enter');
        await modal.locator('input[type=file]').setInputFiles(example);
        await expect(modal.locator('.excel-preview')).toBeVisible();
        for (const width of [1280, 390]) {
            await page.setViewportSize({ width, height: 800 });
            expect(await modal.locator('.modal-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`${width}.png`) });
            const result = await new AxeBuilder({ page }).include('#excelImportModal').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
            expect(result.violations.map(v => [v.id, v.nodes[0].failureSummary])).toEqual([]);
        }
        await page.keyboard.press('Escape');
        await expect(open).toBeFocused();
    });
}
for (const standalone of [false, true]) {
    test(`Excel: ${standalone ? 'standalone' : 'web'} downloads, imports the mixed example and recognises copies after reopening`, async ({ page }) => {
        if (standalone) await page.goto(standaloneUrl);
        else await gotoApp(page);
        await mockFolderPicker(page, fixtureTree('tests/fixtures/manual/us-25/projects/alpha'));
        await page.locator('#importProjectsBtn').click();
        await expect(page.locator('#projectIdentityModal')).toBeVisible();
        await identifyOpenProjects(page);
        await selectPortfolioBoard(page, title);
        const before = await readFolderJson(page, 'project.json');
        const open = page.getByRole('button', { name: 'Import Excel', exact: true });
        await open.focus();
        await page.keyboard.press('Enter');
        const modal = page.locator('#excelImportModal');
        const [download] = await Promise.all([page.waitForEvent('download'), modal.getByRole('button', { name: 'Project template' }).click()]);
        const book = new ExcelJS.Workbook();
        await book.xlsx.readFile(await download.path());
        expect(book.getWorksheet('Listas')!.getCell('A2').value).toBe(before.project.id);
        await modal.locator('input[type=file]').setInputFiles(example);
        await expect(modal).toContainText('8 elements · 2 relations');
        await expect(modal).toContainText('Blocked by dependency');
        await modal.getByRole('button', { name: 'Import', exact: true }).click();
        await expect(modal).toContainText('Import saved');
        const saved = await readFolderJson(page, 'project.json');
        expect(saved.workitems).toHaveLength(before.workitems.length + 6);
        expect(saved.relations.edges).toHaveLength(before.relations.edges.length + 2);
        expect(saved.roadmap.sprints).toEqual(before.roadmap.sprints);
        await modal.getByRole('button', { name: 'Iniciar sessão' }).click();
        await expect(page.locator('#taskDetailModal')).toContainText('Iniciar sessão');
        await page.keyboard.press('Escape');
        await openProjectPicker(page);
        await page.locator('.portfolio-chip').filter({ hasText: 'US-25 Alpha' }).getByRole('button', { name: 'Close project' }).click();
        await expect(page.locator('#projectPickerBtn')).toHaveCount(0);
        await page.locator('#importProjectsBtn').click();
        await expect(page.locator('#projectPickerBtn')).toHaveAttribute('data-project-count', '1');
        await identifyOpenProjects(page);
        await selectPortfolioBoard(page, title);
        await open.click();
        await modal.locator('input[type=file]').setInputFiles(example);
        await expect(modal.locator('.excel-warning')).toHaveCount(8);
        const submit = modal.getByRole('button', { name: 'Import', exact: true });
        await expect(submit).toBeDisabled();
        await modal.getByRole('checkbox').check();
        await expect(submit).toBeEnabled();
        await page.keyboard.press('Escape');
        expect(await readFolderJson(page, 'project.json')).toEqual(saved);
        await showTimeline(page);
        await expect(page.locator('#portfolioTimelinePanel')).toContainText('Excel import');
        if (!await page.locator('.timeline-slider').isVisible()) await page.locator('.timeline-toggle-btn').click();
        await page.locator('.timeline-slider').press('ArrowLeft');
        await expect(open).toHaveCount(0);
        await page.getByRole('button', { name: 'Restore this state' }).click();
        await expect.poll(async () => (await readFolderJson(page, 'project.json')).workitems.length).toBe(before.workitems.length);
        const restored = await readFolderJson(page, 'project.json');
        expect(restored.relations).toEqual(before.relations);
        expect(restored.roadmap.phases).toEqual(before.roadmap.phases);
        expect(restored.roadmap.milestones).toEqual(before.roadmap.milestones);
        await expect(open).toBeVisible();
    });
}

test('Excel: phone review in Portuguese, invalid input, retry without duplication', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('teamOsKanbanThemeStyle', 'modern'); localStorage.setItem('teamOsKanbanTheme', 'dark'); });
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Teste', hasHandle: true }], { selectedBoardId: 'p' });
    await toggleLanguage(page);
    await page.setViewportSize({ width: 375, height: 740 });
    await page.getByRole('button', { name: 'Importar Excel' }).click();
    const modal = page.locator('#excelImportModal');
    const input = modal.locator('input[type=file]');
    await input.setInputFiles({ name: 'bad.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('broken') });
    await expect(modal.getByRole('alert')).toContainText('Não foi possível ler');
    await input.setInputFiles(example);
    await expect(modal).toContainText('8 elementos · 2 relações');
    expect(await modal.locator('.modal-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await installControlledPortfolioWriter(page, { boardId: 'p', failWrites: 1 });
    await modal.getByRole('button', { name: 'Importar', exact: true }).click();
    await expect(modal).toContainText('A gravação não foi confirmada');
    await modal.locator('.btn-primary').click();
    await expect(modal).toContainText('Importação gravada');
    expect((await readSavedBoard(page, 'p')).board.tasks).toHaveLength(6);
});

test('Excel: stale preview invalidates acceptance, help and mapping work before saving', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Review', hasHandle: true }], { selectedBoardId: 'p' });
    const modal = page.locator('#excelImportModal');
    await page.locator('.excel-open').click();
    await modal.getByText('Import guide').click();
    await expect(page.locator('#docsTopicTitle')).toHaveText('Import Excel');
    await expect(page.locator('#docsView .excel-downloads .btn')).toHaveCount(2);
    await page.locator('#docsToggleBtn').click();
    await page.locator('.excel-open').click();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Work Items');
    ws.addRows([['ref', 'type', 'title', 'status', 'tags'], ['US', 'story', 'Excel Story', 'Done', 'new-tag']]);
    await modal.locator('input[type=file]').setInputFiles({ name: 'new.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    const submit = modal.getByRole('button', { name: 'Import', exact: true });
    await modal.locator('select').selectOption('create');
    await expect(submit).toBeDisabled();
    await modal.getByRole('checkbox').check();
    await expect(submit).toBeEnabled();
    const data = await readSavedBoard(page, 'p');
    data.extensions.project.description = 'Another edit';
    await mutateExternalBoardFile(page, { boardId: 'p', payload: data });
    await submit.click();
    await modal.getByText('Refresh review').click();
    await expect(modal.getByRole('checkbox')).not.toBeChecked();
    await modal.locator('select').selectOption('create');
    await modal.getByRole('checkbox').check();
    await submit.click();
    await expect(modal).toContainText('Import saved');
    const saved = await readSavedBoard(page, 'p');
    expect(saved.extensions.project.description).toBe('Another edit');
    expect(saved.board.tasks[0].acceptance.author).toBe('Test user');
    expect(saved.board.tasks[0].tags).toEqual(['new-tag']);
});
