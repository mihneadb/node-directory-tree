import { createHash } from 'crypto';
import dirTree = require('..');

// Basic invocation and return type properties
const basic: dirTree.DirectoryTree = dirTree('./test/test_data');
const treePath: string = basic.path;
const treeName: string = basic.name;
const treeType: 'directory' | 'file' = basic.type;
const treeSize: number | undefined = basic.size;
const treeChildren: dirTree.DirectoryTree[] | undefined = basic.children;
const treeExt: string | undefined = basic.extension;
const treeSymlink: boolean | undefined = basic.isSymbolicLink;

// Optional non-function fs.Stats data properties on DirectoryTree
const statNumbers: (number | undefined)[] = [
  basic.dev,
  basic.ino,
  basic.mode,
  basic.nlink,
  basic.uid,
  basic.gid,
  basic.rdev,
  basic.blksize,
  basic.blocks,
  basic.atimeMs,
  basic.mtimeMs,
  basic.ctimeMs,
  basic.birthtimeMs,
];
const statDates: (Date | undefined)[] = [
  basic.atime,
  basic.mtime,
  basic.ctime,
  basic.birthtime,
];

// @ts-expect-error Stats methods are not on DirectoryTree
void basic.isFile;
// @ts-expect-error isSymbolicLink is boolean | undefined, not a method
void basic.isSymbolicLink?.();
// @ts-expect-error Stats data properties are optional under strict
const nonOptionalMtime: Date = basic.mtime;

// Options coverage
const withOptions: dirTree.DirectoryTree = dirTree('./test/test_data', {
  normalizePath: true,
  exclude: /some_dir/,
  attributes: [
    'dev',
    'ino',
    'mode',
    'nlink',
    'uid',
    'gid',
    'rdev',
    'size',
    'blksize',
    'blocks',
    'atimeMs',
    'mtimeMs',
    'ctimeMs',
    'birthtimeMs',
    'atime',
    'mtime',
    'ctime',
    'birthtime',
    'type',
    'extension',
  ],
  extensions: /\.txt$/,
  followSymlinks: false,
  depth: 2,
});

// @ts-expect-error Stats methods are not valid attributes
dirTree('./test/test_data', { attributes: ['isFile'] });
// @ts-expect-error Stats methods are not valid attributes
dirTree('./test/test_data', { attributes: ['isSymbolicLink'] });
// @ts-expect-error prototype keys are not valid attributes
dirTree('./test/test_data', { attributes: ['__proto__'] });
// @ts-expect-error unknown attribute names are rejected
dirTree('./test/test_data', { attributes: ['nonexistent'] });

const confinedTree: dirTree.DirectoryTree = dirTree('./test/test_data', { stayInRoot: true });
const cappedTree = dirTree('./test/test_data', { maxEntries: 2 });
const truncated: boolean | undefined = cappedTree.truncated;
// @ts-expect-error stayInRoot takes a boolean
dirTree('./test/test_data', { stayInRoot: 'true' });
// @ts-expect-error maxEntries takes a number
dirTree('./test/test_data', { maxEntries: '2' });
// @ts-expect-error an untruncated result can omit truncated
const alwaysTruncated: boolean = cappedTree.truncated;

const withMultiExclude: dirTree.DirectoryTree = dirTree('./test/test_data', {
  exclude: [/some_dir/, /another_dir/],
});

// Callbacks with custom generics and null placeholders
interface FileMeta {
  tag: string;
}

interface DirMeta {
  count: number;
}

const withCallbacks = dirTree<FileMeta, DirMeta>(
  './test/test_data',
  { attributes: ['size', 'type'] },
  (item, itemPath, stats) => {
    const p: string = itemPath;
    const isFile: boolean = stats.isFile();
    item.custom = { tag: `${p}:${isFile}` };
  },
  (item, itemPath, stats) => {
    const p: string = itemPath;
    item.custom = { count: stats.size + p.length };
  }
);

const customTag: string | undefined = withCallbacks.custom?.tag;
const customCount: number | undefined = withCallbacks.custom?.count;

const withNullFileCb: dirTree.DirectoryTree = dirTree(
  './test/test_data',
  { extensions: /\.txt$/ },
  null,
  (item, itemPath, stats) => {
    void [item.mtime, itemPath, stats.mtime];
  }
);

const withNullDirCb: dirTree.DirectoryTree = dirTree(
  './test/test_data',
  {},
  (item, itemPath) => {
    void [item.mode, itemPath];
  },
  null
);

const withBothNullCbs: dirTree.DirectoryTree = dirTree('./test/test_data', undefined, null, null);

// @ts-expect-error callback with too many parameters is rejected
dirTree('./test/test_data', {}, (item, itemPath, stats, extra: string) => {
  void [item, itemPath, stats, extra];
});

// @ts-expect-error callback with wrong parameter type is rejected
dirTree('./test/test_data', {}, null, (item: number) => {
  void item;
});

// @ts-expect-error non-function non-null callback is rejected
dirTree('./test/test_data', {}, 'invalid');

// README custom fields example
interface CustomFields {
  id: string;
}

const customCallback: dirTree.DirectoryTreeCallback<CustomFields> = (item, itemPath) => {
  item.custom = { id: createHash('sha1').update(itemPath).digest('base64') };
};

const customTree: dirTree.DirectoryTree<CustomFields> = dirTree(
  './test/test_data',
  {},
  customCallback,
  customCallback
);
const customId: string | undefined = customTree.custom?.id;

const customDirOnlyTree: dirTree.DirectoryTree<CustomFields> = dirTree(
  './test/test_data',
  {},
  null,
  customCallback
);
const customDirOnlyId: string | undefined = customDirOnlyTree.custom?.id;

void [
  treePath,
  treeName,
  treeType,
  treeSize,
  treeChildren,
  treeExt,
  treeSymlink,
  statNumbers,
  statDates,
  nonOptionalMtime,
  withOptions,
  confinedTree,
  truncated,
  alwaysTruncated,
  withMultiExclude,
  customTag,
  customCount,
  withNullFileCb,
  withNullDirCb,
  withBothNullCbs,
  customId,
  customDirOnlyId,
];
