import fs from 'fs';
import path from 'path';
import chokidar, { FSWatcher } from 'chokidar';
import picomatch from 'picomatch';

export const DEFAULT_WATCH_PATTERN = '**/*.{html,css,js,ts,tsx,jsx}';

// Directories we never descend into, on top of dotfiles/dotdirs (.git etc).
const IGNORED_DIRS = new Set(['node_modules', 'dist']);

export interface WatchTarget {
    // Absolute path handed to chokidar (a file, or the directory to watch recursively).
    root: string;
    // True when a changed file should be checked against `pattern`.
    isGlob: boolean;
    ignored: (file: string) => boolean;
    matches: (file: string) => boolean;
}

function toPosix(p: string) {
    return p.split(path.sep).join('/');
}

// chokidar 4+ dropped glob support, so a glob gets split into its non-magic
// base dir (what chokidar watches) and the rest (what picomatch checks).
// Plain files and directories are watched as is.
export function resolveWatchTarget(pattern: string, cwd: string = process.cwd()): WatchTarget {
    const scan = picomatch.scan(pattern);
    // Paths like src/[id]/page.tsx look like globs but can be real files.
    const isGlob = scan.isGlob && !fs.existsSync(path.resolve(cwd, pattern));
    const root = path.resolve(cwd, isGlob ? scan.base || '.' : pattern);
    const isMatch = isGlob ? picomatch(scan.glob) : () => true;

    const relative = (file: string) => toPosix(path.relative(root, path.resolve(cwd, file)));

    const ignored = (file: string) => {
        const rel = relative(file);
        if (rel === '' || rel.startsWith('..')) return false;
        return rel.split('/').some((part) => part.startsWith('.') || IGNORED_DIRS.has(part));
    };

    const matches = (file: string) => {
        if (ignored(file)) return false;
        if (!isGlob) return true;
        return isMatch(relative(file));
    };

    return { root, isGlob, ignored, matches };
}

export function watchFiles(
    pattern: string,
    onChange: (file: string) => void,
    options: { cwd?: string, stabilityThreshold?: number } = {}
): FSWatcher {
    const cwd = options.cwd || process.cwd();
    const target = resolveWatchTarget(pattern, cwd);

    const watcher = chokidar.watch(target.root, {
        ignored: (file) => target.ignored(file),
        persistent: true,
        ignoreInitial: true,
        awaitWriteFinish: {
            stabilityThreshold: options.stabilityThreshold ?? 300,
            pollInterval: 100
        }
    });

    watcher.on('change', (file) => {
        if (target.matches(file)) {
            onChange(path.relative(cwd, file) || file);
        }
    });

    return watcher;
}
