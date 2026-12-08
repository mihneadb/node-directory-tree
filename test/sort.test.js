'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');

describe('sort option', () => {
  let tmpDir;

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
    const tree = dirtree(tmpDir, { sort: true });
    expect(tree.children.map(c => c.name)).to.deep.equal(['a.txt', 'a_dir', 'b_dir', 'm.txt', 'z.txt']);
    const bDir = tree.children.find(c => c.name === 'b_dir');
    expect(bDir.children.map(c => c.name)).to.deep.equal(['1.txt', '2.txt']);
  });

  it('supports a custom comparator (directories first, then name)', () => {
    const tree = dirtree(tmpDir, {
      attributes: ['type'],
      sort: (a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      },
    });
    expect(tree.children.map(c => c.name)).to.deep.equal(['a_dir', 'b_dir', 'a.txt', 'm.txt', 'z.txt']);
  });

  it('supports sorting by file size descending', () => {
    const tree = dirtree(tmpDir, {
      attributes: ['size', 'type'],
      exclude: /_dir/,
      sort: (a, b) => b.size - a.size,
    });
    expect(tree.children.map(c => c.name)).to.deep.equal(['a.txt', 'm.txt', 'z.txt']);
  });

  it('sorts children before invoking onEachDirectory', () => {
    const seen = [];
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
    expect(seen).to.deep.equal(['z.txt', 'm.txt', 'b_dir', 'a_dir', 'a.txt']);
  });

  it('ignores false, null, and undefined', () => {
    for (const value of [false, null, undefined]) {
      const tree = dirtree(tmpDir, { sort: value });
      expect(tree.children).to.have.lengthOf(5);
    }
  });

  it('throws TypeError for invalid sort values', () => {
    for (const bad of ['name', 1, {}, []]) {
      expect(() => dirtree(tmpDir, { sort: bad })).to.throw(TypeError, /"sort"/);
    }
  });
});
