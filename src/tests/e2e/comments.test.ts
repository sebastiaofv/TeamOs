import { loadV1Fixture } from '../support/v1Fixtures';
import { answerAppMessage, showTimeline, toggleLanguage, gotoApp, seedPortfolioBoards, portfolioCard, readSavedBoard, installControlledPortfolioWriter, mutateExternalBoardFile, triggerExternalFileCheck, setTimelineSlider, openProjectPicker, identifyOpenProjects, expectProjectCount } from '../support/portfolio';
import { fixtureTree, mockFolderPicker, readFolderJson } from '../support/folderProjects';
import { test, expect } from '@playwright/test';


const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

test('formatted text and images keep their positions in preview, publication and the reopened folder', async ({ page }) => {
    const folder = 'tests/fixtures/manual/us-25/projects/alpha';
    const title = loadV1Fixture(folder).board.tasks[0].title;
    await gotoApp(page);
    await mockFolderPicker(page, fixtureTree(folder));
    const open = async () => {
        await page.locator('#importProjectsBtn').click();
        await expectProjectCount(page, 1);
        await identifyOpenProjects(page);
        if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
        await portfolioCard(page, title).click();
        await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    };
    await open();
    const editor = page.locator('#commentText');
    const composer = page.locator('.comment-composer');
    const preview = composer.locator('[data-format-action="preview"]');
    await editor.fill('Start');
    await editor.selectText();
    await composer.locator('[data-format-action="bold"]').click();
    await expect(editor).toHaveValue('**Start**');
    await editor.press('End');
    await page.keyboard.insertText('End');
    await editor.evaluate((field: HTMLTextAreaElement) => { field.selectionEnd = field.value.indexOf('End'); });
    await composer.locator('input[type="file"]').setInputFiles(['one.png', 'two.png'].map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })));
    await expect(editor).toHaveValue('**Start**[image:1][image:2]End');
    await expect(editor).toBeFocused();
    await editor.evaluate((field: HTMLTextAreaElement) => { field.selectionEnd = field.value.indexOf('[image:2]'); });
    await page.keyboard.insertText('https://example.test/step');
    const check = async (container: string) => {
        const content = page.locator(container).first().locator('.comment-text');
        await expect(content.locator('strong')).toHaveText('Start');
        await expect(content.locator('a')).toHaveAttribute('href', 'https://example.test/step');
        await expect(content.locator('img')).toHaveCount(2);
        await expect.poll(() => content.evaluate(node => {
            const copy = node.cloneNode(true) as HTMLElement;
            copy.querySelectorAll('img').forEach(image => image.replaceWith(`[${image.alt}]`));
            return copy.textContent;
        })).toBe('Start[one.png]https://example.test/step[two.png]End');
    };
    await preview.click();
    await check('.rt-preview');
    await composer.getByRole('button', { name: 'Post comment' }).click();
    await expect(editor).toBeVisible();
    await expect(editor).toHaveValue('');
    await check('.comment-publication');
    await expect.poll(async () => (await readFolderJson(page, 'project.json')).comments.at(-1)?.text).toContain('[image:2]');
    await page.locator('#taskDetailModalCloseBtn').click();
    await openProjectPicker(page);
    await page.getByRole('button', { name: 'Close project', exact: true }).click();
    await expectProjectCount(page, 0);
    await open();
    await check('.comment-publication');
    await expect.poll(() => page.locator('.comment-publication').first().locator('img').evaluateAll((images: HTMLImageElement[]) => images.map(image => image.naturalWidth))).toEqual([1, 1]);
    await expect(page.locator('.comment-publication').last()).toContainText('This image lives in attachments/');
});

for (const style of ['classic', 'modern']) {
    test(`mobile ${style} comments preview formatting and remove images without leaving markers`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(style => {
            localStorage.setItem('teamOsKanbanThemeStyle', style);
            localStorage.setItem('teamOsKanbanTheme', style === 'modern' ? 'dark' : 'light');
        }, style);
        await gotoApp(page);
        await seedPortfolioBoards(page, [{ id: 'p', title: 'Mobile comments', hasHandle: true, tasks: [{ id: 1, title: 'Conversation' }] }], { selectedBoardId: 'p' });
        if (style === 'modern') await toggleLanguage(page);
        await portfolioCard(page, 'Conversation').click();
        await page.getByRole('tab', { name: /^(Comments|Comentários)$/ }).click();
        const composer = page.locator('.comment-composer');
        const field = composer.locator('#commentText');
        await field.fill('- [color:green]OK[/color]\n- ++Test image++');
        await field.evaluate((input: HTMLTextAreaElement) => { input.selectionEnd = input.value.indexOf(' image'); });
        await composer.locator('input[type="file"]').setInputFiles(['one.png', 'two.png'].map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })));
        await composer.getByRole('button', { name: /one\.png/ }).click();
        await expect(field).toHaveValue('- [color:green]OK[/color]\n- ++Test[image:1] image++');
        await composer.locator('[data-format-action="preview"]').click();
        await expect(composer.locator('.rt-preview li .rt-color-green')).toHaveText('OK');
        await expect(composer.locator('.rt-preview li u')).toHaveText('Test image');
        await expect(composer.locator('.rt-preview li u img')).toHaveAttribute('alt', 'two.png');
        expect(await composer.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await composer.locator('[data-format-action="preview"]').click();
        await expect(field).toBeFocused();
        await field.press('Control+Enter');
        await expect(page.locator('.comment-publication li u img')).toHaveAttribute('alt', 'two.png');
        await expect(page.locator('.comment-publication li')).toHaveCount(2);
    });
}

test('a long unbroken author name wraps without widening the mobile conversation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page);
    const author = 'A'.repeat(150);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Mobile comments', hasHandle: true, members: [author], tasks: [{ id: 1, title: 'Conversation' }] }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Conversation').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();

    await page.locator('#commentText').fill('A comment with a long local author name.');
    await page.getByRole('button', { name: 'Post comment', exact: true }).click();
    const publication = page.locator('.comment-publication');
    await expect(publication.locator('header strong')).toHaveText(author);
    await publication.scrollIntoViewIfNeeded();
    expect(await page.locator('#taskDetailModal .modal-body').evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
    expect(await publication.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true);
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations.entries[0].author.name).toBe(author);
});

test('drafts survive closing, publication requires an author, and text stays safe and independent', async ({ page }) => {
    const destinations: string[] = [];
    page.on('request', (request) => { if (request.url().includes('example.test')) destinations.push(request.url()); });
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Comments', hasHandle: true, members: ['Explicit Bruno'], tasks: [{ id: 1, title: 'Workitem', description: 'Original description', status: 'done' }] }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Workitem').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await page.locator('#commentText').fill('<img src=https://example.test/x onerror=alert(1)>\n@Ana https://example.test/review javascript:alert(1)');

    await page.keyboard.press('Escape');
    await portfolioCard(page, 'Workitem').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('#commentText')).toHaveValue(/@Ana/);
    await page.locator('#commentText').press('Control+Enter');
    await expect(page.locator('.comment-publication')).toHaveCount(1);
    await expect(page.locator('#commentText')).toHaveValue('');
    await expect(page.locator('.comment-publication img')).toHaveCount(0);
    await expect(page.locator('.comment-publication a').first()).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.locator('#detailDescription')).toHaveText('Original description');
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations.entries.length).toBe(1);
    const saved = await readSavedBoard(page, 'p');
    expect(saved.board.tasks[0]).toMatchObject({ description: 'Original description', status: 'done', assignees: [] });
    expect(saved.extensions.timeline.events.filter((event: { kind: string }) => event.kind === 'task.comment.published')).toHaveLength(1);
    expect(JSON.stringify(saved.extensions.timeline)).not.toContain('javascript:alert');
    expect(destinations).toEqual([]);
});

test('image markers and formatting count towards the limit without truncating the draft', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Comments', hasHandle: true, tasks: [{ id: 1, title: 'Length limit' }] }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Length limit').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    const field = page.locator('#commentText');
    const draft = `**${'a'.repeat(9988)}**`;
    const add = () => page.locator('.comment-composer input[type=file]').setInputFiles({ name: 'limit.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await field.fill(draft);
    await add();
    await expect(page.locator('.comment-error')).toContainText('10,000 characters');
    await expect(field).toHaveValue(draft);
    await expect(page.locator('.comment-draft-images img')).toHaveCount(0);
    await field.fill(draft.replace('a', ''));
    await add();
    await expect(page.locator('.comment-input-help')).toContainText('10000 / 10 000');
    await field.press('Control+Enter');
    await expect(page.locator('.comment-publication img')).toHaveAttribute('alt', 'limit.png');
    await expect(page.locator('.comment-text strong')).toHaveText('a'.repeat(9987));
});

test('pasted screenshots and selected images validate actual content and published images are immutable', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Images', hasHandle: true, members: ['Image author'], tasks: [{ id: 1, title: 'Screenshots', status: 'to-do' }] }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Screenshots').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();

    await page.locator('#commentText').evaluate((element, encoded) => {
        const data = new DataTransfer();
        data.items.add(new File([Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))], 'paste.png', { type: 'image/png' }));
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, png);
    await expect(page.locator('.comment-composer .comment-image img')).toHaveCount(1);
    // Declared JPEG / .jpg name, real PNG: sniffed content wins, unchanged bytes are preserved.
    await page.locator('.comment-composer input[type="file"]').setInputFiles({ name: 'actually-png.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') });
    await expect(page.locator('.comment-composer .comment-image img')).toHaveCount(2);
    const encoded = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
        return { jpeg: canvas.toDataURL('image/jpeg').split(',')[1], webp: canvas.toDataURL('image/webp').split(',')[1] };
    });
    await page.locator('.comment-composer input[type="file"]').setInputFiles([
        { name: 'canvas.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(encoded.jpeg, 'base64') },
        { name: 'canvas.webp', mimeType: 'image/webp', buffer: Buffer.from(encoded.webp, 'base64') }
    ]);
    await expect(page.locator('.comment-composer .comment-image img')).toHaveCount(4);
    await page.locator('.comment-composer input[type="file"]').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload="alert(1)"></svg>') });
    await expect(page.locator('.comment-error')).toContainText('Invalid image content');
    await expect(page.locator('.comment-composer .comment-image img')).toHaveCount(4);
    await page.getByRole('button', { name: 'Post comment', exact: true }).click();
    await expect(page.locator('.comment-publication img')).toHaveCount(4);
    await expect(page.locator('.comment-publication button')).toHaveCount(4);
    await page.getByRole('button', { name: 'Enlarge paste.png', exact: true }).click();
    await expect(page.locator('.comment-publication a[download]')).toHaveCount(0);
    await expect(page.locator('.comment-image-viewer')).toBeVisible();
    await expect(page.locator('.comment-image-viewer a[download]')).toHaveAttribute('download', 'paste.png');
    await page.keyboard.press('Escape');
    await expect(page.locator('#taskDetailModal')).toBeVisible();
    await expect(page.locator('.comment-image-viewer')).toHaveCount(0);
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations.entries.length).toBe(1);
    const saved = await readSavedBoard(page, 'p');
    expect(saved.extensions.conversations.entries[0].images[1].mime).toBe('image/png');
    expect(saved.extensions.conversations.entries[0].images.map((image: { mime: string }) => image.mime)).toEqual(['image/png', 'image/png', 'image/jpeg', 'image/webp']);
    expect(saved.board.tasks[0].attachments).toEqual([]);
});

test('a failed save keeps the applied publication and retry saves that same record once', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Retry comments', hasHandle: true, members: ['Author'], tasks: [{ id: 1, title: 'Retry workitem', status: 'to-do' }] }], { selectedBoardId: 'p' });
    await installControlledPortfolioWriter(page, { boardId: 'p', failWrites: 1 });
    await portfolioCard(page, 'Retry workitem').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await page.locator('#commentText').fill('Applied only once');
    await page.getByRole('button', { name: 'Post comment', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(1);
    const id = await page.locator('.comment-publication').getAttribute('data-comment-id');
    await expect(page.locator('#commentText')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.locator('.header-project-picker > .chip-save-state.error')).toBeVisible();
    await openProjectPicker(page); await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations?.entries.length).toBe(1);
    const saved = await readSavedBoard(page, 'p');
    expect(saved.extensions.conversations.entries[0].id).toBe(id);
    expect(saved.extensions.timeline.events.filter((event: { kind: string }) => event.kind === 'task.comment.published')).toHaveLength(1);
});

test('manual volume fixture paginates by publication order and historic snapshots cannot show future posts', async ({ page }) => {
    const fixture = loadV1Fixture('tests/fixtures/manual/us-7');
    const literal = '**literal** [image:1] https://example.test/legacy';
    fixture.extensions.conversations.entries.find((entry: { id: string }) => entry.id === 'us7-comment-55').text = literal;
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: fixture.board.settings.title, hasHandle: true, tasks: fixture.board.tasks, extensions: fixture.extensions }], { selectedBoardId: 'p' });
    await portfolioCard(page, 'Delivery conversation').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(50);
    const legacy = page.locator('.comment-publication').first().locator('.comment-text');
    await expect(legacy).toHaveText(literal);
    await expect(legacy.locator('a')).toHaveAttribute('href', 'https://example.test/legacy');
    await expect(page.locator('.comment-publication').first()).toHaveAttribute('data-comment-id', 'us7-comment-55');
    await expect(page.locator('.comment-publication').last()).toHaveAttribute('data-comment-id', 'us7-comment-6');
    await page.getByRole('button', { name: 'Load earlier comments', exact: true }).scrollIntoViewIfNeeded();
    const reading = page.locator('[data-comment-id="us7-comment-6"]');
    const beforeTop = (await reading.boundingBox())!.y;
    await page.getByRole('button', { name: 'Load earlier comments', exact: true }).click();
    expect(Math.abs((await reading.boundingBox())!.y - beforeTop)).toBeLessThan(2);
    await expect(page.locator('.comment-publication')).toHaveCount(55);
    await expect(page.locator('.comment-publication').first()).toHaveAttribute('data-comment-id', 'us7-comment-55');
    await expect(page.locator('.comment-publication').last()).toHaveAttribute('data-comment-id', 'us7-comment-1');
    await page.keyboard.press('Escape');
    await showTimeline(page);
    await setTimelineSlider(page, 1);
    await page.locator('[data-view-mode="board"]').click();
    // Historical cards retain their projected source and open a read-only detail.
    await portfolioCard(page, 'Delivery conversation').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(1);
    await expect(page.locator('.comment-composer')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('[data-action="timeline-restore"]').click();
    await answerAppMessage(page, { button: 'Restore this state' });
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.timeline.events.at(-1).kind).toBe('board.restored');
    await portfolioCard(page, 'Delivery conversation').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(50);
    await expect(page.locator('.comment-composer')).toBeVisible();
    expect((await readSavedBoard(page, 'p')).extensions.conversations.entries).toHaveLength(56);
});

test('independent external edits preserve unsaved publications and the unsent composer draft', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Conflict comments', hasHandle: true, members: ['Author'], tasks: [{ id: 1, title: 'Conflict item', status: 'to-do' }] }], { selectedBoardId: 'p' });
    const external = await readSavedBoard(page, 'p');
    await installControlledPortfolioWriter(page, { boardId: 'p', failWrites: 1 });
    await portfolioCard(page, 'Conflict item').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await page.locator('#commentText').fill('Locally published, not saved');
    await page.getByRole('button', { name: 'Post comment', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(1);
    await page.locator('#commentText').fill('Unsent draft also survives');
    await page.keyboard.press('Escape');
    external.board.tasks[0].title = 'External item';
    await mutateExternalBoardFile(page, { boardId: 'p', payload: external }); await triggerExternalFileCheck(page);
    await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations.entries[0].text).toBe('Locally published, not saved');
    await expect(page.locator('#projectReconciliationModal')).toHaveCount(0);
    await portfolioCard(page, 'External item').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-publication')).toHaveCount(1);
    await expect(page.locator('#commentText')).toHaveValue('Unsent draft also survives');
});

test('opening comments reports structurally PNG-looking but undecodable image content rather than dropping it', async ({ page }) => {
    await gotoApp(page);
    const fixture = loadV1Fixture('tests/fixtures/manual/us-7');
    const corrupt = Buffer.from(png, 'base64'); corrupt.fill(0, 41, 54);
    const targetEntry = [...fixture.extensions.conversations.entries].reverse().find((entry: { images?: unknown[] }) => entry.images?.length);
    targetEntry.images[0].dataUrl = `data:image/png;base64,${corrupt.toString('base64')}`;
    await seedPortfolioBoards(page, [{ id: 'p', title: fixture.board.settings.title, hasHandle: true, tasks: fixture.board.tasks, extensions: fixture.extensions }], { selectedBoardId: 'p' });
    await portfolioCard(page, fixture.board.tasks[0].title).click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await expect(page.locator('.comment-images [role="alert"]').first()).toBeVisible();
});

test('external removal retains an orphaned draft for recovery instead of deleting it', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [{ id: 'p', title: 'Draft recovery', hasHandle: true, members: ['Draft author'], tasks: [{ id: 1, title: 'Draft item', status: 'to-do' }] }], { selectedBoardId: 'p' });
    const disk = await readSavedBoard(page, 'p');
    await portfolioCard(page, 'Draft item').click();
    await page.getByRole('tab', { name: 'Comments', exact: true }).click();
    await page.locator('#commentText').fill('Recover this unsent text');
    disk.board.tasks = [];
    await mutateExternalBoardFile(page, { boardId: 'p', payload: disk }); await triggerExternalFileCheck(page);
    await expect(page.locator('#taskDetailModal')).toHaveCount(0);
    await page.getByText('Recover draft for Draft item', { exact: true }).click();
    await expect(page.getByLabel('Retained draft text', { exact: true })).toHaveValue('Recover this unsent text');
    await expect(page.getByRole('button', { name: 'Download recovery copy', exact: true })).toBeVisible();
});

for (const language of ['en', 'pt'] as const) {
    test(`dedicated Comments tab keeps drafts, posts as the selected project member, and prepends publications (${language})`, async ({ page }) => {
        await gotoApp(page);
        await seedPortfolioBoards(page, [{ id: 'p', title: 'Tab review', hasHandle: true, tasks: [{ id: 1, title: 'Selected workitem' }] }], { selectedBoardId: 'p' });
        if (language === 'pt') await toggleLanguage(page);
        await portfolioCard(page, 'Selected workitem').click();
        const comments = page.getByRole('tab', { name: language === 'pt' ? 'Comentários' : 'Comments', exact: true });
        const details = page.getByRole('tab', { name: language === 'pt' ? 'Detalhes' : 'Details', exact: true });
        const history = page.getByRole('tab', { name: language === 'pt' ? 'Histórico' : 'History', exact: true });
        await expect(page.locator('.task-conversation')).toBeHidden();
        await details.press('ArrowRight');
        await expect(page.getByRole('tab', { name: /^(Relations|Relações)$/ })).toBeFocused();
        await page.getByRole('tab', { name: /^(Relations|Relações)$/ }).press('ArrowRight');
        const attachments = page.getByRole('tab', { name: /^(Attachments|Anexos)$/ });
        await expect(attachments).toBeFocused();
        await attachments.press('ArrowRight');
        await expect(comments).toBeFocused();
        await expect(comments).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('.comment-posting-as')).toContainText('Test user');
        await expect(page.locator('#commentAuthor')).toHaveCount(0);
        await page.locator('#commentText').fill('First line\nSecond line');
        await comments.press('End'); await expect(history).toBeFocused();
        await expect(page.locator('.task-conversation')).toBeHidden();
        await history.press('ArrowRight'); await expect(details).toBeFocused();
        await details.press('ArrowLeft'); await expect(history).toBeFocused();
        await history.press('Home'); await expect(details).toBeFocused();
        await comments.click();
        await expect(page.locator('#commentText')).toHaveValue('First line\nSecond line');
        const post = page.getByRole('button', { name: language === 'pt' ? 'Publicar comentário' : 'Post comment', exact: true });
        await post.click();
        await expect(page.locator('.comment-publication')).toHaveCount(1);
        await expect(page.locator('.comment-publication strong')).toHaveText('Test user');
        await page.locator('#commentText').fill('Newest publication'); await post.click();
        await expect(page.locator('.comment-publication')).toHaveCount(2);
        await expect(page.locator('.comment-publication').first()).toContainText('Newest publication');
        await expect(page.locator('.comment-publication').last().locator('.comment-text')).toHaveText(/^First line\nSecond line$/, { useInnerText: true });
        const time = page.locator('.comment-publication time').first();
        const at = await time.getAttribute('datetime');
        const iso = new Date(at!).toISOString(); const expected = `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}`;
        await expect(time).toHaveText(expected);
        expect((await page.locator('.comment-composer').boundingBox())!.y).toBeLessThan((await page.locator('.comment-list').boundingBox())!.y);
        await expect.poll(async () => (await readSavedBoard(page, 'p')).extensions.conversations.entries.length).toBe(2);
        expect((await readSavedBoard(page, 'p')).extensions.conversations.entries[0].author.name).toBe('Test user');
    });
}
