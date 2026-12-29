import { test, expect } from '@playwright/test';
import {
    gotoApp,
    installControlledPortfolioWriter,
    portfolioCard,
    seedPortfolioBoards,
    selectPortfolioBoard,
    toggleLanguage
} from '../support/portfolio';

test.describe.configure({ mode: 'parallel' });

function projectExt(id: string, productName?: string) {
    return {
        version: 1,
        id,
        acronym: id.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase(),
        description: '',
        status: null,
        members: [],
        tags: [],
        ...(productName === undefined ? {} : { productName })
    };
}

test('header project selector shows product and project when set, only project without product, and All in EN/PT', async ({ page }) => {
    await gotoApp(page);
    await seedPortfolioBoards(page, [
        { id: 'chk', title: 'Checkout', hasHandle: true, extensions: { project: projectExt('chk', ' E-Commerce ') } },
        { id: 'ind', title: 'Standalone', hasHandle: true, extensions: { project: projectExt('ind') } },
        { id: 'blk', title: 'Blank Product', hasHandle: true, extensions: { project: projectExt('blk', '   ') } }
    ], { selectedBoardId: 'chk' });

    const trigger = page.locator('#projectPickerBtn');

    // Project with product
    await expect(trigger).toHaveText('E-Commerce - Checkout');
    await expect(trigger).toHaveAttribute('title', 'E-Commerce - Checkout');
    await expect(trigger).toHaveAttribute('aria-label', 'Project selection: E-Commerce - Checkout');

    // Project without product
    await selectPortfolioBoard(page, 'Standalone');
    await expect(trigger).toHaveText('Standalone');
    await expect(trigger).toHaveAttribute('title', 'Standalone');
    await expect(trigger).toHaveAttribute('aria-label', 'Project selection: Standalone');

    // Project with whitespace-only product
    await selectPortfolioBoard(page, 'Blank Product');
    await expect(trigger).toHaveText('Blank Product');
    await expect(trigger).toHaveAttribute('title', 'Blank Product');
    await expect(trigger).toHaveAttribute('aria-label', 'Project selection: Blank Product');

    // All view in EN
    await trigger.click();
    await page.locator('#portfolioBoardsChips').getByRole('button', { name: 'All projects', exact: true }).click();
    await expect(trigger).toHaveText('All projects');
    await expect(trigger).toHaveAttribute('title', 'All projects');
    await expect(trigger).toHaveAttribute('aria-label', 'Project selection: All projects');

    // Switch to PT and verify All + project with/without product
    await toggleLanguage(page);
    await expect(trigger).toHaveText('Todos os projetos');
    await expect(trigger).toHaveAttribute('title', 'Todos os projetos');
    await expect(trigger).toHaveAttribute('aria-label', 'Seleção de projeto: Todos os projetos');

    await selectPortfolioBoard(page, 'Checkout');
    await expect(trigger).toHaveText('E-Commerce - Checkout');
    await expect(trigger).toHaveAttribute('title', 'E-Commerce - Checkout');
    await expect(trigger).toHaveAttribute('aria-label', 'Seleção de projeto: E-Commerce - Checkout');

    await selectPortfolioBoard(page, 'Standalone');
    await expect(trigger).toHaveText('Standalone');
    await expect(trigger).toHaveAttribute('title', 'Standalone');
    await expect(trigger).toHaveAttribute('aria-label', 'Seleção de projeto: Standalone');

    // Updating product in Project settings refreshes header selector immediately
    await trigger.click();
    await page.locator('#portfolioBoardsChips').getByRole('button', { name: 'Definições de Standalone', exact: true }).click();
    await page.locator('#projectProduct').fill('Core Platform');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toHaveCount(0);
    await expect(trigger).toHaveText('Core Platform - Standalone');
    await expect(trigger).toHaveAttribute('title', 'Core Platform - Standalone');
    await expect(trigger).toHaveAttribute('aria-label', 'Seleção de projeto: Core Platform - Standalone');

    // Clearing product reverts header selector to project name only
    await trigger.click();
    const coreGroup = page.locator('#portfolioBoardsChips .product-project-menu').filter({ has: page.locator('summary', { hasText: 'Core Platform' }) });
    if (!await coreGroup.evaluate((node) => (node as HTMLDetailsElement).open)) await coreGroup.locator('summary').click();
    await coreGroup.getByRole('button', { name: 'Definições de Standalone', exact: true }).click();
    await page.locator('#projectProduct').fill('');
    await page.locator('#projectSettingsModal').getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.locator('#projectSettingsModal')).toHaveCount(0);
    await expect(trigger).toHaveText('Standalone');
    await expect(trigger).toHaveAttribute('title', 'Standalone');
    await expect(trigger).toHaveAttribute('aria-label', 'Seleção de projeto: Standalone');
});

for (const style of ['classic', 'modern'] as const) {
    for (const mode of ['light', 'dark'] as const) {
        for (const width of [1280, 1024, 390, 320]) {
            test(`header product-project label truncates cleanly without overflow (${style}/${mode} at ${width}px)`, async ({ page }) => {
                await page.setViewportSize({ width, height: 800 });
                await page.addInitScript(({ style, mode }) => {
                    localStorage.setItem('teamOsKanbanThemeStyle', style);
                    localStorage.setItem('teamOsKanbanTheme', mode);
                }, { style, mode });
                await gotoApp(page);
                const longProject = 'International Checkout Experience Redesign';
                const longProduct = 'Global E-Commerce Core Platform';
                const expectedLabel = `${longProduct} - ${longProject}`;
                await seedPortfolioBoards(page, [{
                    id: 'long',
                    title: longProject,
                    hasHandle: true,
                    extensions: { project: projectExt('long', longProduct) },
                    tasks: [{ id: 1, title: 'Verify header', status: 'to-do', assigneeIds: [], responsibleId: '' }]
                }], { selectedBoardId: 'long' });

                const trigger = page.locator('#projectPickerBtn');
                const labelSpan = trigger.locator('> span:first-child');
                const chevron = trigger.locator('> .workspace-icon');

                await expect(trigger).toHaveText(expectedLabel);
                await expect(trigger).toHaveAttribute('title', expectedLabel);
                await expect(trigger).toHaveAttribute('aria-label', `Project selection: ${expectedLabel}`);
                await expect(labelSpan).toHaveCSS('text-overflow', 'ellipsis');
                await expect(labelSpan).toHaveCSS('white-space', 'nowrap');

                const layout = await page.evaluate(() => {
                    const triggerEl = document.getElementById('projectPickerBtn')!;
                    const spanEl = triggerEl.querySelector<HTMLElement>(':scope > span:first-child')!;
                    const chevronEl = triggerEl.querySelector<HTMLElement>(':scope > .workspace-icon')!;
                    const identityEl = document.querySelector<HTMLElement>('.header-identity')!;
                    const actionsEl = document.querySelector<HTMLElement>('.header-actions')!;
                    const actionButtons = Array.from(actionsEl.querySelectorAll<HTMLElement>(':scope > button')).map((btn) => btn.getBoundingClientRect());
                    return {
                        scrollWidth: document.documentElement.scrollWidth,
                        triggerRect: triggerEl.getBoundingClientRect(),
                        spanScrollWidth: spanEl.scrollWidth,
                        spanClientWidth: spanEl.clientWidth,
                        chevronRect: chevronEl.getBoundingClientRect(),
                        identityRect: identityEl.getBoundingClientRect(),
                        actionsRect: actionsEl.getBoundingClientRect(),
                        actionCenters: actionButtons.map((rect) => rect.top + rect.height / 2)
                    };
                });

                expect(layout.scrollWidth).toBeLessThanOrEqual(width);
                expect(layout.triggerRect.right).toBeLessThanOrEqual(layout.identityRect.right + 1);
                expect(layout.triggerRect.right).toBeLessThanOrEqual(width);
                expect(layout.chevronRect.width).toBeGreaterThan(0);
                expect(layout.chevronRect.right).toBeLessThanOrEqual(layout.triggerRect.right + 1);
                await expect(chevron).toBeVisible();

                if (width <= 1024) {
                    expect(layout.spanScrollWidth).toBeGreaterThan(layout.spanClientWidth);
                }

                if (width >= 1024) {
                    expect(layout.triggerRect.right).toBeLessThanOrEqual(layout.actionsRect.left + 1);
                    for (const center of layout.actionCenters) {
                        expect(Math.abs(center - layout.actionCenters[0])).toBeLessThan(2);
                    }
                }
            });
        }
    }
}

test('desktop header keeps save badge on one line alongside a long project-product label', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
        id: 'save-long',
        title: 'International Checkout Experience Redesign',
        hasHandle: true,
        extensions: { project: projectExt('save-long', 'Global E-Commerce Core Platform') },
        tasks: [{ id: 1, title: 'Advance state', status: 'to-do', assigneeIds: [], responsibleId: '' }]
    }], { selectedBoardId: 'save-long' });

    await installControlledPortfolioWriter(page, { boardId: 'save-long', holdWrites: true });
    await portfolioCard(page, 'Advance state').locator('.task-card-next').click();

    const saveBadge = page.locator('.header-project-picker > .chip-save-state.saving');
    await expect(saveBadge).toBeVisible();

    const metrics = await page.evaluate(() => {
        const triggerRect = document.getElementById('projectPickerBtn')!.getBoundingClientRect();
        const badgeRect = document.querySelector<HTMLElement>('.header-project-picker > .chip-save-state')!.getBoundingClientRect();
        const actionsRect = document.querySelector<HTMLElement>('.header-actions')!.getBoundingClientRect();
        return { triggerRect, badgeRect, actionsRect, scrollWidth: document.documentElement.scrollWidth };
    });

    expect(metrics.scrollWidth).toBeLessThanOrEqual(1024);
    expect(metrics.triggerRect.right).toBeLessThanOrEqual(metrics.badgeRect.left + 1);
    expect(metrics.badgeRect.right).toBeLessThanOrEqual(metrics.actionsRect.left + 1);
    expect(metrics.badgeRect.height).toBeLessThan(28);
});
