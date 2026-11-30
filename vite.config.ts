import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, type Dirent } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import preact from '@preact/preset-vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** The pages of the app: the plain one, and one per club (see src/brand.ts). */
const PAGES = { main: 'index.html', klsvz: 'klsvz/index.html' };

/**
 * Writes sw.js with the list of the files of the build, so that the whole app is stored for
 * offline use. The list is read from the output folder once everything is written: it must
 * name files that really exist, because the service worker refuses to install otherwise.
 */
function serviceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'swim-schedule-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = (readdirSync(outDir, { recursive: true, withFileTypes: true }) as Dirent[])
        .filter((entry) => entry.isFile())
        .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
        // Not the service worker itself, and not the help videos, which are fetched on demand.
        .filter((f) => f !== 'sw.js' && !f.startsWith('help/') && !f.endsWith('.map'))
        .sort();
      // A page is stored under the address of its folder.
      const isPage = (f: string) => f === 'index.html' || f.endsWith('/index.html');
      const pages = files.filter(isPage).map((f) => f.slice(0, -'index.html'.length) || './');
      const assets = [...pages, ...files.filter((f) => !isPage(f))];
      // Files with a hash in their name identify themselves; pages and the like are hashed here.
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(f.startsWith('assets/') ? '' : readFileSync(join(outDir, f)));
      const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__ASSETS__', JSON.stringify(assets))
        .replace('__PAGES__', JSON.stringify(pages))
        .replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 12)));
      writeFileSync(join(outDir, 'sw.js'), source);
    },
  };
}

/** Short id of the commit being built: from CI when available, else from the local checkout. */
function commitId(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  // Shown in the settings, so that one can tell which version a device is running.
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(commitId()),
    __APP_BUILT__: JSON.stringify(new Date().toISOString()),
  },
  // Relative paths: the app can be hosted in any sub-folder (GitHub Pages, ...).
  base: './',
  plugins: [preact(), serviceWorker()],
  build: {
    target: 'es2020',
    rolldownOptions: { input: PAGES },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
