import { test, expect } from '@playwright/test';
import { gotoApp, seedPortfolioBoards, showTimeline, renameTaskViaEditor, setTimelineSlider, portfolioCard } from '../support/portfolio';

const settingsKey = 'teamOsAppSettings';

async function seedProject(page: Parameters<typeof seedPortfolioBoards>[0]) {
  await seedPortfolioBoards(page, [{
    id: 'settings', title: 'Settings project', hasHandle: true,
    tasks: [{ id: 1, title: 'Original task', status: 'backlog' }]
  }], { selectedBoardId: 'settings' });
}

test('old visibility preferences do not hide the single-project Timeline or affect preview', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({ showTimeline: false })), settingsKey);
  await gotoApp(page);
  await expect(page.locator('[data-view-mode="timeline"]')).toHaveCount(0);
  await seedProject(page);
  await renameTaskViaEditor(page, 'Original task', 'Current task');
  await showTimeline(page);
  await setTimelineSlider(page, 0);
  await page.locator('[data-view-mode="board"]').click();
  await expect(portfolioCard(page, 'Original task')).toBeVisible();
  await page.locator('#appSettingsBtn').click();
  await expect(page.getByRole('checkbox', { name: 'Show timeline bar' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('[data-action="timeline-back-present"]').click();
  await expect(portfolioCard(page, 'Current task')).toBeVisible();
});

test('malformed saved settings do not affect Timeline navigation', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, '{broken'), settingsKey);
  await gotoApp(page);
  await seedProject(page);
  await expect(page.locator('#portfolioTimelinePanel')).toHaveCount(0);
  await showTimeline(page);
  await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();
});

test('settings remain usable when localStorage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage unavailable'); } });
  });
  await gotoApp(page);
  await seedProject(page);
  await expect(page.locator('#portfolioTimelinePanel')).toHaveCount(0);
  await showTimeline(page);
  await expect(page.locator('#portfolioTimelinePanel')).toBeVisible();
});
