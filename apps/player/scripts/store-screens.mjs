/**
 * Schermafbeeldingen voor de App Store en Google Play.
 *
 * Gebruikt dezelfde nepdata als de schermcontrole (SCREEN_PREVIEW=1, zie
 * screens.mjs), maar met de echte kaart (?realmap=1, heeft internet nodig),
 * zonder testmodus (?store=1) en op de maten die de stores vragen:
 *  - iPhone 6,9 inch: 1320 × 2868 (440 × 956 punten, 3×)
 *  - Android-telefoon: 1080 × 1920 (360 × 640, 3×), verhouding 16:9
 * In het Nederlands en het Engels. Draait in GitHub Actions (Storeschermafbeeldingen).
 *
 *   node scripts/store-screens.mjs <uitvoermap>   # na expo export naar dist-screens
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist-screens');
const out = process.argv[2] ?? join(root, 'store-screens');

const DEVICES = [
  { id: 'iphone-6.9', width: 440, height: 956, scale: 3 },
  { id: 'android', width: 360, height: 640, scale: 3 },
];

const LOCALES = [
  { id: 'nl', locale: 'nl-NL', tasks: /^Opdrachten/, team: 'De Speurneuzen', puzzle: /^Tangram/ },
  { id: 'en', locale: 'en-GB', tasks: /^Tasks/, team: 'The Trackers', puzzle: /^Tangram/ },
];

/** Volgorde = volgorde in de store. */
const SCENES = [
  { id: '1-kaart', url: '/?scene=play&store=1&realmap=1', wait: 9000 },
  { id: '2-opdrachten', url: '/?scene=task&store=1&img=none&code=1', clicks: ['tasks'] },
  { id: '3-puzzel', url: '/?scene=task&store=1&img=none', clicks: ['tasks', 'puzzle'], answer: 'HUNTING' },
  { id: '4-chat', url: '/?scene=chat&store=1', clicks: [/^(💬|Chat)/] },
  { id: '5-aanmelden', url: '/?scene=join', wait: 3000, join: true },
  { id: '6-einde', url: '/?scene=end&store=1&realmap=1', wait: 9000 },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  let file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
let failures = 0;
for (const device of DEVICES) {
  for (const lang of LOCALES) {
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      deviceScaleFactor: device.scale,
      locale: lang.locale,
      hasTouch: true,
      isMobile: true,
    });
    for (const scene of SCENES) {
      const page = await context.newPage();
      try {
        await page.goto(`${base}${scene.url}&lang=${lang.id}`);
        await page.waitForTimeout(scene.wait ?? 2500);
        if (scene.join) {
          const inputs = page.locator('input');
          await inputs.nth(0).fill('HUNT24');
          await inputs.nth(1).fill(lang.team);
          await inputs.nth(2).fill('06 12345678');
        }
        for (const click of scene.clicks ?? []) {
          const label = typeof click === 'string' ? lang[click] : click;
          await page.getByRole('button', { name: label }).or(page.getByText(label)).first().click({ timeout: 5000 });
          await page.waitForTimeout(1200);
        }
        if (scene.answer) await page.locator('input').first().fill(scene.answer);
        // Geen knipperende cursor of focusrand op de foto.
        await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
        await page.waitForTimeout(800);
        const dir = join(out, device.id, lang.id);
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `${scene.id}.png`) });
        console.log(`✓ ${device.id} ${lang.id} ${scene.id}`);
      } catch (e) {
        failures++;
        console.log(`✗ ${device.id} ${lang.id} ${scene.id}: ${e.message.split('\n')[0]}`);
      }
      await page.close();
    }
    await context.close();
  }
}
await browser.close();
server.close();
process.exit(failures > 0 ? 1 : 0);
