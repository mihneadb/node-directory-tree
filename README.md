# directory-tree

Creates a JavaScript object representing a directory tree.

This library gets [~400k downloads per week](https://npm-stat.com/charts.html?package=directory-tree). If you find it useful, feel free to <a href="https://www.buymeacoffee.com/pxhxnsxsbn"><img height="40" src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" /></a> .

## Install

```bash
$ npm install directory-tree
```

## Usage

```js
const dirTree = require("directory-tree");
const tree = dirTree("/some/path");
```

And you can also filter by an extensions regex:
This is useful for including only certain types of files.

```js
const dirTree = require("directory-tree");
const filteredTree = dirTree("/some/path", { extensions: /\.txt/ });
```

Example for filtering multiple extensions with Regex.

```js
const dirTree = require("directory-tree");
const filteredTree = dirTree("/some/path", {
  extensions: /\.(md|js|html|java|py|rb)$/
});
```

You can also exclude paths from the tree using a regex:

```js
const dirTree = require("directory-tree");
const filteredTree = dirTree("/some/path", { exclude: /some_path_to_exclude/ });
```

You can also specify which additional attributes you would like to be included about each file/directory:

```js
const dirTree = require('directory-tree');
const filteredTree = dirTree('/some/path', {attributes:['mode', 'mtime']});
```

The default attributes are `[name, path]` for Files and `[name, path, children]` for Directories

A callback function can be executed with each file that matches the extensions provided:

```js
const dirTree = require("directory-tree");

const tree = dirTree("./test/test_data", { extensions: /\.txt$/ }, (item, path, stats) => {
  console.log(item, path);
});
```

The callback receives the item (`path` and `name`, plus `children` for directories and any requested `attributes`), the item's path string (normalized if `normalizePath` is `true`), and an [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats) object.

You can also pass a callback function for directories:

```js
const dirTree = require("directory-tree");

const tree = dirTree("./test/test_data", { extensions: /\.txt$/ }, null, (item, path, stats) => {
  console.log(item, path);
});
```

## Options

`exclude` : `RegExp | RegExp[]` - A RegExp or an array of RegExp tested against each file and directory's full reported path (normalized if `normalizePath` is `true`); matching entries are excluded.

`extensions` : `RegExp` - A RegExp matched against each file's lowercase extension; only matching files are included.

`exclude` and `extensions` accept a `RegExp` (or `RegExp[]` for `exclude`); falsy values are ignored and any other truthy value throws a `TypeError`. Global (`g`) and sticky (`y`) patterns run on a per-call copy with `lastIndex` reset before each match, leaving the caller's `RegExp` unchanged. Patterns run as given—and `exclude` matches full paths, which can be long in deep trees—so avoid untrusted input that could cause ReDoS.

`attributes` : `string[]` - Array of [fs.Stats](https://nodejs.org/api/fs.html#class-fsstats) data keys (non-function properties) to include, plus `'type'` (`'file'` or `'directory'`) and `'extension'` (files only).

`normalizePath` : `boolean` - If `true`, Windows-style paths are normalized to UNIX-style paths (`/` instead of `\`).

`followSymlinks` : `boolean` - If `true` (default), symbolic links are followed (marked with `isSymbolicLink: true`, with cycle detection). If `false`, symbolic links are skipped.

`depth` : `number` - Limits directory traversal to the specified depth level. When combined with `size`, directories at the depth limit have `size: undefined` (see "Using size with depth" below).

## Result

Given a directory structured like this:

```
photos
├── summer
│   └── june
│       └── windsurf.jpg
└── winter
    └── january
        ├── ski.png
        └── snowboard.jpg
```

`directory-tree` with `attributes: ["size", "type", "extension"]`  will return this JS object:

```json
{
  "path": "photos",
  "name": "photos",
  "size": 600,
  "type": "directory",
  "children": [
    {
      "path": "photos/summer",
      "name": "summer",
      "size": 400,
      "type": "directory",
      "children": [
        {
          "path": "photos/summer/june",
          "name": "june",
          "size": 400,
          "type": "directory",
          "children": [
            {
              "path": "photos/summer/june/windsurf.jpg",
              "name": "windsurf.jpg",
              "size": 400,
              "type": "file",
              "extension": ".jpg"
            }
          ]
        }
      ]
    },
    {
      "path": "photos/winter",
      "name": "winter",
      "size": 200,
      "type": "directory",
      "children": [
        {
          "path": "photos/winter/january",
          "name": "january",
          "size": 200,
          "type": "directory",
          "children": [
            {
              "path": "photos/winter/january/ski.png",
              "name": "ski.png",
              "size": 100,
              "type": "file",
              "extension": ".png"
            },
            {
              "path": "photos/winter/january/snowboard.jpg",
              "name": "snowboard.jpg",
              "size": 100,
              "type": "file",
              "extension": ".jpg"
            }
          ]
        }
      ]
    }
  ]
}
```

## Using size with depth

Directory `size` is the sum of the entries included in `children`. Entries omitted by `exclude`, `extensions`, `followSymlinks: false`, or unreadable/vanished directories are left out of the parent's `size`, which stays a numeric sum of the remaining children.

When `depth` is set:
- **Files** always have accurate sizes
- **Directories at the depth limit** (whose children are not traversed) have `size: undefined`
- **Parent directories** containing depth-limited directories also have `size: undefined`

When `depth` prevents full traversal, `undefined` is returned instead of an incomplete sum.

**Example:**

```js
const dirTree = require('directory-tree');
const tree = dirTree('/some/path', {
  depth: 1,
  attributes: ['size', 'type']
});
```

Given this structure:
```
folder/
├── file1.txt (100 bytes)
├── file2.txt (200 bytes)
└── subfolder/
    └── file3.txt (300 bytes)
```

The result will be:
```js
{
  "path": "folder",
  "name": "folder",
  "size": undefined,
  "type": "directory",
  "children": [
    {
      "path": "folder/file1.txt",
      "name": "file1.txt",
      "size": 100,
      "type": "file"
    },
    {
      "path": "folder/file2.txt",
      "name": "file2.txt",
      "size": 200,
      "type": "file"
    },
    {
      "path": "folder/subfolder",
      "name": "subfolder",
      "size": undefined,
      "type": "directory"
    }
  ]
}
```

**Note:** When serializing to JSON (e.g., `JSON.stringify(tree)`), `undefined` values are omitted. Properties with `undefined` will not appear in the JSON string.

## Adding custom fields

You can attach custom data to each `DirectoryTree` node via `item.custom`:

```ts
import { createHash } from 'crypto';
import directoryTree = require('directory-tree');

interface CustomFields {
  id: string;
}

const callback: directoryTree.DirectoryTreeCallback<CustomFields> = (item, path) => {
  item.custom = { id: createHash('sha1').update(path).digest('base64') };
};

const tree: directoryTree.DirectoryTree<CustomFields> = directoryTree(
  '<your-directory-path>',
  {},
  callback,
  callback
);

console.log(JSON.stringify(tree, null, 2));
```

Bundled types (`index.d.ts`) accept `null` for skipped callbacks and include optional `fs.Stats` data properties on `DirectoryTree`.

## Note

Device, FIFO and socket files are ignored.

Files to which the user does not have permissions are included in the directory
tree, however, directories to which the user does not have permissions, along
with all of its contained files, are completely ignored.

## Dev

To run tests go the package root in your CLI and run,

```bash
$ npm test
```

Make sure you have the dev dependencies installed (e.g. `npm install .`)

## CLI usage

Run `directory-tree` from the command line to generate JSON output:

```bash
$ npx directory-tree --help
$ npx directory-tree ./some/path --attributes type,extension --pretty -o ./tree.json --depth 1
$ npx directory-tree --path ./some/path --pretty
```

The input path can be passed as a positional argument or with `-p` / `--path`. Errors are written to stderr with exit code `1`.

### Available options

```
-p, --path <string>      The input directory or file to process (positional or flag). Required.
-e, --exclude <string>   Exclude paths matching a regular expression. Example: -e "test_data/some_dir$|js|\.DS_Store"
-o, --output <string>    Write JSON output to the specified file. Overwrites if it exists.
-d, --depth <number>     Limit directory traversal to a non-negative integer depth. Combined with size, directories at the depth limit have size: undefined.
--attributes <string>    Comma-separated file attributes to include. Example: --attributes size,type,extension. With depth, directories at the depth limit have size: undefined.
--pretty                 Pretty-print JSON output.
-h, --help               Print this usage guide.
```
