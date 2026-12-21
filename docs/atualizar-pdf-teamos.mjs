// Executar após alterações visuais. Só a geração precisa do Playwright do projeto.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../kanban/package.json', import.meta.url));
const { chromium } = require('playwright');
const deck = new URL('./apresentacao-teamos.html', import.meta.url);
const source = await readFile(deck, 'utf8');
const slot = /<script id="slides-pdf" type="application\/pdf">[A-Za-z0-9+/=\s]*<\/script>/;
if (!slot.test(source)) throw new Error('Não foi encontrado o espaço para o PDF.');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.emulateMedia({ media: 'print' });
  await page.goto(deck.href);
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const data = pdf.toString('base64');
  await writeFile(deck, source.replace(slot, `<script id="slides-pdf" type="application/pdf">\n${data}\n</script>`));
} finally {
  await browser.close();
}
