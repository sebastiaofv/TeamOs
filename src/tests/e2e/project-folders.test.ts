import { test, expect } from '@playwright/test';
import { answerAppMessage, gotoApp, identifyOpenProjects, portfolioCard, renameTaskViaEditor, selectPortfolioBoard, showTimeline, expectProjectCount, openProjectPicker, standaloneUrl } from '../support/portfolio';
import { fixtureTree, mockFolderPicker, readFolderJson } from '../support/folderProjects';
import { loadV1Fixture } from '../support/v1Fixtures';
import { readFileSync } from 'node:fs';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const tree = fixtureTree('tests/fixtures/manual/us-25/projects');
test('CLI project activity shows patch values, member, rule and the complete filtered operation', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page, fixtureTree('tests/fixtures/manual/us-31'));
    await page.locator('#importProjectsBtn').click();
    await expectProjectCount(page, 1);
    await identifyOpenProjects(page);
    await selectPortfolioBoard(page, 'Timeline review');
    await showTimeline(page);
    const feed = page.locator('.timeline-event-list');
    await feed.locator('.timeline-disclosure').filter({ hasText: 'Project updated' }).click();
    await expect(feed.locator('.timeline-effect')).toContainText('Verify the export before delivery.');
    const filters = page.locator('.timeline-filters select');
    await filters.last().selectOption({ label: 'Ana' });
    await filters.first().selectOption('automation');
    await expect(feed.locator('article')).toHaveCount(1);
    await feed.locator('.timeline-disclosure').click();
    await expect(feed.locator('.timeline-effect').first()).toContainText('Start parent work');
    await expect(feed.locator('.timeline-effect').nth(1)).toContainText('CLI');
    await feed.locator('[data-action="timeline-select-event"]').click();
    await expect(feed.locator('.timeline-event-item')).toHaveAttribute('aria-current', 'step');
    await filters.last().selectOption({ label: 'Rui' });
    await expect(page.locator('.timeline-count')).toContainText('Selection outside the filters');
    await expect(feed.locator('article')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(feed.locator('.active')).toContainText('Compare columns');
    await expect(feed.locator('.active')).toContainText('Automation');
});

test('a restore appends to folder history and its predecessor can be recovered after reopening', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page, fixtureTree('tests/fixtures/manual/us-25/projects/alpha'));
    const open = async () => {
        await page.locator('#importProjectsBtn').click();
        await expectProjectCount(page, 1);
        await identifyOpenProjects(page);
        await selectPortfolioBoard(page, 'US-25 Alpha — attachments and comments');
        await page.locator('.board-active-sprints input').uncheck();
    };
    const restore = async (title: string) => {
        await page.locator('[data-action="timeline-restore"]').click();
        await answerAppMessage(page, { button: 'Restore this state', expectText: /Affected workitems: 1/ });
        await expect(page.locator('.timeline-preview-banner')).toHaveCount(0);
        await expect.poll(async () => (await readFolderJson(page, 'project.json')).workitems[0].title).toBe(title);
    };
    await open();
    const initial = (await readFolderJson(page, 'project.json')).workitems[0].title;
    await renameTaskViaEditor(page, initial, 'Before restore');
    await showTimeline(page);
    const comment = page.locator('.timeline-event-item[data-event-index="1"]');
    await comment.locator('[data-action="timeline-select-event"]').click();
    await restore(initial);
    await openProjectPicker(page);
    await page.locator('.portfolio-chip').getByRole('button', { name: 'Close project' }).click();
    await expectProjectCount(page, 0);
    await open();
    await showTimeline(page);
    await page.getByRole('button', { name: 'View state before restore' }).click();
    await page.locator('[data-view-mode="board"]').click();
    await expect(portfolioCard(page, 'Before restore')).toBeVisible();
    await restore('Before restore');
    await showTimeline(page);
    await expect(page.getByRole('button', { name: 'View state before restore' })).toHaveCount(2);
    await expect(page.locator('.timeline-event-item')).toHaveCount(5);
});

test('Timeline scroll and combined filters reach records beyond the first page without changing replay', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page, fixtureTree('tests/fixtures/manual/us-25/projects/beta'));
    await page.locator('#importProjectsBtn').click();
    await expectProjectCount(page, 1);
    await identifyOpenProjects(page);
    await selectPortfolioBoard(page, 'US-25 Beta — large history and Project Control');
    await showTimeline(page);
    const feed = page.locator('.timeline-event-list');
    const slider = page.locator('.timeline-slider');
    await expect(slider).toHaveValue('10000');
    await expect(feed.locator('article')).toHaveCount(60);
    await feed.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(feed.locator('article')).toHaveCount(120);
    await page.locator('.timeline-filters select').first().selectOption('unknown');
    await page.locator('.timeline-filters input').first().fill('11/11/2026');
    await expect(feed.locator('article')).toHaveCount(1);
    await feed.locator('.timeline-disclosure').press('Enter');
    await expect(slider).toHaveValue('10000');
    await feed.locator('[data-action="timeline-select-event"]').click();
    await expect(slider).toHaveValue('0');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(slider).toHaveValue('0');
    await expect(slider).toHaveAttribute('max', '10000');
    await page.getByRole('button', { name: 'Locate selection' }).click();
    await expect(feed.locator('.active .timeline-disclosure')).toBeFocused();
    expect(await feed.locator('article').count()).toBeLessThan(150);
});

for (const standalone of [false, true]) {
    test(`${standalone ? 'standalone file' : 'web'}: opens a portfolio lazily, saves isolated edits, and reopens history and attachments`, async ({ page }) => {
        if (standalone) await page.goto(standaloneUrl);
        else await gotoApp(page);
        if (standalone) await page.evaluate(() => { localStorage.setItem('teamos-language', 'en'); });
        await mockFolderPicker(page, tree);
        await expect(page.locator('#openProjectFolderBtn, #migrateProjectsBtn')).toHaveCount(0);
        await page.locator('#importProjectsBtn').click();
        await expectProjectCount(page, 2);
        await identifyOpenProjects(page);
        expect(await page.evaluate(() => Object.entries(window.__folderDisk.fullReads).filter(([path]) => path.endsWith('history.json') || path.includes('/attachments/')))).toEqual([]);
        // Opening the same parent appends no duplicate records.
        await page.locator('#importProjectsBtn').click();
        await expectProjectCount(page, 2);
        await selectPortfolioBoard(page, 'US-25 Alpha — attachments and comments');
        if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
        const alphaFixture = loadV1Fixture('tests/fixtures/manual/us-25/projects/alpha');
        const title = alphaFixture.board.tasks[0].title;
        await renameTaskViaEditor(page, title, 'Changed without visiting history');
        await expect.poll(async () => (await readFolderJson(page, 'alpha/project.json')).workitems[0].title).toBe('Changed without visiting history');
        expect(await page.evaluate(() => Object.keys(window.__folderDisk.fullReads).some((path) => path.includes('/attachments/')))).toBe(false);
        const saved = await readFolderJson(page, 'alpha/project.json');
        expect(saved).not.toHaveProperty('history');
        expect(JSON.stringify(saved)).not.toContain('data:');
        expect(await page.evaluate(() => window.__folderDisk.writes['beta/project.json'] || 0)).toBe(0);
        await openProjectPicker(page);
        await page.locator('.portfolio-chip').filter({ hasText: 'US-25 Alpha' }).getByRole('button', { name: 'Close project' }).click();
        await page.locator('#importProjectsBtn').click();
        await expectProjectCount(page, 2);
        await identifyOpenProjects(page);
        await selectPortfolioBoard(page, 'US-25 Alpha — attachments and comments');
        await portfolioCard(page, 'Changed without visiting history').click();
        await page.getByRole('tab', { name: 'Comments', exact: true }).click();
        await expect(page.locator('.comment-publication')).toContainText('This image lives in attachments/');
        await expect.poll(() => page.locator('.comment-images img').first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
        await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
        const imageAttachment = alphaFixture.board.tasks[0].attachments.find((item: { mime: string }) => item.mime === 'image/png')!;
        const row = page.locator('.detail-attachment-item').filter({ hasText: imageAttachment.name });
        const [download] = await Promise.all([page.waitForEvent('download'), row.getByRole('link', { name: /^Download/ }).click()]);
        expect(readFileSync((await download.path())!)).toEqual(Buffer.from(imageAttachment.dataUrl.split(',')[1], 'base64'));
        const [popup] = await Promise.all([page.waitForEvent('popup'), row.getByRole('link', { name: 'Open', exact: true }).click()]);
        await expect(popup).toHaveURL(/^blob:/); await popup.close();
        await page.getByRole('tab', { name: 'History', exact: true }).click();
        await expect(page.locator('#task-panel-history')).toContainText('Changed without visiting history');
        await page.locator('#taskDetailModalCloseBtn').click();
        await selectPortfolioBoard(page, 'US-25 Beta — large history and Project Control');
        expect(await page.evaluate(() => window.__folderDisk.fullReads['beta/history.json'] || 0)).toBe(0);
        await showTimeline(page, { load: false });
        await expect(page.locator('#portfolioTimelinePanel')).toContainText('10001');
    });
}

test('creates the destination structure and asks for another name on collision', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page);
    await page.locator('#newProjectBtn').click();
    await page.getByLabel('Project name', { exact: true }).fill('Folder Alpha');
    await page.locator('#projectAcronym').fill('FALP');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.header-project-picker')).toContainText('Folder Alpha');
    await identifyOpenProjects(page);
    expect(await page.evaluate(() => window.__folderDisk.directories)).toContain('folder-alpha/attachments');
    expect((await readFolderJson(page, 'folder-alpha/project.json')).workitems).toEqual([]);
    expect((await readFolderJson(page, 'folder-alpha/history.json')).schemaVersion).toBe(1);
    await page.locator('#newProjectBtn').click();
    await page.getByLabel('Project name', { exact: true }).fill('Folder Alpha');
    await page.locator('#projectAcronym').fill('FBLP');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#appMessageModal')).toContainText('already exists');
    await page.locator('#appMessageModal input').fill('folder-beta');
    await page.locator('#appMessageModal').getByRole('button', { name: 'OK', exact: true }).click();
    await expectProjectCount(page, 2);
    expect((await readFolderJson(page, 'folder-alpha/project.json')).project.acronym).toBe('FALP');
    expect((await readFolderJson(page, 'folder-beta/project.json')).project.acronym).toBe('FBLP');
});

test('reports incomplete projects, keeps valid siblings, and defers corrupt history and missing binary errors', async ({ page }) => {
    await gotoApp(page);
    const tree = fixtureTree('tests/fixtures/manual/us-25/invalid-projects');
    const body = readFileSync('tests/fixtures/manual/us-25/projects/alpha/history.json', 'utf8').replaceAll('us25-alpha', 'us25-corrupt-history').replace('"events":[', '"events":[invalid');
    tree.files['corrupt-history/history.json'] = [...Buffer.from(body)];
    await mockFolderPicker(page, tree);
    await page.locator('#importProjectsBtn').click();
    await expect(page.locator('#appMessageModal')).toContainText('missing-history');
    await expect(page.locator('#appMessageModal')).toContainText('wrong-attachments-type');
    await page.locator('#appMessageModal').getByRole('button', { name: 'OK', exact: true }).click();
    await identifyOpenProjects(page);
    await expectProjectCount(page, 3);
    expect(await page.evaluate(() => Object.keys(window.__folderDisk.fullReads).some((path) => path.endsWith('history.json')))).toBe(false);
    await selectPortfolioBoard(page, 'US-25 corrupt-history');
    await showTimeline(page, { load: false });
    await expect(page.locator('#portfolioTimelinePanel [role="alert"]')).toContainText('corrupt-history/history.json');
    const repaired = readFileSync('tests/fixtures/manual/us-25/projects/alpha/history.json', 'utf8').replaceAll('us25-alpha', 'us25-corrupt-history');
    await page.evaluate((text) => { window.__folderDisk.files['corrupt-history/history.json'] = [...new TextEncoder().encode(text)]; }, repaired);
    await page.locator('#portfolioTimelinePanel').getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('#portfolioTimelinePanel [role="alert"]')).toHaveCount(0);
    await expect(page.locator('#portfolioTimelinePanel .timeline-controls')).toBeVisible();
    await page.locator('[data-view-mode="board"]').click();
    await selectPortfolioBoard(page, 'US-25 missing-binary');
    if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
    const alphaFixture = loadV1Fixture('tests/fixtures/manual/us-25/projects/alpha');
    await portfolioCard(page, alphaFixture.board.tasks[0].title).click();
    await page.getByRole('tab', { name: 'Attachments', exact: true }).click();
    await expect(page.locator('#detailAttachments [role="alert"]').first()).toContainText('attachments/');
});

test('Import Projects ignores loose legacy .board.json files without modifying them', async ({ page }) => {
    await gotoApp(page);
    const legacy = JSON.stringify({ meta: { schemaVersion: 6, appId: 'teamos-kanban' }, board: { columns: [], tasks: [], settings: { title: 'Legacy' } }, extensions: {} });
    await mockFolderPicker(page, { files: { 'legacy.board.json': [...Buffer.from(legacy)] }, directories: [] });
    await page.locator('#importProjectsBtn').click();
    await expectProjectCount(page, 0);
    expect(await page.evaluate(() => new TextDecoder().decode(new Uint8Array(window.__folderDisk.files['legacy.board.json'])))).toBe(legacy);
    expect(await page.evaluate(() => window.__folderDisk.writes['legacy.board.json'] || 0)).toBe(0);
    expect(await page.evaluate(() => Object.keys(window.__folderDisk.files).some((entry) => entry.endsWith('/project.json')))).toBe(false);
});

test('writes valid append-only history using real browser file streams with Unicode events', async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(() => { window.showDirectoryPicker = async () => navigator.storage.getDirectory(); });
    await page.locator('#newProjectBtn').click();
    await page.getByLabel('Project name', { exact: true }).fill('Native folder');
    await page.locator('#projectAcronym').fill('NATV');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.header-project-picker')).toContainText('Native folder');
    await identifyOpenProjects(page);
    if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
    await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
    await page.locator('#taskName').fill('Ação — ficheiro');
    await page.locator('#taskModal .btn-primary').click();
    await expect(page.locator('#detailTitle')).toHaveText('Ação — ficheiro');
    await page.locator('#taskDetailModalCloseBtn').click();
    await renameTaskViaEditor(page, 'Ação — ficheiro', 'Atualização — ação guardada');
    const readNative = () => page.evaluate(async () => {
        try {
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('native-folder');
            return {
                project: JSON.parse(await (await (await directory.getFileHandle('project.json')).getFile()).text()),
                history: JSON.parse(await (await (await directory.getFileHandle('history.json')).getFile()).text())
            };
        } catch { return null; } // Atomic replacement can invalidate a concurrent file snapshot.
    });
    await expect.poll(async () => (await readNative())?.project.workitems[0]?.title).toBe('Atualização — ação guardada');
    await expect.poll(async () => (await readNative())?.history.transactions.filter((entry: { kind: string }) => entry.kind === 'commit').length || 0).toBeGreaterThanOrEqual(3);
    const saved = await readNative();
    if (!saved) throw new Error('Native project files are not readable after save.');
    expect(saved.project).not.toHaveProperty('history');
    expect(saved.history.transactions.filter((entry: { kind: string }) => entry.kind === 'commit').length).toBeGreaterThanOrEqual(3);
    await portfolioCard(page, 'Atualização — ação guardada').click();
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    await expect(page.locator('#task-panel-history')).toContainText('Ação — ficheiro');
});

test('standalone: creates a project subfolder and closes the creation dialog', async ({ page }) => {
    await page.goto(standaloneUrl);
    await mockFolderPicker(page);
    await page.locator('#newProjectBtn').click();
    await page.getByLabel('Project name', { exact: true }).fill('Standalone project');
    await page.locator('#projectAcronym').fill('STND');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toHaveCount(0);
    expect(await page.evaluate(() => window.__folderDisk.directories)).toContain('standalone-project/attachments');
    expect((await readFolderJson(page, 'standalone-project/project.json')).project.title).toBe('Standalone project');
    expect((await readFolderJson(page, 'standalone-project/history.json')).schemaVersion).toBe(1);
});


test('the import shortcut and palette use the same folder picker', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page, tree);
    await page.keyboard.press('i');
    await expectProjectCount(page, 2);
    await identifyOpenProjects(page);
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#commandPaletteInput').fill('Import projects');
    await page.locator('.palette-item').first().click();
    await expectProjectCount(page, 2);
    await expect(page.locator('#appMessageModal')).toHaveCount(0);
});

test('rejects a legacy schema-6 project folder without modifying files or creating a backup', async ({ page }) => {
    await gotoApp(page);
    const legacyProject = JSON.stringify({ meta: { schemaVersion: 6, appId: 'teamos-kanban' }, board: { columns: [], tasks: [], settings: { title: 'Legacy' } }, extensions: {} });
    const legacyHistory = JSON.stringify({ version: 1, timeline: { version: 1, baselineEventId: 'b1', events: [] }, archives: {} });
    await mockFolderPicker(page, {
        files: { 'alpha/project.json': [...Buffer.from(legacyProject)], 'alpha/history.json': [...Buffer.from(legacyHistory)] },
        directories: ['alpha', 'alpha/attachments']
    });
    await page.locator('#importProjectsBtn').click();
    await expect(page.locator('#appMessageModal')).toContainText('Unsupported project.json format');
    await page.locator('#appMessageModal').getByRole('button', { name: 'OK', exact: true }).click();
    await expectProjectCount(page, 0);
    expect(await page.evaluate(() => window.__folderDisk.writes['alpha/project.json'] || 0)).toBe(0);
    expect(await page.evaluate(() => window.__folderDisk.directories.some((dir) => dir.includes('backup')))).toBe(false);
});

test('Sprint Analytics loads deferred folder history on entry without opening a workitem', async ({ page }) => {
    await gotoApp(page);
    await mockFolderPicker(page, tree);
    await page.locator('#importProjectsBtn').click();
    await expectProjectCount(page, 2);
    await identifyOpenProjects(page);
    await selectPortfolioBoard(page, 'US-25 Alpha — attachments and comments');
    await page.locator('[data-view-mode="dashboard"]').click();
    expect(await page.evaluate(() => window.__folderDisk.fullReads['alpha/history.json'] || 0)).toBe(0);
    await page.getByRole('button', { name: 'Sprint Analytics', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__folderDisk.fullReads['alpha/history.json'] || 0)).toBeGreaterThan(0);
    await expect(page.locator('.sprint-analytics')).toBeVisible();
});


test('Sprint Analytics reports deferred history errors and retries after repair', async ({ page }) => {
    await gotoApp(page);
    const broken = structuredClone(tree);
    const original = broken.files['alpha/history.json'];
    broken.files['alpha/history.json'] = [...Buffer.from(Buffer.from(original).toString('utf8').replace('"events":[', '"events":[invalid'))];
    await mockFolderPicker(page, broken);
    await page.locator('#importProjectsBtn').click();
    await expectProjectCount(page, 2);
    await identifyOpenProjects(page);
    await selectPortfolioBoard(page, 'US-25 Alpha — attachments and comments');
    await page.locator('[data-view-mode="dashboard"]').click();
    await page.getByRole('button', { name: 'Sprint Analytics', exact: true }).click();
    await expect(page.locator('#portfolioDashboard [role="alert"]')).toContainText('history.json');
    await expect(page.locator('.sprint-analytics')).toHaveCount(0);
    await page.evaluate(bytes => { window.__folderDisk.files['alpha/history.json'] = bytes; }, original);
    await page.locator('#portfolioDashboard').getByRole('button', { name: 'Load history / timeline', exact: true }).click();
    await expect(page.locator('.sprint-analytics')).toBeVisible();
    await expect(page.locator('#portfolioDashboard [role="alert"]')).toHaveCount(0);
});
