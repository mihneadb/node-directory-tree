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

function walk (path, currentDepth, visited, state, isRoot = true, fsPath = path) {
  const { options, excludes, extensions, onEachFile, onEachDirectory } = state;
  const name = PATH.basename(path);
  const reportedPath = options.normalizePath ? normalizePath(path) : path;
  const item = { path: reportedPath, name };
  let lstat;

  try {
    lstat = FS.lstatSync(fsPath);
  }
  catch (_e) { return null }

  // Skip if it matches the exclude regex
  if (excludes && excludes.some((exclusion) => testRegExp(exclusion, reportedPath))) {
    return null;
  }

  let stats = lstat;
  let nextVisited = visited;

  if (lstat.isSymbolicLink()) {
    item.isSymbolicLink = true;
    // Skip if symbolic links should not be followed
    if (options.followSymlinks === false)
      return null;
    let target;
    try {
      if (state.realRoot) {
        target = isRoot ? state.realRoot : state.realpath(fsPath);
        if (target !== state.realRoot && !target.startsWith(state.rootPrefix)) {
          return null;
        }
        fsPath = target;
      }
      stats = FS.statSync(fsPath);
    }
    catch (_e) { return null }
    if (stats.isDirectory()) {
      let symlinkKey;
      if (stats.ino) {
        symlinkKey = `${stats.dev}:${stats.ino}`;
      } else {
        try {
          symlinkKey = target || FS.realpathSync(fsPath);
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

  const isFile = stats.isFile();
  let ext;
  let dirData;
  if (isFile) {
    ext = PATH.extname(path).toLowerCase();
    if (extensions && !testRegExp(extensions, ext)) return null;
  } else if (stats.isDirectory()) {
    dirData = safeReadDirSync(fsPath);
    if (dirData === null) return null;
  } else {
    return null;
  }

  if (!isRoot && state.remaining !== undefined) {
    if (state.remaining === 0) {
      state.truncated = true;
      return null;
    }
    state.remaining--;
  }

  if (isFile) {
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
  } else {
    if (options.depth === undefined || options.depth > currentDepth) {
      item.children = [];
      for (const child of dirData) {
        const childPath = PATH.join(path, child);
        const childFsPath = fsPath === path ? childPath : PATH.join(fsPath, child);
        const entry = walk(childPath, currentDepth + 1, nextVisited, state, false, childFsPath);
        if (entry) item.children.push(entry);
        if (state.truncated) break;
      }
    }

    if (isRoot && state.truncated) item.truncated = true;

    if (options.attributes) {
      options.attributes.forEach((attribute) => {
        switch (attribute) {
          case 'size':
            if (!item.children || state.truncated) {
              item.size = undefined;
            } else {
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

  const maxEntries = options.maxEntries;
  if (maxEntries !== undefined && (!Number.isSafeInteger(maxEntries) || maxEntries < 1)) {
    throw new TypeError('Expected "maxEntries" option to be a positive safe integer');
  }

  let realpath;
  let realRoot;
  let rootPrefix;
  if (options.stayInRoot === true && options.followSymlinks !== false) {
    realpath = FS.realpathSync.native || FS.realpathSync;
    try {
      realRoot = realpath(path);
    } catch (_e) {
      return null;
    }
    rootPrefix = realRoot.endsWith(PATH.sep) ? realRoot : realRoot + PATH.sep;
  }

  const state = {
    options, excludes, extensions, onEachFile, onEachDirectory,
    realpath, realRoot, rootPrefix, remaining: maxEntries, truncated: false,
  };
  return walk(path, currentDepth, new Set(), state);
}

module.exports = directoryTree;
