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
      const tree = dirTree(root, { stayInRoot: true, maxEntries: 5 });
      expect(tree).to.not.have.property('truncated');
      expect(tree.children.map(child => child.name).sort()).to.deep.equal([
        '..inside', 'inside-link', 'inside.txt',
      ]);
      const insideLink = tree.children.find(child => child.name === 'inside-link');
      expect(insideLink.isSymbolicLink).to.equal(true);
      expect(insideLink.children.map(child => child.name)).to.deep.equal(['kept.txt']);
      expect(tree.children.find(child => child.name === 'inside.txt').isSymbolicLink).to.equal(true);
    });

    it('uses the real target of a symlink root and respects followSymlinks: false', () => {
      const options = Object.freeze({ stayInRoot: true });
      const tree = dirTree(alias, options);
      expect(tree.isSymbolicLink).to.equal(true);
      expect(tree.children.map(child => child.name).sort()).to.deep.equal([
        '..inside', 'inside-link', 'inside.txt',
      ]);
      const noFollow = { stayInRoot: true, followSymlinks: false };
      expect(dirTree(alias, noFollow)).to.equal(null);
      expect(dirTree(root, noFollow).children.map(child => child.name)).to.deep.equal(['..inside']);
    });

    it('skips a link when its realpath lookup fails', () => {
      const realpathSync = fs.realpathSync;
      fs.realpathSync = function (entry, ...args) {
        if (entry === path.join(root, 'inside.txt')) throw new Error('realpath failed');
        return realpathSync.call(this, entry, ...args);
      };

      try {
        const tree = dirTree(root, { stayInRoot: true });
        expect(tree.children.map(child => child.name).sort()).to.deep.equal(['..inside', 'inside-link']);
      } finally {
        fs.realpathSync = realpathSync;
      }
    });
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
