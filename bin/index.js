#!/usr/bin/env node
'use strict';

const fs = require('fs');
const commandLineUsage = require('command-line-usage');
const commandLineArgs = require('command-line-args');
const directoryTree = require('../lib/directory-tree');

const optionList = [
  {
    name: 'path',
    alias: 'p',
    type: String,
    defaultOption: true,
    description: 'The input directory or file to process (positional or flag). Required.',
  },
  {
    name: 'exclude',
    alias: 'e',
    type: String,
    description: 'Exclude paths matching a regular expression. Example: -e "test_data/some_dir$|js|\\\\.DS_Store"',
  },
  {
    name: 'output',
    alias: 'o',
    type: String,
    description: 'Write JSON output to the specified file. Overwrites if it exists.',
  },
  {
    name: 'depth',
    alias: 'd',
    type: String,
    typeLabel: '{underline number}',
    description: 'Limit directory traversal to a non-negative integer depth. Combined with size, directories at the depth limit have size: undefined.',
  },
  {
    name: 'attributes',
    type: String,
    description: 'Comma-separated file attributes to include. Example: --attributes size,type,extension. With depth, directories at the depth limit have size: undefined.',
  },
  {
    name: 'pretty',
    type: Boolean,
    description: 'Pretty-print JSON output.',
  },
  {
    name: 'help',
    alias: 'h',
    type: Boolean,
    description: 'Print this usage guide.',
  },
];

const usageNotes = [
  {
    header: 'directory-tree',
    content: 'Generate a JSON representation of a directory tree.',
  },
  {
    header: 'Usage',
    content: [
      '$ directory-tree <path> [options]',
      '$ directory-tree --path <path> [options]',
    ],
  },
  {
    header: 'Options',
    optionList: optionList,
  },
];

function fail(message) {
  const singleLine = String(message).replace(/[\r\n]+/g, ' ').trim();
  console.error(`Error: ${singleLine}`);
  process.exitCode = 1;
}

let options;
try {
  options = commandLineArgs(optionList);
} catch (err) {
  fail(err.message);
  return;
}

if (options.help) {
  console.log(commandLineUsage(usageNotes));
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
