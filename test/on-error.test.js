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
    const missing = path.join(tmpDir, 'missing\\nested');
    const errors = [];
    dirtree(missing, {
      normalizePath: true,
      onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
    });

    expect(errors).to.have.lengthOf(1);
    expect(errors[0].code).to.equal('ENOENT');
    expect(errors[0].path).to.not.include('\\');
    expect(errors[0].path).to.equal(missing.replace(/\\/g, '/'));
  });

  it('does not call onError for excluded paths that fail lstatSync', () => {
    const missingExcludedRoot = path.join(tmpDir, 'ignored-missing');
    const errors = [];
    const rootResult = dirtree(missingExcludedRoot, {
      exclude: /ignored-missing/,
      onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
    });
    expect(rootResult).to.equal(null);
    expect(errors).to.deep.equal([]);

    const excludedChild = path.join(tmpDir, 'sub');
    const resolvedExcluded = path.resolve(excludedChild);
    const originalLstatSync = fs.lstatSync;
    fs.lstatSync = function (p, ...args) {
      if (path.resolve(String(p)) === resolvedExcluded) {
        const err = new Error('Simulated EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return originalLstatSync.apply(this, [p, ...args]);
    };
    try {
      const tree = dirtree(tmpDir, {
        exclude: /sub/,
        onError: (err, reportedPath) => errors.push({ code: err.code, path: reportedPath }),
      });
      expect(tree.children.map(c => c.name)).to.deep.equal(['ok.txt']);
      expect(errors).to.deep.equal([]);
    } finally {
      fs.lstatSync = originalLstatSync;
    }
  });

  it('calls onError once when realpath fails for stayInRoot root, confined symlink, or canonical key', () => {
    const originalNative = fs.realpathSync.native;
    const resolvedTmp = path.resolve(tmpDir);

    // 1. Root realpath failure under stayInRoot
    fs.realpathSync.native = function (p, ...args) {
      if (path.resolve(String(p)) === resolvedTmp) {
        const err = new Error('Simulated EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return originalNative.apply(this, [p, ...args]);
    };
    try {
      const rootErrors = [];
      const res = dirtree(tmpDir, {
        stayInRoot: true,
        onError: (err, reportedPath) => rootErrors.push({ code: err.code, path: reportedPath }),
      });
      expect(res).to.equal(null);
      expect(rootErrors).to.deep.equal([{ code: 'EACCES', path: tmpDir }]);
    } finally {
      fs.realpathSync.native = originalNative;
    }

    // 2. Confined symlink realpath failure under stayInRoot + followSymlinks
    const linkPath = path.join(tmpDir, 'dir_link');
    fs.symlinkSync(path.join(tmpDir, 'sub'), linkPath);
    const resolvedLink = path.resolve(linkPath);
    fs.realpathSync.native = function (p, ...args) {
      if (path.resolve(String(p)) === resolvedLink) {
        const err = new Error('Simulated ELOOP');
        err.code = 'ELOOP';
        throw err;
      }
      return originalNative.apply(this, [p, ...args]);
    };
    try {
      const linkErrors = [];
      const tree = dirtree(tmpDir, {
        followSymlinks: true,
        stayInRoot: true,
        onError: (err, reportedPath) => linkErrors.push({ code: err.code, path: reportedPath }),
      });
      expect(tree.children.find(c => c.name === 'dir_link')).to.equal(undefined);
      expect(linkErrors).to.deep.equal([{ code: 'ELOOP', path: linkPath }]);
    } finally {
      fs.realpathSync.native = originalNative;
    }

    // 3. Canonical key realpath failure when statSync returns ino === 0
    const originalStatSync = fs.statSync;
    fs.statSync = function (p, ...args) {
      const s = originalStatSync.apply(this, [p, ...args]);
      if (path.resolve(String(p)) === resolvedLink) {
        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0 });
      }
      return s;
    };
    fs.realpathSync.native = function (p, ...args) {
      if (path.resolve(String(p)) === resolvedLink) {
        const err = new Error('Simulated EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return originalNative.apply(this, [p, ...args]);
    };
    try {
      const keyErrors = [];
      const tree = dirtree(tmpDir, {
        followSymlinks: true,
        onError: (err, reportedPath) => keyErrors.push({ code: err.code, path: reportedPath }),
      });
      expect(tree.children.find(c => c.name === 'dir_link')).to.equal(undefined);
      expect(keyErrors).to.deep.equal([{ code: 'EACCES', path: linkPath }]);
    } finally {
      fs.statSync = originalStatSync;
      fs.realpathSync.native = originalNative;
    }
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
