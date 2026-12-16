# pagespec

pagespec opens a page in headless Chromium (through Playwright), walks the rendered DOM, and prints what's actually on screen as JSON: element boxes, some computed styles, event listeners, whether a button is covered by something else, plus console errors and failed requests. It's for coding agents that change UI code and otherwise have no way to check the result. You can use it as a CLI or as an MCP server.

## Install

```bash
npm install -g pagespec
```

Or run it without installing:

```bash
npx pagespec --help
```

pagespec needs Playwright's Chromium. If you've never downloaded it, the first run fails with an error telling you to run `npx playwright install`. Run that once and try again.

## CLI

```
pagespec snapshot <url>   capture the page and print it
pagespec diff <url>       compare the page against a saved baseline
pagespec watch <url>      re-capture when files change and print what changed
pagespec serve            start the MCP server on stdio
```

Viewport, default depth, default format and a few other settings come from a config file (see [Config](#config)).

### snapshot

```bash
pagespec snapshot http://localhost:3000
pagespec snapshot http://localhost:3000 --format compact --depth 4
pagespec snapshot http://localhost:3000 --focus "#checkout" --out-html checkout.html
```

| Flag | What it does |
| --- | --- |
| `--format <format>` | `json`, `yaml` or `compact`. Defaults to `json`. `compact` is JSON without `styles` and `bounds`. |
| `--depth <n>` | How many levels below the root to keep. Defaults to 6. Anything deeper is dropped and counted in the parent's `hiddenCount`. |
| `--focus <selector>` | Start the walk at the first element matching this CSS selector instead of `<body>`. If nothing matches, it quietly falls back to `<body>`. |
| `--state <state>` | `hover` or `focus`: hover or focus the `--focus` element before capturing. Does nothing without `--focus`. `stable` shows up in `--help` but doesn't do anything. |
| `--visual` | Also save a full-page `screenshot.png` in the current directory. |
| `--tokens <n>` | Token target for the tree. pagespec drops one level of depth at a time until the tree fits or it's down to depth 1, so the result can still go over. |
| `--out <file>` | Write to a file instead of stdout. |
| `--out-html <file>` | Only with `--focus`. Writes an HTML approximation of the focused subtree: the same tags with the captured computed styles inlined and labels as text. It's rebuilt from the snapshot, not your original markup. |

### diff

```bash
pagespec diff http://localhost:3000 --baseline before-refactor
```

This reads `.pagespec/baselines/<name>.json` from the current directory (the name defaults to `default`), takes a new snapshot and prints what changed:

```json
{
  "added": [],
  "removed": [],
  "modified": [
    {
      "id": "button-childbtn1-aria-test-ances-0",
      "selector": "#ok-btn",
      "changes": {
        "visible": { "before": true, "after": false },
        "isObscured": { "before": false },
        "styles.opacity": { "before": "1", "after": "0" }
      }
    }
  ],
  "warnings": {
    "added": [
      { "type": "hidden-interactive", "selector": "#ok-btn", "detail": "Element is interactive but not visually accessible." }
    ],
    "resolved": []
  }
}
```

A change with only `before` means the field isn't in the new snapshot anymore.

`diff` takes `--format`, `--focus`, `--tokens`, `--out` and `--out-html` like `snapshot` does. It has no `--depth`; it uses the config default.

The CLI has no command to save a baseline. Use the MCP `baseline` tool, or save a JSON snapshot to the baseline path yourself:

```bash
mkdir -p .pagespec/baselines
pagespec snapshot http://localhost:3000 --format json --out .pagespec/baselines/default.json
```

If the baseline file is missing, `diff` prints a warning to stderr and outputs a full snapshot instead.

Nodes are matched by `id`, which is built from the role, the first 15 characters of the label, the nearest ancestor with an `id`, `data-testid` or `aria-label`, and an index. Since the label is part of the id, changing an element's text usually shows up as one node removed and one added, not as a modification.

### watch

```bash
pagespec watch http://localhost:3000
pagespec watch http://localhost:3000 --on-change "src/**/*.tsx"
pagespec watch http://localhost:3000 --on-change src
```

Takes a snapshot, then each time a watched file changes it takes another and prints the diff against the previous snapshot (not a saved baseline). Only edits to existing files trigger it; adding or deleting a file doesn't. Ctrl+C stops it. `watch` always uses the format and depth from config.

`--on-change` takes a glob, a directory or a single file. It defaults to `**/*.{html,css,js,ts,tsx,jsx}`, relative to the current directory. Quote globs so your shell doesn't expand them first. `node_modules`, `dist` and anything starting with a dot (like `.git`) are skipped.

## Output

A snapshot looks like this (taken from `tests/fixtures/test.html` and trimmed):

```json
{
  "url": "file:///.../tests/fixtures/test.html",
  "timestamp": "2026-12-16T21:26:09.007Z",
  "viewport": { "width": 1440, "height": 900 },
  "tree": [
    {
      "id": "generic-interactivenow-root-0",
      "tag": "body",
      "children": [
        {
          "id": "button-clickme-root-3",
          "role": "button",
          "label": "Click Me",
          "tag": "button",
          "selector": "#obscured-btn",
          "bounds": { "x": 0, "y": 152, "w": 100, "h": 30 },
          "visible": true,
          "isObscured": true,
          "obscuredBy": "#blocker",
          "state": { "focused": false, "disabled": false },
          "styles": { "display": "block", "opacity": "1", "position": "absolute", "zIndex": "auto" },
          "children": []
        }
      ]
    }
  ],
  "summary": {
    "totalNodes": 12,
    "visibleNodes": 9,
    "hiddenNodes": 3,
    "interactiveNodes": 5,
    "warnings": [
      { "type": "missing-label", "selector": "#link1", "detail": "Element has role 'link' but no accessible name. ..." }
    ],
    "console": [{ "type": "error", "text": "Test console error", "location": "file:///..." }],
    "network": [{ "url": "https://jsonplaceholder.typicode.com/todos/999999", "method": "GET", "status": 404 }]
  },
  "metadata": { "truncated": false, "actualDepth": 6, "tokens": 1962 }
}
```

What the fields mean:

- `visible` is false if the element has zero width or height, `display: none`, `visibility: hidden` or `opacity: 0`. A hidden element's children are dropped and counted in `hiddenCount`.
- `styles` holds the computed values of the properties listed in `styleFields` in config.
- `events` lists the event types registered on that element with `addEventListener`. pagespec patches `EventTarget.prototype.addEventListener` before the page's scripts run. It doesn't see `onclick` attributes or `el.onclick = ...`, and frameworks that delegate events (React attaches its listeners to the root container) show them on the root, not on the button.
- `isObscured` and `obscuredBy` are set on visible interactive elements whose center is inside the viewport. pagespec calls `document.elementFromPoint` at the center, and if it hits some other element, that element's selector goes in `obscuredBy`.
- `summary.console` has every console message plus uncaught exceptions (type `pageerror`).
- `summary.network` has every fetch/XHR response, any other response with a non-2xx status, and failed fetch, XHR or document requests (status `0` with an `error`).
- `summary.warnings` can contain `missing-label` (button, link, textbox, checkbox or radio with no accessible name), `hidden-interactive` (a button, link or textbox that isn't visible and doesn't have `pointer-events: none`), `zero-size` (a non-generic element with zero width or height) and `overflow-clipped` (`overflow: hidden` with a direct child bigger than it). They're collected before the depth limit is applied.
- `metadata.tokens` is the tree's token count from `gpt-tokenizer`. `truncated` is true when `--tokens` forced a lower depth.

## MCP server

`pagespec serve` runs an MCP server over stdio. For Claude Desktop (`claude_desktop_config.json`) or Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "pagespec": {
      "command": "npx",
      "args": ["-y", "pagespec", "serve"]
    }
  }
}
```

With a global install you can use `"command": "pagespec"` and `"args": ["serve"]` instead.

| Tool | Arguments | Returns |
| --- | --- | --- |
| `snapshot` | `url`, optional `depth` and `focus` | the full snapshot |
| `diff` | `url`, optional `baseline` (defaults to `default`) and `focus` | the diff against that baseline, or an error if it doesn't exist |
| `warnings` | `url` | just `summary.warnings` |
| `baseline` | `url`, `baseline` | saves a snapshot as `<baselinesDir>/<baseline>.json` |

Results are always JSON. Snapshots of the same URL and focus selector are cached for 2 seconds. Baselines are read and written relative to the server's working directory, which is wherever your MCP client starts it. If `diff` can't find a baseline you saved, check where it ended up.

## Config

pagespec starts from the defaults below, then applies `~/.pagespec/config.json`, then `.pagespec.json` in the current directory. The merge is shallow, so setting `ignoredSelectors` or `styleFields` replaces the whole list. A config file that isn't valid JSON is ignored without a warning.

```json
{
  "viewport": "1440x900",
  "defaultFormat": "json",
  "defaultDepth": 6,
  "waitFor": "networkidle",
  "ignoredSelectors": ["#analytics-pixel", "[data-testid='loading-spinner']", "script", "style", "noscript", "meta", "link"],
  "styleFields": ["display", "visibility", "opacity", "position", "zIndex", "overflow", "width", "height",
                  "color", "backgroundColor", "fontSize", "fontWeight", "transform", "pointerEvents", "clipPath"],
  "baselinesDir": "./.pagespec/baselines"
}
```

`waitFor` can be `networkidle`, `load`, or a CSS selector to wait for after the page loads. You can also set `cookies` to the path of a JSON file with an array of Playwright cookies, which get added before the page loads. That's useful for pages behind a login.

## Development

```bash
git clone https://github.com/sachhg/pagespec.git
cd pagespec
npm install
npm run build                 # runs tsc, output goes to dist/
npm test
node dist/src/cli/index.js snapshot http://localhost:3000
```

`npm test` runs vitest on `tests/` only, so it skips the compiled copies tsc writes to `dist/tests`. The extractor tests launch a real headless Chromium against `tests/fixtures/test.html`, and the watch tests edit files in a temp directory.
