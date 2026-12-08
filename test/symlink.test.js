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

  describe('symlink behavior', function () {
    it('should not throw, recurse, or call statSync on dangling or dir symlinks when followSymlinks is false', function () {
      const root = makeTempDir();
      fs.writeFileSync(path.join(root, 'real.txt'), 'ok');
      fs.mkdirSync(path.join(root, 'target_dir'));
      fs.writeFileSync(path.join(root, 'target_dir', 'inside.txt'), 'nested');
      makeSymlink(this, path.join(root, 'does-not-exist'), path.join(root, 'dangling'), 'dir');
      makeSymlink(this, path.join(root, 'target_dir'), path.join(root, 'dir_link'), 'dir');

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

    it('should handle explicit followSymlinks: true with dangling and valid symlinks while only stat-ing symlinks', function () {
      const root = makeTempDir();
      fs.writeFileSync(path.join(root, 'real.txt'), 'ok');
      fs.mkdirSync(path.join(root, 'target_dir'));
      fs.writeFileSync(path.join(root, 'target_dir', 'inside.txt'), 'nested');
      makeSymlink(this, path.join(root, 'does-not-exist'), path.join(root, 'dangling'), 'dir');
      makeSymlink(this, path.join(root, 'target_dir'), path.join(root, 'dir_link'), 'dir');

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

    it('should not mutate caller-provided options object', function () {
      const root = makeTempDir();
      fs.mkdirSync(path.join(root, 'target'));
      fs.writeFileSync(path.join(root, 'target', 'file.txt'), 'data');
      makeSymlink(this, path.join(root, 'target'), path.join(root, 'link'), 'dir');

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

    it('should skip distinct symlinks to an ancestor (a/b1, a/b2 -> ..) and break mutual sibling cycles', function () {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      const dirB = path.join(root, 'b');
      fs.mkdirSync(dirA);
      fs.mkdirSync(dirB);
      fs.writeFileSync(path.join(dirA, 'file.txt'), 'content');
      fs.writeFileSync(path.join(dirB, 'b.txt'), 'b');
      makeSymlink(this, '..', path.join(dirA, 'b1'), 'dir');
      makeSymlink(this, '..', path.join(dirA, 'b2'), 'dir');
      makeSymlink(this, dirB, path.join(dirA, 'to_b'), 'dir');
      makeSymlink(this, dirA, path.join(dirB, 'to_a'), 'dir');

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
        expect(readdirCalls).to.equal(7);
        const nodeA = tree.children.find((c) => c.name === 'a');
        expect(nodeA.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'to_b']);
        const toB = nodeA.children.find((c) => c.name === 'to_b');
        expect(toB.isSymbolicLink).to.equal(true);
        expect(toB.children.map((c) => c.name).sort()).to.deep.equal(['b.txt', 'to_a']);
        expect(toB.children.find((c) => c.name === 'to_a').children.map((c) => c.name)).to.deep.equal(['file.txt']);
        const nodeB = tree.children.find((c) => c.name === 'b');
        const toA = nodeB.children.find((c) => c.name === 'to_a');
        expect(toA.isSymbolicLink).to.equal(true);
        expect(toA.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'to_b']);
        expect(toA.children.find((c) => c.name === 'to_b').children.map((c) => c.name)).to.deep.equal(['b.txt']);
      } finally {
        fs.readdirSync = origReaddirSync;
      }
    });

    it('should fall back to realpathSync when ino is 0 to break symlink loops', function () {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      const dirB = path.join(root, 'b');
      fs.mkdirSync(dirA);
      fs.mkdirSync(dirB);
      fs.writeFileSync(path.join(dirA, 'file.txt'), 'content');
      fs.writeFileSync(path.join(dirB, 'b.txt'), 'b');
      makeSymlink(this, dirB, path.join(dirA, 'to_b'), 'dir');
      makeSymlink(this, dirA, path.join(dirB, 'to_a'), 'dir');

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
      fs.realpathSync = Object.assign(function (...args) {
        return origRealpathSync.apply(this, args);
      }, {
        native(...args) {
          realpathCalls++;
          return origRealpathSync.native.apply(this, args);
        },
      });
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
        expect(readdirCalls).to.equal(7);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
        fs.realpathSync = origRealpathSync;
        fs.readdirSync = origReaddirSync;
      }
    });

    it('should distinguish symlink targets with the same ino on different devices', function () {
      const root = makeTempDir();
      const dir1 = path.join(root, 'dir1');
      const dir2 = path.join(root, 'dir2');
      const dir3 = path.join(root, 'dir3');
      fs.mkdirSync(dir1);
      fs.mkdirSync(dir2);
      fs.mkdirSync(dir3);
      fs.writeFileSync(path.join(dir3, 'leaf.txt'), 'leaf');
      makeSymlink(this, dir2, path.join(dir1, 'link1'), 'dir');
      makeSymlink(this, dir3, path.join(dir2, 'link2'), 'dir');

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

    it('should expand sibling branches to the same target without false skips under a symlinked ancestor', function () {
      const root = makeTempDir();
      const inner = path.join(root, 'inner');
      const shared = path.join(root, 'shared');
      const leaf = path.join(root, 'leaf');
      fs.mkdirSync(inner);
      fs.mkdirSync(shared);
      fs.mkdirSync(leaf);
      fs.writeFileSync(path.join(leaf, 'item.txt'), 'leaf');
      makeSymlink(this, leaf, path.join(shared, 'leafLink'), 'dir');
      makeSymlink(this, shared, path.join(inner, 'branchA'), 'dir');
      makeSymlink(this, shared, path.join(inner, 'branchB'), 'dir');
      makeSymlink(this, inner, path.join(root, 'outer'), 'dir');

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

    it('should expand 50 sibling symlinks to the same dir with bounded readdirSync calls (no O(N^2) blowup)', function () {
      const root = makeTempDir();
      const target = path.join(root, 'target');
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target, 'file.txt'), 'data');
      for (let i = 0; i < 50; i++) {
        makeSymlink(this, target, path.join(root, `link_${String(i).padStart(2, '0')}`), 'dir');
      }

      const origReaddirSync = fs.readdirSync;
      let readdirCalls = 0;

      fs.readdirSync = function (...args) {
        readdirCalls++;
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree = dirtree(root, { followSymlinks: true });
        expect(readdirCalls).to.equal(52);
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

  describe('followSymlinks default and ancestor skipping', () => {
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
          { ...opts, attributes: ['size', 'type'], maxEntries: 1 },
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
      expect(dirtree(rootLink + path.sep)).to.equal(null);
      expect(dirtree(rootLink + path.sep + path.sep)).to.equal(null);
      expect(dirtree(rootLink + path.sep, { stayInRoot: true })).to.equal(null);
      if (process.platform !== 'win32') {
        expect(dirtree(path.join(root, 'real.txt') + path.sep)).to.equal(null);
      }

      const realWithSlash = dirtree(root + path.sep);
      expect(realWithSlash.path).to.equal(root + path.sep);
      expect(realWithSlash.children.map((c) => c.name)).to.deep.equal(['real.txt']);

      const followed = dirtree(root, { followSymlinks: true, attributes: ['size', 'type'] });
      expect(followed.children.map((c) => c.name).sort()).to.deep.equal(['dir_link', 'file_link.txt', 'real.txt']);
      expect(followed.children.find((c) => c.name === 'file_link.txt').isSymbolicLink).to.equal(true);
      const dirLink = followed.children.find((c) => c.name === 'dir_link');
      expect(dirLink.isSymbolicLink).to.equal(true);
      expect(dirLink.children.map((c) => c.name)).to.deep.equal(['inside.txt']);
      expect(followed.size).to.equal(4 + 4 + 6);

      for (const target of [rootLink, rootLink + path.sep]) {
        const followedRoot = dirtree(target, { followSymlinks: true, attributes: ['type'] });
        expect(followedRoot.path).to.equal(target);
        expect(followedRoot.isSymbolicLink).to.equal(true);
        expect(followedRoot.children.map((c) => c.name).sort()).to.deep.equal(['dir_link', 'file_link.txt', 'real.txt']);
      }
    });

    it('compares resolved ancestor paths case-sensitively on case-sensitive filesystems', function () {
      const base = makeTempDir();
      const upper = path.join(base, 'A');
      const lower = path.join(base, 'a');
      fs.mkdirSync(upper);
      try {
        fs.mkdirSync(lower);
      } catch (error) {
        if (error.code === 'EEXIST') this.skip();
        throw error;
      }
      fs.writeFileSync(path.join(upper, 'target.txt'), 'ok');
      makeSymlink(this, upper, path.join(lower, 'to_upper'), 'dir');
      makeSymlink(this, lower, path.join(lower, 'to_self'), 'dir');

      expect(dirtree(lower).children).to.deep.equal([]);

      const tree = dirtree(lower, { followSymlinks: true });
      expect(tree.children.map((c) => c.name)).to.deep.equal(['to_upper']);
      const link = tree.children[0];
      expect(link.isSymbolicLink).to.equal(true);
      expect(link.children.map((c) => c.name)).to.deep.equal(['target.txt']);
    });

    it('compares POSIX canonical paths without lossy UTF-8 decoding', function () {
      if (process.platform !== 'linux') this.skip();
      const base = makeTempDir();
      const utf8Dir = path.join(base, '\uFFFD');
      const rawDir = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
      fs.mkdirSync(utf8Dir);
      try {
        fs.mkdirSync(rawDir);
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
      fs.writeFileSync(Buffer.concat([rawDir, Buffer.from('/child.txt')]), 'ok');
      fs.symlinkSync(rawDir, path.join(utf8Dir, 'alias'));
      fs.symlinkSync(utf8Dir, path.join(utf8Dir, 'self'));

      expect(dirtree(utf8Dir).children).to.deep.equal([]);

      const tree = dirtree(utf8Dir, { followSymlinks: true });
      expect(tree.children.map((c) => c.name)).to.deep.equal(['alias']);
      const alias = tree.children[0];
      expect(alias.isSymbolicLink).to.equal(true);
      expect(alias.children.map((c) => c.name)).to.deep.equal(['child.txt']);
    });

    for (const [label, mockedIno] of [['zero', 0], ['unsafe', Number(9007199254740992n)]]) {
      it(`preserves non-UTF-8 bytes in visited fallback keys for ${label} inodes`, function () {
        if (process.platform !== 'linux') this.skip();
        const base = makeTempDir();
        const utf8Dir = path.join(base, '\uFFFD');
        const rawDir = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
        fs.mkdirSync(utf8Dir);
        try {
          fs.mkdirSync(rawDir);
        } catch (error) {
          if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
          throw error;
        }
        fs.writeFileSync(Buffer.concat([rawDir, Buffer.from('/child.txt')]), 'data');
        fs.symlinkSync(rawDir, path.join(utf8Dir, 'alias'));
        fs.symlinkSync(utf8Dir, path.join(utf8Dir, 'self'));

        expect(dirtree(utf8Dir).children).to.deep.equal([]);

        const origStatSync = fs.statSync;
        const origLstatSync = fs.lstatSync;
        fs.statSync = function (p, ...rest) {
          const st = origStatSync.call(this, p, ...rest);
          if (p === utf8Dir || p.endsWith('/alias')) return cloneStats(st, { dev: 1, ino: mockedIno });
          return st;
        };
        fs.lstatSync = function (p, ...rest) {
          const st = origLstatSync.call(this, p, ...rest);
          if (p === utf8Dir || p.endsWith('/alias')) return cloneStats(st, { dev: 1, ino: mockedIno });
          return st;
        };
        try {
          const tree = dirtree(utf8Dir, { followSymlinks: true, attributes: ['size'] });
          expect(tree.children.map((c) => c.name)).to.deep.equal(['alias']);
          const alias = tree.children[0];
          expect(alias.isSymbolicLink).to.equal(true);
          expect(alias.children.map((c) => c.name)).to.deep.equal(['child.txt']);
          expect(tree.size).to.equal(4);
        } finally {
          fs.statSync = origStatSync;
          fs.lstatSync = origLstatSync;
        }
      });
    }

    it('keeps a link inside a U+FFFD directory pointing to a raw 0xFF sibling under stayInRoot', function () {
      if (process.platform !== 'linux') this.skip();
      const base = makeTempDir();
      const utf8Dir = path.join(base, '\uFFFD');
      const rawDir = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
      fs.mkdirSync(utf8Dir);
      try {
        fs.mkdirSync(rawDir);
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
      fs.writeFileSync(path.join(utf8Dir, 'utf8.txt'), 'u');
      fs.writeFileSync(Buffer.concat([rawDir, Buffer.from('/raw.txt')]), 'raw-file');
      fs.symlinkSync(rawDir, path.join(utf8Dir, 'to-raw'));
      fs.symlinkSync(utf8Dir, path.join(utf8Dir, 'self'));

      for (const stayInRoot of [true, false]) {
        const tree = dirtree(base, { followSymlinks: true, stayInRoot, attributes: ['size'] });
        const utf8Node = tree.children.find((c) => c.name === '\uFFFD' && c.children.some((ch) => ch.name === 'utf8.txt'));
        expect(utf8Node).to.exist;
        expect(utf8Node.children.map((c) => c.name).sort()).to.deep.equal(['to-raw', 'utf8.txt']);
        const toRaw = utf8Node.children.find((c) => c.name === 'to-raw');
        expect(toRaw.isSymbolicLink).to.equal(true);
        expect(toRaw.children).to.deep.equal([
          { path: path.join(utf8Dir, 'to-raw', 'raw.txt'), name: 'raw.txt', size: 8 },
        ]);
        if (stayInRoot) {
          const rawNode = tree.children.find((c) => c.name === '\uFFFD' && c.children.some((ch) => ch.name === 'raw.txt'));
          expect(rawNode).to.exist;
          expect(rawNode.children.map((c) => [c.name, c.size])).to.deep.equal([['raw.txt', 8]]);
        }
      }
    });

    it('opens a raw 0xFF directory alias byte-exactly under stayInRoot instead of its U+FFFD sibling', function () {
      if (process.platform !== 'linux') this.skip();
      const base = makeTempDir();
      const utf8Dir = path.join(base, '\uFFFD');
      const rawDir = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
      fs.mkdirSync(utf8Dir);
      try {
        fs.mkdirSync(rawDir);
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
      fs.writeFileSync(path.join(utf8Dir, 'utf8-only.txt'), 'u');
      fs.writeFileSync(Buffer.concat([rawDir, Buffer.from('/raw-only.txt')]), 'raw-content');
      fs.symlinkSync(rawDir, path.join(base, 'raw-alias'));

      for (const stayInRoot of [true, false]) {
        const tree = dirtree(base, { followSymlinks: true, stayInRoot, attributes: ['size'] });
        const alias = tree.children.find((c) => c.name === 'raw-alias');
        expect(alias).to.exist;
        expect(alias.isSymbolicLink).to.equal(true);
        expect(alias.children).to.deep.equal([
          { path: path.join(base, 'raw-alias', 'raw-only.txt'), name: 'raw-only.txt', size: 11 },
        ]);
      }
    });

    it('preserves non-UTF-8 bytes in confined visited fallback keys for zero inodes', function () {
      if (process.platform !== 'linux') this.skip();
      const base = makeTempDir();
      const utf8Dir = path.join(base, '\uFFFD');
      const latinDir = path.join(base, '\u00ff');
      const rawDir = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
      fs.mkdirSync(utf8Dir);
      fs.mkdirSync(latinDir);
      try {
        fs.mkdirSync(rawDir);
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
      fs.writeFileSync(path.join(utf8Dir, 'utf8.txt'), 'u');
      fs.writeFileSync(path.join(latinDir, 'latin.txt'), 'y');
      fs.writeFileSync(Buffer.concat([rawDir, Buffer.from('/raw.txt')]), 'raw');
      fs.symlinkSync(rawDir, path.join(utf8Dir, 'to-raw'));
      fs.symlinkSync(rawDir, path.join(latinDir, 'to-raw'));
      fs.symlinkSync(utf8Dir, Buffer.concat([rawDir, Buffer.from('/to-utf8')]));
      fs.symlinkSync(latinDir, Buffer.concat([rawDir, Buffer.from('/to-latin')]));

      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;
      const origReaddirSync = fs.readdirSync;
      let readdirCalls = 0;
      fs.statSync = function (...args) {
        return cloneStats(origStatSync.apply(this, args), { dev: 1, ino: 0 });
      };
      fs.lstatSync = function (...args) {
        return cloneStats(origLstatSync.apply(this, args), { dev: 1, ino: 0 });
      };
      fs.readdirSync = function (...args) {
        readdirCalls++;
        if (readdirCalls > 50) throw new Error('Excessive readdirSync calls under confined zero-inode traversal');
        return origReaddirSync.apply(this, args);
      };

      try {
        const tree = dirtree(base, { followSymlinks: true, stayInRoot: true });
        const utf8Node = tree.children.find((c) => c.name === '\uFFFD' && c.children.some((ch) => ch.name === 'utf8.txt'));
        const latinNode = tree.children.find((c) => c.name === '\u00ff');
        const rawNode = tree.children.find((c) => c.name === '\uFFFD' && c.children.some((ch) => ch.name === 'raw.txt'));
        expect(utf8Node).to.exist;
        expect(latinNode).to.exist;
        expect(rawNode).to.exist;
        const toRaw = utf8Node.children.find((c) => c.name === 'to-raw');
        expect(toRaw.children.map((c) => c.name).sort()).to.deep.equal(['raw.txt', 'to-latin', 'to-utf8']);
        expect(toRaw.children.find((c) => c.name === 'to-utf8').children.map((c) => c.name)).to.deep.equal(['utf8.txt']);
        expect(toRaw.children.find((c) => c.name === 'to-latin').children.map((c) => c.name)).to.deep.equal(['latin.txt']);
        const latinToRaw = latinNode.children.find((c) => c.name === 'to-raw');
        expect(latinToRaw.children.map((c) => c.name).sort()).to.deep.equal(['raw.txt', 'to-latin', 'to-utf8']);
        expect(latinToRaw.children.find((c) => c.name === 'to-latin').children.map((c) => c.name)).to.deep.equal(['latin.txt']);
        const toUtf8 = rawNode.children.find((c) => c.name === 'to-utf8');
        expect(toUtf8.children.map((c) => c.name).sort()).to.deep.equal(['to-raw', 'utf8.txt']);
        expect(toUtf8.children.find((c) => c.name === 'to-raw').children.map((c) => c.name).sort()).to.deep.equal(['raw.txt', 'to-latin']);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
        fs.readdirSync = origReaddirSync;
      }
    });

    it('opens sibling U+FFFD and raw 0xFF files byte-exactly when unconfined and under stayInRoot', function () {
      if (process.platform !== 'linux') this.skip();
      const base = makeTempDir();
      const utf8File = path.join(base, '\uFFFD');
      const rawFile = Buffer.concat([Buffer.from(base + '/'), Buffer.from([0xff])]);
      fs.writeFileSync(utf8File, 'a');
      try {
        fs.writeFileSync(rawFile, '123456789');
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }

      for (const stayInRoot of [false, true]) {
        const seen = [];
        const tree = dirtree(base, { stayInRoot, attributes: ['size'] }, (_item, reportedPath) => {
          seen.push(reportedPath);
        });
        expect(tree.children).to.have.lengthOf(2);
        expect(tree.children.map((c) => c.size).sort((a, b) => a - b)).to.deep.equal([1, 9]);
        for (const child of tree.children) {
          expect(child.name).to.equal('\uFFFD');
          expect(child.path).to.equal(utf8File);
        }
        expect(seen).to.deep.equal([utf8File, utf8File]);

        const fast = dirtree(base, { stayInRoot });
        expect(fast.children).to.have.lengthOf(2);
        for (const child of fast.children) {
          expect(child.name).to.equal('\uFFFD');
          expect(child.path).to.equal(utf8File);
        }
      }
    });

    it('skips ancestor symlinks from relative . and ./ roots when enumeration switches to Buffers', function () {
      if (process.platform !== 'linux') this.skip();
      const outer = makeTempDir();
      fs.writeFileSync(path.join(outer, 'outside.txt'), 'escape');
      const work = path.join(outer, 'work');
      fs.mkdirSync(work);
      fs.writeFileSync(path.join(work, '\uFFFD'), 'u');
      const rawFile = Buffer.concat([Buffer.from(work + '/'), Buffer.from([0xff])]);
      try {
        fs.writeFileSync(rawFile, 'raw-bytes');
      } catch (error) {
        if (['EILSEQ', 'EINVAL', 'EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
      fs.symlinkSync('..', path.join(work, 'up'));

      const prevCwd = process.cwd();
      process.chdir(work);
      try {
        for (const rootInput of ['.', './']) {
          for (const stayInRoot of [false, true]) {
            const tree = dirtree(rootInput, { followSymlinks: true, stayInRoot, attributes: ['size'] });
            expect(tree.children.some((c) => c.name === 'up')).to.equal(false);
            expect(tree.children.map((c) => c.name)).to.deep.equal(['\uFFFD', '\uFFFD']);
            expect(tree.children.map((c) => c.size).sort((a, b) => a - b)).to.deep.equal([1, 9]);
          }
        }
      } finally {
        process.chdir(prevCwd);
      }
    });

    it('does not treat lexical parents of a symlinked root as ancestors', function () {
      const base = makeTempDir();
      const r = path.join(base, 'r');
      const branches = path.join(r, 'branches');
      const view = path.join(branches, 'view');
      fs.mkdirSync(r);
      fs.mkdirSync(branches);
      fs.writeFileSync(path.join(branches, 'leaf.txt'), 'leaf');
      makeSymlink(this, r, view, 'dir');
      makeSymlink(this, branches, path.join(r, 'alias'), 'dir');

      expect(dirtree(view)).to.equal(null);

      for (const stayInRoot of [false, true]) {
        const tree = dirtree(view, { followSymlinks: true, stayInRoot });
        expect(tree).to.be.an('object');
        expect(tree.isSymbolicLink).to.equal(true);
        const alias = tree.children.find((c) => c.name === 'alias');
        expect(alias).to.exist;
        expect(alias.isSymbolicLink).to.equal(true);
        expect(alias.children.map((c) => c.name)).to.deep.equal(['leaf.txt']);
      }
    });

    it('does not skip a link whose target merely contains an earlier symlink target', function () {
      const root = makeTempDir();
      const dirA = path.join(root, 'a');
      const dirADeep = path.join(dirA, 'deep');
      const dirB = path.join(root, 'b');
      const dirBDeep = path.join(dirB, 'deep');
      fs.mkdirSync(dirADeep, { recursive: true });
      fs.mkdirSync(dirBDeep, { recursive: true });
      fs.writeFileSync(path.join(dirA, 'leaf.txt'), 'leaf');
      makeSymlink(this, dirADeep, path.join(root, 'first'), 'dir');
      makeSymlink(this, dirBDeep, path.join(dirADeep, 'cross'), 'dir');
      makeSymlink(this, dirA, path.join(dirBDeep, 'to-a'), 'dir');

      expect(dirtree(root).children.map((c) => c.name).sort()).to.deep.equal(['a', 'b']);

      for (const stayInRoot of [false, true]) {
        const tree = dirtree(root, { followSymlinks: true, stayInRoot, exclude: /to-a[/\\]deep$/ });
        const first = tree.children.find((c) => c.name === 'first');
        expect(first).to.exist;
        const cross = first.children.find((c) => c.name === 'cross');
        expect(cross).to.exist;
        const toA = cross.children.find((c) => c.name === 'to-a');
        expect(toA).to.exist;
        expect(toA.isSymbolicLink).to.equal(true);
        expect(toA.children.map((c) => c.name)).to.deep.equal(['leaf.txt']);

        const full = dirtree(root, { followSymlinks: true, stayInRoot });
        const fullToA = full.children
          .find((c) => c.name === 'first').children
          .find((c) => c.name === 'cross').children
          .find((c) => c.name === 'to-a');
        expect(fullToA).to.exist;
        expect(fullToA.children.map((c) => c.name).sort()).to.deep.equal(['deep', 'leaf.txt']);
        const nestedDeep = fullToA.children.find((c) => c.name === 'deep');
        expect(nestedDeep.children).to.deep.equal([]);
      }
    });

    it('skips a link returning to the walk root after leaving it through an outside symlink', function () {
      const base = makeTempDir();
      const walkDir = path.join(base, 'walk');
      const outside = path.join(base, 'outside');
      fs.mkdirSync(walkDir);
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(walkDir, 'file.txt'), 'hello');
      makeSymlink(this, outside, path.join(walkDir, 'out'), 'dir');
      makeSymlink(this, walkDir, path.join(outside, 'back'), 'dir');

      const files = [];
      const dirs = [];
      const tree = dirtree(
        walkDir,
        { followSymlinks: true, attributes: ['size', 'type'], maxEntries: 2 },
        (item) => files.push(item.name),
        (item) => dirs.push(item.name)
      );
      expect(tree).to.not.have.property('truncated');
      expect(tree.size).to.equal(5);
      expect(tree.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'out']);
      expect(tree.children.find((c) => c.name === 'out').children).to.deep.equal([]);
      expect(files).to.deep.equal(['file.txt']);
      expect(dirs).to.not.include('back');

      const confined = dirtree(walkDir, {
        followSymlinks: true,
        stayInRoot: true,
        attributes: ['size', 'type'],
        maxEntries: 2,
      });
      expect(confined).to.not.have.property('truncated');
      expect(confined.size).to.equal(5);
      expect(confined.children.map((c) => c.name)).to.deep.equal(['file.txt']);

      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;
      fs.statSync = function (...args) {
        return cloneStats(origStatSync.apply(this, args), { ino: 0 });
      };
      fs.lstatSync = function (...args) {
        return cloneStats(origLstatSync.apply(this, args), { ino: 0 });
      };
      try {
        const zeroIno = dirtree(walkDir, { followSymlinks: true, attributes: ['size'], maxEntries: 2 });
        expect(zeroIno).to.not.have.property('truncated');
        expect(zeroIno.size).to.equal(5);
        expect(zeroIno.children.find((c) => c.name === 'out').children).to.deep.equal([]);

        if (process.platform !== 'win32') {
          const redirectBase = makeTempDir();
          const physical = path.join(redirectBase, 'physical');
          const physicalWalk = path.join(physical, 'walk');
          const physicalSub = path.join(physical, 'sub');
          const decoyWalk = path.join(redirectBase, 'walk');
          const outsideDir = path.join(redirectBase, 'outside');
          const redirect = path.join(redirectBase, 'redirect');
          fs.mkdirSync(physicalWalk, { recursive: true });
          fs.mkdirSync(physicalSub);
          fs.mkdirSync(decoyWalk);
          fs.mkdirSync(outsideDir);
          fs.writeFileSync(path.join(physicalWalk, 'file.txt'), 'hello');
          makeSymlink(this, physicalSub, redirect, 'dir');
          makeSymlink(this, outsideDir, path.join(physicalWalk, 'out'), 'dir');
          makeSymlink(this, [redirect, '..', 'walk'].join(path.sep), path.join(outsideDir, 'back'), 'dir');

          const redirectTree = dirtree(physicalWalk, { followSymlinks: true, attributes: ['size'], maxEntries: 2 });
          expect(redirectTree).to.not.have.property('truncated');
          expect(redirectTree.size).to.equal(5);
          expect(redirectTree.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'out']);
          expect(redirectTree.children.find((c) => c.name === 'out').children).to.deep.equal([]);

          const rootRedirectBase = makeTempDir();
          const rootPhysical = path.join(rootRedirectBase, 'physical');
          const rootPhysicalWalk = path.join(rootPhysical, 'walk');
          const rootPhysicalSub = path.join(rootPhysical, 'sub');
          const rootDecoyWalk = path.join(rootRedirectBase, 'walk');
          const rootOutsideDir = path.join(rootRedirectBase, 'outside');
          const rootRedirect = path.join(rootRedirectBase, 'redirect');
          const rootAlias = path.join(rootRedirectBase, 'alias');
          fs.mkdirSync(rootPhysicalWalk, { recursive: true });
          fs.mkdirSync(rootPhysicalSub);
          fs.mkdirSync(rootDecoyWalk);
          fs.mkdirSync(rootOutsideDir);
          fs.writeFileSync(path.join(rootPhysicalWalk, 'file.txt'), 'hello');
          makeSymlink(this, rootPhysicalSub, rootRedirect, 'dir');
          makeSymlink(this, [rootRedirect, '..'].join(path.sep), rootAlias, 'dir');
          makeSymlink(this, rootOutsideDir, path.join(rootPhysicalWalk, 'out'), 'dir');
          makeSymlink(this, rootPhysicalWalk, path.join(rootOutsideDir, 'back'), 'dir');

          const aliasWalkRoot = path.join(rootAlias, 'walk');
          const rootRedirectTree = dirtree(aliasWalkRoot, { followSymlinks: true, attributes: ['size'], maxEntries: 2 });
          expect(rootRedirectTree).to.not.have.property('truncated');
          expect(rootRedirectTree.size).to.equal(5);
          expect(rootRedirectTree.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'out']);
          expect(rootRedirectTree.children.find((c) => c.name === 'out').children).to.deep.equal([]);
        }
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
      }
    });

    it('skips a return link to a walk root whose inode exceeds Number.MAX_SAFE_INTEGER', function () {
      const base = makeTempDir();
      const walkDir = path.join(base, 'walk');
      const outside = path.join(base, 'outside');
      fs.mkdirSync(walkDir);
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(walkDir, 'file.txt'), 'hello');
      makeSymlink(this, outside, path.join(walkDir, 'out'), 'dir');
      makeSymlink(this, walkDir, path.join(outside, 'back'), 'dir');

      const unsafeIno = Number(9007199254740992n);
      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;
      fs.statSync = function (p, ...rest) {
        const st = origStatSync.call(this, p, ...rest);
        if (p === walkDir || p.endsWith('back')) return cloneStats(st, { dev: 1, ino: unsafeIno });
        return st;
      };
      fs.lstatSync = function (p, ...rest) {
        const st = origLstatSync.call(this, p, ...rest);
        if (p === walkDir || p.endsWith('back')) return cloneStats(st, { dev: 1, ino: unsafeIno });
        return st;
      };

      try {
        const tree = dirtree(walkDir, { followSymlinks: true, attributes: ['size'], maxEntries: 2 });
        expect(tree).to.not.have.property('truncated');
        expect(tree.size).to.equal(5);
        expect(tree.children.map((c) => c.name).sort()).to.deep.equal(['file.txt', 'out']);
        expect(tree.children.find((c) => c.name === 'out').children).to.deep.equal([]);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
      }
    });

    it('expands a chain of distinct symlink targets whose unsafe inodes round to the same number', function () {
      const base = makeTempDir();
      const rootDir = path.join(base, 'root');
      const dir1 = path.join(base, 'dir1');
      const dir2 = path.join(base, 'dir2');
      fs.mkdirSync(rootDir);
      fs.mkdirSync(dir1);
      fs.mkdirSync(dir2);
      fs.writeFileSync(path.join(dir2, 'leaf.txt'), 'leaf');
      makeSymlink(this, dir1, path.join(rootDir, 'link1'), 'dir');
      makeSymlink(this, dir2, path.join(dir1, 'link2'), 'dir');

      const ino1 = Number(9007199254740992n);
      const ino2 = Number(9007199254740993n);
      const origStatSync = fs.statSync;
      const origLstatSync = fs.lstatSync;
      fs.statSync = function (p, ...rest) {
        const st = origStatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return cloneStats(st, { dev: 1, ino: ino1 });
        if (p.endsWith('link2')) return cloneStats(st, { dev: 1, ino: ino2 });
        return st;
      };
      fs.lstatSync = function (p, ...rest) {
        const st = origLstatSync.call(this, p, ...rest);
        if (p.endsWith('link1')) return cloneStats(st, { dev: 1, ino: ino1 });
        if (p.endsWith('link2')) return cloneStats(st, { dev: 1, ino: ino2 });
        return st;
      };

      try {
        expect(dirtree(rootDir).children).to.deep.equal([]);
        const tree = dirtree(rootDir, { followSymlinks: true });
        const link1 = tree.children.find((c) => c.name === 'link1');
        expect(link1).to.exist;
        const link2 = link1.children.find((c) => c.name === 'link2');
        expect(link2).to.exist;
        expect(link2.isSymbolicLink).to.equal(true);
        expect(link2.children.map((c) => c.name)).to.deep.equal(['leaf.txt']);
      } finally {
        fs.statSync = origStatSync;
        fs.lstatSync = origLstatSync;
      }
    });

    it('skips symlinks to root and ancestor directories at any depth without consuming maxEntries, size, or callbacks', function () {
      const base = makeTempDir();
      const root = path.join(base, 'root');
      const sub = path.join(root, 'sub');
      const sibling = path.join(root, 'sibling');
      fs.mkdirSync(root);
      fs.mkdirSync(sub);
      fs.mkdirSync(sibling);
      fs.writeFileSync(path.join(root, 'root.txt'), 'root');
      fs.writeFileSync(path.join(sub, 'sub.txt'), 'sub');
      fs.writeFileSync(path.join(sibling, 'sib.txt'), 'sib!');

      makeSymlink(this, root, path.join(root, 'to_root'), 'dir');
      makeSymlink(this, base, path.join(root, 'to_parent'), 'dir');
      makeSymlink(this, root, path.join(sub, 'to_root'), 'dir');
      makeSymlink(this, sub, path.join(sub, 'to_self'), 'dir');
      makeSymlink(this, sibling, path.join(sub, 'to_sibling'), 'dir');

      const files = [];
      const dirs = [];
      const tree = dirtree(
        root,
        { followSymlinks: true, attributes: ['size', 'type'], maxEntries: 7 },
        (item) => files.push(item.name),
        (item) => dirs.push(item.name)
      );
      expect(tree).to.not.have.property('truncated');
      expect(tree.children.map((c) => c.name).sort()).to.deep.equal(['root.txt', 'sibling', 'sub']);
      const subNode = tree.children.find((c) => c.name === 'sub');
      expect(subNode.children.map((c) => c.name).sort()).to.deep.equal(['sub.txt', 'to_sibling']);
      const toSibling = subNode.children.find((c) => c.name === 'to_sibling');
      expect(toSibling.isSymbolicLink).to.equal(true);
      expect(toSibling.children.map((c) => c.name)).to.deep.equal(['sib.txt']);
      expect(tree.size).to.equal(4 + 3 + 4 + 4);
      expect(dirs).to.not.include('to_root');
      expect(dirs).to.not.include('to_parent');
      expect(dirs).to.not.include('to_self');
      expect(dirs).to.include('to_sibling');
      expect(files.slice().sort()).to.deep.equal(['root.txt', 'sib.txt', 'sib.txt', 'sub.txt']);

      const shallow = dirtree(root, { followSymlinks: true, depth: 1, attributes: ['size', 'type'] });
      expect(shallow.children.map((c) => c.name).sort()).to.deep.equal(['root.txt', 'sibling', 'sub']);

      const depth2 = dirtree(root, { followSymlinks: true, depth: 2, attributes: ['type'] });
      const depth2Sub = depth2.children.find((c) => c.name === 'sub');
      expect(depth2Sub.children.map((c) => c.name).sort()).to.deep.equal(['sub.txt', 'to_sibling']);

      const depthSizeDir = path.join(base, 'depth_size');
      fs.mkdirSync(depthSizeDir);
      fs.writeFileSync(path.join(depthSizeDir, 'only.txt'), '12345');
      makeSymlink(this, depthSizeDir, path.join(depthSizeDir, 'back'), 'dir');
      const depthSizeTree = dirtree(depthSizeDir, {
        followSymlinks: true,
        depth: 1,
        maxEntries: 1,
        attributes: ['size'],
      });
      expect(depthSizeTree.children.map((c) => c.name)).to.deep.equal(['only.txt']);
      expect(depthSizeTree.size).to.equal(5);
      expect(depthSizeTree).to.not.have.property('truncated');

      const rootSelf = dirtree(path.join(root, 'to_root'), { followSymlinks: true, attributes: ['type'] });
      expect(rootSelf).to.be.an('object');
      expect(rootSelf.isSymbolicLink).to.equal(true);
      expect(rootSelf.children.map((c) => c.name).sort()).to.deep.equal(['root.txt', 'sibling', 'sub']);

      const nestedBase = makeTempDir();
      const nestedSub = path.join(nestedBase, 'sub');
      const nestedChild = path.join(nestedSub, 'child');
      fs.mkdirSync(nestedChild, { recursive: true });
      fs.writeFileSync(path.join(nestedSub, 'file.txt'), 'sub');
      fs.writeFileSync(path.join(nestedChild, 'leaf.txt'), 'leaf');
      makeSymlink(this, '..', path.join(nestedChild, 'back'), 'dir');

      for (const stayInRoot of [false, true]) {
        const nestedTree = dirtree(nestedBase, {
          followSymlinks: true,
          stayInRoot,
          attributes: ['size', 'type'],
          maxEntries: 4,
        });
        expect(nestedTree).to.not.have.property('truncated');
        expect(nestedTree.size).to.equal(7);
        const childNode = nestedTree.children
          .find((c) => c.name === 'sub').children
          .find((c) => c.name === 'child');
        expect(childNode.children.map((c) => c.name)).to.deep.equal(['leaf.txt']);
      }
    });

    it('keeps ancestor checks lazy without extra stat/realpath calls on non-symlink entries or file symlinks', function () {
      const root = makeTempDir();
      const sub = path.join(root, 'sub');
      fs.mkdirSync(sub);
      fs.writeFileSync(path.join(root, 'a.txt'), 'aaa');
      fs.writeFileSync(path.join(root, 'b.txt'), 'bbb');
      fs.writeFileSync(path.join(sub, 'c.txt'), 'ccc');
      fs.writeFileSync(path.join(sub, 'd.txt'), 'ddd');

      const origLstat = fs.lstatSync;
      const origStat = fs.statSync;
      const origRealpath = fs.realpathSync;
      const origNative = fs.realpathSync.native;
      let lstatCalls = 0;
      let statCalls = 0;
      let realpathCalls = 0;
      let realpathNativeCalls = 0;

      fs.lstatSync = function (...args) {
        lstatCalls++;
        return origLstat.apply(this, args);
      };
      fs.statSync = function (...args) {
        statCalls++;
        return origStat.apply(this, args);
      };
      fs.realpathSync = Object.assign(function (...args) {
        realpathCalls++;
        return origRealpath.apply(this, args);
      }, {
        native(...args) {
          realpathNativeCalls++;
          return origNative.apply(this, args);
        },
      });

      try {
        const fast = dirtree(root, { followSymlinks: true, attributes: ['type', 'extension'] });
        expect(fast.children.map((c) => c.name).sort()).to.deep.equal(['a.txt', 'b.txt', 'sub']);
        expect(statCalls).to.equal(0);
        expect(realpathCalls).to.equal(0);
        expect(realpathNativeCalls).to.equal(0);
        expect(lstatCalls).to.equal(3);

        lstatCalls = 0;
        const sized = dirtree(root, { followSymlinks: true, attributes: ['size', 'type'] });
        expect(sized.size).to.equal(12);
        expect(statCalls).to.equal(0);
        expect(realpathCalls).to.equal(0);
        expect(realpathNativeCalls).to.equal(0);
        expect(lstatCalls).to.equal(6);

        makeSymlink(this, path.join(root, 'a.txt'), path.join(root, 'link.txt'), 'file');
        statCalls = 0;
        const defaultSkipped = dirtree(root);
        expect(defaultSkipped.children.map((c) => c.name).sort()).to.deep.equal(['a.txt', 'b.txt', 'sub']);
        expect(statCalls).to.equal(0);
        expect(realpathCalls).to.equal(0);
        expect(realpathNativeCalls).to.equal(0);

        const withFileLink = dirtree(root, { followSymlinks: true });
        expect(withFileLink.children.map((c) => c.name).sort()).to.deep.equal(['a.txt', 'b.txt', 'link.txt', 'sub']);
        expect(statCalls).to.equal(1);
        expect(realpathCalls).to.equal(0);
        expect(realpathNativeCalls).to.equal(0);
      } finally {
        fs.lstatSync = origLstat;
        fs.statSync = origStat;
        fs.realpathSync = origRealpath;
      }
    });
  });
});
