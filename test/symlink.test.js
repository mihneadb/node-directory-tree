'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');

describe('directoryTree lstat-first and symlink handling', () => {
  let tmpDirs = [];

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-symlink-'));
    tmpDirs.push(dir);
    return dir;
  }

  function cloneStats(st, overrides) {
    return Object.assign(Object.create(Object.getPrototypeOf(st)), st, overrides);
  }

  afterEach(() => {
    for (const dir of tmpDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tmpDirs = [];
  });

  it('should call lstatSync first and avoid statSync for non-symlinks', () => {
    const root = makeTempDir();
    fs.writeFileSync(path.join(root, 'file.txt'), 'hello');
    fs.mkdirSync(path.join(root, 'sub'));
    fs.writeFileSync(path.join(root, 'sub', 'nested.txt'), 'world');

    const origStatSync = fs.statSync;
    const origLstatSync = fs.lstatSync;
    let statCalls = 0;
    let lstatCalls = 0;

    fs.statSync = function (...args) {
      statCalls++;
      return origStatSync.apply(this, args);
    };
    fs.lstatSync = function (...args) {
      lstatCalls++;
      return origLstatSync.apply(this, args);
    };

    try {
      const tree = dirtree(root, { attributes: ['size', 'type'] });
      expect(tree).to.be.an('object');
      expect(tree.children).to.have.lengthOf(2);
      expect(statCalls).to.equal(0);
      expect(lstatCalls).to.equal(4);
    } finally {
      fs.statSync = origStatSync;
      fs.lstatSync = origLstatSync;
    }
  });

  describe('POSIX symlink behavior', function () {
    before(function () {
      if (process.platform === 'win32') {
        this.skip();
      }
    });

    it('should not throw, recurse, or call statSync on dangling or dir symlinks when followSymlinks is false', () => {
      const root = makeTempDir();
      fs.writeFileSync(path.join(root, 'real.txt'), 'ok');
      fs.mkdirSync(path.join(root, 'target_dir'));
      fs.writeFileSync(path.join(root, 'target_dir', 'inside.txt'), 'nested');
      fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(root, 'dangling'));
      fs.symlinkSync(path.join(root, 'target_dir'), path.join(root, 'dir_link'));

      const origStatSync = fs.statSync;
      const origReaddirSync = fs.readdirSync;
      let statCalls = 0;
      const readdirPaths = [];

      fs.statSync = function (...args) {
        statCalls++;
        return origStatSync.apply(this, args);
      };
      fs.readdirSync = function (p, ...rest) {
        readdirPaths.push(p);
        return origReaddirSync.call(this, p, ...rest);
      };

      try {
        const tree = dirtree(root, { followSymlinks: false, attributes: ['type'] });
        expect(tree).to.be.an('object');
        const names = tree.children.map((c) => c.name).sort();
        expect(names).to.deep.equal(['real.txt', 'target_dir']);
        expect(statCalls).to.equal(0);
        expect(readdirPaths.some((p) => p.endsWith('dir_link'))).to.equal(false);
      } finally {
        fs.statSync = origStatSync;
        fs.readdirSync = origReaddirSync;
      }
    });

    it('should handle explicit followSymlinks: true with dangling and valid symlinks while only stat-ing symlinks', () => {
      const root = makeTempDir();
      fs.writeFileSync(path.join(root, 'real.txt'), 'ok');
      fs.mkdirSync(path.join(root, 'target_dir'));
      fs.writeFileSync(path.join(root, 'target_dir', 'inside.txt'), 'nested');
      fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(root, 'dangling'));
      fs.symlinkSync(path.join(root, 'target_dir'), path.join(root, 'dir_link'));

      const origStatSync = fs.statSync;
      let statCalls = 0;

      fs.statSync = function (...args) {
        statCalls++;
        return origStatSync.apply(this, args);
      };

      try {
        const tree = dirtree(root, { followSymlinks: true, attributes: ['type'] });
        expect(tree).to.be.an('object');
        const names = tree.children.map((c) => c.name).sort();
        expect(names).to.deep.equal(['dir_link', 'real.txt', 'target_dir']);
        const dirLink = tree.children.find((c) => c.name === 'dir_link');
        expect(dirLink.isSymbolicLink).to.equal(true);
        expect(dirLink.children.map((c) => c.name)).to.deep.equal(['inside.txt']);
        expect(statCalls).to.equal(2);
      } finally {
        fs.statSync = origStatSync;
      }
    });

    it('should not mutate caller-provided options object', () => {
      const root = makeTempDir();
      fs.mkdirSync(path.join(root, 'target'));
      fs.writeFileSync(path.join(root, 'target', 'file.txt'), 'data');
      fs.symlinkSync(path.join(root, 'target'), path.join(root, 'link'));

      const options = {
        followSymlinks: true,
        symlinks: [],
        attributes: ['type'],
      };
      const expectedBefore = {
        followSymlinks: true,
        symlinks: [],
        attributes: ['type'],
      };

      const tree = dirtree(root, options);
      expect(tree).to.be.an('object');
      expect(options).to.deep.equal(expectedBefore);
    });

    it('should stop symlink loops across distinct symlinks to the same ancestor (a/b1, a/b2 -> ..)', () => {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      fs.mkdirSync(dirA);
      fs.writeFileSync(path.join(dirA, 'file.txt'), 'content');
      fs.symlinkSync('..', path.join(dirA, 'b1'));
      fs.symlinkSync('..', path.join(dirA, 'b2'));

      const origReaddirSync = fs.readdirSync;
      let readdirCalls = 0;

      fs.readdirSync = function (...args) {
        readdirCalls++;
        if (readdirCalls > 50) {
          throw new Error('Excessive readdirSync calls: symlink loop did not terminate');
        }
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree = dirtree(root, { followSymlinks: true, attributes: ['type'] });
        expect(tree).to.be.an('object');
        expect(readdirCalls).to.equal(6);
        const nodeA = tree.children.find((c) => c.name === 'a');
        const nodeB1 = nodeA.children.find((c) => c.name === 'b1');
        const nodeB2 = nodeA.children.find((c) => c.name === 'b2');
        expect(nodeB1.isSymbolicLink).to.equal(true);
        expect(nodeB2.isSymbolicLink).to.equal(true);
        const nestedA1 = nodeB1.children.find((c) => c.name === 'a');
        const nestedA2 = nodeB2.children.find((c) => c.name === 'a');
        expect(nestedA1.children.map((c) => c.name)).to.deep.equal(['file.txt']);
        expect(nestedA2.children.map((c) => c.name)).to.deep.equal(['file.txt']);
      } finally {
        fs.readdirSync = origReaddirSync;
      }
    });

    it('should fall back to realpathSync when ino is 0 to break symlink loops', () => {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      fs.mkdirSync(dirA);
      fs.writeFileSync(path.join(dirA, 'file.txt'), 'content');
      fs.symlinkSync('..', path.join(dirA, 'b'));

      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;
      const origRealpathSync = fs.realpathSync;
      const origReaddirSync = fs.readdirSync;
      let realpathCalls = 0;
      let readdirCalls = 0;

      fs.statSync = function (...args) {
        return cloneStats(origStatSync.apply(this, args), { ino: 0 });
      };
      fs.lstatSync = function (...args) {
        return cloneStats(origLstatSync.apply(this, args), { ino: 0 });
      };
      fs.realpathSync = function (...args) {
        realpathCalls++;
        return origRealpathSync.apply(this, args);
      };
      fs.readdirSync = function (...args) {
        readdirCalls++;
        if (readdirCalls > 50) {
          throw new Error('Excessive readdirSync calls when ino is 0');
        }
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree = dirtree(root, { followSymlinks: true });
        expect(tree).to.be.an('object');
        expect(realpathCalls).to.be.greaterThan(0);
        expect(readdirCalls).to.equal(4);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
        fs.realpathSync = origRealpathSync;
        fs.readdirSync = origReaddirSync;
      }
    });

    it('should distinguish symlink targets with the same ino on different devices', () => {
      const root = makeTempDir();
      const dir1 = path.join(root, 'dir1');
      const dir2 = path.join(root, 'dir2');
      const dir3 = path.join(root, 'dir3');
      fs.mkdirSync(dir1);
      fs.mkdirSync(dir2);
      fs.mkdirSync(dir3);
      fs.writeFileSync(path.join(dir3, 'leaf.txt'), 'leaf');
      fs.symlinkSync(dir2, path.join(dir1, 'link1'));
      fs.symlinkSync(dir3, path.join(dir2, 'link2'));

      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;

      fs.statSync = function (p, ...rest) {
        const st = origStatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return cloneStats(st, { dev: 1, ino: 42 });
        if (p.endsWith('link2')) return cloneStats(st, { dev: 2, ino: 42 });
        return st;
      };
      fs.lstatSync = function (p, ...rest) {
        const st = origLstatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return cloneStats(st, { dev: 1, ino: 42 });
        if (p.endsWith('link2')) return cloneStats(st, { dev: 2, ino: 42 });
        return st;
      };

      try {
        const tree = dirtree(dir1, { followSymlinks: true });
        const link1 = tree.children.find((c) => c.name === 'link1');
        expect(link1).to.exist;
        const link2 = link1.children.find((c) => c.name === 'link2');
        expect(link2).to.exist;
        expect(link2.children.map((c) => c.name)).to.deep.equal(['leaf.txt']);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
      }
    });

    it('should expand sibling branches to the same target without false skips under a symlinked ancestor', () => {
      const root = makeTempDir();
      const inner = path.join(root, 'inner');
      const shared = path.join(root, 'shared');
      const leaf = path.join(root, 'leaf');
      fs.mkdirSync(inner);
      fs.mkdirSync(shared);
      fs.mkdirSync(leaf);
      fs.writeFileSync(path.join(leaf, 'item.txt'), 'leaf');
      fs.symlinkSync(leaf, path.join(shared, 'leafLink'));
      fs.symlinkSync(shared, path.join(inner, 'branchA'));
      fs.symlinkSync(shared, path.join(inner, 'branchB'));
      fs.symlinkSync(inner, path.join(root, 'outer'));

      const outerTree = dirtree(path.join(root, 'outer'), { followSymlinks: true });
      const branchA = outerTree.children.find((c) => c.name === 'branchA');
      const branchB = outerTree.children.find((c) => c.name === 'branchB');
      expect(branchA).to.exist;
      expect(branchB).to.exist;
      const leafA = branchA.children.find((c) => c.name === 'leafLink');
      const leafB = branchB.children.find((c) => c.name === 'leafLink');
      expect(leafA).to.exist;
      expect(leafB).to.exist;
      expect(leafA.children.map((c) => c.name)).to.deep.equal(['item.txt']);
      expect(leafB.children.map((c) => c.name)).to.deep.equal(['item.txt']);
    });

    it('should expand 50 sibling symlinks to the same dir with bounded readdirSync calls (no O(N^2) blowup)', () => {
      const root = makeTempDir();
      fs.writeFileSync(path.join(root, 'file.txt'), 'data');
      for (let i = 0; i < 50; i++) {
        fs.symlinkSync('.', path.join(root, `link_${String(i).padStart(2, '0')}`));
      }

      const origReaddirSync = fs.readdirSync;
      let readdirCalls = 0;

      fs.readdirSync = function (...args) {
        readdirCalls++;
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree = dirtree(root, { followSymlinks: true });
        expect(readdirCalls).to.equal(51);
        const linkChildren = tree.children.filter((c) => c.name.startsWith('link_'));
        expect(linkChildren).to.have.lengthOf(50);
        for (const child of linkChildren) {
          expect(child.isSymbolicLink).to.equal(true);
          expect(child.children.map((c) => c.name)).to.deep.equal(['file.txt']);
        }
      } finally {
        fs.readdirSync = origReaddirSync;
      }
    });
  });

  describe('followSymlinks default', () => {
    function makeSymlink(context, target, linkPath, type) {
      try {
        fs.symlinkSync(target, linkPath, type);
      } catch (error) {
        if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
          context.skip();
        }
        throw error;
      }
    }

    it('skips file and directory symlinks and symlink roots by default, and follows only when followSymlinks is true', function () {
      const base = makeTempDir();
      const root = path.join(base, 'root');
      const targetDir = path.join(base, 'target_dir');
      const rootLink = path.join(base, 'root_link');
      fs.mkdirSync(root);
      fs.mkdirSync(targetDir);
      fs.writeFileSync(path.join(root, 'real.txt'), 'real');
      fs.writeFileSync(path.join(targetDir, 'inside.txt'), 'inside');

      makeSymlink(this, path.join(root, 'real.txt'), path.join(root, 'file_link.txt'), 'file');
      makeSymlink(this, targetDir, path.join(root, 'dir_link'), 'dir');
      makeSymlink(this, root, rootLink, 'dir');

      for (const opts of [
        undefined,
        {},
        { followSymlinks: undefined },
        { followSymlinks: false },
        { followSymlinks: 1 },
        { followSymlinks: 'true' },
      ]) {
        const files = [];
        const dirs = [];
        const tree = dirtree(
          root,
          opts === undefined ? { attributes: ['size', 'type'], maxEntries: 1 } : { ...opts, attributes: ['size', 'type'], maxEntries: 1 },
          (item) => files.push(item.name),
          (item) => dirs.push(item.name)
        );
        expect(tree.children.map((c) => c.name)).to.deep.equal(['real.txt']);
        expect(tree.size).to.equal(4);
        expect(tree).to.not.have.property('truncated');
        expect(files).to.deep.equal(['real.txt']);
        expect(dirs).to.deep.equal(['root']);
        expect(dirtree(rootLink, opts)).to.equal(null);
      }

      const defaultNoOpts = dirtree(root);
      expect(defaultNoOpts.children.map((c) => c.name)).to.deep.equal(['real.txt']);
      expect(dirtree(rootLink)).to.equal(null);

      const followed = dirtree(root, { followSymlinks: true, attributes: ['size', 'type'] });
      expect(followed.children.map((c) => c.name).sort()).to.deep.equal(['dir_link', 'file_link.txt', 'real.txt']);
      expect(followed.children.find((c) => c.name === 'file_link.txt').isSymbolicLink).to.equal(true);
      const dirLink = followed.children.find((c) => c.name === 'dir_link');
      expect(dirLink.isSymbolicLink).to.equal(true);
      expect(dirLink.children.map((c) => c.name)).to.deep.equal(['inside.txt']);
      expect(followed.size).to.equal(4 + 4 + 6);

      const followedRoot = dirtree(rootLink, { followSymlinks: true, attributes: ['type'] });
      expect(followedRoot.isSymbolicLink).to.equal(true);
      expect(followedRoot.children.map((c) => c.name).sort()).to.deep.equal(['dir_link', 'file_link.txt', 'real.txt']);
    });
  });
});
