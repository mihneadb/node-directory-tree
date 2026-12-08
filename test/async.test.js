'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');
const testTree = require('./fixture.js');

describe('directoryTree.async', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-async-'));
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'hello');
    fs.writeFileSync(path.join(tmpDir, 'b.md'), 'world!');
    fs.mkdirSync(path.join(tmpDir, 'sub'));
    fs.writeFileSync(path.join(tmpDir, 'sub', 'c.txt'), 'nested');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('matches synchronous directoryTree output on the test fixture', async () => {
    const asyncTree = await dirtree.async('./test/test_data', {
      normalizePath: true,
      followSymlinks: false,
      attributes: ['size', 'type', 'extension'],
    });
    expect(asyncTree).to.deep.equal(testTree);
  });

  it('matches synchronous output across exclude, extensions, match, sort, depth, and maxEntries', async () => {
    const cases = [
      { extensions: /\.txt$/, attributes: ['size', 'type', 'extension'] },
      { match: [/^a\./, /\.txt$/], attributes: ['type'] },
      { sort: true, attributes: ['type'] },
      { sort: (a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0) },
      { exclude: [/sub/], attributes: ['type'] },
      { depth: 0, attributes: ['size', 'type'] },
      { depth: 1, attributes: ['size', 'type'] },
      { maxEntries: 2, attributes: ['size', 'type'] },
      { normalizePath: true },
    ];

    for (const opts of cases) {
      const syncTree = dirtree(tmpDir, opts);
      const asyncTree = await dirtree.async(tmpDir, opts);
      expect(asyncTree).to.deep.equal(syncTree);
    }
  });

  it('supports onError for skipped errors and skips onError for excluded paths', async () => {
    const missing = path.join(tmpDir, 'missing\\nested');
    const errors = [];
    const res = await dirtree.async(missing, {
      normalizePath: true,
      onError: async (err, reportedPath) => {
        await new Promise(resolve => setTimeout(resolve, 1));
        errors.push({ code: err.code, path: reportedPath });
      },
    });
    expect(res).to.equal(null);
    expect(errors).to.deep.equal([{ code: 'ENOENT', path: missing.replace(/\\/g, '/') }]);

    const excludedErrors = [];
    const excludedRes = await dirtree.async(path.join(tmpDir, 'ignored-missing'), {
      exclude: /ignored-missing/,
      onError: (err, reportedPath) => excludedErrors.push({ code: err.code, path: reportedPath }),
    });
    expect(excludedRes).to.equal(null);
    expect(excludedErrors).to.deep.equal([]);
  });

  it('awaits async onEachFile and onEachDirectory callbacks', async () => {
    const files = [];
    const dirs = [];

    const tree = await dirtree.async(
      tmpDir,
      { attributes: ['type'] },
      async (item, reportedPath, stats) => {
        await new Promise(resolve => setTimeout(resolve, 1));
        item.custom = { size: stats.size };
        files.push(reportedPath);
      },
      async (item, reportedPath) => {
        await new Promise(resolve => setTimeout(resolve, 1));
        item.custom = { count: item.children.length };
        dirs.push(reportedPath);
      }
    );

    expect(files).to.have.lengthOf(3);
    expect(dirs).to.have.lengthOf(2);
    expect(tree.custom).to.deep.equal({ count: 3 });
    const fileA = tree.children.find(c => c.name === 'a.txt');
    expect(fileA.custom).to.deep.equal({ size: 5 });
  });

  it('returns null for nonexistent paths', async () => {
    const tree = await dirtree.async(path.join(tmpDir, 'missing'));
    expect(tree).to.equal(null);
  });

  it('handles followSymlinks, ancestor cycle detection, and stayInRoot', async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-async-outside-'));
    try {
      fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'secret');
      const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
      fs.symlinkSync(outsideDir, path.join(tmpDir, 'out_link'), dirLinkType);
      fs.symlinkSync(tmpDir, path.join(tmpDir, 'sub', 'loop_link'), dirLinkType);

      // Default followSymlinks: false skips both links
      const defaultTree = await dirtree.async(tmpDir);
      expect(defaultTree.children.map(c => c.name).sort()).to.deep.equal(['a.txt', 'b.md', 'sub']);

      // followSymlinks: true follows outside link but skips ancestor loop
      const followedTree = await dirtree.async(tmpDir, { followSymlinks: true });
      const outNode = followedTree.children.find(c => c.name === 'out_link');
      expect(outNode).to.exist;
      expect(outNode.isSymbolicLink).to.equal(true);
      const subNode = followedTree.children.find(c => c.name === 'sub');
      expect(subNode.children.map(c => c.name)).to.deep.equal(['c.txt']);

      // stayInRoot: true skips outside link
      const confinedTree = await dirtree.async(tmpDir, { followSymlinks: true, stayInRoot: true });
      expect(confinedTree.children.find(c => c.name === 'out_link')).to.equal(undefined);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('skips EACCES/ENOENT/ENOTDIR/EBUSY readdir errors and rejects unexpected errors like EMFILE', async () => {
    const subDir = path.join(tmpDir, 'sub');
    const resolvedSub = path.resolve(subDir);
    const originalReaddir = fs.promises.readdir;

    for (const code of ['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'EBUSY']) {
      fs.promises.readdir = async function (dirPath, ...args) {
        if (path.resolve(dirPath) === resolvedSub) {
          const err = new Error(`Simulated ${code}`);
          err.code = code;
          throw err;
        }
        return originalReaddir.apply(this, [dirPath, ...args]);
      };
      try {
        const tree = await dirtree.async(tmpDir);
        expect(tree.children.map(c => c.name).sort()).to.deep.equal(['a.txt', 'b.md']);
      } finally {
        fs.promises.readdir = originalReaddir;
      }
    }

    fs.promises.readdir = async function (dirPath, ...args) {
      if (path.resolve(dirPath) === resolvedSub) {
        const err = new Error('Too many open files');
        err.code = 'EMFILE';
        throw err;
      }
      return originalReaddir.apply(this, [dirPath, ...args]);
    };
    try {
      let caught = null;
      try {
        await dirtree.async(tmpDir);
      } catch (err) {
        caught = err;
      }
      expect(caught).to.be.an('error');
      expect(caught.code).to.equal('EMFILE');
    } finally {
      fs.promises.readdir = originalReaddir;
    }
  });

  it('propagates throws and rejected promises from onEachFile, onEachDirectory, and onError', async () => {
    const fileBoom = new Error('file cb boom');
    const dirBoom = new Error('dir cb boom');
    const errBoom = new Error('onError cb boom');

    async function expectReject(promise, expected) {
      let caught = null;
      try {
        await promise;
      } catch (err) {
        caught = err;
      }
      expect(caught).to.equal(expected);
    }

    await expectReject(dirtree.async(tmpDir, null, () => { throw fileBoom; }), fileBoom);
    await expectReject(dirtree.async(tmpDir, null, async () => { throw fileBoom; }), fileBoom);
    await expectReject(dirtree.async(tmpDir, null, null, () => { throw dirBoom; }), dirBoom);
    await expectReject(dirtree.async(tmpDir, null, null, async () => { throw dirBoom; }), dirBoom);
    await expectReject(
      dirtree.async(path.join(tmpDir, 'missing'), { onError: () => { throw errBoom; } }),
      errBoom
    );
    await expectReject(
      dirtree.async(path.join(tmpDir, 'missing'), { onError: async () => { throw errBoom; } }),
      errBoom
    );

    const subDir = path.join(tmpDir, 'sub');
    const resolvedSub = path.resolve(subDir);
    const originalReaddir = fs.promises.readdir;
    fs.promises.readdir = async function (dirPath, ...args) {
      if (path.resolve(dirPath) === resolvedSub) {
        const err = new Error('Simulated EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return originalReaddir.apply(this, [dirPath, ...args]);
    };
    try {
      await expectReject(
        dirtree.async(tmpDir, { onError: async () => { throw errBoom; } }),
        errBoom
      );
    } finally {
      fs.promises.readdir = originalReaddir;
    }
  });

  it('anchors relative paths to the cwd at invocation time even if cwd changes before await', async () => {
    const dirOne = path.join(tmpDir, 'cwd_one');
    const dirTwo = path.join(tmpDir, 'cwd_two');
    fs.mkdirSync(path.join(dirOne, 'tree'), { recursive: true });
    fs.mkdirSync(path.join(dirTwo, 'tree'), { recursive: true });
    fs.writeFileSync(path.join(dirOne, 'tree', 'from_one.txt'), 'one');
    fs.writeFileSync(path.join(dirTwo, 'tree', 'from_two.txt'), 'two');

    const originalCwd = process.cwd();
    try {
      process.chdir(dirOne);
      const pending = dirtree.async('tree', { stayInRoot: true });
      process.chdir(dirTwo);
      const tree = await pending;

      expect(tree).to.be.an('object');
      expect(tree.path).to.equal('tree');
      expect(tree.children.map(c => c.name)).to.deep.equal(['from_one.txt']);
      expect(tree.children[0].path).to.equal(path.join('tree', 'from_one.txt'));
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('anchors Windows drive-rooted paths (including //tree and ///tree) to invocation drive while keeping UNC and drive paths', async () => {
    const originalPlatformDesc = Object.getOwnPropertyDescriptor(process, 'platform');
    const originalCwd = process.cwd;
    const originalLstat = fs.promises.lstat;
    const seen = [];

    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    process.cwd = () => 'D:\\work\\proj';
    fs.promises.lstat = async function (p) {
      seen.push(p);
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    };

    try {
      await dirtree.async('\\tree');
      await dirtree.async('//tree');
      await dirtree.async('///tree');
      await dirtree.async('\\\\server\\share\\tree');
      await dirtree.async('C:\\abs\\tree');
    } finally {
      Object.defineProperty(process, 'platform', originalPlatformDesc);
      process.cwd = originalCwd;
      fs.promises.lstat = originalLstat;
    }

    expect(seen).to.deep.equal([
      'D:\\tree',
      'D://tree',
      'D:///tree',
      '\\\\server\\share\\tree',
      'C:\\abs\\tree',
    ]);
  });

  it('returns null and invokes onError for an empty path, matching sync behavior', async () => {
    const syncErrors = [];
    const asyncErrors = [];
    const syncRes = dirtree('', { onError: (err, p) => syncErrors.push({ code: err.code, path: p }) });
    const asyncRes = await dirtree.async('', { onError: (err, p) => asyncErrors.push({ code: err.code, path: p }) });

    expect(syncRes).to.equal(null);
    expect(asyncRes).to.equal(null);
    expect(asyncErrors).to.deep.equal(syncErrors);
    expect(asyncErrors).to.deep.equal([{ code: 'ENOENT', path: '' }]);
  });

  it('snapshots options at invocation so mutating options.attributes in place stays consistent', async () => {
    const attrs = ['type'];
    const opts = { attributes: attrs };
    const pending = dirtree.async(tmpDir, opts);
    attrs.push('mode');
    opts.attributes = ['size'];
    const tree = await pending;

    expect(tree.type).to.equal('directory');
    expect(tree.mode).to.equal(undefined);
    expect(tree.size).to.equal(undefined);
    const fileA = tree.children.find(c => c.name === 'a.txt');
    expect(fileA.type).to.equal('file');
    expect(fileA.mode).to.equal(undefined);
    expect(fileA.size).to.equal(undefined);
  });

  it('preserves forEach semantics for attributes (e.g. Set) in sync and async', async () => {
    const attrs = new Set(['type', 'size']);
    const syncTree = dirtree(tmpDir, { attributes: attrs });
    const asyncTree = await dirtree.async(tmpDir, { attributes: attrs });

    expect(syncTree.type).to.equal('directory');
    expect(syncTree.size).to.be.a('number');
    expect(asyncTree).to.deep.equal(syncTree);
    const fileA = asyncTree.children.find(c => c.name === 'a.txt');
    expect(fileA.type).to.equal('file');
    expect(fileA.size).to.equal(5);
  });

  it('rejects with TypeError for invalid options', async () => {
    for (const opts of [
      { exclude: 'bad' },
      { extensions: 'bad' },
      { match: 'bad' },
      { sort: 'name' },
      { onError: true },
      { maxEntries: 0 },
    ]) {
      let caught = null;
      try {
        await dirtree.async(tmpDir, opts);
      } catch (err) {
        caught = err;
      }
      expect(caught).to.be.an.instanceOf(TypeError);
    }
  });
});
