/**
 * Records the help video shown in the app, one per interface language.
 *
 *   npm run guide        (builds the app, then runs this script)
 *
 * Needs Playwright (with Chromium) and ffmpeg on the machine; neither is a dependency of the app.
 * The video is a sequence of screenshots of the real app driven through an invented meet
 * (see demo-meet.cjs). Bubbles (callouts.cjs) point at what matters on each screen, and a ring
 * shows where the screen is tapped. The chapter captions are not part of the picture: the app
 * shows them in the user's language from src/ui/guide.json, written here.
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildMeet, toHtml } = require('./demo-meet.cjs');
const CALLOUTS = require('./callouts.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'public/help');
const PORT = 4179;
const LANGS = (process.env.GUIDE_LANGS || 'fr,nl,en').split(',');
const VIEWPORT = { width: 390, height: 760 };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
/** Saturday morning of the invented meet, a quarter of an hour before the first start. */
const NOW = new Date(2026, 11, 12, 8, 45, 0);

/** Runs in the page: outlines the target and draws a bubble pointing at it, optionally with a tap ring. */
function drawOverlay({ box, text, ring }) {
  const layer = document.createElement('div');
  layer.id = 'guide-overlay';
  layer.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  if (text) {
    const pad = 5;
    const outline = document.createElement('div');
    outline.style.cssText = `position:absolute;left:${box.x - pad}px;top:${box.y - pad}px;width:${box.width + 2 * pad}px;height:${box.height + 2 * pad}px;border-radius:14px;border:3px solid #ffb300;box-shadow:0 0 0 4px rgba(255,179,0,.28),0 0 0 2000px rgba(16,34,46,.34)`;
    layer.appendChild(outline);

    const bubble = document.createElement('div');
    bubble.textContent = text;
    bubble.style.cssText = 'position:absolute;box-sizing:border-box;max-width:330px;padding:12px 15px;border-radius:14px;background:#10222e;color:#fff;font-size:19px;line-height:1.28;font-weight:600;box-shadow:0 6px 22px rgba(0,0,0,.4);visibility:hidden';
    layer.appendChild(bubble);
    document.documentElement.appendChild(layer);
    const size = bubble.getBoundingClientRect();
    const centre = box.x + box.width / 2;
    const left = Math.max(10, Math.min(window.innerWidth - size.width - 10, centre - size.width / 2));
    // Below the target when it sits in the upper part of the screen, above it otherwise.
    const below = box.y + box.height / 2 < window.innerHeight * 0.55;
    const top = below ? box.y + box.height + pad + 16 : box.y - pad - 16 - size.height;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
    bubble.style.visibility = 'visible';
    const arrow = document.createElement('div');
    const arrowLeft = Math.max(left + 18, Math.min(left + size.width - 34, centre - 9));
    arrow.style.cssText = `position:absolute;left:${arrowLeft}px;top:${below ? top - 8 : top + size.height - 10}px;width:18px;height:18px;background:#10222e;transform:rotate(45deg)`;
    layer.insertBefore(arrow, bubble);
  } else {
    document.documentElement.appendChild(layer);
  }
  if (ring) {
    const dot = document.createElement('div');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    dot.style.cssText = `position:absolute;left:${x - 24}px;top:${y - 24}px;width:48px;height:48px;border-radius:50%;background:rgba(255,196,0,.5);border:3px solid rgba(255,255,255,.95);box-shadow:0 0 0 2px rgba(0,0,0,.35)`;
    layer.appendChild(dot);
  }
}

/**
 * Long enough to read the bubble. The longest translation sets the pace, so that the
 * video has the same timing, and the same chapters, in every language.
 */
function readingTime(key) {
  const words = Math.max(...Object.values(CALLOUTS).map((texts) => texts[key].split(/\s+/).length));
  return Math.min(4.4, Math.max(2.3, 1.2 + 0.27 * words));
}

async function record(browser, lang, pdf, work) {
  const say = CALLOUTS[lang];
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
  const locate = (target) => (typeof target === 'string' ? page.locator(target).first() : target);
  const overlay = async (target, text, ring) => {
    const locator = locate(target);
    await locator.scrollIntoViewIfNeeded();
    await page.evaluate(drawOverlay, { box: await locator.boundingBox(), text, ring });
  };
  const clear = () => page.evaluate(() => document.getElementById('guide-overlay')?.remove());
  /** Points at something with the bubble of that name, without touching it. */
  const point = async (target, key) => {
    await overlay(target, say[key], false);
    await shot(readingTime(key));
    await clear();
  };
  /** Explains a tap with a bubble, shows where the finger lands, taps, then holds on the result. */
  const tap = async (target, key, hold, action) => {
    await overlay(target, key ? say[key] : '', true);
    await shot(key ? readingTime(key) : 0.7);
    await clear();
    await (action ? action() : locate(target).click());
    if (hold > 0) await shot(hold);
  };
  const type = async (selector, text, hold) => {
    const input = page.locator(selector);
    for (const end of [Math.ceil(text.length / 3), Math.ceil((2 * text.length) / 3)]) {
      await input.fill(text.slice(0, end));
      await shot(0.35);
    }
    await input.fill(text);
    if (hold > 0) await shot(hold);
  };
  const toTop = () => page.evaluate(() => window.scrollTo(0, 0));

  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.welcome');

  chapter('import');
  await shot(1.2);
  await tap('.primary.big', 'importTap', 0, async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.primary.big').click();
    await (await chooser).setFiles(pdf);
    await page.waitForSelector('.notice.ok', { timeout: 60000 });
  });
  await point('.notice.ok', 'importDone');
  // The import notice has been read: close it so that it does not crowd the next screens.
  await page.locator('.notice .icon-button').click();

  chapter('search');
  await point('.search', 'searchType');
  await type('input[type=search]', 'van den berg', 1);
  await point('.heat-card .heat-head', 'searchResult');

  chapter('follow');
  await tap('.entry .star', 'followStar', 1.4);
  await page.locator('input[type=search]').fill('');
  await type('input[type=search]', 'castors', 0.8);
  await tap('button.chip.follow', 'followClub', 1.4);

  chapter('followed');
  await toTop();
  await tap(page.locator('.tabs button').nth(0), 'followedTab', 0.6);
  await point('.heat-card.next .heat-head', 'followedNext');
  await point('.standing', 'followedRank');

  chapter('hide');
  await toTop();
  await tap(page.locator('.chip-toggle').nth(1), 'hideTap', 0);
  await point(page.locator('.chip').nth(1), 'hideDone');

  chapter('heat');
  await tap('.heat-card .heat-head', 'heatTap', 2);
  await tap('.modal .year-best summary', 'heatYears', 3, async () => {
    await page.locator('.modal .year-best summary').click();
    await page.evaluate(() => document.querySelector('.modal .year-best').scrollIntoView({ block: 'start' }));
  });

  chapter('adjust');
  // The meet runs late: the heat only starts at 9:18, a few minutes after its estimated time.
  await page.clock.setFixedTime(new Date(2026, 11, 12, 9, 18, 0));
  await page.waitForTimeout(21000);
  await page.evaluate(() => document.querySelector('.modal .sync').scrollIntoView({ block: 'end' }));
  await tap('.modal .sync .primary', 'adjustTap', 1.8, async () => {
    await page.locator('.modal .sync .primary').click();
    await page.evaluate(() => (document.querySelector('.modal-body').scrollTop = 0));
  });
  await tap('.modal-head .icon-button', '', 0, async () => {
    await page.locator('.modal-head .icon-button').click();
    await toTop();
  });
  await point('.banner', 'adjustDone');

  chapter('programme');
  await tap(page.locator('.tabs button').nth(2), 'programmeTab', 0.8);
  await tap(page.locator('.days button').nth(2), 'programmeDay', 0.8);
  await tap('.event-row .heat-head', 'programmeEvent', 3);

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
  const browser = await chromium.launch();
  try {
    await serverReady();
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
    }
    fs.writeFileSync(path.join(ROOT, 'src/ui/guide.json'), JSON.stringify(chapters, null, 2) + '\n');
    if (process.env.GUIDE_KEEP_FRAMES) console.log(`frames kept in ${work}`);
  } finally {
    await browser.close();
    server.kill();
    if (!process.env.GUIDE_KEEP_FRAMES) fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
