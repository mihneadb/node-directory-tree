'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { expect } = require('chai');

const repoRoot = path.resolve(__dirname, '..');
const cliBin = path.join(repoRoot, 'bin', 'index.js');
const isRootOrWindows =
  process.platform === 'win32' ||
  (typeof process.getuid === 'function' && process.getuid() === 0);

function runCli(args, cwd = repoRoot) {
  return spawnSync(process.execPath, [cliBin, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function expectCliError(result, pattern) {
  expect(result.status).to.equal(1);
  expect(result.stdout).to.equal('');
  expect(result.stderr).to.match(/^Error: [^\r\n]+\r?\n$/);
  expect(result.stderr.trim()).to.match(pattern);
}

describe('CLI (bin/index.js)', () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-cli-'));
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'hello');
    fs.mkdirSync(path.join(tmpDir, 'sub'));
    fs.writeFileSync(path.join(tmpDir, 'sub', 'b.js'), 'module.exports = 1;\n');
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prints JSON tree for a positional path and exits 0', () => {
    const res = runCli([tmpDir]);
    expect(res.status).to.equal(0);
    expect(res.stderr).to.equal('');

    const parsed = JSON.parse(res.stdout);
    expect(parsed.name).to.equal(path.basename(tmpDir));
    const names = parsed.children.map((c) => c.name).sort();
    expect(names).to.deep.equal(['a.txt', 'sub']);
    const sub = parsed.children.find((c) => c.name === 'sub');
    expect(sub.children.map((c) => c.name)).to.deep.equal(['b.js']);
  });

  it('supports --depth 0, --exclude, --pretty, and --output on valid inputs', () => {
    const outFile = path.join(tmpDir, 'out.json');
    try {
      const depthRes = runCli([tmpDir, '--depth', '0']);
      expect(depthRes.status).to.equal(0);
      expect(depthRes.stderr).to.equal('');
      const depthTree = JSON.parse(depthRes.stdout);
      expect(depthTree.children).to.equal(undefined);

      const outRes = runCli(['--path', tmpDir, '--exclude', 'sub$', '--pretty', '-o', outFile]);
      expect(outRes.status).to.equal(0);
      expect(outRes.stdout).to.equal('');
      expect(outRes.stderr).to.equal('');

      const written = fs.readFileSync(outFile, 'utf8');
      expect(written).to.include('\n  ');
      const parsed = JSON.parse(written);
      expect(parsed.children.map((c) => c.name)).to.deep.equal(['a.txt']);
    } finally {
      fs.rmSync(outFile, { force: true });
    }
  });

  it('supports inline values containing equals signs and leading dashes', () => {
    const outFile = path.join(tmpDir, 'eq=out.json');
    const dashed = path.join(tmpDir, 'x--pretty.txt');
    fs.writeFileSync(dashed, 'x');
    try {
      const res = runCli([
        '--path=' + tmpDir,
        '--depth=1',
        '--exclude=--pretty',
        '--attributes=size,type',
        '--output=' + outFile,
      ]);
      expect(res.status).to.equal(0);
      expect(res.stdout).to.equal('');
      expect(res.stderr).to.equal('');

      const written = fs.readFileSync(outFile, 'utf8');
      expect(written).to.not.include('\n');
      const tree = JSON.parse(written);
      expect(tree.type).to.equal('directory');
      expect(tree.children.find((child) => child.name === 'a.txt').size).to.equal(5);
      expect(tree.children.find((child) => child.name === 'sub').children).to.equal(undefined);
      expect(tree.children.map((child) => child.name)).to.not.include('x--pretty.txt');
    } finally {
      fs.rmSync(dashed, { force: true });
      fs.rmSync(outFile, { force: true });
    }
  });

  it('distinguishes empty, invalid and unexpected inline values', () => {
    for (const arg of ['--depth=', '--depth=-1']) {
      expectCliError(runCli([tmpDir, arg]), /--depth.*non-negative integer/i);
    }
    expectCliError(runCli([tmpDir, '--output=']), /--output requires/i);
    expectCliError(runCli([tmpDir, '--pretty=false']), /unknown value/i);
    expectCliError(runCli([tmpDir, '--follow-symlinks=true']), /unknown value/i);
    expectCliError(runCli([tmpDir, '--unknown=1']), /unknown option/i);
  });

  it('preserves newlines in inline --flag=value arguments', () => {
    expectCliError(runCli([tmpDir, '--depth=0\n1']), /--depth.*non-negative integer/i);

    const excl = runCli([tmpDir, '--exclude=a\nb']);
    expect(excl.status).to.equal(0);
    expect(excl.stderr).to.equal('');
    expect(JSON.parse(excl.stdout).children.map((c) => c.name)).to.include('a.txt');

    if (process.platform !== 'win32') {
      const truncated = path.join(tmpDir, 'out');
      const withNewline = path.join(tmpDir, 'out\nfile.json');
      try {
        const res = runCli([tmpDir, '--output=' + withNewline]);
        expect(res.status).to.equal(0);
        expect(res.stderr).to.equal('');
        expect(fs.existsSync(truncated)).to.equal(false);
        expect(JSON.parse(fs.readFileSync(withNewline, 'utf8')).name).to.equal(path.basename(tmpDir));
      } finally {
        fs.rmSync(truncated, { force: true });
        fs.rmSync(withNewline, { force: true });
      }
    }
  });

  it('rejects trailing junk in long-option tokens while keeping positional paths', () => {
    for (const args of [
      ['--help trailing'],
      [tmpDir, '--pretty foo'],
      ['--pretty foo', tmpDir],
      [tmpDir, '--pretty\nfoo'],
      [tmpDir, '--depth foo', '0'],
    ]) {
      expectCliError(runCli(args), /unknown option/i);
    }
    expectCliError(runCli([tmpDir, '--pretty', 'foo']), /unknown value/i);

    const res = runCli(['--pretty', tmpDir]);
    expect(res.status).to.equal(0);
    expect(res.stderr).to.equal('');
    expect(res.stdout).to.include('\n  ');
    expect(JSON.parse(res.stdout).name).to.equal(path.basename(tmpDir));
  });

  it('consumes dash-prefixed values for pending options without cluster splitting', () => {
    const dashedDir = path.join(tmpDir, '-foo');
    const dashedFile = path.join(tmpDir, '-foo.txt');
    fs.mkdirSync(dashedDir);
    fs.writeFileSync(dashedFile, 'x');
    try {
      const excl = runCli([tmpDir, '-e', '-foo']);
      expect(excl.status).to.equal(0);
      expect(excl.stderr).to.equal('');
      const names = JSON.parse(excl.stdout).children.map((c) => c.name);
      expect(names).to.include('a.txt');
      expect(names).to.not.include('-foo');
      expect(names).to.not.include('-foo.txt');

      const byPath = runCli(['-p', '-foo'], tmpDir);
      expect(byPath.status).to.equal(0);
      expect(byPath.stderr).to.equal('');
      expect(JSON.parse(byPath.stdout).name).to.equal('-foo');

      // (?!) never matches, so the random temp dir name cannot be excluded by accident.
      for (const pattern of ['-hp(?!)', '-f(?!)', '--foo(?!)']) {
        const res = runCli([tmpDir, '-e', pattern]);
        expect(res.status).to.equal(0);
        expect(res.stderr).to.equal('');
        expect(JSON.parse(res.stdout).name).to.equal(path.basename(tmpDir));
      }
    } finally {
      fs.rmSync(dashedDir, { recursive: true, force: true });
      fs.rmSync(dashedFile, { force: true });
    }
  });

  it('trims spaces around comma-separated --attributes items', () => {
    const res = runCli([tmpDir, '--attributes', ' size , type , extension ']);
    expect(res.status).to.equal(0);
    expect(res.stderr).to.equal('');
    const tree = JSON.parse(res.stdout);
    expect(tree.type).to.equal('directory');
    expect(tree.size).to.be.a('number');
    const file = tree.children.find((c) => c.name === 'a.txt');
    expect(file.size).to.equal(5);
    expect(file.type).to.equal('file');
    expect(file.extension).to.equal('.txt');
  });

  it('rejects repeated values across aliases and permits a retry after an empty flag', () => {
    for (const args of [
      ['-p', tmpDir, '--path', tmpDir],
      [tmpDir, '--path', tmpDir],
      [tmpDir, '-d', '0', '--depth=1'],
      [tmpDir, '--pretty', '--pretty'],
      [tmpDir, '--follow-symlinks', '--follow-symlinks'],
      ['-hh'],
    ]) {
      expectCliError(runCli(args), /already set/i);
    }

    expectCliError(runCli([tmpDir, tmpDir]), /unknown value/i);
    expectCliError(runCli(['--path', '--pretty', tmpDir]), /unknown value/i);

    const res = runCli([tmpDir, '-d', '--depth=0']);
    expect(res.status).to.equal(0);
    expect(JSON.parse(res.stdout).children).to.equal(undefined);
  });

  it('handles combined short flags and distinguishes dash-prefixed values from flags', () => {
    const combinedHelp = runCli(['-hp', tmpDir]);
    expect(combinedHelp.status).to.equal(0);
    expect(combinedHelp.stdout).to.include('directory-tree <path>');

    const excludeDashes = runCli([tmpDir, '-e', '--']);
    expect(excludeDashes.status).to.equal(0);
    expect(JSON.parse(excludeDashes.stdout).name).to.equal(path.basename(tmpDir));

    expectCliError(runCli([tmpDir, '-e', '--pretty']), /--exclude requires/i);
    expectCliError(runCli(['-px']), /unknown option: -x/i);
    expectCliError(runCli(['--', tmpDir]), /unknown value/i);
    for (const flag of ['--unknown-flag', '--constructor']) {
      expectCliError(runCli([flag, tmpDir]), /unknown option/i);
    }
  });

  it('prints usage to stdout with exit 0 for --help and -h without old typos', () => {
    for (const flag of ['--help', '-h']) {
      const res = runCli([flag]);
      expect(res.status).to.equal(0);
      expect(res.stderr).to.equal('');
      expect(res.stdout).to.include('directory-tree <path>');
      expect(res.stdout).to.include('--follow-symlinks');
      expect(res.stdout).to.include('-h, --help');
      expect(res.stdout).to.not.include('Folder-tree');
      expect(res.stdout).to.not.include('Used for generates');
    }
  });

  it('fails with exit 1 when path is missing', () => {
    expectCliError(runCli([]), /missing required path/i);
    expectCliError(runCli(['--pretty']), /missing required path/i);
    expectCliError(runCli(['--path']), /missing required path/i);
  });

  it('fails with exit 1 when path does not exist', () => {
    const missing = path.join(tmpDir, 'does-not-exist');
    expectCliError(runCli([missing]), /ENOENT|no such file/i);
  });

  it('fails with exit 1 when directory is unreadable', function () {
    if (isRootOrWindows) {
      this.skip();
    }
    const unreadable = path.join(tmpDir, 'unreadable');
    fs.mkdirSync(unreadable);
    fs.chmodSync(unreadable, 0o000);
    try {
      expectCliError(runCli([unreadable]), /EACCES|permission denied/i);
    } finally {
      fs.chmodSync(unreadable, 0o700);
      fs.rmSync(unreadable, { recursive: true, force: true });
    }
  });

  it('fails with exit 1 on invalid --exclude regex', () => {
    expectCliError(runCli([tmpDir, '--exclude', '[']), /invalid --exclude/i);
  });

  it('fails with exit 1 when --exclude has no value', () => {
    expectCliError(runCli([tmpDir, '-e']), /--exclude requires/i);
    expectCliError(runCli([tmpDir, '--exclude']), /--exclude requires/i);
  });

  it('fails with exit 1 when --exclude matches the root path', () => {
    expectCliError(
      runCli([tmpDir, '--exclude', path.basename(tmpDir)]),
      /unable to build tree/i
    );
  });

  it('fails with exit 1 when --attributes has no value', () => {
    expectCliError(runCli([tmpDir, '--attributes']), /--attributes requires/i);
  });

  it('fails with exit 1 when --output has no value or is empty', () => {
    for (const args of [['-o'], ['--output'], ['-o', ''], ['--output', '']]) {
      expectCliError(runCli([tmpDir, ...args]), /--output requires/i);
    }
  });

  it('fails with exit 1 when --depth is not a non-negative integer', () => {
    for (const bad of [['-d', '-1'], ['-d', '1.5'], ['-d', 'abc'], ['-d', ''], ['-d']]) {
      expectCliError(runCli([tmpDir, ...bad]), /--depth.*non-negative integer/i);
    }
  });

  it('emits a single-line error when input contains newlines', () => {
    expectCliError(runCli([tmpDir, '-d', '1\n2']), /--depth.*non-negative integer/i);
    expectCliError(runCli([tmpDir, '--exclude', '[\n']), /invalid --exclude/i);
  });

  it('fails with exit 1 when output file cannot be written', () => {
    const missingParent = path.join(tmpDir, 'no-such-dir', 'out.json');
    expectCliError(runCli([tmpDir, '-o', missingParent]), /ENOENT|no such file/i);
    expectCliError(runCli([tmpDir, '-o', tmpDir]), /EISDIR|EPERM|illegal operation/i);
  });

  it('fails with exit 1 when output directory is read-only', function () {
    if (isRootOrWindows) {
      this.skip();
    }
    const readOnlyDir = path.join(tmpDir, 'readonly');
    fs.mkdirSync(readOnlyDir);
    fs.chmodSync(readOnlyDir, 0o555);
    try {
      expectCliError(
        runCli([tmpDir, '-o', path.join(readOnlyDir, 'out.json')]),
        /EACCES|permission denied/i
      );
    } finally {
      fs.chmodSync(readOnlyDir, 0o700);
      fs.rmSync(readOnlyDir, { recursive: true, force: true });
    }
  });

  describe('symlink handling', () => {
    let symBase;
    let symRoot;
    let rootLink;
    let fileRootLink;

    beforeEach(function () {
      symBase = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-tree-cli-sym-'));
      symRoot = path.join(symBase, 'root');
      const extDir = path.join(symBase, 'ext_dir');
      rootLink = path.join(symBase, 'root_link');
      fileRootLink = path.join(symBase, 'file_root_link.txt');
      fs.mkdirSync(symRoot);
      fs.mkdirSync(extDir);
      fs.writeFileSync(path.join(symRoot, 'real.txt'), 'real');
      fs.writeFileSync(path.join(extDir, 'ext.txt'), 'ext');
      try {
        fs.symlinkSync(path.join(symRoot, 'real.txt'), path.join(symRoot, 'file_link.txt'), 'file');
        fs.symlinkSync(extDir, path.join(symRoot, 'dir_link'), 'dir');
        fs.symlinkSync(symRoot, rootLink, 'dir');
        fs.symlinkSync(path.join(symRoot, 'real.txt'), fileRootLink, 'file');
      } catch (error) {
        if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
          this.skip();
        }
        throw error;
      }
    });

    afterEach(() => {
      fs.rmSync(symBase, { recursive: true, force: true });
    });

    it('omits symlinks by default and includes them with --follow-symlinks', () => {
      const def = runCli([symRoot]);
      expect(def.status).to.equal(0);
      expect(def.stderr).to.equal('');
      expect(JSON.parse(def.stdout).children.map((c) => c.name)).to.deep.equal(['real.txt']);

      const followed = runCli([symRoot, '--follow-symlinks']);
      expect(followed.status).to.equal(0);
      expect(followed.stderr).to.equal('');
      const parsed = JSON.parse(followed.stdout);
      expect(parsed.children.map((c) => c.name).sort()).to.deep.equal([
        'dir_link', 'file_link.txt', 'real.txt',
      ]);
      expect(parsed.children.find((c) => c.name === 'file_link.txt').isSymbolicLink).to.equal(true);
      const dirLink = parsed.children.find((c) => c.name === 'dir_link');
      expect(dirLink.isSymbolicLink).to.equal(true);
      expect(dirLink.children.map((c) => c.name)).to.deep.equal(['ext.txt']);
    });

    it('fails with a clear message naming --follow-symlinks for a symlink root without the flag and succeeds with it', () => {
      expectCliError(runCli([rootLink]), /--follow-symlinks/);
      expectCliError(runCli([rootLink + path.sep]), /--follow-symlinks/);
      expectCliError(runCli([fileRootLink]), /--follow-symlinks/);

      for (const target of [rootLink, rootLink + path.sep]) {
        const followedDir = runCli(['--follow-symlinks', target]);
        expect(followedDir.status).to.equal(0);
        expect(followedDir.stderr).to.equal('');
        const dirTree = JSON.parse(followedDir.stdout);
        expect(dirTree.path).to.equal(target);
        expect(dirTree.isSymbolicLink).to.equal(true);
        expect(dirTree.children.map((c) => c.name).sort()).to.deep.equal([
          'dir_link', 'file_link.txt', 'real.txt',
        ]);
      }

      const followedFile = runCli([fileRootLink, '--follow-symlinks']);
      expect(followedFile.status).to.equal(0);
      expect(followedFile.stderr).to.equal('');
      const fileTree = JSON.parse(followedFile.stdout);
      expect(fileTree.isSymbolicLink).to.equal(true);
      expect(fileTree.name).to.equal('file_root_link.txt');
    });
  });
});
