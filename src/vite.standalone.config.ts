import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const faviconPath = fileURLToPath(new URL('./src/assets/teamos-favicon.svg', import.meta.url));

const inlineStandaloneFavicon: Plugin = {
    name: 'inline-standalone-favicon',
    transformIndexHtml: {
        order: 'pre',
        handler(html) {
            const svg = readFileSync(faviconPath, 'utf8').replace(/\s+/g, ' ').trim();
            const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
            return html.replace(
                /(<link\s+rel="icon"\s+href=")[^"]+(")/i,
                `$1${dataUri}$2`
            );
        }
    }
};

export default defineConfig({
    plugins: [react(), inlineStandaloneFavicon, viteSingleFile({ removeViteModuleLoader: true })],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    base: './',
    publicDir: false,
    build: {
        outDir: '../build/dist-standalone',
        emptyOutDir: true
    }
});
