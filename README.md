# directory-tree

Convert a directory tree to a JavaScript object.

[![npm version](https://img.shields.io/npm/v/directory-tree)](https://www.npmjs.com/package/directory-tree)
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

Entries have `path` and `name`. Directories also have `children` unless traversal stops at that depth. Use `attributes` to add fields.

On POSIX, the example returns this tree for three photos.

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

The function returns `null` when it skips the root, for example when the root is missing, excluded, or a file with a nonmatching extension. Unexpected directory read errors throw. See [Security notes](#security-notes).

## Options

```js
dirTree(path, options, onEachFile, onEachDirectory);
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `exclude` | `RegExp \| RegExp[]` | `undefined` | Exclude files and directories whose reported path matches a pattern. Falsy values and empty arrays are ignored. Other values of the wrong type throw `TypeError`. |
| `extensions` | `RegExp` | `undefined` | Filter files by lowercase extension, such as `.js`. Falsy values are ignored. Truthy values other than a `RegExp` throw `TypeError`. |
| `attributes` | `string[]` | `undefined` | Request `type` (`file` or `directory`), `extension` (files only), `size` (bytes), or [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats) data such as `mode` and `mtime`. Methods, unknown keys, `__proto__`, `constructor`, and `prototype` are ignored. |
| `normalizePath` | `boolean` | `false` | Replace backslashes with forward slashes in `item.path`, callback paths, and `exclude` matching. |
| `followSymlinks` | `boolean` | `true` | Follow symlinks with per-branch cycle detection. Followed links have `isSymbolicLink: true`. |
| `depth` | `number` | `undefined` | Max directory depth (`0` returns only the root without `children`). Unlimited when omitted. |

```js
const dirTree = require('directory-tree');

const tree = dirTree('./src', {
  extensions: /\.(js|ts)$/,
  exclude: [/node_modules/, /\.test\.js$/],
  attributes: ['mode', 'mtime'],
});
```

### Callbacks

`onEachFile` runs for each included file. `onEachDirectory` runs after visiting its children. Both receive `(item, path, stats)`. The path equals `item.path` and `stats` is an instance of [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats).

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

Directory `size` sums the included children. If `depth` stops a directory's traversal, its size and its ancestors' sizes are `undefined`. Files keep their byte counts. `JSON.stringify` omits undefined sizes.

### Custom fields

Use a callback to add fields to `item.custom`.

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

```bash
npx directory-tree ./src --attributes size,type,extension --pretty
npx directory-tree ./src -e "node_modules|\.git" --depth 1 -o ./tree.json
```

Run `directory-tree --help` for all options. The CLI exits with code `0` on success. On error, it writes one line to stderr and exits with code `1`.

## TypeScript

```ts
import { createHash } from 'crypto';
import dirTree = require('directory-tree');

interface CustomFields {
  id: string;
}

const addId: dirTree.DirectoryTreeCallback<CustomFields> = (item, itemPath) => {
  item.custom = { id: createHash('sha1').update(itemPath).digest('base64') };
};

const tree: dirTree.DirectoryTree<CustomFields> = dirTree(
  './src',
  { attributes: ['size', 'type'], exclude: /node_modules/ },
  addId,
  addId
);

if (tree) console.log(tree.name, tree.custom?.id);
```

Pass `null` to skip either callback. `DirectoryTree` types requested `fs.Stats` data as optional properties.

## Security notes

- Symlinks can point outside the root. Set `followSymlinks: false` for untrusted directories.
- Untrusted patterns can slow traversal. Use trusted patterns with `exclude`, `extensions`, and CLI `--exclude`. Patterns with `g` or `y` flags run on a per-call copy with `lastIndex` reset before each match.
- The walker skips broken symlinks, entries where `lstat` fails, and special files such as devices, FIFOs, and sockets. It also skips directories when `readdir` fails with `EACCES`, `EPERM`, `ENOENT`, `ENOTDIR`, or `EBUSY`. Files with unreadable contents can still be listed.

## Node support and compatibility

The package supports Node.js 10 and later. CI runs Node 20, 22 and 24 on Linux and Node 22 on Windows. Versions follow [SemVer](https://semver.org/).

Planned for 4.0.0: a Node 22 floor, `followSymlinks` defaulting to `false`, and skipping symlinks to ancestor directories. 3.x emits a one-time `DeprecationWarning` (codes `DIRTREE_DEP001`–`DIRTREE_DEP003`) when your usage is affected; see [MIGRATION.md](./MIGRATION.md). Users on older Node versions can stay on the `3.x` line.

See the [changelog](./CHANGELOG.md).

## Contributing

Run `npm run verify` before opening a pull request. See [AGENTS.md](./AGENTS.md) for repo conventions.

## License

[MIT](./LICENSE)

## Support

[Buy me a coffee](https://www.buymeacoffee.com/pxhxnsxsbn)
