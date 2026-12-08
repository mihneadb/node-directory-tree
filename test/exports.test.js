'use strict';

const assert = require('assert');
const { spawnSync } = require('child_process');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

function runNode(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, { NODE_OPTIONS: '' }),
  });
  assert.ifError(result.error);
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
}

describe('package exports', () => {
  it('resolves the main entry via CJS require', () => {
    runNode(['-e', `
      const assert = require('assert');
      const dirTree = require('directory-tree');
      assert.strictEqual(typeof dirTree, 'function');
      assert.strictEqual(typeof dirTree.async, 'function');
      assert.strictEqual(dirTree, require('./lib/directory-tree'));
    `]);
  });

  it('resolves the main entry via ESM default import to the same function', () => {
    runNode(['--input-type=module', '-e', `
      import assert from 'assert';
      import { createRequire } from 'module';
      import path from 'path';
      import dirTree, { async as dirTreeAsync } from 'directory-tree';
      const require = createRequire(path.join(process.cwd(), 'package.json'));
      assert.strictEqual(typeof dirTree, 'function');
      assert.strictEqual(typeof dirTree.async, 'function');
      assert.strictEqual(dirTreeAsync, dirTree.async);
      assert.strictEqual(dirTree, require('./lib/directory-tree'));
    `]);
  });

  it('exports ./package.json', () => {
    runNode(['-e', `
      const assert = require('assert');
      const pkg = require('directory-tree/package.json');
      assert.strictEqual(pkg.name, 'directory-tree');
      assert.deepStrictEqual(pkg, require('./package.json'));
    `]);
  });

  it('rejects unexported subpath imports', () => {
    runNode(['-e', `
      const assert = require('assert');
      assert.throws(
        () => require('directory-tree/lib/directory-tree'),
        { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }
      );
    `]);
  });
});
