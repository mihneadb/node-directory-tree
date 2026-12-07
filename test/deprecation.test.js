'use strict';

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function runNode(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { NODE_OPTIONS: '', NODE_NO_WARNINGS: '' }),
  });
  assert.ifError(result.error);
  return result;
}

function run(source, args = []) {
  return runNode(['-e', source, '--', ...args]);
}

const loadTree = "const tree = require('./lib/directory-tree'); const root = process.argv[1];";

function expectWarnings(result, ...codes) {
  const warnings = result.stderr.match(/^.*\[DIRTREE_DEP\d+\].*$/gm) || [];
  assert.deepStrictEqual(warnings.map(line => {
    const match = line.match(/\[(DIRTREE_DEP\d+)\] DeprecationWarning: .*MIGRATION\.md/);
    assert.ok(match, line);
    return match[1];
  }).sort(), codes);
}

describe('deprecation warnings', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-deprecation-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function link(context, target, name, type = 'junction') {
    try {
      fs.symlinkSync(path.join(root, target), path.join(root, name), type);
    } catch (error) {
      if (!['EACCES', 'EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error;
      context.skip();
    }
  }

  function walk(source) {
    const result = run(loadTree + source, [root]);
    assert.strictEqual(result.status, 0, result.stderr);
    return result;
  }

  it('emits DEP001 once when an implicit walk follows a directory symlink', function () {
    fs.mkdirSync(path.join(root, 'target'));
    link(this, 'target', 'alias');
    link(this, 'missing', 'dangling');

    expectWarnings(walk(`
      const assert = require('assert');
      assert.ok(tree(root, { followSymlinks: true }).children.find(item => item.name === 'alias'));
      assert.ok(!tree(root, { followSymlinks: false }).children.find(item => item.name === 'alias'));
      tree(root, { depth: 0 });
      tree(root, { exclude: /alias$/ });
      tree(require('path').join(root, 'target'));
    `));
    expectWarnings(walk(`
      const assert = require('assert');
      assert.deepStrictEqual(tree(root), tree(root, { followSymlinks: true }));
      tree(root);
    `), 'DIRTREE_DEP001');
  });

  it('emits DEP001 for a followed file symlink', function () {
    fs.writeFileSync(path.join(root, 'file.txt'), '');
    link(this, 'file.txt', 'alias.txt', 'file');

    expectWarnings(walk("tree(root, { extensions: /\\.js$/ });"));
    expectWarnings(walk("tree(root); tree(root);"), 'DIRTREE_DEP001');
  });

  it('emits DEP002 once when an ancestor symlink is expanded', function () {
    fs.mkdirSync(path.join(root, 'sub'));
    fs.mkdirSync(path.join(root, 'target'));
    link(this, '.', 'sub/back');
    link(this, '.', 'sub/other');
    link(this, 'target', 'sub/alias');

    expectWarnings(walk(`
      tree(root, { followSymlinks: true, depth: 2 });
      tree(root, { followSymlinks: true, exclude: /(?:back|other)$/ });
      tree(root, { followSymlinks: false });
    `));
    for (const entry of ['', 'sub']) {
      expectWarnings(walk(`
        const assert = require('assert');
        const entry = require('path').join(root, '${entry}');
        const options = { followSymlinks: true };
        const result = tree(entry, options);
        const sub = '${entry}' ? result : result.children.find(item => item.name === 'sub');
        const back = sub.children.find(item => item.name === 'back');
        assert.ok(back.children.some(item => item.name === 'target'));
        tree(entry, options);
      `), 'DIRTREE_DEP002');
    }
  });

  it('warns once per thread when used from a worker', function () {
    fs.mkdirSync(path.join(root, 'target'));
    link(this, 'target', 'alias');
    expectWarnings(walk(`
      const { Worker } = require('worker_threads');
      tree(root);
      tree(root);
      const worker = new Worker('const tree = require(' + JSON.stringify(require.resolve('./lib/directory-tree')) + '); tree(' + JSON.stringify(root) + '); tree(' + JSON.stringify(root) + ');', { eval: true });
      worker.on('error', error => { throw error; });
    `), 'DIRTREE_DEP001', 'DIRTREE_DEP001');
  });

  it('writes CLI warnings to stderr while preserving stdout and exit status', function () {
    const input = path.join(root, 'input');
    fs.mkdirSync(input);
    link(this, 'input', 'input/back');
    const cli = ['bin/index.js'];
    for (const [args, status, codes] of [
      [[input], 0, ['DIRTREE_DEP001', 'DIRTREE_DEP002']],
      [[input, '--output', input], 1, ['DIRTREE_DEP001', 'DIRTREE_DEP002']],
    ]) {
      const shown = runNode([...cli, ...args]);
      assert.strictEqual(shown.status, status, shown.stderr);
      for (const flag of ['--no-deprecation', '--throw-deprecation']) {
        const hidden = runNode([flag, ...cli, ...args]);
        assert.strictEqual(hidden.status, status, hidden.stderr);
        assert.strictEqual(hidden.stdout, shown.stdout);
        assert.strictEqual(hidden.stderr, status === 0 ? '' : shown.stderr.split('\n')[0] + '\n');
      }
      expectWarnings(shown, ...codes);
      if (status === 0) {
        assert.deepStrictEqual(JSON.parse(shown.stdout).children[0].children, []);
      }
    }
  });
});
