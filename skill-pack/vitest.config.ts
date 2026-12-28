import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '../src/node_modules/vitest/dist/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../src/src');

export default defineConfig({
    resolve: {
        alias: {
            '@': srcRoot
        }
    },
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        testTimeout: 30000
    }
});
