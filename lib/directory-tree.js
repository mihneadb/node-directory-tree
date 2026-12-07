'use strict';

const FS = require('fs');
const PATH = require('path');
const { isRegExp } = require('util').types;
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);
const HAS_OWN = Object.prototype.hasOwnProperty;
const SUPPORTS_WITH_FILE_TYPES = typeof FS.Dirent === 'function';
const READDIR_WITH_FILE_TYPES = { withFileTypes: true };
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

function safeReadDirSync (path, withFileTypes) {
  try {
    return withFileTypes ? FS.readdirSync(path, READDIR_WITH_FILE_TYPES) : FS.readdirSync(path);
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

function findPropertyDescriptor(obj, attribute) {
  let current = obj;
  while (current && current !== Object.prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(current, attribute);
    if (descriptor) {
      return descriptor;
    }
    current = Object.getPrototypeOf(current);
  }
  return null;
}

function copyStatAttribute(item, stats, attr, statsProto) {
  const name = attr.name;
  if (HAS_OWN.call(stats, name)) {
    const value = stats[name];
    if (value !== undefined) {
      if (typeof value !== 'function') item[name] = value;
      return;
    }
  } else if (statsProto && Object.getPrototypeOf(stats) === statsProto) {
    if (attr.protoGet) {
      const value = attr.protoGet.call(stats);
      if (typeof value !== 'function') item[name] = value;
    } else if (attr.hasProtoValue) {
      item[name] = attr.protoValue;
    }
    return;
  }

  const descriptor = findPropertyDescriptor(stats, name);
  if (!descriptor) return;

  let value;
  if ('value' in descriptor) {
    value = descriptor.value;
  } else if (typeof descriptor.get === 'function') {
    value = descriptor.get.call(stats);
  } else {
    return;
  }

  if (typeof value !== 'function') item[name] = value;
}

function walk (path, currentDepth, visited, state, isRoot, fsPath, name, reportedPath, dirent) {
  const { options, excludes, extensions, onEachFile, onEachDirectory, attributes } = state;

  if (excludes) {
    for (let i = 0; i < excludes.length; i++) {
      if (testRegExp(excludes[i], reportedPath)) return null;
    }
  }

  let stats = null;
  let isSymlink = false;
  let isFile = false;
  let isDirectory = false;

  if (dirent) {
    if (dirent.isFile()) {
      isFile = true;
    } else if (dirent.isDirectory()) {
      isDirectory = true;
    }
  }

  if (!isFile && !isDirectory) {
    let lstat;
    try {
      lstat = FS.lstatSync(fsPath);
    }
    catch (_e) { return null; }

    isSymlink = lstat.isSymbolicLink();
    if (isSymlink && options.followSymlinks === false) return null;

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

    stats = lstat;
  }

  let nextVisited = visited;
  let implicitSymlink = false;

  if (isSymlink) {
    implicitSymlink = options.followSymlinks === undefined;
    try {
      if (state.realRoot && !isRoot) {
        fsPath = state.realpath(fsPath);
        if (fsPath !== state.realRoot && !fsPath.startsWith(state.rootPrefix)) {
          return null;
        }
      }
      stats = FS.statSync(fsPath);
    }
    catch (_e) { return null; }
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

  if (stats) {
    isFile = stats.isFile();
    if (!isFile) isDirectory = stats.isDirectory();
  }

  let ext;
  let dirData;
  const willRecurse = options.depth === undefined || options.depth > currentDepth;
  if (isFile) {
    if (extensions) {
      ext = PATH.extname(name).toLowerCase();
      if (!testRegExp(extensions, ext)) return null;
    }
  } else if (isDirectory) {
    dirData = safeReadDirSync(fsPath, willRecurse && state.useFileTypes);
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

  const item = isSymlink
    ? { path: reportedPath, name, isSymbolicLink: true }
    : { path: reportedPath, name };

  if (isFile) {
    if (attributes) {
      for (let i = 0; i < attributes.length; i++) {
        const attr = attributes[i];
        switch (attr.name) {
          case 'extension':
            if (ext === undefined) ext = PATH.extname(name).toLowerCase();
            item.extension = ext;
            break;
          case 'type':
            item.type = 'file';
            break;
          default:
            copyStatAttribute(item, stats, attr, state.statsProto);
        }
      }
    }

    if (onEachFile) {
      onEachFile(item, reportedPath, stats);
    }
  } else {
    if (willRecurse) {
      if (isSymlink && !warned.has('DIRTREE_DEP002') && !silenced() && pointsToAncestor(path, fsPath, state.ancestors)) {
        warn('DIRTREE_DEP002', 'directory-tree 4.0.0 will skip symlinks to ancestor directories.');
      }
      item.children = [];
      if (dirData.length > 0) {
        const pathPrefix = isRoot ? PATH.join(path, 'a').slice(0, -1) : path + PATH.sep;
        const sameFsPath = fsPath === path;
        const fsPrefix = sameFsPath ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1);
        const normalizePath = options.normalizePath;
        const reportedPrefix = normalizePath
          ? (isRoot ? pathPrefix.replace(/\\/g, '/') : reportedPath + '/')
          : pathPrefix;
        if (state.ancestors) state.ancestors.push(fsPath);
        for (let i = 0; i < dirData.length; i++) {
          const child = dirData[i];
          const isDirent = state.useFileTypes && typeof child !== 'string';
          const childName = isDirent ? child.name : child;
          const childPath = pathPrefix + childName;
          const childFsPath = sameFsPath ? childPath : fsPrefix + childName;
          const childReportedPath = normalizePath
            ? (childName.indexOf('\\') === -1 ? reportedPrefix + childName : reportedPrefix + childName.replace(/\\/g, '/'))
            : childPath;
          const entry = walk(childPath, currentDepth + 1, nextVisited, state, false, childFsPath, childName, childReportedPath, isDirent ? child : null);
          if (entry) item.children.push(entry);
          if (state.truncated) break;
        }
        if (state.ancestors) state.ancestors.pop();
      }
    }

    if (isRoot && state.truncated) item.truncated = true;

    if (attributes) {
      for (let i = 0; i < attributes.length; i++) {
        const attr = attributes[i];
        switch (attr.name) {
          case 'size':
            if (!item.children || state.truncated) {
              item.size = undefined;
            } else {
              let total = 0;
              for (let j = 0; j < item.children.length; j++) {
                const childSize = item.children[j].size;
                if (childSize === undefined) {
                  total = undefined;
                  break;
                }
                total += childSize;
              }
              item.size = total;
            }
            break;
          case 'type':
            item.type = 'directory';
            break;
          case 'extension':
            break;
          default:
            copyStatAttribute(item, stats, attr, state.statsProto);
        }
      }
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

  let attributes = null;
  let hasStatAttr = false;
  const statsProto = FS.Stats && FS.Stats.prototype;
  if (options.attributes) {
    attributes = [];
    options.attributes.forEach((attribute) => {
      if (typeof attribute !== 'string' || FORBIDDEN_ATTRIBUTES.has(attribute)) {
        return;
      }
      if (attribute === 'type' || attribute === 'extension') {
        attributes.push({ name: attribute });
      } else {
        hasStatAttr = true;
        const entry = { name: attribute };
        const descriptor = statsProto ? findPropertyDescriptor(statsProto, attribute) : null;
        if (descriptor) {
          if ('value' in descriptor) {
            if (typeof descriptor.value !== 'function') {
              entry.hasProtoValue = true;
              entry.protoValue = descriptor.value;
            }
          } else if (typeof descriptor.get === 'function') {
            entry.protoGet = descriptor.get;
          }
        }
        attributes.push(entry);
      }
    });
    if (attributes.length === 0) attributes = null;
  }

  const needsLstat = hasStatAttr || Boolean(onEachFile) || Boolean(onEachDirectory) || options.stayInRoot === true;
  const state = {
    options, excludes, extensions, onEachFile, onEachDirectory, attributes, statsProto,
    useFileTypes: SUPPORTS_WITH_FILE_TYPES && !needsLstat,
    remaining: maxEntries, truncated: false,
  };
  const rootName = PATH.basename(path);
  const rootReportedPath = options.normalizePath ? path.replace(/\\/g, '/') : path;
  return walk(path, currentDepth, new Set(), state, true, path, rootName, rootReportedPath, null);
}

module.exports = directoryTree;
