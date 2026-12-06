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

// Options coverage
const withOptions: dirTree.DirectoryTree = dirTree('./test/test_data', {
  normalizePath: true,
  exclude: /some_dir/,
  attributes: ['size', 'type', 'extension', 'mtime'],
  extensions: /\.txt$/,
  followSymlinks: false,
  depth: 2,
});

const withMultiExclude: dirTree.DirectoryTree = dirTree('./test/test_data', {
  exclude: [/some_dir/, /another_dir/],
});

// Callbacks with custom generics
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

void [
  treePath,
  treeName,
  treeType,
  treeSize,
  treeChildren,
  treeExt,
  treeSymlink,
  withOptions,
  withMultiExclude,
  customTag,
  customCount,
  customId,
];
