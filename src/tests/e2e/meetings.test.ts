import { loadV1Fixture } from '../support/v1Fixtures';
import { test, expect, type Page } from '@playwright/test';
import { gotoApp, seedPortfolioBoards, readSavedBoard, waitForBoardWrites, answerAppMessage } from '../support/portfolio';

const fixture = loadV1Fixture('tests/fixtures/manual/us-20');

async function seed(page: Page) {
    await page.clock.setFixedTime(new Date('2026-10-31T12:00:00Z'));
    await gotoApp(page);
    await seedPortfolioBoards(page, [{
        id: 'control',
        title: 'Atlas control',
        hasHandle: true,
        tasks: fixture.board.tasks,
        extensions: fixture.extensions
    }], { selectedBoardId: 'control' });
}

const dialog = (page: Page) => page.locator('.control-modal').getByRole('dialog');

test('Project Control Meetings full flow: table defaults, participants, bidirectional links, Day Planner projection and deletion cleanup', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // Open Project Control -> Meetings tab
    await page.getByRole('button', { name: 'Project Control', exact: true }).click();
    await page.getByRole('tab', { name: 'Meetings', exact: true }).click();
    await expect(page.getByText('No meetings recorded yet.')).toBeVisible();

    // Create a new Meeting with date, clipped time (06:30–08:00), organizer, external participant, Agenda + Minutes, and linked Risk.
    await page.getByRole('button', { name: 'Create meeting', exact: true }).click();
    await dialog(page).getByLabel('Title', { exact: true }).fill('Early Architecture Sync');
    await dialog(page).getByLabel('Agenda / Context', { exact: true }).fill('**Topics**: supplier latency');
    await dialog(page).getByLabel('Minutes / Notes', { exact: true }).fill('- Action: review fallback');
    await dialog(page).getByLabel('Date', { exact: true }).fill('31/10/2026');
    await dialog(page).getByLabel('Start time', { exact: true }).fill('06:30');
    await dialog(page).getByLabel('End time', { exact: true }).fill('08:00');
    await dialog(page).getByLabel('Organizer', { exact: true }).selectOption('Ana Silva');
    await dialog(page).getByLabel('External participants', { exact: true }).fill('Client Lead');
    await dialog(page).locator('#controlMeetingExternalAddBtn').click();
    await expect(dialog(page).locator('#controlMeetingParticipantItems')).toContainText('Client Lead');
    await dialog(page).getByLabel('ATL-RK-1 · Supplier availability', { exact: true }).check();
    await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
    await waitForBoardWrites(page);

    // Verify default 6 columns order: ID, Title, Status, Organizer, Date, Related
    const headers = await page.locator('.control-table thead th[data-column]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-column')));
    expect(headers).toEqual(['id', 'title', 'status', 'owner', 'date', 'related']);
    const meetingRow = page.locator('.control-table tbody tr').first();
    await expect(meetingRow).toContainText('ATL-MT-9');
    await expect(meetingRow).toContainText('Early Architecture Sync');
    await expect(meetingRow).toContainText('Ana Silva');
    await expect(meetingRow).toContainText('ATL-RK-1 · Supplier availability');

    // Verify bidirectional link from the Risk side!
    await page.getByRole('tab', { name: 'Risks', exact: true }).click();
    await page.getByRole('button', { name: 'Supplier availability', exact: true }).click();
    await expect(dialog(page).locator('.control-related')).toContainText('ATL-MT-9 · Early Architecture Sync');
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();

    // Open Day Planner and verify projected clipped meeting with real time label (06:30–08:00) and single-click open
    await page.getByRole('button', { name: 'Day Planner', exact: true }).click();
    const meetingBlock = page.locator('.planner-block-meeting[data-meeting-id="ATL-MT-9"]');
    await expect(meetingBlock).toBeVisible();
    await expect(meetingBlock).toContainText('MT');
    await expect(meetingBlock).toContainText('Early Architecture Sync');
    await expect(meetingBlock).toContainText('06:30–08:00');
    await expect(page.locator('.planner-summary')).toContainText('1h planned of 8h');

    // Single click on meeting block opens ControlRecordDialog directly
    await meetingBlock.click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('.workitem-title')).toHaveText('Early Architecture Sync');

    // Mark meeting as Held -> remains visible in Day Planner with attenuated .done class
    await dialog(page).getByLabel('Status', { exact: true }).selectOption('held');
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    await waitForBoardWrites(page);
    await expect(meetingBlock).toBeVisible();
    await expect(meetingBlock).toHaveClass(/done/);

    // Mark meeting as Cancelled -> disappears from Day Planner and counts 0m
    await meetingBlock.click();
    await dialog(page).getByLabel('Status', { exact: true }).selectOption('cancelled');
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    await waitForBoardWrites(page);
    await expect(meetingBlock).toHaveCount(0);
    await expect(page.locator('.planner-summary')).toContainText('0m planned of 8h');

    // Delete linked Risk ATL-RK-1 -> confirmation modal mentions ATL-MT-9, cleans link and records history on ATL-MT-9
    await page.getByRole('button', { name: 'Project Control', exact: true }).click();
    await page.getByRole('tab', { name: 'Risks', exact: true }).click();
    await page.getByRole('button', { name: 'Supplier availability', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Record actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#appMessageModal')).toContainText('ATL-MT-9 · Early Architecture Sync');
    await answerAppMessage(page, { button: 'Delete' });
    await waitForBoardWrites(page);

    const saved = await readSavedBoard(page, 'control');
    const savedMeeting = saved.extensions.projectControl.records.find((r: { id: string }) => r.id === 'ATL-MT-9');
    expect(savedMeeting.related.controlRecordIds).toEqual([]);
    expect(savedMeeting.externalParticipants).toEqual(['Client Lead']);
    expect(saved.extensions.project.members.some((m: { name: string }) => m.name === 'Client Lead')).toBe(false);
    expect(savedMeeting.history.at(-1).changes.related).toBeDefined();
});
