'use strict';

const FS = require('fs');
const PATH = require('path');
const { isRegExp } = require('util').types;
const constants = {
  DIRECTORY: 'directory',
  FILE: 'file'
}
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);
const warningKey = Symbol.for('directory-tree.deprecations');
const warned = process[warningKey] || (process[warningKey] = new Set());

const silenced = () => process.noDeprecation || process.throwDeprecation;

function warn(code, message) {
  if (warned.has(code) || silenced()) return;
  warned.add(code);
  process.emitWarning(message + ' See https://github.com/mihneadb/node-directory-tree/blob/master/MIGRATION.md', 'DeprecationWarning', code);
}

function pointsToAncestor(path) {
  try {
    const target = FS.realpathSync.native(path);
    for (let parent = PATH.dirname(path); ; parent = PATH.dirname(parent)) {
      const resolved = FS.realpathSync.native(parent);
      const relative = PATH.relative(target, resolved);
      if (relative !== '..' && !relative.startsWith('..' + PATH.sep) && !PATH.isAbsolute(relative)) {
        return true;
      }
      if (parent === PATH.dirname(parent) || PATH.resolve(parent) === resolved) return false;
    }
  } catch (_e) {
    return false;
  }
}

function safeReadDirSync (path) {
  let dirData;
  try {
    dirData = FS.readdirSync(path);
  } catch(ex) {
    if (
      ex && (
        ex.code === "EACCES" ||
        ex.code === "EPERM" ||
        ex.code === "ENOENT" ||
        ex.code === "ENOTDIR" ||
        ex.code === "EBUSY"
      )
    ) {
      // Directory is unreadable, vanished, replaced, or busy; ignore it
      return null;
    }
    else throw ex;
  }
  return dirData;
}

/**
 * Normalizes Windows style paths by replacing double backslashes with single forward slashes (UNIX style).
 * @param  {string} path
 * @return {string}
 */
function normalizePath(path) {
  return path.replace(/\\/g, '/');
}

function cloneIfStateful(re) {
  return (re.global || re.sticky) ? new RegExp(re.source, re.flags) : re;
}

function testRegExp(re, value) {
  if (re.global || re.sticky) {
    re.lastIndex = 0;
  }
  return re.test(value);
}

/**
 * Copies a safe, non-function data property from an fs.Stats object onto an item.
 * @param  {Object} item
 * @param  {Object} stats
 * @param  {any}    attribute
 */
function copyStatAttribute(item, stats, attribute) {
  if (typeof attribute !== 'string' || FORBIDDEN_ATTRIBUTES.has(attribute)) {
    return;
  }

  let current = stats;
  let descriptor = null;
  while (current && current !== Object.prototype) {
    descriptor = Object.getOwnPropertyDescriptor(current, attribute);
    if (descriptor) {
      break;
    }
    current = Object.getPrototypeOf(current);
  }

  if (!descriptor) {
    return;
  }

  let value;
  if ('value' in descriptor) {
    value = descriptor.value;
  } else if (typeof descriptor.get === 'function') {
    value = descriptor.get.call(stats);
  } else {
    return;
  }

  if (typeof value === 'function') {
    return;
  }

  item[attribute] = value;
}

function walk (path, options, excludes, extensions, onEachFile, onEachDirectory, currentDepth, visited) {
  const name = PATH.basename(path);
  const reportedPath = options.normalizePath ? normalizePath(path) : path;
  const item = { path: reportedPath, name };
  let lstat;

  try {
    lstat = FS.lstatSync(path);
  }
  catch (_e) { return null }

  // Skip if it matches the exclude regex
  if (excludes && excludes.some((exclusion) => testRegExp(exclusion, reportedPath))) {
    return null;
  }

  const isSymlink = lstat.isSymbolicLink();
  let stats = lstat;
  let nextVisited = visited;
  let implicitSymlink = false;

  if (isSymlink) {
    item.isSymbolicLink = true;
    const followSymlinks = options.followSymlinks;
    if (followSymlinks === false) return null;
    implicitSymlink = followSymlinks === undefined;
    try {
      stats = FS.statSync(path);
    }
    catch (_e) { return null }
    if (stats.isDirectory()) {
      let symlinkKey;
      if (stats.ino) {
        symlinkKey = `${stats.dev}:${stats.ino}`;
      } else {
        try {
          symlinkKey = FS.realpathSync(path);
        } catch (_e) {
          return null;
        }
      }
      if (visited.has(symlinkKey)) {
        return null;
      }
      nextVisited = new Set(visited);
      nextVisited.add(symlinkKey);
    }
  }

  if (stats.isFile()) {

    const ext = PATH.extname(path).toLowerCase();

    // Skip if it does not match the extension regex
    if (extensions && !testRegExp(extensions, ext))
      return null;


    if (options.attributes) {
      options.attributes.forEach((attribute) => {
        switch (attribute) {
          case 'extension':
            item.extension = ext;
            break;
          case 'type':
            item.type = constants.FILE;
            break;
          default:
            copyStatAttribute(item, stats, attribute);
            break;
        }
      });
    }

    if (onEachFile) {
      onEachFile(item, reportedPath, stats);
    }
  }
  else if (stats.isDirectory()) {
    const dirData = safeReadDirSync(path);
    if (dirData === null) return null;

    if (options.depth === undefined || options.depth > currentDepth) {
      if (isSymlink && !warned.has('DIRTREE_DEP002') && !silenced() && pointsToAncestor(path)) {
        warn('DIRTREE_DEP002', 'directory-tree 4.0.0 will skip symlinks to ancestor directories.');
      }
      item.children = dirData
          .map(child => walk(PATH.join(path, child), options, excludes, extensions, onEachFile, onEachDirectory, currentDepth + 1, nextVisited))
          .filter(e => !!e);
    }

    if (options.attributes) {
      options.attributes.forEach((attribute) => {
        switch (attribute) {
          case 'size':
            // If children don't exist (depth limit reached), set to undefined
            if (!item.children) {
              item.size = undefined;
            } else {
              // If any child has undefined size, parent size is also undefined
              // Otherwise, calculate recursive size
              const hasUndefinedSize = item.children.some(child => child.size === undefined);
              item.size = hasUndefinedSize ? undefined : item.children.reduce((prev, cur) => prev + cur.size, 0);
            }
            break;
          case 'type':
            item.type = constants.DIRECTORY;
            break;
          case 'extension':
            break;
          default:
            copyStatAttribute(item, stats, attribute);
            break;
        }

      });
    }

    if (onEachDirectory) {
      onEachDirectory(item, reportedPath, stats);
    }
  } else {
    return null; // Or set item.size = 0 for devices, FIFO and sockets ?
  }
  if (implicitSymlink) {
    warn('DIRTREE_DEP001', 'followSymlinks will default to false in directory-tree 4.0.0. Set it to true to keep following links.');
  }
  return item;
}

/**
 * Collects the files and folders for a directory path into an Object, subject
 * to the options supplied, and invoking optional
 * @param  {String} path
 * @param  {Object} options
 * @param  {function} onEachFile
 * @param  {function} onEachDirectory
 * @return {Object}
 */
function directoryTree (path, options, onEachFile, onEachDirectory, currentDepth = 0) {
  if (parseInt(process.versions.node, 10) < 22) {
    warn('DIRTREE_DEP003', 'directory-tree 4.0.0 will require Node.js 22 or later.');
  }
  options = options || {};

  const excludeOption = options.exclude;
  let excludes = null;
  if (excludeOption) {
    const list = Array.isArray(excludeOption) ? excludeOption : [excludeOption];
    if (list.length > 0) {
      excludes = [];
      for (let i = 0; i < list.length; i++) {
        if (!isRegExp(list[i])) {
          throw new TypeError('Expected "exclude" option to be a RegExp or an array of RegExp');
        }
        excludes.push(cloneIfStateful(list[i]));
      }
    }
  }

  const extensionsOption = options.extensions;
  let extensions = null;
  if (extensionsOption) {
    if (!isRegExp(extensionsOption)) {
      throw new TypeError('Expected "extensions" option to be a RegExp');
    }
    extensions = cloneIfStateful(extensionsOption);
  }

  return walk(path, options, excludes, extensions, onEachFile, onEachDirectory, currentDepth, new Set());
}

module.exports = directoryTree;
