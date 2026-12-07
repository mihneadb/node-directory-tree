#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const directoryTree = require('../lib/directory-tree');

const OPTION_NAMES = new Map([
  ['--path', 'path'], ['-p', 'path'],
  ['--exclude', 'exclude'], ['-e', 'exclude'],
  ['--output', 'output'], ['-o', 'output'],
  ['--depth', 'depth'], ['-d', 'depth'],
  ['--attributes', 'attributes'],
  ['--follow-symlinks', 'followSymlinks'],
  ['--pretty', 'pretty'],
  ['--help', 'help'], ['-h', 'help'],
]);

const USAGE = [
  '',
  'directory-tree',
  '',
  '  Generate a JSON representation of a directory tree. ',
  '',
  'Usage',
  '',
  ...[
    '  $ directory-tree <path> [options]',
    '  $ directory-tree --path <path> [options]',
  ].map((line) => line.padEnd(43)),
  '',
  'Options',
  '',
  ...[
    '  -p, --path string      The input directory or file to process (positional or',
    '                         flag). Required.',
    '  -e, --exclude string   Exclude paths matching a regular expression. Example:',
    '                         -e "test_data/some_dir$|js|\\.DS_Store"',
    '  -o, --output string    Write JSON output to the specified file. Overwrites if',
    '                         it exists.',
    '  -d, --depth number     Limit directory traversal to a non-negative integer',
    '                         depth. Combined with size, directories at the depth',
    '                         limit have size: undefined.',
    '  --attributes string    Comma-separated file attributes to include. Example:',
    '                         --attributes size,type,extension. With depth,',
    '                         directories at the depth limit have size: undefined.',
    '  --follow-symlinks      Follow symbolic links during traversal.',
    '  --pretty               Pretty-print JSON output.',
    '  -h, --help             Print this usage guide.',
  ].map((line) => line.padEnd(80)),
  '',
].join('\n');

function parseArgs(argv) {
  const options = Object.create(null);
  let pending;

  function assign(name, value) {
    if (options[name] !== undefined && options[name] !== null) {
      throw new Error(`Singular option already set [${name}=${options[name]}]`);
    }
    options[name] = value;
  }

  function applyFlag(name, raw, inline) {
    const boolean = name === 'help' || name === 'pretty' || name === 'followSymlinks';
    if (boolean && inline) {
      throw new Error(`Unknown value: ${raw}`);
    }
    const value = inline ? inline[2] : boolean ? true : null;
    assign(name, value);
    pending = value === null ? name : undefined;
  }

  for (const arg of argv) {
    if (!pending && /^-[^\d-]{2,}$/.test(arg)) {
      for (let i = 1; i < arg.length; i++) {
        const token = '-' + arg[i];
        const name = OPTION_NAMES.get(token);
        if (!name) {
          throw new Error(`Unknown option: ${token}`);
        }
        applyFlag(name, token, null);
      }
      continue;
    }

    const inline = /^(--\S+?)=([\s\S]*)$/.exec(arg);
    const flag = inline || /^(--\S[\s\S]*|-[^\d-])$/.exec(arg);
    const name = flag && OPTION_NAMES.get(flag[1]);

    if (name) {
      applyFlag(name, arg, inline);
    } else if (pending) {
      assign(pending, arg);
      pending = undefined;
    } else if (flag) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (options.path === undefined) {
      assign('path', arg);
    } else {
      throw new Error(`Unknown value: ${arg}`);
    }
  }

  return options;
}

function fail(message) {
  const singleLine = String(message).replace(/[\r\n]+/g, ' ').trim();
  console.error(`Error: ${singleLine}`);
  process.exitCode = 1;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (err) {
  fail(err.message);
  return;
}

if (options.help) {
  console.log(USAGE);
  return;
}

if (!options.path) {
  fail('missing required path argument. Run with --help for usage.');
  return;
}

let depth;
if (options.depth !== undefined) {
  depth = /^\d+$/.test(options.depth) ? Number(options.depth) : NaN;
  if (!Number.isSafeInteger(depth)) {
    fail(`--depth must be a non-negative integer (${options.depth === null ? 'missing value' : JSON.stringify(options.depth)})`);
    return;
  }
}

if (options.exclude === null) {
  fail('--exclude requires a regular expression pattern');
  return;
}

let exclude;
if (options.exclude) {
  try {
    exclude = new RegExp(options.exclude);
  } catch (err) {
    fail(`invalid --exclude regex: ${err.message}`);
    return;
  }
}

if (options.attributes === null) {
  fail('--attributes requires a comma-separated list of attributes');
  return;
}

if (options.output !== undefined && !options.output) {
  fail('--output requires a file path');
  return;
}

function stripTrailingSeparators(p) {
  const minLength = path.parse(p).root.length;
  let end = p.length;
  while (end > minLength && (p[end - 1] === '/' || (path.sep === '\\' && p[end - 1] === '\\'))) {
    end--;
  }
  return end === p.length ? p : p.slice(0, end);
}

try {
  const lstatPath = stripTrailingSeparators(options.path);
  let stats = options.followSymlinks ? fs.statSync(options.path) : fs.lstatSync(lstatPath);
  if (stats.isSymbolicLink()) {
    fail(`path ${JSON.stringify(options.path)} is a symbolic link; pass --follow-symlinks to follow it`);
    return;
  }
  if (!options.followSymlinks && lstatPath !== options.path && !stats.isDirectory()) {
    stats = fs.lstatSync(options.path);
  }
  if (stats.isDirectory()) {
    fs.accessSync(options.path, fs.constants.R_OK);
  }

  const treeOptions = {
    depth,
    exclude: exclude ? [exclude] : undefined,
    attributes: options.attributes ? options.attributes.split(',').map((attr) => attr.trim()) : undefined,
  };
  if (options.followSymlinks) {
    treeOptions.followSymlinks = true;
  }

  const result = directoryTree(options.path, treeOptions);

  if (result === null) {
    fail(`unable to build tree for path ${JSON.stringify(options.path)}`);
    return;
  }

  const resultString = JSON.stringify(result, null, options.pretty ? '  ' : '');
  if (options.output) {
    fs.writeFileSync(options.output, resultString);
  } else {
    console.log(resultString);
  }
} catch (err) {
  fail(err.message);
}
