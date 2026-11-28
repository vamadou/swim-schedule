/**
 * Records the help video shown in the app, one per interface language.
 *
 *   npm run build && node scripts/help-video/record.cjs
 *
 * Needs Playwright (with Chromium) and ffmpeg on the machine; neither is a dependency of the app.
 * The video is a sequence of screenshots of the real app driven through an invented meet
 * (see demo-meet.cjs), with a ring drawn where the screen is tapped. Captions are not burned
 * in: the app shows them in the user's language from src/ui/guide.json, written here.
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildMeet, toHtml } = require('./demo-meet.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'public/help');
const PORT = 4179;
const LANGS = (process.env.GUIDE_LANGS || 'fr,nl,en').split(',');
const VIEWPORT = { width: 390, height: 760 };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
/** Saturday morning of the invented meet, a quarter of an hour before the first start. */
const NOW = new Date(2026, 11, 12, 8, 45, 0);

async function record(browser, lang, pdf, work) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, userAgent: UA, hasTouch: true, isMobile: true, locale: lang });
  await context.addInitScript((l) => {
    if (!localStorage.getItem('swim-schedule:prefs')) localStorage.setItem('swim-schedule:prefs', JSON.stringify({ lang: l, turnover: 60, favorites: [], anchors: {} }));
  }, lang);
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);

  const frames = [];
  const chapters = [];
  const elapsed = () => frames.reduce((sum, f) => sum + f.duration, 0);
  const chapter = (key) => chapters.push({ key, start: Math.round(elapsed() * 10) / 10 });
  const shot = async (duration) => {
    const file = path.join(work, `${lang}-${String(frames.length).padStart(3, '0')}.png`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: file });
    frames.push({ file, duration });
  };
  /** Shows where the finger lands, then taps and holds on the result. */
  const tap = async (target, hold, action) => {
    const locator = typeof target === 'string' ? page.locator(target).first() : target;
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    await page.evaluate(({ x, y }) => {
      const ring = document.createElement('div');
      ring.id = 'tap-ring';
      ring.style.cssText = `position:fixed;left:${x - 24}px;top:${y - 24}px;width:48px;height:48px;border-radius:50%;background:rgba(255,196,0,.45);border:3px solid rgba(255,255,255,.95);box-shadow:0 0 0 2px rgba(0,0,0,.35);z-index:99999;pointer-events:none`;
      document.documentElement.appendChild(ring);
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await shot(0.6);
    await page.evaluate(() => document.getElementById('tap-ring')?.remove());
    await (action ? action() : locator.click());
    await shot(hold);
  };
  const type = async (selector, text, hold) => {
    const input = page.locator(selector);
    for (const end of [Math.ceil(text.length / 3), Math.ceil((2 * text.length) / 3)]) {
      await input.fill(text.slice(0, end));
      await shot(0.35);
    }
    await input.fill(text);
    await shot(hold);
  };
  const toTop = () => page.evaluate(() => window.scrollTo(0, 0));

  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.welcome');

  chapter('import');
  await shot(2.4);
  await tap('.primary.big', 3, async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.primary.big').click();
    await (await chooser).setFiles(pdf);
    await page.waitForSelector('.notice.ok', { timeout: 60000 });
  });

  // The import notice has been read: close it so that it does not crowd the next screens.
  await page.locator('.notice .icon-button').click();

  chapter('search');
  await shot(1.4);
  await type('input[type=search]', 'van den berg', 3);

  chapter('follow');
  await tap('.entry .star', 2);
  await page.locator('input[type=search]').fill('');
  await type('input[type=search]', 'castors', 1.6);
  await tap('button.chip.follow', 2.2);

  chapter('followed');
  await toTop();
  await tap(page.locator('.tabs button').nth(0), 4.5);

  chapter('hide');
  await tap(page.locator('.chip-toggle').nth(1), 3.5);

  chapter('heat');
  await tap('.heat-card .heat-head', 3.2);
  await tap('.modal .year-best summary', 4, async () => {
    await page.locator('.modal .year-best summary').click();
    await page.evaluate(() => document.querySelector('.modal .year-best').scrollIntoView({ block: 'start' }));
  });

  chapter('adjust');
  // The meet runs late: the heat only starts at 9:18, a few minutes after its estimated time.
  await page.clock.setFixedTime(new Date(2026, 11, 12, 9, 18, 0));
  await page.waitForTimeout(21000);
  await page.evaluate(() => document.querySelector('.modal .sync').scrollIntoView({ block: 'end' }));
  await shot(1.6);
  await tap('.modal .sync .primary', 1.6, async () => {
    await page.locator('.modal .sync .primary').click();
    await page.evaluate(() => (document.querySelector('.modal-body').scrollTop = 0));
  });
  await tap('.modal-head .icon-button', 4.5, async () => {
    await page.locator('.modal-head .icon-button').click();
    await toTop();
  });

  chapter('programme');
  await tap(page.locator('.tabs button').nth(2), 2.6);
  await tap(page.locator('.days button').nth(2), 2.6);
  await tap('.event-row .heat-head', 4);

  await context.close();

  // Still frames, each shown for its duration: tiny files, sharp text.
  const list = path.join(work, `${lang}.txt`);
  const last = frames[frames.length - 1];
  fs.writeFileSync(list, frames.map((f) => `file '${f.file}'\nduration ${f.duration}`).join('\n') + `\nfile '${last.file}'\n`);
  const video = path.join(OUT, `guide-${lang}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=10,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-tune', 'stillimage', '-movflags', '+faststart', '-an', video]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', frames[0].file, '-vf', 'scale=390:-2', '-q:v', '5', path.join(OUT, `guide-${lang}.jpg`)]);
  return { chapters, duration: Math.round(elapsed() * 10) / 10, size: fs.statSync(video).size };
}

/** Waits until the preview server answers. */
async function serverReady() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('The preview server did not start: run "npm run build" first.');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'swim-schedule-guide-'));
  // Vite is started directly, not through npx, so that stopping it below really stops the server.
  const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  await serverReady();
  const browser = await chromium.launch();
  try {
    const pdf = path.join(work, 'meeting-des-castors.pdf');
    const printer = await browser.newPage();
    await printer.setContent(toHtml(buildMeet()));
    await printer.pdf({ path: pdf, preferCSSPageSize: true });
    await printer.close();

    let chapters;
    for (const lang of LANGS) {
      const result = await record(browser, lang, pdf, work);
      console.log(`${lang}: ${result.duration} s, ${Math.round(result.size / 1024)} kB`);
      chapters = result.chapters;
      if (process.env.GUIDE_KEEP_FRAMES) console.log(`frames kept in ${work}`);
    }
    fs.writeFileSync(path.join(ROOT, 'src/ui/guide.json'), JSON.stringify(chapters, null, 2) + '\n');
  } finally {
    await browser.close();
    server.kill();
    if (!process.env.GUIDE_KEEP_FRAMES) fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
