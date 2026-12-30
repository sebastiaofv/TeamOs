import { writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
try {
    const { makeWorkbook } = await server.ssrLoadModule('/src/infrastructure/browser/excelWorkbook.ts');
    const folder = new URL('../../test-board/excel/', import.meta.url);
    await mkdir(folder, { recursive: true });
    for (const variant of ['template', 'example']) {
        const bytes = await makeWorkbook(undefined, variant === 'example', true);
        await writeFile(new URL(`TeamOS-import-${variant}.xlsx`, folder), bytes);
    }
} finally { await server.close(); }
