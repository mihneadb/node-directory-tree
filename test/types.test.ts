import { createHash } from 'crypto';
import dirTree = require('..');

const basic: dirTree.DirectoryTree = dirTree('./test/test_data');
const treePath: string = basic.path;
const treeName: string = basic.name;
const treeType: 'directory' | 'file' = basic.type;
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

const inferredFileOnly = dirTree('./test/test_data', {}, customCallback);
const inferredFileOnlyId: string | undefined = inferredFileOnly.custom?.id;
// @ts-expect-error single file callback must not leak any into custom
void inferredFileOnly.custom?.nonexistent;

const inferredFileOnlyWithNull = dirTree('./test/test_data', {}, customCallback, null);
const inferredFileOnlyWithNullId: string | undefined = inferredFileOnlyWithNull.custom?.id;
// @ts-expect-error single file callback with null dir callback must not leak any
void inferredFileOnlyWithNull.custom?.nonexistent;

const inferredFileOnlyWithUndefined = dirTree('./test/test_data', {}, customCallback, undefined);
const inferredFileOnlyWithUndefinedId: string | undefined = inferredFileOnlyWithUndefined.custom?.id;
// @ts-expect-error single file callback with undefined dir callback must not leak any
void inferredFileOnlyWithUndefined.custom?.nonexistent;

const inferredDirOnly = dirTree('./test/test_data', {}, null, customCallback);
const inferredDirOnlyId: string | undefined = inferredDirOnly.custom?.id;
// @ts-expect-error single dir callback with null file callback must not leak any
void inferredDirOnly.custom?.nonexistent;

const explicitFileOnly = dirTree<FileMeta>('./test/test_data', {}, (item) => {
  item.custom = { tag: 'file' };
});
const explicitFileOnlyTag: string | undefined = explicitFileOnly.custom?.tag;
// @ts-expect-error explicit single generic must not leak any
void explicitFileOnly.custom?.nonexistent;

const explicitDirOnly = dirTree<DirMeta>('./test/test_data', {}, undefined, (item) => {
  // @ts-expect-error single explicit generic types the directory callback custom fields
  item.custom = { tag: 'wrong' };
  item.custom = { count: 1 };
});
const explicitDirOnlyCount: number | undefined = explicitDirOnly.custom?.count;
// @ts-expect-error explicit single generic on dir-only call must not leak any
void explicitDirOnly.custom?.nonexistent;

const mismatchedPretypedCb: dirTree.DirectoryTreeCallback<{ tag?: number }> = (item) => {
  item.custom = { tag: 42 };
};
// @ts-expect-error mismatched pretyped dir callback must not fall back to catch-all with undefined
dirTree<{ tag: string }>('./test/test_data', undefined, undefined, mismatchedPretypedCb);
// @ts-expect-error mismatched pretyped dir callback must not fall back to catch-all with null
dirTree<{ tag: string }>('./test/test_data', undefined, null, mismatchedPretypedCb);

const explicitTwoArgDirOnly = dirTree<FileMeta, DirMeta>('./test/test_data', {}, undefined, (item) => {
  item.custom = { count: 1 };
});
const explicitTwoArgDirOnlyTag: string | undefined = explicitTwoArgDirOnly.custom?.tag;
const explicitTwoArgDirOnlyCount: number | undefined = explicitTwoArgDirOnly.custom?.count;
// @ts-expect-error explicit two-arg dir-only call must not leak any
void explicitTwoArgDirOnly.custom?.nonexistent;

declare const maybeFileCb: dirTree.DirectoryTreeCallback<FileMeta> | null;
const maybeFileTree = dirTree('./test/test_data', {}, maybeFileCb);
const maybeFileTag: string | undefined = maybeFileTree.custom?.tag;
// @ts-expect-error nullable single callback must not leak any
void maybeFileTree.custom?.nonexistent;

declare const maybeDirCb: dirTree.DirectoryTreeCallback<DirMeta> | null;
const maybeDirTree = dirTree('./test/test_data', {}, null, maybeDirCb);
const maybeDirCount: number | undefined = maybeDirTree.custom?.count;
// @ts-expect-error nullable single dir callback must not leak any
void maybeDirTree.custom?.nonexistent;

const maybeBothTree = dirTree('./test/test_data', {}, maybeFileCb, maybeDirCb);
const maybeBothTag: string | undefined = maybeBothTree.custom?.tag;
const maybeBothCount: number | undefined = maybeBothTree.custom?.count;
// @ts-expect-error nullable two-callback call must not leak any
void maybeBothTree.custom?.nonexistent;

declare const typedFileCb: dirTree.DirectoryTreeCallback<FileMeta>;
declare const typedDirCb: dirTree.DirectoryTreeCallback<DirMeta>;
declare const maybeOptionalDirCb: dirTree.DirectoryTreeCallback<{ count?: number }> | null;
declare const maybeUntypedDirCb: dirTree.DirectoryTreeCallback | null;
declare const anyDirCb: any;
declare const anyFileCb: any;

const explicitFileWithMaybeDirTree = dirTree<FileMeta>(
  './test/test_data',
  {},
  typedFileCb,
  maybeOptionalDirCb
);
const explicitFileWithMaybeDirTag: string | undefined = explicitFileWithMaybeDirTree.custom?.tag;
const explicitFileWithMaybeDirCount: unknown = explicitFileWithMaybeDirTree.custom?.count;
// @ts-expect-error file custom field type stays typed with one explicit generic and nullable dir callback
const explicitFileWithMaybeDirWrongTag: number | undefined = explicitFileWithMaybeDirTree.custom?.tag;

const explicitFileWithUntypedMaybeDirTree = dirTree<FileMeta>(
  './test/test_data',
  {},
  typedFileCb,
  maybeUntypedDirCb
);
const explicitFileWithUntypedMaybeDirTag: string | undefined =
  explicitFileWithUntypedMaybeDirTree.custom?.tag;

const explicitMaybeFileWithNull = dirTree<FileMeta>('./test/test_data', {}, maybeFileCb, null);
const explicitMaybeFileWithNullTag: string | undefined = explicitMaybeFileWithNull.custom?.tag;
// @ts-expect-error explicit single generic with nullable file callback and null dir callback must not leak any
void explicitMaybeFileWithNull.custom?.nonexistent;

const explicitMaybeFileWithAnyDirTree = dirTree<FileMeta>(
  './test/test_data',
  {},
  maybeFileCb,
  anyDirCb
);
const explicitMaybeFileWithAnyDirTag: string | undefined =
  explicitMaybeFileWithAnyDirTree.custom?.tag;
const explicitMaybeFileWithAnyDirCount: unknown = explicitMaybeFileWithAnyDirTree.custom?.count;
// @ts-expect-error file custom field type stays typed with explicit generic and any dir callback
const explicitMaybeFileWithAnyDirWrongTag: number | undefined =
  explicitMaybeFileWithAnyDirTree.custom?.tag;

const fileWithAnyDirTree = dirTree('./test/test_data', {}, typedFileCb, anyDirCb);
const fileWithAnyDirTag: string | undefined = fileWithAnyDirTree.custom?.tag;
const fileWithAnyDirCount: unknown = fileWithAnyDirTree.custom?.count;
// @ts-expect-error file custom field type stays typed when dir callback is any
const fileWithAnyDirWrongTag: number | undefined = fileWithAnyDirTree.custom?.tag;

const maybeFileWithAnyDirTree = dirTree('./test/test_data', {}, maybeFileCb, anyDirCb);
const maybeFileWithAnyDirTag: string | undefined = maybeFileWithAnyDirTree.custom?.tag;
const maybeFileWithAnyDirCount: unknown = maybeFileWithAnyDirTree.custom?.count;

const anyFileWithDirTree = dirTree('./test/test_data', {}, anyFileCb, typedDirCb);
const anyFileWithDirCount: number | undefined = anyFileWithDirTree.custom?.count;
const anyFileWithDirTag: unknown = anyFileWithDirTree.custom?.tag;

const untypedCustomTree = dirTree('./test/test_data', {}, (item, _path, stats) => {
  item.custom = { modified: stats.mtime.toISOString() };
});

const readonlyExcludes = [/some_dir/, /another_dir/] as const;
const readonlyAttrs = ['size', 'type', 'extension', 'mtime'] as const;
const withReadonlyOptions: dirTree.DirectoryTree = dirTree('./test/test_data', {
  exclude: readonlyExcludes,
  attributes: readonlyAttrs,
});
const invalidReadonlyExcludes = ['some_dir'] as const;
// @ts-expect-error readonly non-RegExp array is rejected for exclude
dirTree('./test/test_data', { exclude: invalidReadonlyExcludes });
const invalidReadonlyAttrs = ['isFile'] as const;
// @ts-expect-error readonly invalid attribute array is rejected
dirTree('./test/test_data', { attributes: invalidReadonlyAttrs });

const withNullOptions: dirTree.DirectoryTree = dirTree('./test/test_data', null);
const withNullOptionsAndCb = dirTree('./test/test_data', null, customCallback);
const withNullOptionsAndDirCb = dirTree('./test/test_data', null, null, customCallback);
const withNullOptionsAndBothCbs = dirTree('./test/test_data', null, customCallback, customCallback);
// @ts-expect-error single file callback with null options must not leak any
void withNullOptionsAndCb.custom?.nonexistent;
// @ts-expect-error single dir callback with null options must not leak any
void withNullOptionsAndDirCb.custom?.nonexistent;
// @ts-expect-error non-object non-null options value is rejected
dirTree('./test/test_data', 'invalid');

const statKey: dirTree.StatsDataKey = 'mtime';
const statKeyList: readonly dirTree.StatsDataKey[] = ['size', 'mode', 'mtimeMs'];
const withTypedStatKeys: dirTree.DirectoryTree = dirTree('./test/test_data', {
  attributes: statKeyList,
});
// @ts-expect-error Stats method name is not assignable to StatsDataKey
const invalidStatKey: dirTree.StatsDataKey = 'isFile';
// @ts-expect-error synthetic attribute is not a StatsDataKey
const syntheticStatKey: dirTree.StatsDataKey = 'extension';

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
  withMultiExclude,
  customTag,
  customCount,
  withNullFileCb,
  withNullDirCb,
  withBothNullCbs,
  customId,
  customDirOnlyId,
  inferredFileOnlyId,
  inferredFileOnlyWithNullId,
  inferredFileOnlyWithUndefinedId,
  inferredDirOnlyId,
  explicitFileOnlyTag,
  explicitDirOnlyCount,
  explicitTwoArgDirOnlyTag,
  explicitTwoArgDirOnlyCount,
  maybeFileTag,
  maybeDirCount,
  maybeBothTag,
  maybeBothCount,
  explicitFileWithMaybeDirTag,
  explicitFileWithMaybeDirCount,
  explicitFileWithMaybeDirWrongTag,
  explicitFileWithUntypedMaybeDirTag,
  explicitMaybeFileWithNullTag,
  explicitMaybeFileWithAnyDirTag,
  explicitMaybeFileWithAnyDirCount,
  explicitMaybeFileWithAnyDirWrongTag,
  fileWithAnyDirTag,
  fileWithAnyDirCount,
  fileWithAnyDirWrongTag,
  maybeFileWithAnyDirTag,
  maybeFileWithAnyDirCount,
  anyFileWithDirCount,
  anyFileWithDirTag,
  untypedCustomTree,
  withReadonlyOptions,
  withNullOptions,
  withNullOptionsAndBothCbs,
  statKey,
  withTypedStatKeys,
  invalidStatKey,
  syntheticStatKey,
];
