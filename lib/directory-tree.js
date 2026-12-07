'use strict';

const FS = require('fs');
const PATH = require('path');
const { isRegExp } = require('util').types;
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);
const warningKey = Symbol.for('directory-tree.deprecations');
const warned = process[warningKey] || (process[warningKey] = new Set());

const silenced = () => process.noDeprecation || process.throwDeprecation;

function warn(code, message) {
  if (warned.has(code) || silenced()) return;
  warned.add(code);
  process.emitWarning(message + ' See https://github.com/mihneadb/node-directory-tree/blob/master/MIGRATION.md', 'DeprecationWarning', code);
}

function pointsToAncestor(path, target, ancestors) {
  if (ancestors) {
    const prefix = target.endsWith(PATH.sep) ? target : target + PATH.sep;
    return ancestors.some(parent => parent === target || parent.startsWith(prefix));
  }
  try {
    const resolvedTarget = FS.realpathSync.native(path);
    for (let parent = PATH.dirname(path); ; parent = PATH.dirname(parent)) {
      const resolved = FS.realpathSync.native(parent);
      const relative = PATH.relative(resolvedTarget, resolved);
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
  try {
    return FS.readdirSync(path);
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
      return null;
    }
    throw ex;
  }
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
  const reportedPath = options.normalizePath ? path.replace(/\\/g, '/') : path;
  const item = { path: reportedPath, name };
  let lstat;

  try {
    lstat = FS.lstatSync(fsPath);
  }
  catch (_e) { return null }

  if (excludes && excludes.some((exclusion) => testRegExp(exclusion, reportedPath))) {
    return null;
  }

  const isSymlink = lstat.isSymbolicLink();
  const followSymlinks = options.followSymlinks;
  if (isSymlink && followSymlinks === false) return null;

  if (isRoot && options.stayInRoot === true) {
    state.realpath = FS.realpathSync.native || FS.realpathSync;
    try {
      fsPath = state.realpath(path);
    } catch (_e) {
      return null;
    }
    state.realRoot = fsPath;
    state.rootPrefix = fsPath.endsWith(PATH.sep) ? fsPath : fsPath + PATH.sep;
    state.ancestors = [];
  }

  let stats = lstat;
  let nextVisited = visited;
  let implicitSymlink = false;

  if (isSymlink) {
    item.isSymbolicLink = true;
    implicitSymlink = followSymlinks === undefined;
    try {
      if (state.realRoot && !isRoot) {
        fsPath = state.realpath(fsPath);
        if (fsPath !== state.realRoot && !fsPath.startsWith(state.rootPrefix)) {
          return null;
        }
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
          symlinkKey = state.realRoot ? fsPath : FS.realpathSync(fsPath);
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
            item.type = 'file';
            break;
          default:
            copyStatAttribute(item, stats, attribute);
        }
      });
    }

    if (onEachFile) {
      onEachFile(item, reportedPath, stats);
    }
  } else {
    if (options.depth === undefined || options.depth > currentDepth) {
      if (isSymlink && !warned.has('DIRTREE_DEP002') && !silenced() && pointsToAncestor(path, fsPath, state.ancestors)) {
        warn('DIRTREE_DEP002', 'directory-tree 4.0.0 will skip symlinks to ancestor directories.');
      }
      item.children = [];
      if (state.ancestors) state.ancestors.push(fsPath);
      for (const child of dirData) {
        const childPath = PATH.join(path, child);
        const childFsPath = fsPath === path ? childPath : PATH.join(fsPath, child);
        const entry = walk(childPath, currentDepth + 1, nextVisited, state, false, childFsPath);
        if (entry) item.children.push(entry);
        if (state.truncated) break;
      }
      if (state.ancestors) state.ancestors.pop();
    }

    if (isRoot && state.truncated) item.truncated = true;

    if (options.attributes) {
      options.attributes.forEach((attribute) => {
        switch (attribute) {
          case 'size':
            item.size = !item.children || state.truncated || item.children.some(child => child.size === undefined)
              ? undefined
              : item.children.reduce((size, child) => size + child.size, 0);
            break;
          case 'type':
            item.type = 'directory';
            break;
          case 'extension':
            break;
          default:
            copyStatAttribute(item, stats, attribute);
        }
      });
    }

    if (onEachDirectory) {
      onEachDirectory(item, reportedPath, stats);
    }
  }
  if (implicitSymlink) {
    warn('DIRTREE_DEP001', 'followSymlinks will default to false in directory-tree 4.0.0. Set it to true to keep following links.');
  }
  return item;
}

/**
 * Builds a tree for a file or directory.
 * @param {string} path
 * @param {Object} [options]
 * @param {function} [onEachFile] Receives the item, reported path, and fs.Stats.
 * @param {function} [onEachDirectory] Receives the same arguments after visiting children.
 * @returns {Object|null}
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

  const maxEntries = options.maxEntries;
  if (maxEntries !== undefined && (!Number.isSafeInteger(maxEntries) || maxEntries < 1)) {
    throw new TypeError('Expected "maxEntries" option to be a positive safe integer');
  }

  const state = {
    options, excludes, extensions, onEachFile, onEachDirectory,
    remaining: maxEntries, truncated: false,
  };
  return walk(path, currentDepth, new Set(), state);
}

module.exports = directoryTree;
