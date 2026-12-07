import dirTree from 'directory-tree';

const tree: dirTree.DirectoryTree = dirTree('./test/test_data', { followSymlinks: false });
const treePath: string = tree.path;
const treeName: string = tree.name;

void [treePath, treeName];
