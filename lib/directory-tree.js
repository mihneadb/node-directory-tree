'use strict';

const FS = require('fs');
const PATH = require('path');
const { isRegExp } = require('util').types;
const constants = {
  DIRECTORY: 'directory',
  FILE: 'file'
}
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);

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

function walk (path, options, excludes, extensions, onEachFile, onEachDirectory, currentDepth) {
  const name = PATH.basename(path);
  const reportedPath = options.normalizePath ? normalizePath(path) : path;
  const item = { path: reportedPath, name };
  let stats;
  let lstat;

  try {
    stats = FS.statSync(path);
    lstat = FS.lstatSync(path);
  }
  catch (_e) { return null }

  // Skip if it matches the exclude regex
  if (excludes && excludes.some((exclusion) => testRegExp(exclusion, reportedPath))) {
    return null;
  }

  if (lstat.isSymbolicLink()) {
    item.isSymbolicLink = true;
    // Skip if symbolic links should not be followed
    if (options.followSymlinks === false)
      return null;
    // Initialize the symbolic links array to avoid infinite loops
    if (!options.symlinks)
      options = { ...options, symlinks: [] };
    // Skip if a cyclic symbolic link has been found
    if (options.symlinks.find(ino => ino === lstat.ino)) {
      return null;
    } else {
      options.symlinks.push(lstat.ino);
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
      item.children = dirData
          .map(child => walk(PATH.join(path, child), options, excludes, extensions, onEachFile, onEachDirectory, currentDepth + 1))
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
  options = options || {};

  let excludes = null;
  if (options.exclude !== undefined && options.exclude !== null && options.exclude !== false) {
    const list = Array.isArray(options.exclude) ? options.exclude : [options.exclude];
    excludes = [];
    for (let i = 0; i < list.length; i++) {
      if (!isRegExp(list[i])) {
        throw new TypeError('Expected "exclude" option to be a RegExp or an array of RegExp');
      }
      excludes.push(cloneIfStateful(list[i]));
    }
  }

  let extensions = null;
  if (options.extensions !== undefined && options.extensions !== null && options.extensions !== false) {
    if (!isRegExp(options.extensions)) {
      throw new TypeError('Expected "extensions" option to be a RegExp');
    }
    extensions = cloneIfStateful(options.extensions);
  }

  return walk(path, options, excludes, extensions, onEachFile, onEachDirectory, currentDepth);
}

module.exports = directoryTree;
