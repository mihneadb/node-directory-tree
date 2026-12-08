'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');

describe('sort option', () => {
  let tmpDir;

  function withStubbedOrder(orderByDir, fn) {
    const originalReaddirSync = fs.readdirSync;
    const map = new Map(Object.entries(orderByDir).map(([dir, entries]) => [path.resolve(dir), entries]));
    fs.readdirSync = function (dirPath, opts) {
      const customOrder = map.get(path.resolve(String(dirPath)));
      const result = originalReaddirSync.call(this, dirPath, opts);
      if (!customOrder) return result;
      const byName = new Map(result.map(entry => [typeof entry === 'string' ? entry : entry.name, entry]));
      return customOrder.filter(name => byName.has(name)).map(name => byName.get(name));
    };
    try {
      return fn();
    } finally {
      fs.readdirSync = originalReaddirSync;
    }
  }

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-sort-'));
    fs.writeFileSync(path.join(tmpDir, 'z.txt'), 'a');
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'aaaa');
    fs.writeFileSync(path.join(tmpDir, 'm.txt'), 'aa');
    fs.mkdirSync(path.join(tmpDir, 'b_dir'));
    fs.writeFileSync(path.join(tmpDir, 'b_dir', '2.txt'), 'two');
    fs.writeFileSync(path.join(tmpDir, 'b_dir', '1.txt'), 'one');
    fs.mkdirSync(path.join(tmpDir, 'a_dir'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('sorts children recursively by name when sort is true', () => {
    const unsortedRoot = ['z.txt', 'b_dir', 'm.txt', 'a_dir', 'a.txt'];
    const unsortedSub = ['2.txt', '1.txt'];
    withStubbedOrder({ [tmpDir]: unsortedRoot, [path.join(tmpDir, 'b_dir')]: unsortedSub }, () => {
      const tree = dirtree(tmpDir, { sort: true });
      expect(tree.children.map(c => c.name)).to.deep.equal(['a.txt', 'a_dir', 'b_dir', 'm.txt', 'z.txt']);
      const bDir = tree.children.find(c => c.name === 'b_dir');
      expect(bDir.children.map(c => c.name)).to.deep.equal(['1.txt', '2.txt']);
    });
  });

  it('supports a custom comparator (directories first, then name)', () => {
    const unsortedRoot = ['z.txt', 'a.txt', 'b_dir', 'm.txt', 'a_dir'];
    withStubbedOrder({ [tmpDir]: unsortedRoot }, () => {
      const tree = dirtree(tmpDir, {
        attributes: ['type'],
        sort: (a, b) => {
          if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name);
        },
      });
      expect(tree.children.map(c => c.name)).to.deep.equal(['a_dir', 'b_dir', 'a.txt', 'm.txt', 'z.txt']);
    });
  });

  it('supports sorting by file size descending', () => {
    const unsortedRoot = ['z.txt', 'm.txt', 'a.txt', 'a_dir', 'b_dir'];
    withStubbedOrder({ [tmpDir]: unsortedRoot }, () => {
      const tree = dirtree(tmpDir, {
        attributes: ['size', 'type'],
        exclude: /_dir/,
        sort: (a, b) => b.size - a.size,
      });
      expect(tree.children.map(c => c.name)).to.deep.equal(['a.txt', 'm.txt', 'z.txt']);
    });
  });

  it('sorts children before invoking onEachDirectory', () => {
    const unsortedRoot = ['a.txt', 'm.txt', 'z.txt', 'a_dir', 'b_dir'];
    const seen = [];
    withStubbedOrder({ [tmpDir]: unsortedRoot }, () => {
      dirtree(
        tmpDir,
        { sort: (a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0) },
        null,
        (item) => {
          if (item.path === tmpDir) {
            seen.push(...item.children.map(c => c.name));
          }
        }
      );
    });
    expect(seen).to.deep.equal(['z.txt', 'm.txt', 'b_dir', 'a_dir', 'a.txt']);
  });

  it('preserves readdir order for false, null, and undefined', () => {
    const unsortedRoot = ['z.txt', 'b_dir', 'm.txt', 'a_dir', 'a.txt'];
    withStubbedOrder({ [tmpDir]: unsortedRoot }, () => {
      for (const value of [false, null, undefined]) {
        const tree = dirtree(tmpDir, { sort: value });
        expect(tree.children.map(c => c.name)).to.deep.equal(unsortedRoot);
      }
    });
  });

  it('throws TypeError for invalid sort values including falsy non-booleans', () => {
    for (const bad of ['name', 1, 0, '', {}, []]) {
      expect(() => dirtree(tmpDir, { sort: bad })).to.throw(TypeError, /"sort"/);
    }
  });
});
