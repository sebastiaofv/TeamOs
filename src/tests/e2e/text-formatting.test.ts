import { test, expect, type Locator, type Page } from '@playwright/test';
import { seedControlProject } from '../support/control';
import {
    answerAppMessage,
    confirmCsvExport,
    gotoApp,
    portfolioCard,
    readSavedBoard,
    seedPortfolioBoards,
    selectTableView,
    showTimeline,
    toggleLanguage,
    toggleTheme,
    waitForBoardWrites
} from '../support/portfolio';

async function chooseTheme(page: Page, name: 'Classic' | 'Modern') {
    await page.locator('#appSettingsBtn').click();
    await page.getByRole('radio', { name, exact: true }).check();
    await page.keyboard.press('Escape');
    await expect(page.locator('#appSettingsModal')).toBeHidden();
}

async function selectRange(textarea: Locator, start: number, end: number) {
    await textarea.focus();
    await textarea.evaluate((el, range) => {
        const node = el as HTMLTextAreaElement;
        node.setSelectionRange(range.start, range.end);
        node.dispatchEvent(new Event('select', { bubbles: true }));
    }, { start, end });
}

test.describe('Project Control formatting (issue #130)', () => {
    test('risk formatting survives tab changes, saving, history and read-only reopening', async ({ page }) => {
        await seedControlProject(page);
        const open = page.getByRole('button', { name: 'Supplier availability', exact: true });
        await open.click();
        const modal = page.locator('.control-modal');
        await modal.getByRole('button', { name: 'Edit', exact: true }).click();
        const description = modal.locator('#control-description');
        const editor = modal.locator('[data-field-id="control-description"]');
        await description.fill('a'.repeat(10000));
        await selectRange(description, 0, 3);
        await description.press('Control+b');
        await expect(description).toHaveValue('a'.repeat(10000));
        await description.fill('Supplier delay\n<img src=x>');
        await selectRange(description, 0, 8);
        await description.press('Control+b');
        await expect(description).toHaveValue('**Supplier** delay\n<img src=x>');
        await editor.locator('[data-format-action=bold]').click();
        await expect(description).toHaveValue('Supplier delay\n<img src=x>');
        await editor.locator('[data-format-action=color]').click();
        await expect(page.locator('.rt-color-popover')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('.rt-color-popover')).toBeHidden();
        await expect(modal).toBeVisible();
        await editor.locator('[data-format-action=color]').click();
        await page.locator('[data-color-choice=blue]').click();
        await editor.locator('[data-format-action=preview]').click();
        await expect(editor.locator('.rt-color-blue')).toHaveText('Supplier');
        await modal.locator('#control-tab-response').click();
        await expect(modal.getByRole('toolbar')).toHaveCount(3);
        await modal.locator('#control-mitigationPlan').fill('- Check **stock**\n- Call buyer');
        await modal.locator('#control-contingencyPlan').fill('++Switch++');
        await modal.locator('#control-actualImpact').fill('~~None~~');
        await modal.locator('#control-tab-details').click();
        await expect(editor.locator('.rt-color-blue')).toHaveText('Supplier');
        await modal.getByRole('button', { name: 'Save', exact: true }).click();
        await waitForBoardWrites(page);
        const saved = await readSavedBoard(page, 'control');
        expect(saved.extensions.projectControl.records).toContainEqual(expect.objectContaining({
            id: 'ATL-RK-1', description: '[color:blue]Supplier[/color] delay\n<img src=x>'
        }));

        const search = page.locator('#control-risks-search');
        await search.fill('check stock');
        await expect(open).toBeVisible();
        await page.locator('#tableColumns-control-risks > button').click();
        await page.locator('[data-column-choice=description]').getByRole('button', { name: /^Show / }).click();
        await page.keyboard.press('Escape');
        await expect(page.locator('.control-table td[data-column=description]')).toHaveText('Supplier delay <img src=x>');
        await page.locator('#tableExportCsv-control-risks').click();
        const download = page.waitForEvent('download');
        await confirmCsvExport(page, ';');
        const csv = await (await download).createReadStream();
        let contents = '';
        for await (const chunk of csv) contents += chunk.toString();
        expect(contents).toContain('Supplier delay\n<img src=x>');
        expect(contents).not.toContain('[color:');
        await search.clear();

        const checkDetails = async () => {
            await open.click();
            await expect(modal.locator('.formatted-text .rt-color-blue')).toHaveText('Supplier');
            await expect(modal.locator('.formatted-text img, .rt-editor, .modal-footer .btn-primary')).toHaveCount(0);
            await expect(modal.locator('.formatted-text br')).toHaveCount(1);
            await modal.locator('#control-tab-response').click();
            await expect(modal.locator('li strong')).toHaveText('stock');
            await expect(modal.locator('.formatted-text u')).toHaveText('Switch');
            await expect(modal.locator('.formatted-text s')).toHaveText('None');
        };
        await open.click();
        await modal.getByLabel('Status', { exact: true }).selectOption('in-mitigation');
        await modal.locator('.modal-close').click();
        await waitForBoardWrites(page, 2);
        await showTimeline(page);
        await page.locator('.timeline-event-item[data-event-index="1"] [data-action="timeline-select-event"]').click();
        await page.locator('[data-view-mode="control"]').click();
        await checkDetails();
        await modal.locator('.modal-close').click();
        await gotoApp(page);
        await seedPortfolioBoards(page, [{ id: 'readonly', title: 'Reopened', hasHandle: false, tasks: saved.board.tasks, extensions: saved.extensions }], { selectedBoardId: 'readonly' });
        await page.locator('[data-view-mode=control]').click();
        await checkDetails();
    });

    for (const style of ['Classic', 'Modern'] as const) for (const mode of ['light', 'dark']) {
        test(`new decisions and deliverables support ${style} ${mode} on desktop and phone`, async ({ page }) => {
            await seedControlProject(page);
            await chooseTheme(page, style);
            if (await page.locator('html').getAttribute('data-theme') !== mode) await toggleTheme(page);
            await page.locator('#tableCreateRecord-control-risks').click();
            await page.locator('#control-kind').selectOption('deliverables');
            const modal = page.locator('.control-modal');
            await expect(modal.getByRole('toolbar')).toHaveCount(1);
            await modal.getByRole('button', { name: 'Bold', exact: true }).click();
            await expect(modal.locator('#control-description')).toHaveValue('****');
            await modal.locator('.modal-close').click();
            await answerAppMessage(page, { button: 'Discard changes' });
            await page.setViewportSize({ width: 390, height: 844 });
            await toggleLanguage(page);
            await page.locator('#control-decisions-tab').click();
            await page.locator('#tableCreateRecord-control-decisions').click();
            await expect(modal.getByRole('toolbar')).toHaveCount(2);
            await modal.locator('#control-title').fill('Decisão técnica');
            const rationale = modal.getByLabel('Fundamentação', { exact: true });
            await rationale.fill('Compatibilidade');
            await rationale.selectText();
            await modal.locator('[data-field-id=control-rationale]').getByRole('button', { name: 'Negrito' }).click();
            await expect(rationale).toHaveValue('**Compatibilidade**');
            expect(await modal.locator('.rt-toolbar, .modal-body').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth))).toBe(true);
            await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
            await page.getByRole('button', { name: 'Decisão técnica', exact: true }).click();
            await expect(modal.locator('.formatted-text strong')).toHaveText('Compatibilidade');
        });
    }
});

test.describe('workitem text formatting toolbar (issue #113)', () => {
    test.beforeEach(async ({ page }) => {
        await gotoApp(page);
    });

    test('toolbar wraps, toggles, inserts markers, handles color picker and inline preview', async ({ page }) => {
        await seedPortfolioBoards(page, [
            { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
        ], { selectedBoardId: 'p1' });

        await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
        await page.locator('#taskName').fill('Formatted task');

        const editor = page.locator('.rt-editor[data-field-id="taskDescription"]');
        const textarea = page.locator('#taskDescription');

        await textarea.fill('alpha beta gamma delta\nitem one\nitem two');

        // Bold wrap + toggle unwrap + re-wrap
        await selectRange(textarea, 0, 5);
        await editor.locator('[data-format-action="bold"]').click();
        await expect(textarea).toHaveValue('**alpha** beta gamma delta\nitem one\nitem two');
        await expect(textarea).toBeFocused();
        await editor.locator('[data-format-action="bold"]').click();
        await expect(textarea).toHaveValue('alpha beta gamma delta\nitem one\nitem two');
        await editor.locator('[data-format-action="bold"]').click();
        await expect(textarea).toHaveValue('**alpha** beta gamma delta\nitem one\nitem two');

        // Italic on "beta"
        const valAfterBold = await textarea.inputValue();
        const betaStart = valAfterBold.indexOf('beta');
        await selectRange(textarea, betaStart, betaStart + 4);
        await editor.locator('[data-format-action="italic"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* gamma delta\nitem one\nitem two');

        // Underline on "gamma"
        const valAfterItalic = await textarea.inputValue();
        const gammaStart = valAfterItalic.indexOf('gamma');
        await selectRange(textarea, gammaStart, gammaStart + 5);
        await editor.locator('[data-format-action="underline"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ delta\nitem one\nitem two');

        // Strikethrough on "delta"
        const valAfterUnderline = await textarea.inputValue();
        const deltaStart = valAfterUnderline.indexOf('delta');
        await selectRange(textarea, deltaStart, deltaStart + 5);
        await editor.locator('[data-format-action="strike"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\nitem one\nitem two');

        // Bullet list on the two lines
        const valAfterStrike = await textarea.inputValue();
        const itemOneStart = valAfterStrike.indexOf('item one');
        await selectRange(textarea, itemOneStart, valAfterStrike.length);
        await editor.locator('[data-format-action="list"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\n- item one\n- item two');

        // Color picker: Escape closes only popover, leaving task editor open
        const valAfterList = await textarea.inputValue();
        const oneStart = valAfterList.indexOf('item one');
        await selectRange(textarea, oneStart, oneStart + 8);
        await editor.locator('[data-format-action="color"]').click();
        await expect(page.locator('.rt-color-popover')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('.rt-color-popover')).toBeHidden();
        await expect(page.locator('#taskModal')).toBeVisible();

        // Color picker: apply red, switch to blue, then remove color, then apply green
        await selectRange(textarea, oneStart, oneStart + 8);
        await editor.locator('[data-format-action="color"]').click();
        await page.locator('.rt-color-popover [data-color-choice="red"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\n- [color:red]item one[/color]\n- item two');
        await expect(textarea).toBeFocused();

        await editor.locator('[data-format-action="color"]').click();
        await page.locator('.rt-color-popover [data-color-choice="blue"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\n- [color:blue]item one[/color]\n- item two');

        await editor.locator('[data-format-action="color"]').click();
        await page.locator('.rt-color-popover [data-color-choice="reset"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\n- item one\n- item two');

        await editor.locator('[data-format-action="color"]').click();
        await page.locator('.rt-color-popover [data-color-choice="green"]').click();
        await expect(textarea).toHaveValue('**alpha** *beta* ++gamma++ ~~delta~~\n- [color:green]item one[/color]\n- item two');

        // Inline Preview toggle renders formatted elements and disables format buttons
        await editor.locator('[data-format-action="preview"]').click();
        const preview = editor.locator('.rt-preview');
        await expect(preview).toBeVisible();
        await expect(textarea).toBeHidden();
        await expect(editor.locator('[data-format-action="bold"]')).toBeDisabled();
        await expect(preview.locator('strong')).toHaveText('alpha');
        await expect(preview.locator('em')).toHaveText('beta');
        await expect(preview.locator('u')).toHaveText('gamma');
        await expect(preview.locator('s')).toHaveText('delta');
        await expect(preview.locator('ul li')).toHaveCount(2);
        await expect(preview.locator('span.rt-color-green')).toHaveText('item one');

        // Toggle back to Edit
        await editor.locator('[data-format-action="preview"]').click();
        await expect(textarea).toBeVisible();
        await expect(preview).toHaveCount(0);

        // Save and verify rendering in Task Detail + raw string persistence
        await page.locator('#taskModalSaveBtn').click();
        await expect(page.locator('#taskModal')).toBeHidden();
        await expect(page.locator('#taskDetailModal')).toBeVisible();

        const desc = page.locator('#detailDescription');
        await expect(desc.locator('strong')).toHaveText('alpha');
        await expect(desc.locator('em')).toHaveText('beta');
        await expect(desc.locator('u')).toHaveText('gamma');
        await expect(desc.locator('s')).toHaveText('delta');
        await expect(desc.locator('ul li')).toHaveCount(2);
        await expect(desc.locator('span.rt-color-green')).toHaveText('item one');

        await waitForBoardWrites(page);
        const saved = await readSavedBoard(page, 'p1');
        expect(saved.board.tasks[0].description).toBe('**alpha** *beta* ++gamma++ ~~delta~~\n- [color:green]item one[/color]\n- item two');
    });

    test('keyboard shortcuts format selected text and Ctrl+Enter still saves', async ({ page }) => {
        await seedPortfolioBoards(page, [
            { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
        ], { selectedBoardId: 'p1' });

        await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
        await page.locator('#taskName').fill('Keyboard formatting');
        const textarea = page.locator('#taskDescription');
        await textarea.fill('bold italic under strike');

        await selectRange(textarea, 0, 4);
        await page.keyboard.press('Control+b');
        await expect(textarea).toHaveValue('**bold** italic under strike');

        const afterB = await textarea.inputValue();
        await selectRange(textarea, afterB.indexOf('italic'), afterB.indexOf('italic') + 6);
        await page.keyboard.press('Control+i');
        await expect(textarea).toHaveValue('**bold** *italic* under strike');

        const afterI = await textarea.inputValue();
        await selectRange(textarea, afterI.indexOf('under'), afterI.indexOf('under') + 5);
        await page.keyboard.press('Control+u');
        await expect(textarea).toHaveValue('**bold** *italic* ++under++ strike');

        const afterU = await textarea.inputValue();
        await selectRange(textarea, afterU.indexOf('strike'), afterU.indexOf('strike') + 6);
        await page.keyboard.press('Control+Shift+X');
        await expect(textarea).toHaveValue('**bold** *italic* ++under++ ~~strike~~');

        await page.keyboard.press('Control+Enter');
        await expect(page.locator('#taskModal')).toBeHidden();
        await expect(page.locator('#detailDescription strong')).toHaveText('bold');
        await expect(page.locator('#detailDescription em')).toHaveText('italic');
        await expect(page.locator('#detailDescription u')).toHaveText('under');
        await expect(page.locator('#detailDescription s')).toHaveText('strike');
    });

    test('renders formatted text in Story, Epic and Bug long-text fields', async ({ page }) => {
        await seedPortfolioBoards(page, [
            { id: 'p1', title: 'Project One', hasHandle: true, tasks: [] }
        ], { selectedBoardId: 'p1' });

        // Story with formatted Acceptance Criteria
        await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
        await page.locator('#workitemType').selectOption('story');
        await page.locator('#taskName').fill('Formatted Story');
        const acEditor = page.locator('.rt-editor[data-field-id="workitem-acceptanceCriteria"]');
        const acInput = page.locator('#workitem-acceptanceCriteria');
        await expect(acEditor.locator('.rt-toolbar')).toBeVisible();
        await acInput.fill('User sees confirmation');
        await selectRange(acInput, 0, 4);
        await acEditor.locator('[data-format-action="bold"]').click();
        await acEditor.locator('[data-format-action="list"]').click();
        await page.locator('#taskModalSaveBtn').click();
        await expect(page.locator('.workitem-field-acceptanceCriteria li strong')).toHaveText('User');
        await page.locator('#taskDetailModalCloseBtn').click();

        // Epic with objective, scope, businessValue toolbars
        await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
        await page.locator('#workitemType').selectOption('epic');
        await page.locator('#taskName').fill('Formatted Epic');
        for (const field of ['objective', 'scope', 'businessValue']) {
            const fieldEditor = page.locator(`.rt-editor[data-field-id="workitem-${field}"]`);
            await expect(fieldEditor.locator('.rt-toolbar')).toBeVisible();
            const area = page.locator(`#workitem-${field}`);
            await area.fill(`Epic ${field}`);
            await selectRange(area, 0, 4);
            await fieldEditor.locator('[data-format-action="underline"]').click();
        }
        await page.locator('#taskModalSaveBtn').click();
        for (const field of ['objective', 'scope', 'businessValue']) {
            await expect(page.locator(`.workitem-field-${field} u`)).toHaveText('Epic');
        }
        await page.locator('#taskDetailModalCloseBtn').click();

        // Bug with stepsToReproduce, expectedResult, actualResult, environment toolbars
        await page.getByRole('button', { name: 'Create workitem', exact: true }).click();
        await page.locator('#workitemType').selectOption('bug');
        await page.locator('#taskName').fill('Formatted Bug');
        for (const field of ['stepsToReproduce', 'expectedResult', 'actualResult', 'environment']) {
            const fieldEditor = page.locator(`.rt-editor[data-field-id="workitem-${field}"]`);
            await expect(fieldEditor.locator('.rt-toolbar')).toBeVisible();
            const area = page.locator(`#workitem-${field}`);
            await area.fill(`Bug ${field}`);
            await selectRange(area, 0, 3);
            await fieldEditor.locator('[data-format-action="italic"]').click();
        }
        await page.locator('#taskModalSaveBtn').click();
        for (const field of ['stepsToReproduce', 'expectedResult', 'actualResult', 'environment']) {
            await expect(page.locator(`.workitem-field-${field} em`)).toHaveText('Bug');
        }
    });

    test('preserves plain text compatibility, prevents XSS and supports plain-text search', async ({ page }) => {
        const plainText = 'Upgrade C++11 to C++20: compute 2 * 3 * 4 with foo_bar_baz and a - b';
        const xssText = '<script>window.__xss=1</script> **<img src=x onerror="window.__xss=2">** [color:red;background:url(x)]safe[/color]';

        await seedPortfolioBoards(page, [
            {
                id: 'p1',
                title: 'Project One',
                hasHandle: true,
                tasks: [
                    { id: 1, title: 'Plain task', status: 'backlog', description: plainText },
                    { id: 2, title: 'XSS task', status: 'backlog', description: xssText },
                    { id: 3, title: 'Empty task', status: 'backlog', description: '' },
                    { id: 4, title: 'Searchable task', status: 'backlog', description: '**Rocket** [color:purple]launch[/color] ++sequence++' }
                ]
            }
        ], { selectedBoardId: 'p1' });

        // Plain text task renders identically with zero spurious formatting elements
        await portfolioCard(page, 'Plain task').click();
        await expect(page.locator('#detailDescription')).toHaveText(plainText);
        await expect(page.locator('#detailDescription strong, #detailDescription em, #detailDescription u, #detailDescription s, #detailDescription ul')).toHaveCount(0);
        await page.locator('#taskDetailModalCloseBtn').click();

        // Empty description keeps "-"
        await portfolioCard(page, 'Empty task').click();
        await expect(page.locator('#detailDescription')).toHaveText('-');
        await page.locator('#taskDetailModalCloseBtn').click();

        // XSS payload renders strictly as text with no injected elements or execution
        await portfolioCard(page, 'XSS task').click();
        await expect(page.locator('#detailDescription script, #detailDescription img')).toHaveCount(0);
        await expect(page.locator('#detailDescription')).toContainText('<script>window.__xss=1</script>');
        await expect(page.locator('#detailDescription strong')).toHaveText('<img src=x onerror="window.__xss=2">');
        await expect(page.locator('#detailDescription')).toContainText('[color:red;background:url(x)]safe[/color]');
        expect(await page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss)).toBeUndefined();
        await page.locator('#taskDetailModalCloseBtn').click();

        // Searching plain text matches formatted descriptions
        await page.locator('#portfolioSearchInput').fill('rocket launch sequence');
        await expect(portfolioCard(page, 'Searchable task')).toBeVisible();
        await expect(portfolioCard(page, 'Plain task')).toHaveCount(0);
    });

    test('supports EN/PT labels, Classic/Modern themes, Light/Dark modes and mobile width without overflow', async ({ page }) => {
        await seedPortfolioBoards(page, [
            {
                id: 'p1',
                title: 'Project One',
                hasHandle: true,
                tasks: [
                    { id: 1, type: 'story', title: 'Story A', status: 'backlog', description: '**Bold** [color:blue]info[/color]', acceptanceCriteria: '- ++Ready++' }
                ]
            }
        ], { selectedBoardId: 'p1' });

        // Verify PT translations
        await toggleLanguage(page);
        await page.locator('[data-view-mode="table"]').click();
        await selectTableView(page, 'stories');
        await page.locator('#workitemsTable tbody').getByRole('button', { name: 'Story A', exact: true }).click();
        await page.locator('#taskDetailEditBtn').click();

        const descEditor = page.locator('.rt-editor[data-field-id="taskDescription"]');
        await expect(descEditor.locator('[data-format-action="bold"]')).toHaveAttribute('aria-label', 'Negrito');
        await expect(descEditor.locator('[data-format-action="italic"]')).toHaveAttribute('aria-label', 'Itálico');
        await expect(descEditor.locator('[data-format-action="underline"]')).toHaveAttribute('aria-label', 'Sublinhado');
        await expect(descEditor.locator('[data-format-action="strike"]')).toHaveAttribute('aria-label', 'Rasurado');
        await expect(descEditor.locator('[data-format-action="list"]')).toHaveAttribute('aria-label', 'Lista com marcadores');
        await expect(descEditor.locator('[data-format-action="color"]')).toHaveAttribute('aria-label', 'Cor do texto');
        await expect(descEditor.locator('[data-format-action="preview"]')).toContainText('Pré-visualizar');
        await page.locator('#taskModalCancelBtn').click();

        // Switch back to EN and check Classic/Modern + Light/Dark at 390px mobile width
        await toggleLanguage(page);
        await page.setViewportSize({ width: 390, height: 844 });

        for (const style of ['Classic', 'Modern'] as const) {
            await chooseTheme(page, style);
            for (const mode of ['light', 'dark'] as const) {
                const currentTheme = await page.locator('html').getAttribute('data-theme');
                if (currentTheme !== mode) await toggleTheme(page);

                await page.locator('#workitemsTable tbody').getByRole('button', { name: 'Story A', exact: true }).click();
                const detailModal = page.locator('#taskDetailModal .modal-content');
                await expect(detailModal.locator('#detailDescription span.rt-color-blue')).toBeVisible();
                expect(await detailModal.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

                await page.locator('#taskDetailEditBtn').click();
                const editorModal = page.locator('#taskModal .modal-content');
                await expect(editorModal.locator('.rt-editor[data-field-id="taskDescription"] .rt-toolbar')).toBeVisible();
                expect(await editorModal.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
                await page.locator('#taskModalCancelBtn').click();
            }
        }
    });
});
