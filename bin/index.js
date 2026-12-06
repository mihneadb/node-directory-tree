#!/usr/bin/env node
'use strict';

const fs = require('fs');
const directoryTree = require('../lib/directory-tree');

const OPTION_NAMES = new Map([
  ['--path', 'path'], ['-p', 'path'],
  ['--exclude', 'exclude'], ['-e', 'exclude'],
  ['--output', 'output'], ['-o', 'output'],
  ['--depth', 'depth'], ['-d', 'depth'],
  ['--attributes', 'attributes'],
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
    '  --pretty               Pretty-print JSON output.',
    '  -h, --help             Print this usage guide.',
  ].map((line) => line.padEnd(80)),
  '',
].join('\n');

function parseArgs(argv) {
  const tokens = [];
  for (const arg of argv) {
    if (/^-[^\d-]{2,}$/.test(arg)) {
      for (const alias of arg.slice(1).split('')) {
        tokens.push('-' + alias);
      }
    } else {
      tokens.push(arg);
    }
  }

  const options = Object.create(null);
  let pending;

  function assign(name, value) {
    if (options[name] !== undefined && options[name] !== null) {
      throw new Error(`Singular option already set [${name}=${options[name]}]`);
    }
    options[name] = value;
  }

  for (const arg of tokens) {
    // Match the legacy parser's first line for inline values.
    const inline = /^(--\S+?)=(.*)/.exec(arg);
    const flag = inline || /^(--\S+|-[^\d-]$)/.exec(arg);
    if (flag) {
      const name = OPTION_NAMES.get(flag[1]);
      if (!name) {
        throw new Error(`Unknown option: ${arg}`);
      }
      const boolean = name === 'help' || name === 'pretty';
      if (boolean && inline) {
        throw new Error(`Unknown value: ${arg}`);
      }
      const value = inline ? inline[2] : boolean ? true : null;
      assign(name, value);
      pending = value === null ? name : undefined;
    } else if (pending) {
      assign(pending, arg);
      pending = undefined;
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
  const parsed = /^\d+$/.test(options.depth) ? Number(options.depth) : NaN;
  if (!Number.isSafeInteger(parsed)) {
    fail(`--depth must be a non-negative integer (${options.depth === null ? 'missing value' : JSON.stringify(options.depth)})`);
    return;
  }
  depth = parsed;
}

let exclude;
if (options.exclude !== undefined) {
  if (options.exclude === null) {
    fail('--exclude requires a regular expression pattern');
    return;
  }
  if (options.exclude !== '') {
    try {
      exclude = new RegExp(options.exclude);
    } catch (err) {
      fail(`invalid --exclude regex: ${err.message}`);
      return;
    }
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

try {
  const stats = fs.statSync(options.path);
  if (stats.isDirectory()) {
    fs.accessSync(options.path, fs.constants.R_OK);
  }

  const result = directoryTree(options.path, {
    depth,
    exclude: exclude ? [exclude] : undefined,
    attributes: options.attributes ? options.attributes.split(',') : undefined,
  });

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
