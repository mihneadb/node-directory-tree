'use strict';

const FS = require('fs');
const PATH = require('path');
const { isProxy, isRegExp } = require('util').types;
const stripTrailingSeparators = require('./strip-trailing-separators');
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);
const READDIR_WITH_FILE_TYPES = { withFileTypes: true };
const BUFFER_ENCODING = { encoding: 'buffer' };
const SLASH_BYTE = 47;
const SLASH_BUFFER = Buffer.from('/');
const MAX_FAST_PATH_BYTES = process.platform === 'win32' ? 240 : 1000;

function hasUsableIno(stats) {
  return Number.isSafeInteger(stats.ino) && stats.ino > 0;
}

function bufferPrefix(buf) {
  return buf.length > 0 && buf[buf.length - 1] === SLASH_BYTE ? buf : Buffer.concat([buf, SLASH_BUFFER]);
}

function startsWithBuffer(buf, prefix) {
  return buf.length >= prefix.length && buf.compare(prefix, 0, prefix.length, 0, prefix.length) === 0;
}

function isSameOrInsideBuffer(buf, target) {
  if (buf.equals(target)) return true;
  const len = target.length;
  if (len > 0 && target[len - 1] === SLASH_BYTE) return startsWithBuffer(buf, target);
  return buf.length > len &&
    buf[len] === SLASH_BYTE &&
    buf.compare(target, 0, len, 0, len) === 0;
}

function canonicalKey(p) {
  return PATH.sep === '/'
    ? FS.realpathSync.native(p, BUFFER_ENCODING).toString('latin1')
    : FS.realpathSync.native(p);
}

function pointsToAncestor(path, target, ancestors) {
  let resolvedTarget = target;
  let top;
  if (ancestors) {
    top = ancestors[ancestors.length - 1];
    if (Buffer.isBuffer(top)) {
      return isSameOrInsideBuffer(top, resolvedTarget);
    }
  } else if (PATH.sep === '/') {
    try {
      const targetBuf = FS.realpathSync.native(path, BUFFER_ENCODING);
      const topBuf = FS.realpathSync.native(PATH.dirname(path), BUFFER_ENCODING);
      return isSameOrInsideBuffer(topBuf, targetBuf);
    } catch (_e) {
      return false;
    }
  } else {
    try {
      resolvedTarget = FS.realpathSync.native(path);
      top = FS.realpathSync.native(PATH.dirname(path));
    } catch (_e) {
      return false;
    }
  }
  const prefix = resolvedTarget.endsWith(PATH.sep) ? resolvedTarget : resolvedTarget + PATH.sep;
  return top === resolvedTarget || top.startsWith(prefix);
}

function safeReadDirSync (path, withFileTypes) {
  const maxNameBytes = withFileTypes ? MAX_FAST_PATH_BYTES - Buffer.byteLength(path) - 1 : 0;
  if (maxNameBytes > 0) {
    try {
      const entries = FS.readdirSync(path, READDIR_WITH_FILE_TYPES);
      if (!entries.some(({ name }) => name.includes('\uFFFD') ||
        (name.length * 3 > maxNameBytes && Buffer.byteLength(name) > maxNameBytes))) {
        // Directory reads can succeed even when child lookups are denied.
        if (entries.length > 0) FS.lstatSync(PATH.join(path, entries[0].name));
        return entries;
      }
    } catch (_e) {
      // A typed read can fail while resolving an entry that a plain read could list.
    }
  }

  try {
    return Buffer.isBuffer(path) ? FS.readdirSync(path, BUFFER_ENCODING) : FS.readdirSync(path);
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

function isPlainRegExp(re) {
  if (Object.getPrototypeOf(re) !== RegExp.prototype) return false;
  const lastIndex = Object.getOwnPropertyDescriptor(re, 'lastIndex');
  return typeof (lastIndex && lastIndex.value) === 'number' && Object.getOwnPropertyNames(re).length === 1;
}

function walk (path, currentDepth, visited, state, isRoot, fsPath, name, dirent) {
  const { options, excludes, extensions, onEachFile, onEachDirectory } = state;
  const reportedPath = options.normalizePath ? path.replace(/\\/g, '/') : path;

  let stats;
  let isFile = dirent && dirent.isFile();
  let isDirectory = dirent && !isFile && dirent.isDirectory();
  if (!isFile && !isDirectory) {
    try {
      const lstatPath = isRoot ? stripTrailingSeparators(fsPath) : fsPath;
      stats = FS.lstatSync(lstatPath);
      if (lstatPath !== fsPath && !stats.isSymbolicLink() && !stats.isDirectory()) {
        stats = FS.lstatSync(fsPath);
      }
    }
    catch (_e) { return null; }
  }

  if (excludes && excludes.some(exclusion => testRegExp(exclusion, reportedPath))) return null;

  const isSymlink = stats && stats.isSymbolicLink();
  if (isSymlink && options.followSymlinks !== true) return null;

  if (isRoot && options.stayInRoot === true) {
    state.realpath = FS.realpathSync.native;
    state.bytePaths = PATH.sep === '/';
    try {
      fsPath = state.bytePaths ? state.realpath(path, BUFFER_ENCODING) : state.realpath(path);
    } catch (_e) {
      return null;
    }
    state.realRoot = fsPath;
    state.rootPrefix = state.bytePaths
      ? bufferPrefix(fsPath)
      : (fsPath.endsWith(PATH.sep) ? fsPath : fsPath + PATH.sep);
    state.ancestors = [];
  }

  let nextVisited = visited;

  if (isSymlink) {
    try {
      if (state.realRoot && !isRoot) {
        fsPath = state.bytePaths ? state.realpath(fsPath, BUFFER_ENCODING) : state.realpath(fsPath);
        const inRoot = state.bytePaths
          ? (fsPath.equals(state.realRoot) || startsWithBuffer(fsPath, state.rootPrefix))
          : (fsPath === state.realRoot || fsPath.startsWith(state.rootPrefix));
        if (!inRoot) {
          return null;
        }
      }
      stats = FS.statSync(fsPath);
    }
    catch (_e) { return null; }
    if (stats.isDirectory()) {
      if (!isRoot && pointsToAncestor(path, fsPath, state.ancestors)) {
        return null;
      }
      let symlinkKey;
      if (hasUsableIno(stats)) {
        symlinkKey = `${stats.dev}:${stats.ino}`;
      } else {
        try {
          symlinkKey = state.realRoot
            ? (state.bytePaths ? fsPath.toString('latin1') : fsPath)
            : canonicalKey(fsPath);
        } catch (_e) {
          return null;
        }
      }
      if (state.pendingRootKey !== undefined) {
        const pending = state.pendingRootKey;
        state.pendingRootKey = undefined;
        try {
          state.rootKey = state.realRoot
            ? (state.bytePaths ? pending.toString('latin1') : pending)
            : canonicalKey(pending);
        } catch (_e) {
          state.rootKey = null;
        }
      }
      if (visited.has(symlinkKey) || symlinkKey === state.rootKey) {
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
  if (isFile) {
    if (extensions) {
      ext = PATH.extname(name).toLowerCase();
      if (!testRegExp(extensions, ext)) return null;
    }
  } else if (isDirectory) {
    if (isRoot && !isSymlink) {
      if (hasUsableIno(stats)) {
        visited.add(`${stats.dev}:${stats.ino}`);
      } else {
        state.pendingRootKey = fsPath;
      }
    }
    // A joined child can resolve elsewhere when normalization removes a symlink and '..'.
    const withFileTypes = state.useFileTypes && !state.realRoot &&
      (!isRoot || PATH.normalize(fsPath) === fsPath) &&
      (options.depth === undefined || options.depth > currentDepth);
    dirData = safeReadDirSync(fsPath, withFileTypes);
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
    if (options.attributes) {
      options.attributes.forEach((attribute) => {
        switch (attribute) {
          case 'extension':
            if (ext === undefined) ext = PATH.extname(name).toLowerCase();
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
      item.children = [];
      if (dirData.length > 0) {
        const pathPrefix = isRoot ? PATH.join(path, 'a').slice(0, -1) : path + PATH.sep;
        const bytePaths = state.bytePaths;
        const sameFsPath = !bytePaths && fsPath === path;
        const fsPrefix = bytePaths
          ? bufferPrefix(fsPath)
          : (sameFsPath ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1));
        if (state.ancestors) state.ancestors.push(fsPath);
        for (let i = 0; i < dirData.length; i++) {
          const child = dirData[i];
          const isDirent = !bytePaths && typeof child !== 'string';
          const childName = bytePaths ? child.toString() : (isDirent ? child.name : child);
          const childPath = pathPrefix + childName;
          const childFsPath = bytePaths
            ? Buffer.concat([fsPrefix, child])
            : (sameFsPath ? childPath : fsPrefix + childName);
          const entry = walk(childPath, currentDepth + 1, nextVisited, state, false, childFsPath, childName, isDirent ? child : null);
          if (entry) item.children.push(entry);
          if (state.truncated) break;
        }
        if (state.ancestors) state.ancestors.pop();
      }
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

  let useFileTypes = !onEachFile && !onEachDirectory &&
    typeof currentDepth === 'number' && !isProxy(options) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(options)) &&
    (!excludes || excludes.every(isPlainRegExp)) &&
    (!extensions || isPlainRegExp(extensions));
  if (useFileTypes) {
    const props = Object.getOwnPropertyDescriptors(options);
    const attributes = props.attributes && props.attributes.value;
    useFileTypes = !Object.values(props).some(prop => !('value' in prop)) &&
      (!props.depth || props.depth.value === undefined || typeof props.depth.value === 'number') &&
      (!attributes || (Array.isArray(attributes) && !isProxy(attributes) &&
        Object.getPrototypeOf(attributes) === Array.prototype &&
        Object.entries(Object.getOwnPropertyDescriptors(attributes)).every(([name, { value }]) =>
          name === 'length' || value === 'type' || value === 'extension')));
  }

  const state = {
    options, excludes, extensions, onEachFile, onEachDirectory,
    useFileTypes,
    remaining: maxEntries, truncated: false,
  };
  return walk(path, currentDepth, new Set(), state, true, path, PATH.basename(path), null);
}

module.exports = directoryTree;
