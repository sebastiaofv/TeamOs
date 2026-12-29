#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packRoot, '..');
const srcRoot = path.resolve(repoRoot, 'src');
const requireFromSrc = createRequire(path.join(srcRoot, 'package.json'));
const { rolldown } = requireFromSrc('rolldown');

const entry = path.join(packRoot, 'cli', 'main.ts');
const outFile = path.join(packRoot, 'skills', 'teamos-board', 'scripts', 'teamos-cli.mjs');

fs.mkdirSync(path.dirname(outFile), { recursive: true });

const aliasPlugin = {
    name: 'teamos-domain-alias',
    resolveId(source) {
        if (source.startsWith('@/')) {
            const base = path.join(srcRoot, 'src', source.slice(2));
            for (const candidate of [base, `${base}.ts`, `${base}.mts`, path.join(base, 'index.ts')]) {
                if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                    return candidate;
                }
            }
        }
        if (source === 'zod' || source.startsWith('zod/')) {
            return requireFromSrc.resolve(source);
        }
        return null;
    }
};

const bundle = await rolldown({
    input: entry,
    platform: 'node',
    external: (id) => id.startsWith('node:'),
    plugins: [aliasPlugin]
});

try {
    await bundle.write({
        file: outFile,
        format: 'esm',
        banner: '#!/usr/bin/env node',
        minify: true,
        sourcemap: false
    });
} finally {
    await bundle.close();
}

fs.chmodSync(outFile, 0o755);
const bytes = fs.statSync(outFile).size;
console.log(`Built ${path.relative(repoRoot, outFile)} (${(bytes / 1024).toFixed(1)} KiB)`);
