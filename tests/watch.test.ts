import { expect, test, describe, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FSWatcher } from 'chokidar';
import { DEFAULT_WATCH_PATTERN, resolveWatchTarget, watchFiles } from '../src/cli/watch-files.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeProject() {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pagespec-watch-')));
    const files = [
        'index.html',
        'src/App.tsx',
        'src/components/Button.tsx',
        'src/styles.css',
        'README.md',
        'node_modules/pkg/index.js',
        'dist/bundle.js',
        '.git/config.ts'
    ];
    for (const f of files) {
        fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), 'initial\n');
    }
    return dir;
}

describe('resolveWatchTarget', () => {
    let dir: string;
    beforeEach(() => { dir = makeProject(); });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    test('default pattern matches source files and skips node_modules, dist and .git', () => {
        const t = resolveWatchTarget(DEFAULT_WATCH_PATTERN, dir);
        expect(t.isGlob).toBe(true);
        expect(t.root).toBe(dir);
        expect(t.matches('index.html')).toBe(true);
        expect(t.matches('src/App.tsx')).toBe(true);
        expect(t.matches('src/styles.css')).toBe(true);
        expect(t.matches('README.md')).toBe(false);
        expect(t.matches('node_modules/pkg/index.js')).toBe(false);
        expect(t.matches('dist/bundle.js')).toBe(false);
        expect(t.matches('.git/config.ts')).toBe(false);
    });

    test('glob with a base dir watches that dir and matches relative to it', () => {
        const t = resolveWatchTarget('src/**/*.tsx', dir);
        expect(t.root).toBe(path.join(dir, 'src'));
        expect(t.matches(path.join(dir, 'src/components/Button.tsx'))).toBe(true);
        expect(t.matches(path.join(dir, 'src/styles.css'))).toBe(false);
    });

    test('plain files and directories are watched as is', () => {
        const file = resolveWatchTarget('src/App.tsx', dir);
        expect(file.isGlob).toBe(false);
        expect(file.root).toBe(path.join(dir, 'src/App.tsx'));
        expect(file.matches(path.join(dir, 'src/App.tsx'))).toBe(true);

        const folder = resolveWatchTarget('src', dir);
        expect(folder.isGlob).toBe(false);
        expect(folder.root).toBe(path.join(dir, 'src'));
        expect(folder.matches(path.join(dir, 'src/styles.css'))).toBe(true);
    });

    test('a real path with glob characters is treated as a path', () => {
        fs.mkdirSync(path.join(dir, 'app/[id]'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'app/[id]/page.tsx'), 'x');
        const t = resolveWatchTarget('app/[id]/page.tsx', dir);
        expect(t.isGlob).toBe(false);
        expect(t.root).toBe(path.join(dir, 'app/[id]/page.tsx'));
    });
});

describe('watchFiles', () => {
    let dir: string;
    let watcher: FSWatcher | undefined;

    beforeEach(() => { dir = makeProject(); });
    afterEach(async () => {
        await watcher?.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    async function watch(pattern: string) {
        const changes: string[] = [];
        watcher = watchFiles(pattern, (f) => changes.push(f), { cwd: dir, stabilityThreshold: 50 });
        await new Promise<void>((resolve) => watcher!.on('ready', () => resolve()));
        return changes;
    }

    async function waitFor(check: () => boolean, timeout = 5000) {
        const start = Date.now();
        while (!check()) {
            if (Date.now() - start > timeout) throw new Error('timed out waiting for change event');
            await sleep(25);
        }
    }

    test('fires on a matching change and ignores a non-matching one', async () => {
        const changes = await watch('**/*.tsx');

        fs.writeFileSync(path.join(dir, 'src/styles.css'), 'changed\n');
        fs.writeFileSync(path.join(dir, 'README.md'), 'changed\n');
        await sleep(500);
        expect(changes).toEqual([]);

        fs.writeFileSync(path.join(dir, 'src/components/Button.tsx'), 'changed\n');
        await waitFor(() => changes.length > 0);
        await sleep(300);
        expect(changes).toEqual([path.join('src', 'components', 'Button.tsx')]);
    });

    test('default pattern fires on source files but not node_modules or dist', async () => {
        const changes = await watch(DEFAULT_WATCH_PATTERN);

        fs.writeFileSync(path.join(dir, 'node_modules/pkg/index.js'), 'changed\n');
        fs.writeFileSync(path.join(dir, 'dist/bundle.js'), 'changed\n');
        await sleep(500);
        expect(changes).toEqual([]);

        fs.writeFileSync(path.join(dir, 'index.html'), 'changed\n');
        await waitFor(() => changes.length > 0);
        expect(changes).toEqual(['index.html']);
    });

    test('a plain directory still fires for any file inside it', async () => {
        const changes = await watch('src');

        fs.writeFileSync(path.join(dir, 'src/styles.css'), 'changed\n');
        await waitFor(() => changes.length > 0);
        expect(changes).toEqual([path.join('src', 'styles.css')]);
    });
});
