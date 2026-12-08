# directory-tree

Convert a directory tree to a JavaScript object.

[![npm version](https://img.shields.io/npm/v/directory-tree)](https://www.npmjs.com/package/directory-tree)
[![npm weekly downloads](https://img.shields.io/npm/dw/directory-tree)](https://www.npmjs.com/package/directory-tree)
[![CI](https://img.shields.io/github/actions/workflow/status/mihneadb/node-directory-tree/node.js.yml?branch=master)](https://github.com/mihneadb/node-directory-tree/actions/workflows/node.js.yml)
[![license](https://img.shields.io/npm/l/directory-tree)](./LICENSE)
[![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)

## Install

```bash
npm install directory-tree
```

## Quick start

```js
const dirTree = require('directory-tree');

const tree = dirTree('photos', {
  attributes: ['size', 'type', 'extension'],
});
```

By default, files only have `path` and `name`, and directories only have `path`, `name`, and `children`. Fields like `size`, `type`, `extension`, or `fs.Stats` properties (such as `mode` or `mtime`) are included only when listed in `attributes`.

For a `photos` directory containing `summer/windsurf.jpg` (400 bytes), `winter/ski.png` (100 bytes), and `winter/snowboard.jpg` (100 bytes), the call above returns (POSIX paths; pass `normalizePath: true` for forward slashes on Windows):

```json
{
  "path": "photos",
  "name": "photos",
  "children": [
    {
      "path": "photos/summer",
      "name": "summer",
      "children": [
        {
          "path": "photos/summer/windsurf.jpg",
          "name": "windsurf.jpg",
          "size": 400,
          "type": "file",
          "extension": ".jpg"
        }
      ],
      "size": 400,
      "type": "directory"
    },
    {
      "path": "photos/winter",
      "name": "winter",
      "children": [
        {
          "path": "photos/winter/ski.png",
          "name": "ski.png",
          "size": 100,
          "type": "file",
          "extension": ".png"
        },
        {
          "path": "photos/winter/snowboard.jpg",
          "name": "snowboard.jpg",
          "size": 100,
          "type": "file",
          "extension": ".jpg"
        }
      ],
      "size": 200,
      "type": "directory"
    }
  ],
  "size": 600,
  "type": "directory"
}
```

Returns `null` if the root path cannot be `lstat`-ed (for example it does not exist), is a symlink without `followSymlinks: true`, is a followed symlink whose target cannot be `stat`-ed, fails `realpath` when required by the walk (such as with `stayInRoot: true`), is excluded, does not match `extensions` or `match` (for a file), is not a regular file or directory, or is a directory whose `readdir` fails with one of the skipped errors under Security notes. Followed symlinks also carry `isSymbolicLink: true`. If listing a directory fails with any other error (for example `EIO` from `readdir`), the error is thrown.

A regular file deleted after its directory is read may still appear in the tree when the walk uses directory entry types.

## Options

```js
dirTree(path, options, onEachFile, onEachDirectory);
await dirTree.async(path, options, onEachFile, onEachDirectory);
```

`dirTree.async` accepts the same arguments and options as `dirTree`, performs non-blocking `fs.promises` I/O, resolves to `DirectoryTree | null`, awaits `onEachFile`, `onEachDirectory`, and `onError` when they return a Promise, and rejects if any callback throws or returns a rejected Promise.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `exclude` | `RegExp \| readonly RegExp[]` | `undefined` | Exclude files and directories whose reported path matches any pattern (normalized first if `normalizePath` is `true`). Falsy values and `[]` are ignored; other non-`RegExp` values throw `TypeError`. |
| `extensions` | `RegExp` | `undefined` | Include only files whose lowercase extension (e.g. `.js`) matches. Falsy values are ignored; other non-`RegExp` values throw `TypeError`. |
| `match` | `RegExp \| readonly RegExp[]` | `undefined` | Include only files whose file name (`name`) matches at least one pattern (useful for multi-part extensions like `\.info\.mp3$` or filename prefixes). Directories are still traversed. When both `match` and `extensions` are set, a file must pass both. Falsy values and `[]` are ignored; other non-`RegExp` values throw `TypeError`. |
| `attributes` | `readonly (StatsDataKey \| 'type' \| 'extension')[]` | `undefined` | Extra fields to include: `'type'` (`'file'` or `'directory'`), `'extension'` (files only), `'size'` (bytes for files; sum of included children for directories), or any non-function [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats) data property (e.g. `'mode'`, `'mtime'`). `__proto__`, `constructor`, `prototype`, unknown keys and methods are ignored. |
| `normalizePath` | `boolean` | `false` | Replace backslashes (`\`) with forward slashes (`/`) in reported paths (also used for `exclude` matching and callback paths). |
| `followSymlinks` | `boolean` | `false` | Set `true` to follow symlinks (sets `isSymbolicLink: true`). Skips directory links below the root that point back to the walk root or to a directory containing the link, with per-branch cycle detection for other links (see [Limitations](#limitations)). |
| `stayInRoot` | `boolean` | `false` | Walk from the root's resolved path. When following symlinks, skip links whose targets cannot be resolved or are outside the resolved root. |
| `maxEntries` | `number` | `undefined` | Cap on included files and directories below the root (depth-first, with siblings in `readdir` order). Positive safe integer; other values throw `TypeError`. When entries are omitted the root gets `truncated: true`, and with the `size` attribute, directories cut short (and their parents) get `size: undefined`. |
| `depth` | `number` | `undefined` | Max directory depth (`0` returns only the root without `children`). Unlimited when omitted. |
| `sort` | `boolean \| ((a, b) => number) \| null` | `false` | Sort each directory's `children` before `onEachDirectory` runs. `true` sorts by `name` in UTF-16 code-unit order; a comparator function receives two child nodes. Equal comparison keys retain traversal order. Values other than `boolean`, `function`, `null`, or `undefined` throw `TypeError`. |
| `onError` | `((err, path) => void) \| null` | `undefined` | Called when a non-excluded entry is skipped due to a filesystem error (such as `EACCES`, `EPERM`, `ENOENT`, `ENOTDIR`, `EBUSY`, or broken followed symlinks). Receives the error and the reported path (normalized if `normalizePath` is `true`). Exceptions thrown by `onError` abort traversal (and in `dirTree.async`, `onError` is awaited and a throw or rejection rejects the traversal). Values other than `function`, `null`, or `undefined` throw `TypeError`. |

```js
const dirTree = require('directory-tree');

const tree = dirTree('./src', {
  extensions: /\.(js|ts)$/,
  exclude: [/node_modules/, /\.test\.js$/],
  attributes: ['mode', 'mtime'],
});
```

### Callbacks

`onEachFile` runs for each included file and `onEachDirectory` runs for each included directory once its entry is built. Both receive `(item, path, stats)`:

- `item`: the node object (`path`, `name`, `children` for directories unless `depth` stopped traversal there, `isSymbolicLink` for followed symlinks, `truncated` on the root when `maxEntries` stops the walk early, and any requested `attributes`)
- `path`: the reported path string (normalized if `normalizePath` is `true`)
- `stats`: the Node.js [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats) instance

```js
const dirTree = require('directory-tree');

const tree = dirTree(
  './src',
  { extensions: /\.js$/ },
  (item, path, stats) => {
    console.log('file:', path, stats.size);
  },
  (item, path) => {
    console.log('dir:', path, (item.children || []).length);
  }
);
```

### Using size with depth

Directory `size` is the sum of its included `children` (entries skipped by `exclude`, `extensions`, `match`, unfollowed symlinks, or unreadable directories are omitted). When `depth` stops traversal early, files keep their exact `size`, while directories at the depth limit, and their ancestor directories, get `size: undefined` instead of a partial sum.

```js
const dirTree = require('directory-tree');

const tree = dirTree('folder', {
  depth: 1,
  attributes: ['size', 'type'],
});
```

For `folder/` containing `file1.txt` (100 bytes), `file2.txt` (200 bytes), and `subfolder/file3.txt` (300 bytes), `tree` is (POSIX paths):

```js
{
  path: 'folder',
  name: 'folder',
  children: [
    { path: 'folder/file1.txt', name: 'file1.txt', size: 100, type: 'file' },
    { path: 'folder/file2.txt', name: 'file2.txt', size: 200, type: 'file' },
    { path: 'folder/subfolder', name: 'subfolder', size: undefined, type: 'directory' }
  ],
  size: undefined,
  type: 'directory'
}
```

`JSON.stringify(tree)` omits keys whose value is `undefined`.

### Custom fields

Attach extra data to nodes inside a callback (for example on `item.custom`):

```js
const dirTree = require('directory-tree');

const tree = dirTree('./src', {}, (item, _path, stats) => {
  item.custom = { modified: stats.mtime.toISOString() };
});
```

## CLI

```bash
directory-tree <path> [options]
directory-tree --path <path> [options]
```

Examples:

```bash
npx directory-tree ./src --attributes size,type,extension --pretty
npx directory-tree ./src -e "node_modules|\.git" --depth 1 -o ./tree.json
```

Output of `directory-tree --help`:

```

directory-tree

  Generate a JSON representation of a directory tree.

Usage

  $ directory-tree <path> [options]
  $ directory-tree --path <path> [options]

Options

  -p, --path string      The input directory or file to process (positional or
                         flag). Required.
  -e, --exclude string   Exclude paths matching a regular expression. Example:
                         -e "test_data/some_dir$|js|\.DS_Store"
  -o, --output string    Write JSON output to the specified file. Overwrites if
                         it exists.
  -d, --depth number     Limit directory traversal to a non-negative integer
                         depth. Combined with size, directories at the depth
                         limit have size: undefined.
  --attributes string    Comma-separated file attributes to include. Example:
                         --attributes size,type,extension. With depth,
                         directories at the depth limit have size: undefined.
  --follow-symlinks      Follow symbolic links during traversal.
  --pretty               Pretty-print JSON output.
  -h, --help             Print this usage guide.
```

Exit codes: `0` on success (including `--help`), `1` on error (writes a single `Error: ...` line to stderr, including when the root path is a symlink without `--follow-symlinks`).

## TypeScript

Type definitions ship with the package (`index.d.ts`):

```ts
import { createHash } from 'crypto';
import dirTree = require('directory-tree');

interface CustomFields {
  id: string;
}

const addId: dirTree.DirectoryTreeCallback<CustomFields> = (item, itemPath) => {
  item.custom = { id: createHash('sha1').update(itemPath).digest('base64') };
};

const tree: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './src',
  { attributes: ['size', 'type'], exclude: /node_modules/ },
  addId,
  addId
);

if (tree) console.log(tree.name, tree.custom?.id);
```

`dirTree` returns `DirectoryTree | null`, and `DirectoryTree.type` (along with `fs.Stats` data properties such as `mtime`) is optional because it is only populated when requested via `attributes`. `options` and callbacks may be `null` (for example `dirTree(path, null, null, onEachDirectory)`), `exclude` and `attributes` accept `readonly` arrays, and `dirTree.StatsDataKey` is exported for `fs.Stats` attribute names; see [MIGRATION.md](./MIGRATION.md) for upgrade notes.

## Security notes

- **Symlinks:** Symbolic links are skipped by default (`followSymlinks: false`). With `followSymlinks: true`, ancestor and cycle checks (see [Options](#options) and [Limitations](#limitations)) still allow other links to point outside the root. Add `stayInRoot: true` to confine followed links to the root: the root and followed links are resolved using `fs.realpathSync.native` (or `fs.promises.realpath` in `dirTree.async`), and a target must equal the resolved root or start with the resolved root followed by a directory separator, adding one if needed. The comparison is case-sensitive on all platforms, including Windows. The walk starts at the resolved root and reads followed links through their resolved targets. It uses the original traversal paths for results, callbacks, and `exclude` matching, with normalization applied if requested. Concurrent filesystem changes can race the check.
- **Large trees:** `maxEntries` caps the number of entries below the root. To detect truncation, the walk may inspect filtered entries and enumerate the entire first eligible directory it omits with `readdir`. Work per directory remains uncapped.
- **Regular expressions (ReDoS):** `exclude`, `extensions`, and `match` run as given: `exclude` against each entry's full path (which can be long in deep trees), `extensions` against file extensions, and `match` against file names. Avoid untrusted patterns, including untrusted CLI `--exclude` input. Patterns with `g` or `y` flags run on a per-call copy with `lastIndex` reset.
- **Unreadable and special entries:** Unreadable or vanished directories (`EACCES`, `EPERM`, `ENOENT`, `ENOTDIR`, `EBUSY`), broken symlinks, entries where `lstat` fails, and device/FIFO/socket files are skipped. Files that can be `lstat`-ed are still listed even if their contents are unreadable.

## Limitations

- **Symlink root and ancestor checks:** `followSymlinks: false` applies to the root entry and to entries found during traversal, not to symlinks inside the root path the caller passes, so a path such as `current/assets` (where `current` is a symlink) is still traversed. Ancestor-link skipping applies only below the walk root, so a symlink root such as `alias -> .` is still followed when `followSymlinks: true`. Root and ancestor detection is best-effort and relies on inode numbers or `fs.realpathSync.native`; it can miss links when those lookups are unavailable or fail.
- **Invalid UTF-8 filenames (POSIX):** Entries whose names are not valid UTF-8 are reported with `U+FFFD` for undecodable bytes, so their `name` and `path` strings can collide with sibling names and cannot be used as unique keys or round-tripped to the filesystem. An unconfined root path containing `..` after a symlink can still drop such entries; pass a resolved root (for example from `fs.realpathSync.native`) to avoid that.

## Node support and compatibility

The package declares Node.js `>=22`. CI runs Node 22, 24, and 26 on Linux and Node 22 on Windows. Versions follow [SemVer](https://semver.org/).

Upgrading from 3.x? See [MIGRATION.md](./MIGRATION.md) (users on older Node versions can stay on the `3.x` line).

Release notes live in [CHANGELOG.md](./CHANGELOG.md).

## Contributing

Run `npm run verify` before opening a pull request. See [AGENTS.md](./AGENTS.md) for repo conventions.

## License

[MIT](./LICENSE)

## Support

directory-tree is maintained in spare time. If it saves you time, you can [buy me a coffee](https://www.buymeacoffee.com/pxhxnsxsbn).
