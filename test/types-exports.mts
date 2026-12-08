import dirTree, { async as dirTreeAsync } from 'directory-tree';

const tree: dirTree.DirectoryTree | null = dirTree('./test/test_data', { followSymlinks: false });
const asyncTree: Promise<dirTree.DirectoryTree | null> = dirTree.async('./test/test_data', {
  followSymlinks: false,
});
const namedAsyncTree: Promise<dirTree.DirectoryTree | null> = dirTreeAsync('./test/test_data', {
  followSymlinks: false,
});
if (tree) {
  const treePath: string = tree.path;
  const treeName: string = tree.name;
  void [treePath, treeName, asyncTree, namedAsyncTree];
}
