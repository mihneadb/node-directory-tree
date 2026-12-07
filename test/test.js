'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const expect = require('chai').expect;
const dirtree = require('../lib/directory-tree');
const testTree = require('./fixture.js');
const testTreeZeroDepth = require('./depth/fixtureZeroDepth.js');
const testTreeFirstDepth = require('./depth/fixtureFirstDepth.js');
const testTreeSecondDepth = require('./depth/fixtureSecondDepth.js');
const excludeTree = require('./fixtureExclude');
const excludeTree2 = require('./fixtureMultipleExclude');


describe('directoryTree', () => {

  it('should not crash with empty options', () => {
    const tree = dirtree('./test/test_data');
    expect(tree).to.be.an('object');
    expect(tree.name).to.equal('test_data');
    expect(tree.children).to.be.an('array').that.is.not.empty;
  });

  it('should list the children in a directory', () => {
    const tree = dirtree('./test/test_data', {extensions:/\.txt$/, followSymlinks: false });

    expect(tree.children.length).to.equal(4);
  });

  it('should execute a callback function for each file with no specified extensions', () => {
    let calls = 0;

    dirtree('./test/test_data', { followSymlinks: false }, function() {
      calls++;
    });

    expect(calls).to.equal(7);
  });

  it('should execute a callback function for each directory', () => {
    let calls = 0;

    dirtree('./test/test_data', { followSymlinks: false }, null, function() {
      calls++;
    });

    expect(calls).to.equal(4);
  });

  it('should execute a callback function for each file with specified extensions', () => {
    let calls = 0;

    dirtree('./test/test_data', {extensions:/\.txt$/, followSymlinks: false }, function() {
      calls++;
    });
    expect(calls).to.equal(6);
  });

  it('should not crash with directories where the user does not have necessary permissions', function () {
    if (process.platform === 'win32' || (typeof process.getuid === 'function' && process.getuid() === 0)) {
      this.skip();
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-perm-'));
    const unreadableDir = path.join(tmpDir, 'no_access');
    fs.mkdirSync(unreadableDir);
    try {
      fs.writeFileSync(path.join(unreadableDir, 'secret.txt'), 'secret');
      fs.writeFileSync(path.join(tmpDir, 'visible.txt'), 'hello');
      fs.chmodSync(unreadableDir, 0o000);

      expect(dirtree(unreadableDir, { extensions: /\.txt$/ })).to.equal(null);

      const tree = dirtree(tmpDir, { extensions: /\.txt$/, attributes: ['size'] });
      expect(tree).to.be.an('object');
      expect(tree.children.map((c) => c.name)).to.deep.equal(['visible.txt']);
      expect(tree.size).to.equal(Buffer.byteLength('hello'));
    } finally {
      fs.chmodSync(unreadableDir, 0o700);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should return the correct exact result', () => {
    const tree = dirtree('./test/test_data', {normalizePath: true, followSymlinks: false, attributes: ['size','type','extension'] });
    expect(tree).to.deep.equal(testTree);
  });

  it('should not swallow exceptions thrown in the callback function', () => {
    const error = new Error('Something happened!');
    expect(() => dirtree('./test/test_data', { extensions: /\.txt$/ }, () => {
      throw error;
    })).to.throw(error);
  })

  it('should exclude the correct folders', () => {
    const tree = dirtree('./test/test_data',{exclude: /another_dir/, normalizePath: true, followSymlinks: false, attributes: ['size','type','extension']});
    expect(tree).to.deep.equal(excludeTree);
  });

  it('should exclude multiple folders', () => {
    const tree = dirtree('./test/test_data', {exclude: [/another_dir/, /some_dir_2/], normalizePath: true, followSymlinks: false, attributes: ['size','type','extension']});
    expect(tree).to.deep.equal(excludeTree2);
  });

  it('should follow non-ancestor symlinks and skip root-pointing symlinks when followSymlinks is true', function () {
    const fixtureTree = dirtree('./test/test_data', {
      normalizePath: true,
      followSymlinks: true,
      attributes: ['size', 'type', 'extension'],
    });
    expect(fixtureTree).to.deep.equal(testTree);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-follow-'));
    try {
      const root = path.join(tmpDir, 'root');
      const targetDir = path.join(tmpDir, 'target_dir');
      fs.mkdirSync(root);
      fs.mkdirSync(targetDir);
      fs.writeFileSync(path.join(root, 'file.txt'), 'hello');
      fs.writeFileSync(path.join(targetDir, 'nested.txt'), 'world!');
      try {
        fs.symlinkSync(path.join(root, 'file.txt'), path.join(root, 'file_link.txt'), 'file');
        fs.symlinkSync(targetDir, path.join(root, 'dir_link'), 'dir');
      } catch (error) {
        if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
          this.skip();
        }
        throw error;
      }

      const tree = dirtree(root, {
        normalizePath: true,
        followSymlinks: true,
        attributes: ['size', 'type', 'extension'],
      });
      expect(tree.children.map((c) => c.name).sort()).to.deep.equal(['dir_link', 'file.txt', 'file_link.txt']);
      const fileLink = tree.children.find((c) => c.name === 'file_link.txt');
      expect(fileLink).to.include({ isSymbolicLink: true, type: 'file', extension: '.txt', size: 5 });
      const dirLink = tree.children.find((c) => c.name === 'dir_link');
      expect(dirLink).to.include({ isSymbolicLink: true, type: 'directory', size: 6 });
      expect(dirLink.children.map((c) => c.name)).to.deep.equal(['nested.txt']);
      expect(tree.size).to.equal(16);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should respect "depth = 0" argument', () => {
    const tree = dirtree('./test/test_data', {depth: 0, normalizePath: true, followSymlinks: false, attributes: ['type','extension'] });
    expect(tree).to.deep.equal(testTreeZeroDepth);
  })

  it('should respect "depth = 1" argument', () => {
    const tree = dirtree('./test/test_data', {depth: 1, normalizePath: true, followSymlinks: false, attributes: ['type','extension'] });
    expect(tree).to.deep.equal(testTreeFirstDepth);
  })

  it('should respect "depth = 2" argument', () => {
    const tree = dirtree('./test/test_data', {depth: 2, normalizePath: true, followSymlinks: false, attributes: ['type','extension'] });
    expect(tree).to.deep.equal(testTreeSecondDepth);
  })

  it('should allow size attribute with depth option and set undefined for depth-limited directories', () => {
    const tree = dirtree('./test/test_data', {depth: 1, normalizePath: true, followSymlinks: false, attributes: ['size', 'type','extension'] });

    expect(tree.children).to.be.an('array');

    const fileNode = tree.children.find(child => child.type === 'file');
    expect(fileNode.size).to.be.a('number');

    const dirNode = tree.children.find(child => child.type === 'directory');
    expect(dirNode.size).to.be.undefined;

    expect(tree.size).to.be.undefined;
  })

  it('should leave size and children undefined for directories at depth 0', () => {
    for (const dir of ['some_dir_2', 'some_dir/another_dir']) {
      const tree = dirtree('./test/test_data/' + dir, { depth: 0, normalizePath: true, attributes: ['size', 'type'] });
      expect(tree.type).to.equal('directory');
      expect(tree.size).to.be.undefined;
      expect(tree.children).to.be.undefined;
    }
  });

  it('should handle depth: 2 with size attribute correctly', () => {
    const tree = dirtree('./test/test_data', {depth: 2, normalizePath: true, followSymlinks: false, attributes: ['size', 'type'] });

    expect(tree.size).to.be.undefined;

    const someDir = tree.children.find(child => child.name === 'some_dir');
    expect(someDir.type).to.equal('directory');

    expect(someDir.children).to.be.an('array');

    const anotherDir = someDir.children.find(child => child.name === 'another_dir');
    expect(anotherDir.type).to.equal('directory');

    expect(anotherDir.children).to.be.undefined;
    expect(anotherDir.size).to.be.undefined;

    expect(someDir.size).to.be.undefined;
  })

  describe('safeReadDirSync error handling', () => {
    let tmpDir;

    function withStubbedReaddirSync(targetPath, errorCode, fn) {
      const originalReaddirSync = fs.readdirSync;
      const resolvedTarget = path.resolve(targetPath);
      fs.readdirSync = function (dirPath, ...args) {
        if (path.resolve(dirPath) === resolvedTarget) {
          const err = new Error(`Simulated ${errorCode}`);
          err.code = errorCode;
          throw err;
        }
        return originalReaddirSync.apply(this, [dirPath, ...args]);
      };
      try {
        return fn();
      } finally {
        fs.readdirSync = originalReaddirSync;
      }
    }

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-test-'));
    });

    afterEach(() => {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        tmpDir = null;
      }
    });

    ['ENOENT', 'ENOTDIR', 'EBUSY'].forEach((code) => {
      it(`should ignore directory when readdirSync fails with ${code}`, () => {
        const racedDir = path.join(tmpDir, 'raced_dir');
        const siblingFile = path.join(tmpDir, 'keep.txt');
        fs.mkdirSync(racedDir);
        fs.writeFileSync(siblingFile, 'hello');

        withStubbedReaddirSync(racedDir, code, () => {
          expect(dirtree(racedDir)).to.equal(null);

          const tree = dirtree(tmpDir, { attributes: ['type'] });
          expect(tree).to.be.an('object');
          expect(tree.children.map(c => c.name)).to.deep.equal(['keep.txt']);
        });
      });
    });

    it('should rethrow unexpected errors from readdirSync (e.g. EMFILE)', () => {
      const failingDir = path.join(tmpDir, 'failing_dir');
      fs.mkdirSync(failingDir);

      withStubbedReaddirSync(failingDir, 'EMFILE', () => {
        let directErr;
        try {
          dirtree(failingDir);
        } catch (err) {
          directErr = err;
        }
        expect(directErr).to.be.an('error');
        expect(directErr.code).to.equal('EMFILE');

        let parentErr;
        try {
          dirtree(tmpDir);
        } catch (err) {
          parentErr = err;
        }
        expect(parentErr).to.be.an('error');
        expect(parentErr.code).to.equal('EMFILE');
      });
    });
  });

  describe('normalizePath with backslashes in filenames (POSIX)', () => {
    let tmpDir;

    beforeEach(function () {
      if (process.platform === 'win32') {
        this.skip();
      }
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-test-'));
    });

    afterEach(() => {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        tmpDir = null;
      }
    });

    it('should list a file and traverse a directory containing backslashes when normalizePath is true', () => {
      const backslashFileName = 'file\\with\\backslash.txt';
      const backslashDirName = 'dir\\with\\backslash';
      const nestedFileName = 'nested.txt';

      fs.writeFileSync(path.join(tmpDir, backslashFileName), 'content');
      fs.mkdirSync(path.join(tmpDir, backslashDirName));
      fs.writeFileSync(path.join(tmpDir, backslashDirName, nestedFileName), 'nested');

      const fileCallbacks = [];
      const dirCallbacks = [];
      const tree = dirtree(
        tmpDir,
        { normalizePath: true, attributes: ['size', 'type', 'extension'] },
        (item, filePath) => {
          fileCallbacks.push({ itemPath: item.path, callbackPath: filePath });
        },
        (item, dirPath) => {
          dirCallbacks.push({ itemPath: item.path, callbackPath: dirPath });
        }
      );

      expect(tree).to.be.an('object');
      const normalizedTmpDir = tmpDir.replace(/\\/g, '/');

      const fileNode = tree.children.find(c => c.name === backslashFileName);
      expect(fileNode).to.exist;
      expect(fileNode.type).to.equal('file');
      expect(fileNode.extension).to.equal('.txt');
      expect(fileNode.path).to.equal(`${normalizedTmpDir}/file/with/backslash.txt`);

      const dirNode = tree.children.find(c => c.name === backslashDirName);
      expect(dirNode).to.exist;
      expect(dirNode.type).to.equal('directory');
      expect(dirNode.path).to.equal(`${normalizedTmpDir}/dir/with/backslash`);
      expect(dirNode.children.map(c => c.name)).to.deep.equal([nestedFileName]);
      expect(dirNode.children[0].path).to.equal(`${normalizedTmpDir}/dir/with/backslash/nested.txt`);

      expect(fileCallbacks).to.have.lengthOf(2);
      fileCallbacks.forEach(({ itemPath, callbackPath }) => {
        expect(callbackPath).to.equal(itemPath);
        expect(callbackPath).to.not.include('\\');
      });

      expect(dirCallbacks).to.have.lengthOf(2);
      dirCallbacks.forEach(({ itemPath, callbackPath }) => {
        expect(callbackPath).to.equal(itemPath);
        expect(callbackPath).to.not.include('\\');
      });
    });

    it('should match exclude against the normalized path when normalizePath is true', () => {
      const keepFileName = 'keep\\file.txt';
      const dropFileName = 'drop\\file.txt';
      fs.writeFileSync(path.join(tmpDir, keepFileName), 'keep');
      fs.writeFileSync(path.join(tmpDir, dropFileName), 'drop');

      const tree = dirtree(tmpDir, {
        normalizePath: true,
        exclude: /drop\/file\.txt$/,
      });

      expect(tree).to.be.an('object');
      expect(tree.children.map(c => c.name)).to.deep.equal([keepFileName]);
    });
  });

  describe('normalizePath callback paths', () => {
    it('should pass normalized reportedPath equal to item.path to file and directory callbacks', () => {
      const rootPath = 'C:\\win_root';
      const subDirPath = path.join(rootPath, 'sub');
      const filePath = path.join(rootPath, 'file.txt');

      const originalLstatSync = fs.lstatSync;
      const originalReaddirSync = fs.readdirSync;

      const fileLstat = { isSymbolicLink: () => false, isFile: () => true, isDirectory: () => false };
      const dirLstat = { isSymbolicLink: () => false, isFile: () => false, isDirectory: () => true };

      const statCalls = [];
      fs.lstatSync = function (p, ...args) {
        if (p === rootPath || p === subDirPath) {
          statCalls.push(p);
          return dirLstat;
        }
        if (p === filePath) {
          statCalls.push(p);
          return fileLstat;
        }
        return originalLstatSync.apply(this, [p, ...args]);
      };
      fs.readdirSync = function (p, ...args) {
        if (p === rootPath) {
          return ['file.txt', 'sub'];
        }
        if (p === subDirPath) {
          return [];
        }
        return originalReaddirSync.apply(this, [p, ...args]);
      };

      const fileCallbacks = [];
      const dirCallbacks = [];
      try {
        dirtree(
          rootPath,
          { normalizePath: true },
          (item, cbPath) => {
            fileCallbacks.push({ itemPath: item.path, callbackPath: cbPath });
          },
          (item, cbPath) => {
            dirCallbacks.push({ itemPath: item.path, callbackPath: cbPath });
          }
        );
      } finally {
        fs.lstatSync = originalLstatSync;
        fs.readdirSync = originalReaddirSync;
      }

      expect(statCalls).to.deep.equal([rootPath, filePath, subDirPath]);
      expect(fileCallbacks).to.deep.equal([
        { itemPath: 'C:/win_root/file.txt', callbackPath: 'C:/win_root/file.txt' },
      ]);
      expect(dirCallbacks).to.deep.equal([
        { itemPath: 'C:/win_root/sub', callbackPath: 'C:/win_root/sub' },
        { itemPath: 'C:/win_root', callbackPath: 'C:/win_root' },
      ]);
    });
  });

  describe('attributes allowlist', () => {
    let tmpDir;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-attrs-'));
      fs.writeFileSync(path.join(tmpDir, 'sample.txt'), 'hello world');
      fs.mkdirSync(path.join(tmpDir, 'sub'));
      fs.writeFileSync(path.join(tmpDir, 'sub', 'nested.txt'), 'nested');
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('should ignore forbidden prototype keys and Stats methods while keeping valid attributes', () => {
      const tree = dirtree(tmpDir, {
        attributes: ['__proto__', 'constructor', 'prototype', 'isFile', 'isDirectory', 'mtime'],
      });

      const fileNode = tree.children.find(child => child.name === 'sample.txt');
      const dirNode = tree.children.find(child => child.name === 'sub');
      expect(fileNode).to.exist;
      expect(dirNode).to.exist;

      [tree, dirNode, fileNode].forEach((node) => {
        expect(Object.getPrototypeOf(node)).to.equal(Object.prototype);
        expect(Object.prototype.hasOwnProperty.call(node, '__proto__')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'constructor')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'prototype')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'isFile')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'isDirectory')).to.equal(false);
        expect(node.isFile).to.equal(undefined);
        expect(node.isDirectory).to.equal(undefined);
        expect(node.mtime).to.be.an.instanceOf(Date);
      });

      expect(({}).polluted).to.equal(undefined);
    });

    it('should silently ignore unknown, non-string, and Object.prototype attributes without clobbering item fields', () => {
      const tree = dirtree(tmpDir, {
        attributes: [
          'nonexistent',
          '',
          'toString',
          'valueOf',
          'hasOwnProperty',
          '_checkModeProperty',
          'isSymbolicLink',
          'path',
          'name',
          'children',
          null,
          undefined,
          123,
          {},
          Symbol('attr'),
        ],
      });

      const fileNode = tree.children.find(child => child.name === 'sample.txt');
      expect(fileNode).to.exist;

      const ignoredKeys = [
        'nonexistent',
        '',
        'toString',
        'valueOf',
        'hasOwnProperty',
        '_checkModeProperty',
        'isSymbolicLink',
        'null',
        'undefined',
        '123',
        '[object Object]',
      ];

      [tree, fileNode].forEach((node) => {
        expect(node.path).to.be.a('string');
        expect(node.name).to.be.a('string');
        ignoredKeys.forEach((key) => {
          expect(Object.prototype.hasOwnProperty.call(node, key)).to.equal(false);
        });
      });

      expect(tree.children).to.be.an('array');
    });

    it('should copy valid Stats data attributes including prototype getters and preserve special attributes', () => {
      const dateAttrs = ['mtime', 'ctime', 'atime', 'birthtime'];
      const numericAttrs = [
        'mode',
        'uid',
        'gid',
        'size',
        'ino',
        'dev',
        'nlink',
        'atimeMs',
        'mtimeMs',
        'ctimeMs',
        'birthtimeMs',
      ];
      const optionalPlatformAttrs = ['blksize', 'blocks'];
      const tree = dirtree(tmpDir, {
        attributes: [...dateAttrs, ...numericAttrs, ...optionalPlatformAttrs, 'type', 'extension'],
      });

      const fileNode = tree.children.find(child => child.name === 'sample.txt');
      expect(fileNode).to.exist;

      [tree, fileNode].forEach((node) => {
        dateAttrs.forEach((attr) => {
          expect(node[attr]).to.be.an.instanceOf(Date);
        });
        numericAttrs.forEach((attr) => {
          expect(node[attr]).to.be.a('number');
        });
        optionalPlatformAttrs.forEach((attr) => {
          expect(Object.prototype.hasOwnProperty.call(node, attr)).to.equal(true);
        });
      });

      expect(fileNode.type).to.equal('file');
      expect(fileNode.extension).to.equal('.txt');
      expect(fileNode.size).to.equal(Buffer.byteLength('hello world'));

      expect(tree.type).to.equal('directory');
      expect(Object.prototype.hasOwnProperty.call(tree, 'extension')).to.equal(false);
      expect(tree.size).to.equal(Buffer.byteLength('hello world') + Buffer.byteLength('nested'));
    });

    it('should not leak methods or mutate prototype via CLI --attributes', () => {
      const cliPath = path.join(__dirname, '..', 'bin', 'index.js');
      const output = childProcess.execFileSync(
        process.execPath,
        [
          cliPath,
          tmpDir,
          '--attributes',
          '__proto__,constructor,prototype,isFile,isDirectory,nonexistent,path,mtime,type,extension',
        ],
        { encoding: 'utf8' }
      );

      const parsed = JSON.parse(output);
      const fileNode = parsed.children.find(child => child.name === 'sample.txt');
      expect(fileNode).to.exist;

      [parsed, fileNode].forEach((node) => {
        expect(Object.getPrototypeOf(node)).to.equal(Object.prototype);
        expect(node.path).to.be.a('string');
        expect(node.mtime).to.be.a('string');
        expect(Object.prototype.hasOwnProperty.call(node, '__proto__')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'constructor')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'prototype')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'isFile')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'isDirectory')).to.equal(false);
        expect(Object.prototype.hasOwnProperty.call(node, 'nonexistent')).to.equal(false);
      });

      expect(parsed.type).to.equal('directory');
      expect(fileNode.type).to.equal('file');
      expect(fileNode.extension).to.equal('.txt');
      expect(({}).polluted).to.equal(undefined);
    });
  });

  describe('regex handling', () => {
    let tmpDir;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-regex-'));
    });

    afterEach(() => {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        tmpDir = null;
      }
    });

    it('should apply global (/g) exclude RegExp consistently across many files without mutating lastIndex', () => {
      for (let i = 1; i <= 6; i++) {
        fs.writeFileSync(path.join(tmpDir, `skip-${i}.txt`), 'x');
        fs.writeFileSync(path.join(tmpDir, `drop-${i}.txt`), 'x');
      }
      fs.writeFileSync(path.join(tmpDir, 'keep-1.txt'), 'x');
      fs.writeFileSync(path.join(tmpDir, 'keep-2.txt'), 'x');

      const singleRe = /skip-/g;
      singleRe.lastIndex = 5;
      const singleTree = dirtree(tmpDir, { exclude: singleRe });
      const singleNames = singleTree.children.map(c => c.name).sort();
      expect(singleNames.filter(n => n.startsWith('skip-'))).to.deep.equal([]);
      expect(singleNames).to.include('keep-1.txt');
      expect(singleNames).to.include('keep-2.txt');
      expect(singleRe.lastIndex).to.equal(5);

      const re1 = /skip-/g;
      const re2 = /drop-/g;
      re1.lastIndex = 4;
      re2.lastIndex = 3;
      const arrayTree = dirtree(tmpDir, { exclude: [re1, re2] });
      expect(arrayTree.children.map(c => c.name).sort()).to.deep.equal(['keep-1.txt', 'keep-2.txt']);
      expect(re1.lastIndex).to.equal(4);
      expect(re2.lastIndex).to.equal(3);
    });

    it('should apply sticky (/y) exclude RegExp consistently across many files and preserve sticky semantics', () => {
      for (let i = 1; i <= 6; i++) {
        fs.writeFileSync(path.join(tmpDir, `skip-${i}.txt`), 'x');
      }
      fs.writeFileSync(path.join(tmpDir, 'keep-1.txt'), 'x');
      fs.writeFileSync(path.join(tmpDir, 'keep-2.txt'), 'x');

      const stickyMatch = /.*skip-/y;
      stickyMatch.lastIndex = 3;
      const tree = dirtree(tmpDir, { exclude: stickyMatch });
      expect(tree.children.map(c => c.name).sort()).to.deep.equal(['keep-1.txt', 'keep-2.txt']);
      expect(stickyMatch.lastIndex).to.equal(3);

      const stickyAnchored = /skip-/y;
      const anchoredTree = dirtree(tmpDir, { exclude: stickyAnchored });
      expect(anchoredTree.children).to.have.lengthOf(8);
    });

    it('should apply global (/g) and sticky (/y) extensions RegExp consistently across many files', () => {
      const txtFiles = ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt'];
      txtFiles.forEach(name => fs.writeFileSync(path.join(tmpDir, name), 'x'));
      fs.writeFileSync(path.join(tmpDir, 'note.md'), 'x');

      const globalExt = /\.txt$/g;
      globalExt.lastIndex = 2;
      const globalTree = dirtree(tmpDir, { extensions: globalExt });
      expect(globalTree.children.map(c => c.name).sort()).to.deep.equal(txtFiles);
      expect(globalExt.lastIndex).to.equal(2);

      const stickyExt = /\.txt$/y;
      stickyExt.lastIndex = 2;
      const stickyTree = dirtree(tmpDir, { extensions: stickyExt });
      expect(stickyTree.children.map(c => c.name).sort()).to.deep.equal(txtFiles);
      expect(stickyExt.lastIndex).to.equal(2);
    });

    it('should accept cross-realm RegExp instances for exclude and extensions', () => {
      for (let i = 1; i <= 4; i++) {
        fs.writeFileSync(path.join(tmpDir, `skip-${i}.txt`), 'x');
        fs.writeFileSync(path.join(tmpDir, `keep-${i}.txt`), 'x');
      }
      fs.writeFileSync(path.join(tmpDir, 'keep-1.md'), 'x');

      const crossExclude = vm.runInNewContext('/skip-/');
      const tree1 = dirtree(tmpDir, { exclude: crossExclude });
      expect(tree1.children.map(c => c.name).sort()).to.deep.equal([
        'keep-1.md',
        'keep-1.txt',
        'keep-2.txt',
        'keep-3.txt',
        'keep-4.txt',
      ]);

      const crossExcludeGlobal = vm.runInNewContext('/skip-/g');
      const crossExtGlobal = vm.runInNewContext('/\\.txt$/g');
      const tree2 = dirtree(tmpDir, {
        exclude: [crossExcludeGlobal],
        extensions: crossExtGlobal,
      });
      expect(tree2.children.map(c => c.name).sort()).to.deep.equal([
        'keep-1.txt',
        'keep-2.txt',
        'keep-3.txt',
        'keep-4.txt',
      ]);
    });

    it('should give identical results when reusing the same /g RegExp across two calls', () => {
      const skipFile = path.join(tmpDir, 'skip-1.txt');
      fs.writeFileSync(skipFile, 'x');
      fs.writeFileSync(path.join(tmpDir, 'keep-1.txt'), 'x');

      const excludeRe = /skip-/g;
      expect(dirtree(skipFile, { exclude: excludeRe })).to.equal(null);
      expect(dirtree(skipFile, { exclude: excludeRe })).to.equal(null);

      const tree1 = dirtree(tmpDir, { exclude: excludeRe });
      const tree2 = dirtree(tmpDir, { exclude: excludeRe });
      expect(tree1.children.map(c => c.name)).to.deep.equal(['keep-1.txt']);
      expect(tree2.children.map(c => c.name)).to.deep.equal(['keep-1.txt']);
      expect(excludeRe.lastIndex).to.equal(0);

      const singleTxtDir = path.join(tmpDir, 'single');
      fs.mkdirSync(singleTxtDir);
      fs.writeFileSync(path.join(singleTxtDir, 'only.txt'), 'x');
      const extRe = /\.txt$/g;
      expect(dirtree(singleTxtDir, { extensions: extRe }).children.map(c => c.name)).to.deep.equal(['only.txt']);
      expect(dirtree(singleTxtDir, { extensions: extRe }).children.map(c => c.name)).to.deep.equal(['only.txt']);
      expect(extRe.lastIndex).to.equal(0);
    });

    it('should throw TypeError naming the option for invalid exclude values at call time', () => {
      fs.writeFileSync(path.join(tmpDir, 'file.txt'), 'x');
      const missingPath = path.join(tmpDir, 'does-not-exist');
      const invalidValues = [
        'skip',
        123,
        true,
        {},
        ['skip'],
        [/skip/, 'drop'],
        [/skip/, null],
        [/skip/, undefined],
        [/skip/, false],
        new Array(1),
      ];

      invalidValues.forEach((value) => {
        expect(() => dirtree(tmpDir, { exclude: value })).to.throw(TypeError, /exclude/);
        expect(() => dirtree(missingPath, { exclude: value })).to.throw(TypeError, /exclude/);
      });
    });

    it('should throw TypeError naming the option for invalid extensions values at call time', () => {
      fs.writeFileSync(path.join(tmpDir, 'file.txt'), 'x');
      const emptyDir = path.join(tmpDir, 'empty');
      fs.mkdirSync(emptyDir);
      const missingPath = path.join(tmpDir, 'does-not-exist');
      const invalidValues = [
        '.txt',
        123,
        true,
        {},
        [/\.txt$/],
      ];

      invalidValues.forEach((value) => {
        expect(() => dirtree(tmpDir, { extensions: value })).to.throw(TypeError, /extensions/);
        expect(() => dirtree(emptyDir, { extensions: value })).to.throw(TypeError, /extensions/);
        expect(() => dirtree(missingPath, { extensions: value })).to.throw(TypeError, /extensions/);
      });
    });

    it('should ignore falsy values and empty exclude array', () => {
      fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'x');
      fs.writeFileSync(path.join(tmpDir, 'b.md'), 'x');

      [undefined, null, false, '', 0, NaN].forEach((ignored) => {
        const tree = dirtree(tmpDir, { exclude: ignored, extensions: ignored });
        expect(tree.children.map(c => c.name).sort()).to.deep.equal(['a.txt', 'b.md']);
      });

      const emptyExcludeTree = dirtree(tmpDir, { exclude: [] });
      expect(emptyExcludeTree.children.map(c => c.name).sort()).to.deep.equal(['a.txt', 'b.md']);
    });
  });

  it('reads current attributes and normalizePath after a callback changes them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-callback-'));
    try {
      for (const prefix of ['a', 'b']) {
        const name = process.platform === 'win32' ? prefix + '.txt' : prefix + '\\file.txt';
        fs.writeFileSync(path.join(dir, name), 'data');
      }
      const paths = fs.readdirSync(dir).map(name => path.join(dir, name));
      const options = { attributes: ['extension'], normalizePath: false };
      const seen = [];
      const tree = dirtree(dir, options, (item, reportedPath, stats) => {
        seen.push([reportedPath, stats.size]);
        options.attributes = ['size', 'type'];
        options.normalizePath = true;
      });

      expect(seen).to.deep.equal([[paths[0], 4], [paths[1].replace(/\\/g, '/'), 4]]);
      expect(tree.children[0]).to.have.property('extension', '.txt');
      expect(tree.children[0]).to.not.have.property('size');
      expect(tree.children[1]).to.include({ size: 4, type: 'file' });
      expect(tree.children[1]).to.not.have.property('extension');
      expect(tree).to.have.property('type', 'directory');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('withFileTypes traversal', () => {
    let tmpDir;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-dirent-'));
      fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'a');
      fs.writeFileSync(path.join(tmpDir, 'unknown.txt'), 'u');
      fs.mkdirSync(path.join(tmpDir, 'sub'));
      fs.writeFileSync(path.join(tmpDir, 'sub', 'b.txt'), 'b');
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('uses Dirents after probing each directory and stats unknown entries', () => {
      const origLstat = fs.lstatSync;
      const origReaddir = fs.readdirSync;
      const lstatPaths = [];
      const firstChild = path.join(tmpDir, origReaddir(tmpDir)[0]);
      const probes = [tmpDir, firstChild, path.join(tmpDir, 'sub', 'b.txt')];

      fs.lstatSync = function (p, ...args) {
        lstatPaths.push(p);
        return origLstat.call(this, p, ...args);
      };

      try {
        const baseline = dirtree(tmpDir, { attributes: ['type', 'extension'] });
        expect(lstatPaths).to.deep.equal(probes);

        lstatPaths.length = 0;
        fs.readdirSync = function (p, opts) {
          const entries = origReaddir.call(this, p, opts);
          if (opts && opts.withFileTypes && p === tmpDir) {
            return entries.map((entry) => entry.name === 'unknown.txt'
              ? { name: entry.name, isFile: () => false, isDirectory: () => false }
              : entry);
          }
          return entries;
        };

        const withUnknown = dirtree(tmpDir, { attributes: ['type', 'extension'] });
        expect(withUnknown).to.deep.equal(baseline);
        expect(lstatPaths).to.have.members([...probes, path.join(tmpDir, 'unknown.txt')]);
      } finally {
        fs.lstatSync = origLstat;
        fs.readdirSync = origReaddir;
      }
    });

    it('stats joined children when the root traverses a symlink and ..', function () {
      if (process.platform === 'win32') this.skip();
      const other = path.join(tmpDir, 'other');
      const target = path.join(other, 'zz-target');
      const link = path.join(tmpDir, 'link');
      fs.mkdirSync(other);
      fs.mkdirSync(target);
      fs.symlinkSync(target, link, 'dir');
      fs.writeFileSync(path.join(other, 'sub'), 'file');
      fs.writeFileSync(path.join(other, 'z-missing.txt'), 'file');
      const input = link + path.sep + '..';

      const tree = dirtree(input, { attributes: ['type'], followSymlinks: false });
      expect(tree.children.map(child => [child.name, child.type])).to.deep.equal([
        ['sub', 'directory'],
      ]);
      expect(tree.children[0].children.map(child => child.name)).to.deep.equal(['b.txt']);

      const confined = dirtree(input, { attributes: ['type'], followSymlinks: false, stayInRoot: true });
      expect(confined.children.find(child => child.name === 'sub').type).to.equal('file');
      expect(confined.children.find(child => child.name === 'z-missing.txt').type).to.equal('file');
    });

    it('skips invalid UTF-8 filenames before applying maxEntries', function () {
      if (process.platform === 'win32') this.skip();
      const rawPath = Buffer.concat([Buffer.from(tmpDir + path.sep), Buffer.from([0xff])]);
      fs.writeFileSync(rawPath, 'file');
      try {
        const tree = dirtree(tmpDir, { maxEntries: 4 });
        expect(tree.children.map(child => child.name).sort()).to.deep.equal(['a.txt', 'sub', 'unknown.txt']);
        expect(tree).to.not.have.property('truncated');
      } finally {
        fs.unlinkSync(rawPath);
      }
    });

    it('skips children of a readable directory without search permission', function () {
      if (process.platform === 'win32' || process.getuid() === 0) this.skip();
      fs.chmodSync(tmpDir, 0o400);
      try {
        expect(fs.readdirSync(tmpDir)).to.include('a.txt');
        expect(dirtree(tmpDir, { maxEntries: 1 }).children).to.deep.equal([]);
      } finally {
        fs.chmodSync(tmpDir, 0o700);
      }
    });

    it('keeps surviving siblings when a typed directory read fails with ENOENT', () => {
      const { readdirSync } = fs;
      const missing = path.join(tmpDir, 'unknown.txt');
      let failed = false;
      fs.readdirSync = (entry, opts) => {
        if (entry === tmpDir && opts && opts.withFileTypes && !failed) {
          fs.unlinkSync(missing);
          failed = true;
          throw Object.assign(new Error('entry vanished'), { code: 'ENOENT' });
        }
        return readdirSync(entry, opts);
      };
      try {
        const tree = dirtree(tmpDir);
        expect(failed).to.equal(true);
        expect(tree.children.map(child => child.name).sort()).to.deep.equal(['a.txt', 'sub']);
        const sub = tree.children.find(child => child.name === 'sub');
        expect(sub.children.map(child => child.name)).to.deep.equal(['b.txt']);
      } finally {
        fs.readdirSync = readdirSync;
      }
    });

    it('skips overlong child paths before applying maxEntries', function () {
      if (process.platform === 'win32') this.skip();
      const limit = process.platform === 'darwin' ? 1024 : 4096;
      let parent = tmpDir;
      try {
        while (Buffer.byteLength(parent) < limit - 40) {
          const length = Math.min(200, limit - 32 - Buffer.byteLength(parent));
          parent = path.join(parent, 'd'.repeat(length));
          fs.mkdirSync(parent);
        }
      } catch (_e) {
        this.skip();
      }

      const shortRoot = path.join(tmpDir, 'short');
      const files = path.join(shortRoot, 'files');
      const longName = '界'.repeat(20);
      fs.mkdirSync(files, { recursive: true });
      fs.writeFileSync(path.join(files, 'a'), '');
      fs.writeFileSync(path.join(files, longName), '');
      fs.symlinkSync(shortRoot, path.join(parent, 'link'), 'dir');

      const dir = path.join(parent, 'link', 'files');
      let shortName = 'a';
      for (let code = 98; fs.readdirSync(dir)[0] !== shortName && code <= 122; code++) {
        fs.unlinkSync(path.join(files, shortName));
        shortName = String.fromCharCode(code);
        fs.writeFileSync(path.join(files, shortName), '');
      }
      if (fs.readdirSync(dir)[0] !== shortName) this.skip();

      const shortPath = path.join(dir, shortName);
      expect(fs.readdirSync(dir)).to.deep.equal([shortName, longName]);
      expect(() => fs.lstatSync(path.join(dir, longName))).to.throw().with.property('code', 'ENAMETOOLONG');
      const expected = { path: dir, name: 'files', children: [{ path: shortPath, name: shortName }] };
      expect([dirtree(dir), dirtree(dir, { maxEntries: 1 })]).to.deep.equal([expected, expected]);
    });

    for (const [option, makeFilter] of [['exclude', () => /^$/], ['extensions', () => /\.txt$/]]) {
      it('reads current attributes when ' + option + ' lastIndex is coerced', () => {
        const filter = makeFilter();
        const options = { attributes: ['type'], [option]: filter };
        filter.lastIndex = {
          valueOf() {
            options.attributes = ['size'];
            return 0;
          },
        };
        const tree = dirtree(tmpDir, options);
        expect(tree.children.filter(child => !child.children).map(child => child.size)).to.deep.equal([1, 1]);
        expect(tree).to.have.property('size', 3);
      });
    }

    it('reads current attributes when a custom filter changes them without callbacks', () => {
      const options = { attributes: ['type'], extensions: /\.txt$/ };
      options.extensions.test = () => {
        options.attributes = ['size'];
        return true;
      };
      const tree = dirtree(tmpDir, options);
      expect(tree.children.filter(child => !child.children).map(child => child.size)).to.deep.equal([1, 1]);
      expect(tree).to.have.property('size', 3);
    });
  });

});
