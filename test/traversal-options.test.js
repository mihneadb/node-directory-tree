'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect } = require('chai');
const dirTree = require('../lib/directory-tree');

describe('traversal options', () => {
  let temp;

  beforeEach(() => {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-options-'));
  });

  afterEach(() => {
    fs.rmSync(temp, { recursive: true, force: true });
  });

  describe('stayInRoot', () => {
    let root;
    let alias;

    beforeEach(function () {
      root = path.join(temp, 'root');
      alias = path.join(temp, 'alias');
      const inside = path.join(root, '..inside');
      const sibling = path.join(temp, 'root2');
      const outside = path.join(temp, 'outside');
      for (const dir of [root, inside, sibling, outside]) fs.mkdirSync(dir);
      fs.writeFileSync(path.join(inside, 'kept.txt'), 'kept');
      fs.writeFileSync(path.join(outside, 'file.txt'), 'outside');

      try {
        fs.symlinkSync(root, alias, 'dir');
        fs.symlinkSync(inside, path.join(root, 'inside-link'), 'dir');
        fs.symlinkSync(path.join(inside, 'kept.txt'), path.join(root, 'inside.txt'), 'file');
        fs.symlinkSync(path.join(outside, 'file.txt'), path.join(root, 'outside.txt'), 'file');
        fs.symlinkSync(outside, path.join(root, 'outside-link'), 'dir');
        fs.symlinkSync(sibling, path.join(root, 'sibling-link'), 'dir');
        fs.symlinkSync(temp, path.join(root, 'ancestor-link'), 'dir');
      } catch (error) {
        if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) this.skip();
        throw error;
      }
    });

    it('keeps in-root links and skips outside files, directories, siblings and ancestors', () => {
      const tree = dirTree(root, { stayInRoot: true, followSymlinks: true, maxEntries: 5 });
      expect(tree).to.not.have.property('truncated');
      expect(tree.children.map(child => child.name).sort()).to.deep.equal([
        '..inside', 'inside-link', 'inside.txt',
      ]);
      const insideLink = tree.children.find(child => child.name === 'inside-link');
      expect(insideLink.isSymbolicLink).to.equal(true);
      expect(insideLink.children.map(child => child.name)).to.deep.equal(['kept.txt']);
      expect(tree.children.find(child => child.name === 'inside.txt').isSymbolicLink).to.equal(true);
    });

    it('uses the real target of a symlink root and respects followSymlinks default and false', () => {
      const options = Object.freeze({ stayInRoot: true, followSymlinks: true });
      for (const target of [alias, alias + path.sep]) {
        const tree = dirTree(target, options);
        expect(tree.path).to.equal(target);
        expect(tree.isSymbolicLink).to.equal(true);
        expect(tree.children.map(child => child.name).sort()).to.deep.equal([
          '..inside', 'inside-link', 'inside.txt',
        ]);
      }
      for (const noFollow of [{ stayInRoot: true }, { stayInRoot: true, followSymlinks: false }]) {
        expect(dirTree(alias, noFollow)).to.equal(null);
        expect(dirTree(alias + path.sep, noFollow)).to.equal(null);
        expect(dirTree(root, noFollow).children.map(child => child.name)).to.deep.equal(['..inside']);
      }
    });

    it('walks the canonical directory when the input root contains a symlink and parent component', function () {
      if (process.platform === 'win32') this.skip();
      const inside = path.join(root, '..inside');
      const decoy = path.join(temp, '..inside');
      fs.mkdirSync(decoy);
      fs.writeFileSync(path.join(decoy, 'kept.txt'), 'outside-decoy');
      fs.writeFileSync(path.join(inside, 'ignored.txt'), 'ignored');
      fs.symlinkSync(path.join(inside, 'kept.txt'), path.join(inside, 'in.txt'), 'file');
      fs.symlinkSync(path.join(temp, 'outside', 'file.txt'), path.join(inside, 'out.txt'), 'file');

      const link = path.join(temp, 'nested-link');
      fs.symlinkSync(inside, link, 'dir');
      const input = [link, '..', '..inside'].join(path.sep);
      const realInput = fs.realpathSync.native(input);
      const realInputBuf = Buffer.from(realInput);
      const realPrefixBuf = Buffer.from(realInput + path.sep);
      const reportedFile = path.join(input, 'kept.txt');
      const reportedLink = path.join(input, 'in.txt');
      const exclude = new RegExp(`${path.basename(temp)}/\\.\\.inside/ignored\\.txt$`);

      for (const followSymlinks of [true, false]) {
        const calls = { lstatSync: [], statSync: [], readdirSync: [], realpath: [] };
        const originals = {
          lstatSync: fs.lstatSync,
          statSync: fs.statSync,
          readdirSync: fs.readdirSync,
          realpathSync: fs.realpathSync,
        };
        for (const name of ['lstatSync', 'statSync', 'readdirSync']) {
          fs[name] = (entry, ...args) => {
            calls[name].push(entry);
            return originals[name](entry, ...args);
          };
        }
        fs.realpathSync = Object.assign((...args) => originals.realpathSync(...args), {
          native: (entry, ...args) => {
            calls.realpath.push(entry);
            return originals.realpathSync.native(entry, ...args);
          },
        });

        try {
          const files = [];
          const dirs = [];
          const tree = dirTree(input, { stayInRoot: true, followSymlinks, attributes: ['size'], exclude },
            (_item, entry) => files.push(entry), (_item, entry) => dirs.push(entry));
          expect(tree.path).to.equal(input);
          expect(tree.name).to.equal('..inside');
          expect(tree).to.not.have.property('isSymbolicLink');
          expect(dirs).to.deep.equal([input]);

          const expectedChildren = followSymlinks
            ? [
                { path: reportedLink, name: 'in.txt', isSymbolicLink: true, size: 4 },
                { path: reportedFile, name: 'kept.txt', size: 4 },
              ]
            : [{ path: reportedFile, name: 'kept.txt', size: 4 }];
          const actualChildren = tree.children.slice().sort((a, b) => a.name.localeCompare(b.name));
          expect(actualChildren).to.deep.equal(expectedChildren);
          expect(files.slice().sort()).to.deep.equal(expectedChildren.map(child => child.path));

          expect(calls.lstatSync[0]).to.equal(input);
          expect(calls.realpath[0]).to.equal(input);
          expect(calls.readdirSync).to.deep.equal([realInputBuf]);
          for (const entry of [
            ...calls.lstatSync.slice(1),
            ...calls.statSync,
            ...calls.realpath.slice(1),
          ]) {
            expect(Buffer.isBuffer(entry)).to.equal(true);
            expect(entry.compare(realPrefixBuf, 0, realPrefixBuf.length, 0, realPrefixBuf.length)).to.equal(0);
          }
        } finally {
          Object.assign(fs, originals);
        }
      }
    });

    it('skips ancestor symlinks against canonical ancestors inside realRoot without outside realpath calls', function () {
      const inside = path.join(root, '..inside');
      const sub = path.join(inside, 'sub');
      const leaf = path.join(sub, 'leaf');
      fs.mkdirSync(leaf, { recursive: true });
      fs.symlinkSync(sub, path.join(inside, 'to-sub'), 'dir');
      fs.symlinkSync(sub, path.join(leaf, 'back'), 'dir');

      const link = path.join(temp, 'nested-link');
      fs.symlinkSync(inside, link, 'dir');
      let input = link;
      if (process.platform !== 'win32') {
        const decoy = path.join(temp, '..inside');
        fs.mkdirSync(decoy);
        fs.symlinkSync(decoy, path.join(decoy, 'to-sub'), 'dir');
        input = [link, '..', '..inside'].join(path.sep);
      }
      const realInput = fs.realpathSync.native(input);
      const isPosix = path.sep === '/';
      const realPrefixBuf = Buffer.from(realInput + path.sep);

      const origNative = fs.realpathSync.native;
      const lookups = [];
      fs.realpathSync.native = (entry, ...args) => {
        lookups.push(entry);
        return origNative(entry, ...args);
      };

      try {
        const tree = dirTree(input, { stayInRoot: true, followSymlinks: true });
        expect(tree.children.map(child => child.name).sort()).to.deep.equal(['kept.txt', 'sub', 'to-sub']);
        for (const branchName of ['sub', 'to-sub']) {
          const branch = tree.children.find(child => child.name === branchName);
          expect(branch.children.map(child => child.name)).to.deep.equal(['leaf']);
          expect(branch.children[0].children).to.deep.equal([]);
        }
        expect(lookups[0]).to.equal(input);
        for (const entry of lookups.slice(1)) {
          if (isPosix) {
            expect(Buffer.isBuffer(entry)).to.equal(true);
            expect(entry.compare(realPrefixBuf, 0, realPrefixBuf.length, 0, realPrefixBuf.length)).to.equal(0);
          } else {
            expect(entry.startsWith(realInput + path.sep)).to.equal(true);
          }
        }
      } finally {
        fs.realpathSync.native = origNative;
      }
    });

    it('uses native realpath for the root and followed links', () => {
      const realpathSync = fs.realpathSync;
      const lookups = [];
      fs.realpathSync = () => { throw new Error('expected native realpath'); };
      fs.realpathSync.native = (entry, ...args) => {
        lookups.push(entry);
        return realpathSync.native(entry, ...args);
      };

      try {
        const tree = dirTree(root, { stayInRoot: true, followSymlinks: true });
        expect(tree.children.map(child => child.name)).to.include('inside-link');
        expect(lookups[0]).to.equal(root);
        const expectedLink = path.join(realpathSync.native(root), 'inside-link');
        expect(lookups).to.deep.include(path.sep === '/' ? Buffer.from(expectedLink) : expectedLink);
      } finally {
        fs.realpathSync = realpathSync;
      }
    });

    it('reads a symlink chain through its real target and reports the alias paths', () => {
      const chain = path.join(root, 'chain');
      fs.symlinkSync(path.join(root, 'inside-link'), chain, 'dir');
      fs.writeFileSync(path.join(root, '..inside', 'ignored.txt'), 'ignored');
      const target = fs.realpathSync.native(chain);
      const isPosix = path.sep === '/';
      const expectedTarget = isPosix ? Buffer.from(target) : target;
      const expectedChild = isPosix ? Buffer.from(path.join(target, 'kept.txt')) : path.join(target, 'kept.txt');
      const calls = { lstatSync: [], statSync: [], readdirSync: [] };
      const originals = {};
      for (const name of Object.keys(calls)) {
        originals[name] = fs[name];
        fs[name] = (entry, ...args) => {
          calls[name].push(entry);
          return originals[name](entry, ...args);
        };
      }

      try {
        const files = [];
        const directories = [];
        const tree = dirTree(root, { stayInRoot: true, followSymlinks: true, exclude: /chain[/\\]ignored\.txt$/ },
          (_item, entry) => files.push(entry), (_item, entry) => directories.push(entry));
        const link = tree.children.find(child => child.name === 'chain');
        const reportedFile = path.join(chain, 'kept.txt');
        expect(link.path).to.equal(chain);
        expect(link.children.map(child => child.path)).to.deep.equal([reportedFile]);
        expect(files).to.include(reportedFile);
        expect(directories).to.include(chain);
        expect(calls.statSync).to.deep.include(expectedTarget).and.not.deep.include(chain).and.not.deep.include(Buffer.from(chain));
        expect(calls.readdirSync).to.deep.include(expectedTarget).and.not.deep.include(chain).and.not.deep.include(Buffer.from(chain));
        expect(calls.lstatSync).to.deep.include(expectedChild).and.not.deep.include(reportedFile).and.not.deep.include(Buffer.from(reportedFile));
      } finally {
        Object.assign(fs, originals);
      }
    });

    it('skips a link it cannot resolve', () => {
      const realpathNative = fs.realpathSync.native;
      const realRoot = realpathNative(root);
      const blocked = path.join(realRoot, 'inside.txt');
      fs.realpathSync.native = function (entry, ...args) {
        if (String(entry) === blocked) throw new Error('realpath failed');
        return realpathNative.call(this, entry, ...args);
      };

      try {
        const tree = dirTree(root, { stayInRoot: true, followSymlinks: true });
        expect(tree.children.map(child => child.name).sort()).to.deep.equal(['..inside', 'inside-link']);
      } finally {
        fs.realpathSync.native = realpathNative;
      }
    });

    it('keeps using the initial native realpath resolver if a callback wraps fs.realpathSync', () => {
      const realpathSync = fs.realpathSync;
      let wrapped = false;

      try {
        const tree = dirTree(root, { stayInRoot: true, followSymlinks: true }, () => {
          if (!wrapped) {
            wrapped = true;
            fs.realpathSync = (...args) => realpathSync(...args);
          }
        });
        expect(wrapped).to.equal(true);
        expect(tree.children.map(child => child.name).sort()).to.deep.equal([
          '..inside', 'inside-link', 'inside.txt',
        ]);
      } finally {
        fs.realpathSync = realpathSync;
      }
    });
  });

  it('rejects a differently cased root prefix even with Windows path semantics', () => {
    const root = path.join(temp, 'root');
    const link = path.join(root, 'link.txt');
    const target = path.join(temp, 'ROOT', 'file.txt');
    fs.mkdirSync(root);
    fs.writeFileSync(link, 'file');
    const fileStats = fs.statSync(link);
    const { lstatSync, realpathSync, statSync } = fs;
    const relative = path.relative;

    fs.lstatSync = entry => String(entry) === link ? { isSymbolicLink: () => true } : lstatSync(entry);
    fs.realpathSync = (entry, opts) => {
      const resolved = String(entry) === link ? target : String(entry);
      return opts && opts.encoding === 'buffer' ? Buffer.from(resolved) : resolved;
    };
    fs.realpathSync.native = fs.realpathSync;
    fs.statSync = () => fileStats;
    path.relative = path.win32.relative;

    try {
      expect(dirTree(root, { stayInRoot: true, followSymlinks: true }).children).to.deep.equal([]);
    } finally {
      path.relative = relative;
      Object.assign(fs, { lstatSync, realpathSync, statSync });
    }
  });

  describe('maxEntries', () => {
    it('takes the first entries in readdir order and stops after finding an omitted entry', () => {
      for (const name of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) {
        fs.writeFileSync(path.join(temp, name), 'x');
      }
      const names = fs.readdirSync(temp);
      const visits = [];
      const files = [];
      const lstatSync = fs.lstatSync;
      fs.lstatSync = function (entry, ...args) {
        visits.push(entry);
        return lstatSync.call(this, entry, ...args);
      };

      try {
        const tree = dirTree(temp, Object.freeze({ maxEntries: 2 }), item => files.push(item.name));
        expect(tree.children.map(child => child.name)).to.deep.equal(names.slice(0, 2));
        expect(tree.truncated).to.equal(true);
        expect(files).to.deep.equal(names.slice(0, 2));
        expect(visits).to.deep.equal([temp, ...names.slice(0, 3).map(name => path.join(temp, name))]);
      } finally {
        fs.lstatSync = lstatSync;
      }

      for (const maxEntries of [4, 5, undefined]) {
        const tree = dirTree(temp, { maxEntries });
        expect(tree.children.map(child => child.name)).to.deep.equal(names);
        expect(tree).to.not.have.property('truncated');
      }

      const rootFile = dirTree(path.join(temp, names[0]), { maxEntries: 1 });
      expect(rootFile.name).to.equal(names[0]);
      expect(rootFile).to.not.have.property('truncated');
    });

    it('counts directories and leaves only cut directories and their parents without a size', () => {
      const nested = path.join(temp, 'nested');
      fs.mkdirSync(nested);
      for (const name of ['first.txt', 'second.txt']) fs.writeFileSync(path.join(nested, name), 'x');

      const attributes = ['size'];
      const cut = dirTree(temp, { maxEntries: 1, attributes });
      expect(cut).to.have.property('truncated', true);
      expect(cut).to.have.property('size', undefined);
      expect(cut.children).to.have.lengthOf(1);
      expect(cut.children[0]).to.have.property('size', undefined);
      expect(cut.children[0]).to.not.have.property('truncated');
      expect(cut.children[0].children).to.deep.equal([]);

      const exact = dirTree(temp, { maxEntries: 3, attributes });
      expect(exact).to.not.have.property('truncated');
      expect(exact.size).to.equal(2);
      expect(exact.children[0].size).to.equal(2);

      const partial = dirTree(temp, { maxEntries: 2, attributes });
      expect(partial.children[0].children.map(child => child.size)).to.deep.equal([1]);

      fs.mkdirSync(path.join(temp, 'empty'));
      const cutSibling = dirTree(temp, { maxEntries: 3, attributes });
      expect(cutSibling.truncated).to.equal(true);
      expect(cutSibling).to.have.property('size', undefined);
      const first = cutSibling.children[0];
      expect(first.size).to.equal(first.name === 'empty' ? 0 : 2);
    });

    it('does not count entries hidden by depth, exclude or extensions', () => {
      const nested = path.join(temp, 'nested');
      fs.mkdirSync(nested);
      fs.mkdirSync(path.join(temp, 'excluded'));
      fs.writeFileSync(path.join(nested, 'keep.txt'), 'xx');
      fs.writeFileSync(path.join(nested, 'skip.log'), 'skip');
      fs.writeFileSync(path.join(nested, 'excluded.txt'), 'skip');
      const options = { exclude: /excluded(?:\.txt)?$/, extensions: /\.txt$/, attributes: ['size'] };

      const shallow = dirTree(temp, { ...options, depth: 1, maxEntries: 1 });
      expect(shallow.children.map(child => child.name)).to.deep.equal(['nested']);
      expect(shallow).to.not.have.property('truncated');
      expect(shallow).to.have.property('size', undefined);

      const cut = dirTree(temp, { ...options, depth: 2, maxEntries: 1 });
      expect(cut.truncated).to.equal(true);
      expect(cut.children[0].children).to.deep.equal([]);

      const exact = dirTree(temp, { ...options, depth: 2, maxEntries: 2 });
      expect(exact).to.not.have.property('truncated');
      expect(exact.size).to.equal(2);
      expect(exact.children[0].children.map(child => child.name)).to.deep.equal(['keep.txt']);
    });

    it('requires a positive safe integer when provided', () => {
      for (const maxEntries of [0, -1, NaN, 1.5, '2', null, false, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        expect(() => dirTree(temp, { maxEntries })).to.throw(TypeError, 'maxEntries');
      }
      expect(dirTree(temp, { maxEntries: Number.MAX_SAFE_INTEGER })).to.not.have.property('truncated');
    });
  });
});
