import { createHash } from 'crypto';
import dirTree = require('..');

const basic = dirTree('./test/test_data');
const nullableBasic: dirTree.DirectoryTree | null = basic;
// @ts-expect-error result may be null
void basic.path;
// @ts-expect-error result may be null and is not assignable to DirectoryTree
const nonNullBasic: dirTree.DirectoryTree = dirTree('./test/test_data');
const optionalChildren: dirTree.DirectoryTree[] | undefined = basic?.children;

if (basic) {
  const treePath: string = basic.path;
  const treeName: string = basic.name;
  const treeType: 'directory' | 'file' | undefined = basic.type;
  const treeTypeFallback: 'directory' | 'file' = basic.type ?? 'file';
  const treeSize: number | undefined = basic.size;
  const treeChildren: dirTree.DirectoryTree[] | undefined = basic.children;
  const treeExt: string | undefined = basic.extension;
  const treeSymlink: boolean | undefined = basic.isSymbolicLink;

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
  // @ts-expect-error type is optional under strict
  const nonOptionalType: 'directory' | 'file' = basic.type;

  void [
    treePath,
    treeName,
    treeType,
    treeTypeFallback,
    treeSize,
    treeChildren,
    treeExt,
    treeSymlink,
    statNumbers,
    statDates,
    nonOptionalMtime,
    nonOptionalType,
  ];
}

const treeWithoutType: dirTree.DirectoryTree = {
  path: './test/test_data',
  name: 'test_data',
};

const withOptions: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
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

const confinedTree: dirTree.DirectoryTree | null = dirTree('./test/test_data', { stayInRoot: true });
const cappedTree = dirTree('./test/test_data', { maxEntries: 2 });
const truncated: boolean | undefined = cappedTree?.truncated;
// @ts-expect-error stayInRoot takes a boolean
dirTree('./test/test_data', { stayInRoot: 'true' });
// @ts-expect-error maxEntries takes a number
dirTree('./test/test_data', { maxEntries: '2' });
if (cappedTree) {
  // @ts-expect-error an untruncated result can omit truncated
  const alwaysTruncated: boolean = cappedTree.truncated;
  void alwaysTruncated;
}

const withMultiExclude: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  exclude: [/some_dir/, /another_dir/],
});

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
    if (item.type === 'file') {
      const narrowedType: 'file' = item.type;
      void narrowedType;
    }
    // @ts-expect-error callback item type is optional under strict
    const nonOptionalItemType: 'directory' | 'file' = item.type;
    void nonOptionalItemType;
    item.custom = { tag: `${p}:${isFile}` };
  },
  (item, itemPath, stats) => {
    const p: string = itemPath;
    const dirType: 'directory' | 'file' = item.type ?? 'directory';
    void dirType;
    item.custom = { count: stats.size + p.length };
  }
);

const customTag: string | undefined = withCallbacks?.custom?.tag;
const customCount: number | undefined = withCallbacks?.custom?.count;

const withNullFileCb: dirTree.DirectoryTree | null = dirTree(
  './test/test_data',
  { extensions: /\.txt$/ },
  null,
  (item, itemPath, stats) => {
    void [item.mtime, itemPath, stats.mtime];
  }
);

const withNullDirCb: dirTree.DirectoryTree | null = dirTree(
  './test/test_data',
  {},
  (item, itemPath) => {
    void [item.mode, itemPath];
  },
  null
);

const withBothNullCbs: dirTree.DirectoryTree | null = dirTree('./test/test_data', undefined, null, null);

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

const customTree: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './test/test_data',
  {},
  customCallback,
  customCallback
);
const customId: string | undefined = customTree?.custom?.id;

const customDirOnlyTree: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './test/test_data',
  {},
  null,
  customCallback
);
const customDirOnlyId: string | undefined = customDirOnlyTree?.custom?.id;

const untypedCustomTree: dirTree.DirectoryTree | null = dirTree('./test/test_data', {}, (item, _path, stats) => {
  item.custom = { modified: stats.mtime.toISOString() };
});
const untypedCustom: Record<string, any> | undefined = untypedCustomTree?.custom;

const readonlyExcludes = [/some_dir/, /another_dir/] as const;
const readonlyAttrs = ['size', 'type', 'extension', 'mtime'] as const;
const withReadonlyOptions: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  exclude: readonlyExcludes,
  attributes: readonlyAttrs,
});
const invalidReadonlyExcludes = ['some_dir'] as const;
// @ts-expect-error readonly non-RegExp array is rejected for exclude
dirTree('./test/test_data', { exclude: invalidReadonlyExcludes });
const invalidReadonlyAttrs = ['isFile'] as const;
// @ts-expect-error readonly invalid attribute array is rejected
dirTree('./test/test_data', { attributes: invalidReadonlyAttrs });

const withNullOptions: dirTree.DirectoryTree | null = dirTree('./test/test_data', null);
const withNullOptionsAndCb: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './test/test_data',
  null,
  customCallback
);
const withNullOptionsAndDirCb: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './test/test_data',
  null,
  null,
  customCallback
);
const withNullOptionsAndBothCbs: dirTree.DirectoryTree<CustomFields> | null = dirTree(
  './test/test_data',
  null,
  customCallback,
  customCallback
);
// @ts-expect-error non-object non-null options value is rejected
dirTree('./test/test_data', 'invalid');

const statKey: dirTree.StatsDataKey = 'mtime';
const statKeyList: readonly dirTree.StatsDataKey[] = ['size', 'mode', 'mtimeMs'];
const withTypedStatKeys: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  attributes: statKeyList,
});
// @ts-expect-error Stats method name is not assignable to StatsDataKey
const invalidStatKey: dirTree.StatsDataKey = 'isFile';
// @ts-expect-error synthetic attribute is not a StatsDataKey
const syntheticStatKey: dirTree.StatsDataKey = 'extension';

const withMatchSingle: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  match: /\.info\.mp3$/,
});
const readonlyMatches: readonly RegExp[] = [/\.d\.ts$/, /^index\./];
const withMatchReadonly: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  match: readonlyMatches,
});
// @ts-expect-error match expects RegExp or readonly RegExp[]
dirTree('./test/test_data', { match: '*.txt' });
// @ts-expect-error match array elements must be RegExp
dirTree('./test/test_data', { match: [/ok/, 'bad'] });

const withSortBool: dirTree.DirectoryTree | null = dirTree('./test/test_data', { sort: true });
const withSortFalse: dirTree.DirectoryTree | null = dirTree('./test/test_data', { sort: false });
const withSortNull: dirTree.DirectoryTree | null = dirTree('./test/test_data', { sort: null });
const withSortUndefined: dirTree.DirectoryTree | null = dirTree('./test/test_data', { sort: undefined });
const byNameDesc: dirTree.DirectoryTreeComparator = (a, b) => b.name.localeCompare(a.name);
const withSortFn: dirTree.DirectoryTree | null = dirTree('./test/test_data', { sort: byNameDesc });
// @ts-expect-error sort must be boolean or comparator
dirTree('./test/test_data', { sort: 'name' });

const errorHandler: dirTree.DirectoryTreeErrorCallback = (err, itemPath) => {
  const code: string | undefined = err.code;
  void [code, itemPath];
};
const withOnError: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  onError: errorHandler,
});
const withNullOnError: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  onError: null,
});
const withUndefinedOnError: dirTree.DirectoryTree | null = dirTree('./test/test_data', {
  onError: undefined,
});
// @ts-expect-error onError must be a callback or null
dirTree('./test/test_data', { onError: true });

const collectedAsyncPaths: string[] = [];
const asyncTreePromise: Promise<dirTree.DirectoryTree | null> = dirTree.async(
  './test/test_data',
  {
    attributes: ['size', 'type'],
    match: /\.txt$/,
    sort: true,
    onError: async (err, itemPath) => {
      return `${err.code}:${itemPath}`;
    },
  },
  (_item, itemPath) => collectedAsyncPaths.push(itemPath),
  async (_item, itemPath) => collectedAsyncPaths.push(itemPath)
);
const asyncCustomPromise: Promise<dirTree.DirectoryTree<CustomFields> | null> = dirTree.async(
  './test/test_data',
  null,
  async (item: dirTree.DirectoryTree<CustomFields>, itemPath) => {
    item.custom = { id: itemPath };
  },
  null
);

void [
  nullableBasic,
  withMatchSingle,
  withMatchReadonly,
  withSortBool,
  withSortFalse,
  withSortNull,
  withSortUndefined,
  withSortFn,
  withOnError,
  withNullOnError,
  withUndefinedOnError,
  asyncTreePromise,
  asyncCustomPromise,
  nonNullBasic,
  optionalChildren,
  treeWithoutType,
  withOptions,
  confinedTree,
  truncated,
  withMultiExclude,
  customTag,
  customCount,
  withNullFileCb,
  withNullDirCb,
  withBothNullCbs,
  customId,
  customDirOnlyId,
  untypedCustom,
  withReadonlyOptions,
  withNullOptions,
  withNullOptionsAndCb,
  withNullOptionsAndDirCb,
  withNullOptionsAndBothCbs,
  statKey,
  withTypedStatKeys,
  invalidStatKey,
  syntheticStatKey,
];
