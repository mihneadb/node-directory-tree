'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');

describe('onError option', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-onerror-'));
    fs.writeFileSync(path.join(tmpDir, 'ok.txt'), 'ok');
    fs.mkdirSync(path.join(tmpDir, 'sub'));
    fs.writeFileSync(path.join(tmpDir, 'sub', 'inside.txt'), 'inside');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('calls onError when the root path does not exist', () => {
    const missing = path.join(tmpDir, 'does-not-exist');
    const errors = [];
    const tree = dirtree(missing, {
      onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
    });

    expect(tree).to.equal(null);
    expect(errors).to.deep.equal([{ code: 'ENOENT', path: missing }]);
  });

  it('calls onError with normalized path when normalizePath is true', () => {
    const missing = path.join(tmpDir, 'missing');
    const errors = [];
    dirtree(missing, {
      normalizePath: true,
      onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
    });

    expect(errors).to.have.lengthOf(1);
    expect(errors[0].code).to.equal('ENOENT');
    expect(errors[0].path).to.equal(missing.replace(/\\/g, '/'));
  });

  it('calls onError for skipped readdirSync errors (EACCES, EPERM, ENOENT, ENOTDIR, EBUSY) and keeps siblings', () => {
    const subDir = path.join(tmpDir, 'sub');
    const resolvedSub = path.resolve(subDir);
    const originalReaddirSync = fs.readdirSync;

    for (const code of ['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'EBUSY']) {
      const errors = [];
      fs.readdirSync = function (dirPath, ...args) {
        if (path.resolve(dirPath) === resolvedSub) {
          const err = new Error(`Simulated ${code}`);
          err.code = code;
          throw err;
        }
        return originalReaddirSync.apply(this, [dirPath, ...args]);
      };

      try {
        const tree = dirtree(tmpDir, {
          onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
        });
        expect(tree.children.map(c => c.name)).to.deep.equal(['ok.txt']);
        expect(errors).to.deep.equal([{ code, path: subDir }]);
      } finally {
        fs.readdirSync = originalReaddirSync;
      }
    }
  });

  it('calls onError for a broken symlink when followSymlinks is true', () => {
    const brokenLink = path.join(tmpDir, 'broken');
    fs.symlinkSync(path.join(tmpDir, 'missing-target'), brokenLink);

    const errors = [];
    const tree = dirtree(tmpDir, {
      followSymlinks: true,
      onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
    });

    expect(tree.children.map(c => c.name).sort()).to.deep.equal(['ok.txt', 'sub']);
    expect(errors).to.deep.equal([{ code: 'ENOENT', path: brokenLink }]);
  });

  it('rethrows unexpected readdirSync errors without invoking onError', () => {
    const subDir = path.join(tmpDir, 'sub');
    const resolvedSub = path.resolve(subDir);
    const originalReaddirSync = fs.readdirSync;
    const errors = [];

    fs.readdirSync = function (dirPath, ...args) {
      if (path.resolve(dirPath) === resolvedSub) {
        const err = new Error('Too many open files');
        err.code = 'EMFILE';
        throw err;
      }
      return originalReaddirSync.apply(this, [dirPath, ...args]);
    };

    try {
      expect(() => dirtree(tmpDir, {
        onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
      })).to.throw(Error, /Too many open files/);
      expect(errors).to.deep.equal([]);
    } finally {
      fs.readdirSync = originalReaddirSync;
    }
  });

  it('propagates exceptions thrown inside onError', () => {
    const boom = new Error('abort walk');
    expect(() => dirtree(path.join(tmpDir, 'missing'), {
      onError: () => { throw boom; },
    })).to.throw(boom);
  });

  it('accepts null and undefined and rejects non-function values with TypeError', () => {
    expect(dirtree(tmpDir, { onError: null })).to.be.an('object');
    expect(dirtree(tmpDir, { onError: undefined })).to.be.an('object');
    for (const bad of [false, true, 0, '', 'log', {}]) {
      expect(() => dirtree(tmpDir, { onError: bad })).to.throw(TypeError, /"onError"/);
    }
  });
});
