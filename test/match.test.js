'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');

describe('match option', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-match-'));
    fs.writeFileSync(path.join(tmpDir, 'track.info.mp3'), 'audio');
    fs.writeFileSync(path.join(tmpDir, 'track.mp3'), 'audio');
    fs.writeFileSync(path.join(tmpDir, 'notes.info'), 'text');
    fs.writeFileSync(path.join(tmpDir, 'index.d.ts'), 'types');
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'code');
    fs.mkdirSync(path.join(tmpDir, 'nested'));
    fs.writeFileSync(path.join(tmpDir, 'nested', 'song.info.mp3'), 'nested audio');
    fs.writeFileSync(path.join(tmpDir, 'nested', 'other.txt'), 'other');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('filters files by multi-part extension while traversing directories', () => {
    const tree = dirtree(tmpDir, { match: /\.info\.mp3$/ });
    const rootFiles = tree.children.filter(c => !c.children).map(c => c.name);
    const nested = tree.children.find(c => c.name === 'nested');

    expect(rootFiles).to.deep.equal(['track.info.mp3']);
    expect(nested).to.exist;
    expect(nested.children.map(c => c.name)).to.deep.equal(['song.info.mp3']);
  });

  it('supports an array of RegExp patterns (logical OR)', () => {
    const tree = dirtree(tmpDir, { match: [/\.info\.mp3$/, /\.d\.ts$/] });
    const rootFiles = tree.children.filter(c => !c.children).map(c => c.name).sort();
    expect(rootFiles).to.deep.equal(['index.d.ts', 'track.info.mp3']);
  });

  it('returns null when the root is a non-matching file', () => {
    const result = dirtree(path.join(tmpDir, 'track.mp3'), { match: /\.info\.mp3$/ });
    expect(result).to.equal(null);

    const matched = dirtree(path.join(tmpDir, 'track.info.mp3'), { match: /\.info\.mp3$/ });
    expect(matched).to.be.an('object');
    expect(matched.name).to.equal('track.info.mp3');
  });

  it('combines match with extensions and exclude', () => {
    fs.writeFileSync(path.join(tmpDir, 'track.txt'), 'text');
    fs.writeFileSync(path.join(tmpDir, 'other.mp3'), 'audio');

    const tree = dirtree(tmpDir, {
      extensions: /\.mp3$/,
      match: /^track\./,
      exclude: /nested/,
    });
    expect(tree.children.map(c => c.name).sort()).to.deep.equal(['track.info.mp3', 'track.mp3']);
  });

  it('reads each match array element once during validation', () => {
    const match = [];
    let reads = 0;
    Object.defineProperty(match, 0, {
      enumerable: true,
      get() {
        reads++;
        return reads === 1 ? /\.d\.ts$/ : /\.mp3$/;
      },
    });
    match.length = 1;

    const tree = dirtree(tmpDir, { match });
    const rootFiles = tree.children.filter(c => !c.children).map(c => c.name);
    expect(reads).to.equal(1);
    expect(rootFiles).to.deep.equal(['index.d.ts']);
  });

  it('does not count non-matching files toward maxEntries', () => {
    const tree = dirtree(tmpDir, { match: /\.info\.mp3$/, maxEntries: 3 });
    expect(tree.truncated).to.equal(undefined);
    const nested = tree.children.find(c => c.name === 'nested');
    expect(nested.children.map(c => c.name)).to.deep.equal(['song.info.mp3']);
  });

  it('handles stateful /g and /y RegExps without mutating caller lastIndex', () => {
    const globalRe = /\.info\.mp3$/g;
    globalRe.lastIndex = 5;
    const first = dirtree(tmpDir, { match: globalRe });
    const second = dirtree(tmpDir, { match: globalRe });

    expect(globalRe.lastIndex).to.equal(5);
    expect(first).to.deep.equal(second);
    const nested = first.children.find(c => c.name === 'nested');
    expect(nested.children.map(c => c.name)).to.deep.equal(['song.info.mp3']);

    const stickyRe = /index\./y;
    const stickyTree = dirtree(tmpDir, { match: stickyRe });
    const rootFiles = stickyTree.children.filter(c => !c.children).map(c => c.name).sort();
    expect(rootFiles).to.deep.equal(['index.d.ts', 'index.ts']);
  });

  it('accepts cross-realm RegExp instances', () => {
    const crossRealm = vm.runInNewContext('/\\.d\\.ts$/');
    const tree = dirtree(tmpDir, { match: crossRealm });
    const rootFiles = tree.children.filter(c => !c.children).map(c => c.name);
    expect(rootFiles).to.deep.equal(['index.d.ts']);
  });

  it('ignores falsy values and an empty array', () => {
    const baseline = dirtree(tmpDir);
    for (const value of [undefined, null, false, '', 0, []]) {
      expect(dirtree(tmpDir, { match: value })).to.deep.equal(baseline);
    }
  });

  it('throws TypeError for non-RegExp match values', () => {
    for (const bad of ['foo', 123, { test: () => true }, [/ok/, 'bad'], [undefined]]) {
      expect(() => dirtree(tmpDir, { match: bad })).to.throw(TypeError, /"match"/);
    }
  });
});
