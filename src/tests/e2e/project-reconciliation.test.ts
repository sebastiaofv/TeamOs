import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { boardToV1Folder, buildBoardPayload, gotoApp, renameTaskViaEditor, portfolioCard, openTaskEditor, identifyOpenProjects, reconstructBoardFromV1Folder } from '../support/portfolio';

declare global {
    interface Window {
        __readSharedFile: (name: string) => Promise<string>;
        __writeSharedFile: (name: string, text: string) => Promise<void>;
    }
}

function sharedDisk() {
    const initial = boardToV1Folder(buildBoardPayload({ title: 'Concurrent project', acronym: 'CON', tasks: [
        { id: 1, title: 'First workitem' }, { id: 2, title: 'Second workitem' }
    ] }));
    const files: Record<string, string> = {
        'project.json': initial.projectJson,
        'history.json': initial.historyJson
    };
    const writes: string[] = [];
    const failing = new Set<Page>();
    return {
        read: () => JSON.parse(reconstructBoardFromV1Folder(files['project.json'], files['history.json'], initial.attachments)),
        writes,
        failing,
        async install(context: BrowserContext) {
            await context.exposeBinding('__readSharedFile', (_source, name: string) => files[name] ?? '');
            await context.exposeBinding('__writeSharedFile', async ({ page }, name: string, next: string) => {
                if (name === 'project.json' && failing.delete(page)) throw new Error('Simulated write failure');
                if (name === 'project.json') {
                    // Expose overlapping writes if the browser lock is omitted.
                    await new Promise((resolve) => setTimeout(resolve, 40));
                    files[name] = next;
                    writes.push(next);
                } else {
                    files[name] = next;
                }
            });
            await context.addInitScript(() => {
                const makeHandle = (name: 'project.json' | 'history.json') => {
                    const handle = {
                        name,
                        async isSameEntry(other: unknown) { return other === handle; },
                        async getFile() {
                            const snapshot = await window.__readSharedFile(name);
                            return new File([new TextEncoder().encode(snapshot)], name, { lastModified: 10 });
                        },
                        async createWritable(options: { keepExistingData?: boolean } = {}) {
                            let bytes = options.keepExistingData ? new TextEncoder().encode(await window.__readSharedFile(name)) : new Uint8Array();
                            let position = 0;
                            return {
                                async write(value: string | Blob | BufferSource) {
                                    const incoming = typeof value === 'string'
                                        ? new TextEncoder().encode(value)
                                        : value instanceof Blob
                                            ? new Uint8Array(await value.arrayBuffer())
                                            : new Uint8Array(value as ArrayBufferView['buffer']);
                                    const next = new Uint8Array(Math.max(bytes.length, position + incoming.length));
                                    next.set(bytes);
                                    next.set(incoming, position);
                                    bytes = next;
                                    position += incoming.length;
                                },
                                async seek(next: number) { position = next; },
                                async truncate(size: number) { bytes = bytes.slice(0, size); },
                                async close() { await window.__writeSharedFile(name, new TextDecoder().decode(bytes)); }
                            };
                        }
                    };
                    return handle;
                };
                const projectHandle = makeHandle('project.json');
                const historyHandle = makeHandle('history.json');
                const attachmentsDir = {
                    kind: 'directory' as const,
                    name: 'attachments',
                    async *entries() {},
                    async getFileHandle(name: string) { throw new DOMException(`${name}: missing`, 'NotFoundError'); },
                    async getDirectoryHandle(name: string) { throw new DOMException(`${name}: missing`, 'NotFoundError'); }
                };
                const projectDir = {
                    kind: 'directory' as const,
                    name: 'shared',
                    async requestPermission() { return 'granted' as const; },
                    async *entries(): AsyncGenerator<[string, { name: string; kind: 'file' | 'directory' }]> {
                        yield ['project.json', { name: 'project.json', kind: 'file' }];
                        yield ['history.json', { name: 'history.json', kind: 'file' }];
                        yield ['attachments', { name: 'attachments', kind: 'directory' }];
                    },
                    async getFileHandle(name: string) {
                        if (name === 'project.json') return projectHandle;
                        if (name === 'history.json') return historyHandle;
                        throw new DOMException(`${name}: missing`, 'NotFoundError');
                    },
                    async getDirectoryHandle(name: string) {
                        if (name === 'attachments') return attachmentsDir;
                        throw new DOMException(`${name}: missing`, 'NotFoundError');
                    }
                };
                window.showDirectoryPicker = async () => ({
                    kind: 'directory',
                    name: 'shared-root',
                    async requestPermission() { return 'granted'; },
                    async *entries() { yield ['shared', { name: 'shared', kind: 'directory' }]; },
                    async getFileHandle(name) { throw new DOMException(`${name}: missing`, 'NotFoundError'); },
                    async getDirectoryHandle(name) {
                        if (name === 'shared') return projectDir;
                        throw new DOMException(`${name}: missing`, 'NotFoundError');
                    }
                });
            });
        }
    };
}
async function load(page: Page) {
    await gotoApp(page);
    await page.locator('#importProjectsBtn').click();
    await expect(page.locator('#projectIdentityModal')).toBeVisible();
    await identifyOpenProjects(page);
    await page.getByRole('checkbox', { name: 'Active Sprints only', exact: true }).uncheck();
    await expect(portfolioCard(page, 'First workitem')).toBeVisible();
}
async function resolve(page: Page, side = 'Keep all mine') {
    await page.getByRole('button', { name: 'Resolve', exact: true }).click();
    const dialog = page.locator('#projectReconciliationModal');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: side, exact: true }).click();
    await dialog.getByRole('button', { name: 'Apply decisions and save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
}

test('two isolated sessions integrate independent edits before the next watcher poll', async ({ browser }) => {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
        const disk = sharedDisk(); await disk.install(a); await disk.install(b);
        const first = await a.newPage(), second = await b.newPage();
        await load(first); await load(second);
        await renameTaskViaEditor(first, 'First workitem', 'Edited by A');
        await expect.poll(() => disk.read().board.tasks[0].title).toBe('Edited by A');
        await renameTaskViaEditor(second, 'Second workitem', 'Edited by B');
        await expect.poll(() => disk.read().board.tasks.map((task: { title: string }) => task.title)).toEqual(['Edited by A', 'Edited by B']);
        await expect(second.getByText(/Integrated \d+ changes made in another session/)).toBeVisible();
        await expect(second.locator('#projectReconciliationModal')).toHaveCount(0);
        expect(disk.read().meta.revision).toBe(2);
        expect(disk.read().extensions.timeline.events.filter((event: { kind: string }) => event.kind === 'task.updated')).toHaveLength(2);
    } finally { await a.close(); await b.close(); }
});

test('simultaneous saves in two tabs preserve both changes using Web Locks', async ({ context }) => {
    const disk = sharedDisk(); await disk.install(context);
    const a = await context.newPage(), b = await context.newPage();
    await load(a); await load(b);
    await openTaskEditor(a, 'First workitem'); await openTaskEditor(b, 'Second workitem');
    await a.locator('#taskName').fill('A simultaneous'); await b.locator('#taskName').fill('B simultaneous');
    await Promise.all([a.locator('#taskModal .btn-primary').click(), b.locator('#taskModal .btn-primary').click()]);
    await expect.poll(() => disk.read().board.tasks.map((task: { title: string }) => task.title)).toEqual(['A simultaneous', 'B simultaneous']);
    await expect(a.locator('.project-conflict-notice')).toHaveCount(0); await expect(b.locator('.project-conflict-notice')).toHaveCount(0);
    expect(disk.writes).toHaveLength(2);
});

test('same-field conflict exposes all values, defers without writing and survives reload through IndexedDB', async ({ browser }) => {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
        const disk = sharedDisk(); await disk.install(a); await disk.install(b);
        const first = await a.newPage(), second = await b.newPage();
        await load(first); await load(second);
        await renameTaskViaEditor(first, 'First workitem', 'External title');
        await expect.poll(() => disk.writes.length).toBe(1);
        await renameTaskViaEditor(second, 'First workitem', 'Local title');
        await expect(second.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
        await second.getByRole('button', { name: 'Resolve', exact: true }).click();
        const dialog = second.locator('#projectReconciliationModal');
        await expect(dialog).toContainText('First workitem');
        await expect(dialog).toContainText('Local title'); await expect(dialog).toContainText('External title');
        await dialog.getByRole('button', { name: 'Later', exact: true }).click();
        await renameTaskViaEditor(second, 'Second workitem', 'More local work');
        expect(disk.writes).toHaveLength(1); expect(disk.read().board.tasks[0].title).toBe('External title');
        second.once('dialog', (dialog) => { expect(dialog.type()).toBe('beforeunload'); void dialog.accept(); });
        await second.reload();
        await second.locator('#importProjectsBtn').click();
        await expect(second.locator('#projectIdentityModal')).toBeVisible();
        await identifyOpenProjects(second);
        await second.getByRole('checkbox', { name: 'Active Sprints only', exact: true }).uncheck();
        await expect(second.getByRole('button', { name: 'Recover changes', exact: true })).toBeVisible();
        await second.getByRole('button', { name: 'Recover changes', exact: true }).click();
        await expect(portfolioCard(second, 'Local title')).toBeVisible(); await expect(portfolioCard(second, 'More local work')).toBeVisible();
        expect(disk.writes).toHaveLength(1);
        await resolve(second);
        await expect.poll(() => disk.read().board.tasks.map((task: { title: string }) => task.title)).toEqual(['Local title', 'More local work']);
    } finally { await a.close(); await b.close(); }
});

test('new external changes while the dialog is open are checked again before saving', async ({ browser }) => {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
        const disk = sharedDisk(); await disk.install(a); await disk.install(b);
        const first = await a.newPage(), second = await b.newPage();
        await load(first); await load(second);
        await renameTaskViaEditor(first, 'First workitem', 'External one');
        await expect.poll(() => disk.writes.length).toBe(1);
        await renameTaskViaEditor(second, 'First workitem', 'Local');
        await second.getByRole('button', { name: 'Resolve', exact: true }).click();
        const dialog = second.locator('#projectReconciliationModal');
        await dialog.getByRole('button', { name: 'Keep all mine', exact: true }).click();
        await renameTaskViaEditor(first, 'External one', 'External two');
        await expect.poll(() => disk.writes.length).toBe(2);
        await dialog.getByRole('button', { name: 'Apply decisions and save', exact: true }).click();
        await expect(dialog).toContainText('External two');
        expect(disk.writes).toHaveLength(2);
        await dialog.getByRole('button', { name: 'Keep all external', exact: true }).click();
        await dialog.getByRole('button', { name: 'Apply decisions and save', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect.poll(() => disk.writes.length).toBe(3);
        expect(disk.read().board.tasks[0].title).toBe('External two');
    } finally { await a.close(); await b.close(); }
});

test('individual field choices keep both independent edits, work on mobile, and replay the accepted state', async ({ browser }, testInfo) => {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
        const disk = sharedDisk(); await disk.install(a); await disk.install(b);
        const first = await a.newPage(), second = await b.newPage();
        await load(first); await load(second);
        await openTaskEditor(first, 'First workitem');
        await first.locator('#taskName').fill('External title');
        await first.locator('#taskDescription').fill('External description');
        await first.locator('#taskModal .btn-primary').click();
        await expect.poll(() => disk.writes.length).toBe(1);
        await openTaskEditor(second, 'First workitem');
        await second.locator('#taskName').fill('Local title');
        await second.locator('#taskDescription').fill('Local description');
        await second.locator('#taskModal .btn-primary').click();
        await expect(second.locator('#taskDetailModal')).toBeVisible();
        await second.locator('#taskDetailModalCloseBtn').click();
        await second.getByRole('button', { name: 'Resolve', exact: true }).click();
        const dialog = second.locator('#projectReconciliationModal');
        const title = dialog.locator('fieldset').filter({ has: second.locator('legend').filter({ hasText: /^Title\b/ }) });
        const description = dialog.locator('fieldset').filter({ has: second.locator('legend').filter({ hasText: /^Description\b/ }) });
        await title.getByRole('radio', { name: 'Mine', exact: false }).check();
        await description.getByRole('radio', { name: 'External', exact: false }).check();
        await second.screenshot({ path: testInfo.outputPath('reconciliation-desktop.png') });
        await second.setViewportSize({ width: 390, height: 844 });
        await expect(dialog.locator('.modal-content')).toBeVisible();
        expect(await dialog.locator('.modal-content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        await second.screenshot({ path: testInfo.outputPath('reconciliation-mobile.png') });
        await dialog.getByRole('button', { name: 'Apply decisions and save', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect.poll(() => disk.writes.length).toBe(2);
        const saved = disk.read();
        expect(saved.board.tasks[0]).toMatchObject({ title: 'Local title', description: 'External description' });
        const last = saved.extensions.timeline.events.at(-1);
        expect(last.kind).toBe('board.reconciled');
        expect(last.snapshot.board.tasks[0]).toMatchObject({ title: 'Local title', description: 'External description' });
        await expect(portfolioCard(second, 'Local title')).toBeVisible();
        await expect(portfolioCard(second, 'Local title').getByRole('button', { name: 'Historical preview (read-only)' })).toHaveCount(0);
    } finally { await a.close(); await b.close(); }
});
