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
const symlinkTree = require('./fixtureSymlink');


describe('directoryTree', () => {

  it('should not crash with empty options', () => {
    const tree = dirtree('./test/test_data');
    expect(tree).to.be.an('object');
    expect(tree.name).to.equal('test_data');
    expect(tree.children).to.be.an('array').that.is.not.empty;
  });

  it('should return an Object', () => {
    const tree = dirtree('./test/test_data', {extensions:/\.txt$/, followSymlinks: false });
    expect(tree).to.be.an('object');
  });

  it('should list the children in a directory', () => {
    const tree = dirtree('./test/test_data', {extensions:/\.txt$/, followSymlinks: false });

    // 4 including the empty `some_dir_2`.
    expect(tree.children.length).to.equal(4);
  });

  it('should execute a callback function for each file with no specified extensions', () => {
    const number_of_files =  7;
    let callback_executed_times = 0;

    dirtree('./test/test_data', { followSymlinks: false }, function() {
      callback_executed_times++;
    });

    expect(callback_executed_times).to.equal(number_of_files);
  });

  it('should execute a callback function for each directory', () => {
    const number_of_directories = 4;
    let callback_executed_times = 0;

    dirtree('./test/test_data', { followSymlinks: false }, null, function() {
      callback_executed_times++;
    });

    expect(callback_executed_times).to.equal(number_of_directories);
  });

  it('should execute a callback function for each file with specified extensions', () => {
    const number_of_files =  6;
    let callback_executed_times = 0;

    dirtree('./test/test_data', {extensions:/\.txt$/, followSymlinks: false }, function() {
      callback_executed_times++;
    });
    expect(callback_executed_times).to.equal(number_of_files);
  });

  it('should display the size of a directory (summing up the children)', () => {
    const tree = dirtree('./test/test_data', {extensions:/\.txt$/, attributes: ['size']});
    expect(tree.size).to.be.above(11000);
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
    const badFunction = function () {
      dirtree('./test/test_data', {extensions:/\.txt$/}, function() {
        throw error;
      });
    }
    expect(badFunction).to.throw(error);
  })

  it('should exclude the correct folders', () => {
    const tree = dirtree('./test/test_data',{exclude: /another_dir/, normalizePath: true, followSymlinks: false, attributes: ['size','type','extension']});
    expect(tree).to.deep.equal(excludeTree);
  });

  it('should exclude multiple folders', () => {
    const tree = dirtree('./test/test_data', {exclude: [/another_dir/, /some_dir_2/], normalizePath: true, followSymlinks: false, attributes: ['size','type','extension']});
    expect(tree).to.deep.equal(excludeTree2);

  });

  it('should include attributes', () => {
    const tree = dirtree('./test/test_data', { attributes: ['mtime', 'ctime', 'type'], followSymlinks: false });
    const files = tree.children.filter((child) => child.type === 'file');
    expect(files.length).to.be.greaterThan(0);
    files.forEach((child) => {
      expect(child).to.have.property('mtime');
      expect(child).to.have.property('ctime');
    });
  });

  it('should follow symlinks', () => {
    const tree = dirtree('./test/test_data', {normalizePath: true, followSymlinks: true, attributes: ['size','type','extension'] });
    expect(tree).to.deep.equal(symlinkTree);
  })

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

    // Should not throw an error
    expect(tree).to.exist;
    expect(tree.children).to.be.an('array');

    // Files should have numeric size
    const fileNode = tree.children.find(child => child.type === 'file');
    expect(fileNode, 'test data should contain at least one file').to.exist;
    expect(fileNode.size).to.be.a('number');

    // Depth-limited directories should have size as undefined
    const dirNode = tree.children.find(child => child.type === 'directory');
    expect(dirNode, 'test data should contain at least one directory').to.exist;
    expect(dirNode.size).to.be.undefined;

    // Root directory should also have undefined size (propagation)
    expect(tree.size).to.be.undefined;
  })

  it('should handle empty directory with depth and size attributes', () => {
    const tree = dirtree('./test/test_data/some_dir_2', {depth: 0, normalizePath: true, attributes: ['size', 'type'] });

    // Empty directory at depth limit should have undefined size
    expect(tree).to.exist;
    expect(tree.type).to.equal('directory');
    expect(tree.size).to.be.undefined;
    expect(tree.children).to.be.undefined;
  })

  it('should calculate sizes correctly for directory with only files at depth limit', () => {
    const tree = dirtree('./test/test_data/some_dir/another_dir', {depth: 0, normalizePath: true, attributes: ['size', 'type'] });

    // Directory at depth 0 (no children traversed) should have undefined size
    expect(tree).to.exist;
    expect(tree.type).to.equal('directory');
    expect(tree.size).to.be.undefined;
  })

  it('should handle depth: 2 with size attribute correctly', () => {
    const tree = dirtree('./test/test_data', {depth: 2, normalizePath: true, followSymlinks: false, attributes: ['size', 'type'] });

    // Root should have undefined size (contains depth-limited directories)
    expect(tree.size).to.be.undefined;

    // some_dir should be present
    const someDir = tree.children.find(child => child.name === 'some_dir');
    expect(someDir).to.exist;
    expect(someDir.type).to.equal('directory');

    // some_dir should have children (depth 2 allows it)
    expect(someDir.children).to.be.an('array');

    // another_dir inside some_dir should be at depth limit
    const anotherDir = someDir.children.find(child => child.name === 'another_dir');
    expect(anotherDir).to.exist;
    expect(anotherDir.type).to.equal('directory');

    // another_dir is at depth limit (depth 2), so no children property
    expect(anotherDir.children).to.be.undefined;
    expect(anotherDir.size).to.be.undefined;

    // Therefore some_dir also has undefined size (child has undefined)
    expect(someDir.size).to.be.undefined;
  })

  it('should maintain backward compatibility: size without depth works as before', () => {
    const tree = dirtree('./test/test_data', {normalizePath: true, followSymlinks: false, attributes: ['size', 'type'] });

    // Without depth limit, all sizes should be numbers
    expect(tree.size).to.be.a('number');
    expect(tree.size).to.be.greaterThan(0);

    // Check that directories have numeric sizes
    const someDir = tree.children.find(child => child.name === 'some_dir' && child.type === 'directory');
    expect(someDir).to.exist;
    expect(someDir.size).to.be.a('number');
    expect(someDir.size).to.be.greaterThan(0);

    // Check that files have numeric sizes
    const fileNode = tree.children.find(child => child.type === 'file');
    expect(fileNode).to.exist;
    expect(fileNode.size).to.be.a('number');
    expect(fileNode.size).to.be.greaterThan(0);

    // Verify nested directory also has numeric size
    expect(someDir.children).to.be.an('array');
    const anotherDir = someDir.children.find(child => child.name === 'another_dir');
    expect(anotherDir).to.exist;
    expect(anotherDir.size).to.be.a('number');
    expect(anotherDir.size).to.be.greaterThan(0);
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

});
