import dirTree from 'directory-tree';
// @ts-expect-error unexported subpath must not resolve
import internal from 'directory-tree/lib/directory-tree';

const tree: dirTree.DirectoryTree = dirTree('./test/test_data', { followSymlinks: false });
const treePath: string = tree.path;
const treeName: string = tree.name;

void [treePath, treeName, internal];
