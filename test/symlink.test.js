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

      const frozenOptions = Object.freeze({
        followSymlinks: true,
        attributes: Object.freeze(['type']),
      });
      const frozenTree = dirtree(root, frozenOptions);
      expect(frozenTree).to.be.an('object');
    });

    it('should terminate on a symlink loop (a/b -> ..)', () => {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      fs.mkdirSync(dirA);
      fs.writeFileSync(path.join(dirA, 'file.txt'), 'content');
      fs.symlinkSync('..', path.join(dirA, 'b'));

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
        const nodeA = tree.children.find((c) => c.name === 'a');
        expect(nodeA).to.exist;
        const nodeB = nodeA.children.find((c) => c.name === 'b');
        expect(nodeB).to.exist;
        expect(nodeB.isSymbolicLink).to.equal(true);
        const nestedA = nodeB.children.find((c) => c.name === 'a');
        expect(nestedA).to.exist;
        expect(nestedA.children.find((c) => c.name === 'b')).to.equal(undefined);
        expect(readdirCalls).to.equal(4);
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

      function zeroIno(st) {
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { ino: 0 });
      }

      fs.statSync = function (...args) {
        return zeroIno(origStatSync.apply(this, args));
      };
      fs.lstatSync = function (...args) {
        return zeroIno(origLstatSync.apply(this, args));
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

      function withDevIno(st, dev, ino) {
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { dev, ino });
      }

      fs.statSync = function (p, ...rest) {
        const st = origStatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return withDevIno(st, 1, 42);
        if (p.endsWith('link2')) return withDevIno(st, 2, 42);
        return st;
      };
      fs.lstatSync = function (p, ...rest) {
        const st = origLstatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return withDevIno(st, 1, 42);
        if (p.endsWith('link2')) return withDevIno(st, 2, 42);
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

    it('should expand two sibling symlinks to the same target dir without false skips across branches', () => {
      const root = makeTempDir();
      const target = path.join(root, 'target');
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target, 'file.txt'), 'hello');
      fs.symlinkSync(target, path.join(root, 'link1'));
      fs.symlinkSync(target, path.join(root, 'link2'));

      const tree = dirtree(root, { followSymlinks: true });
      const link1 = tree.children.find((c) => c.name === 'link1');
      const link2 = tree.children.find((c) => c.name === 'link2');
      expect(link1).to.exist;
      expect(link2).to.exist;
      expect(link1.isSymbolicLink).to.equal(true);
      expect(link2.isSymbolicLink).to.equal(true);
      expect(link1.children.map((c) => c.name)).to.deep.equal(['file.txt']);
      expect(link2.children.map((c) => c.name)).to.deep.equal(['file.txt']);

      // Also verify sibling branches inside a symlinked ancestor do not falsely skip a shared inner symlink
      const nestedRoot = makeTempDir();
      const inner = path.join(nestedRoot, 'inner');
      const shared = path.join(nestedRoot, 'shared');
      const leaf = path.join(nestedRoot, 'leaf');
      fs.mkdirSync(inner);
      fs.mkdirSync(shared);
      fs.mkdirSync(leaf);
      fs.writeFileSync(path.join(leaf, 'item.txt'), 'leaf');
      fs.symlinkSync(leaf, path.join(shared, 'leafLink'));
      fs.symlinkSync(shared, path.join(inner, 'branchA'));
      fs.symlinkSync(shared, path.join(inner, 'branchB'));
      fs.symlinkSync(inner, path.join(nestedRoot, 'outer'));

      const outerTree = dirtree(path.join(nestedRoot, 'outer'), { followSymlinks: true });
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

    it('should expand 50 sibling symlinks to one dir with bounded readdirSync calls (no O(N^2) blowup)', () => {
      // Case 1: 50 sibling symlinks to a separate target directory
      const root1 = makeTempDir();
      const target = path.join(root1, 'target');
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target, 'file.txt'), 'data');
      for (let i = 0; i < 50; i++) {
        fs.symlinkSync(target, path.join(root1, `link_${String(i).padStart(2, '0')}`));
      }

      // Case 2: 50 sibling symlinks pointing to the directory containing them ('.')
      const root2 = makeTempDir();
      fs.writeFileSync(path.join(root2, 'file.txt'), 'data');
      for (let i = 0; i < 50; i++) {
        fs.symlinkSync('.', path.join(root2, `link_${String(i).padStart(2, '0')}`));
      }

      const origReaddirSync = fs.readdirSync;
      let readdirCalls1 = 0;
      let readdirCalls2 = 0;

      fs.readdirSync = function (...args) {
        readdirCalls1++;
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree1 = dirtree(root1, { followSymlinks: true });
        const linkChildren1 = tree1.children.filter((c) => c.name.startsWith('link_'));
        expect(linkChildren1).to.have.lengthOf(50);
        for (const child of linkChildren1) {
          expect(child.isSymbolicLink).to.equal(true);
          expect(child.children.map((c) => c.name)).to.deep.equal(['file.txt']);
        }
        // 1 (root1) + 1 (target) + 50 (links)
        expect(readdirCalls1).to.equal(52);
      } finally {
        fs.readdirSync = origReaddirSync;
      }

      fs.readdirSync = function (...args) {
        readdirCalls2++;
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree2 = dirtree(root2, { followSymlinks: true });
        // 1 (root2) + 50 (links); bounded linearly, not O(N^2) (~2501)
        expect(readdirCalls2).to.equal(51);
        const linkChildren2 = tree2.children.filter((c) => c.name.startsWith('link_'));
        expect(linkChildren2).to.have.lengthOf(50);
        for (const child of linkChildren2) {
          expect(child.isSymbolicLink).to.equal(true);
          expect(child.children.map((c) => c.name)).to.deep.equal(['file.txt']);
        }
      } finally {
        fs.readdirSync = origReaddirSync;
      }
    });
  });
});
