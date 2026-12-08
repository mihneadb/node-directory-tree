'use strict';

const FS = require('fs');
const PATH = require('path');
const { promisify } = require('util');
const { isProxy, isRegExp } = require('util').types;
const FSP = FS.promises || {
  lstat: promisify(FS.lstat),
  stat: promisify(FS.stat),
  readdir: promisify(FS.readdir),
  realpath: promisify(FS.realpath.native || FS.realpath),
};
const stripTrailingSeparators = require('./strip-trailing-separators');
const FORBIDDEN_ATTRIBUTES = new Set(['__proto__', 'constructor', 'prototype']);
const READDIR_WITH_FILE_TYPES = { withFileTypes: true };
const BUFFER_ENCODING = { encoding: 'buffer' };
const SLASH_BYTE = 47;
const SLASH_BUFFER = Buffer.from('/');
const MAX_FAST_PATH_BYTES = process.platform === 'win32' ? 240 : 1000;

function isSkippedReadDirError(ex) {
  return Boolean(
    ex && (
      ex.code === 'EACCES' ||
      ex.code === 'EPERM' ||
      ex.code === 'ENOENT' ||
      ex.code === 'ENOTDIR' ||
      ex.code === 'EBUSY'
    )
  );
}

function hasUsableIno(stats) {
  return Number.isSafeInteger(stats.ino) && stats.ino > 0;
}

function toBuffer(p) {
  return Buffer.isBuffer(p) ? p : Buffer.from(p);
}

function isSameOrInsideBuffer(buf, target) {
  if (buf.equals(target)) return true;
  const len = target.length;
  if (target[len - 1] === SLASH_BYTE) {
    return buf.length >= len && buf.compare(target, 0, len, 0, len) === 0;
  }
  return buf.length > len &&
    buf[len] === SLASH_BYTE &&
    buf.compare(target, 0, len, 0, len) === 0;
}

function isSameOrInside(candidate, target) {
  if (Buffer.isBuffer(candidate) || Buffer.isBuffer(target)) {
    return isSameOrInsideBuffer(toBuffer(candidate), toBuffer(target));
  }
  const prefix = target.endsWith(PATH.sep) ? target : target + PATH.sep;
  return candidate === target || candidate.startsWith(prefix);
}

function resolveRealpath(realpath, p) {
  const resolved = realpath(p);
  return PATH.sep === '/' && resolved.includes('\uFFFD')
    ? realpath(p, BUFFER_ENCODING)
    : resolved;
}

function pathKey(p) {
  if (Buffer.isBuffer(p)) return p.toString('latin1');
  return PATH.sep === '/' ? Buffer.from(p).toString('latin1') : p;
}

function canonicalKey(p) {
  return PATH.sep === '/'
    ? FS.realpathSync.native(p, BUFFER_ENCODING).toString('latin1')
    : FS.realpathSync.native(p);
}

function pointsToAncestor(fsPath, parentCanonical) {
  if (parentCanonical) {
    return isSameOrInside(parentCanonical, fsPath);
  }
  try {
    let parentPath;
    if (Buffer.isBuffer(fsPath)) {
      const slash = fsPath.lastIndexOf(SLASH_BYTE);
      parentPath = slash === -1 ? '.' : fsPath.slice(0, slash || 1);
    } else {
      parentPath = PATH.dirname(fsPath);
    }
    const target = resolveRealpath(FS.realpathSync.native, fsPath);
    const top = resolveRealpath(FS.realpathSync.native, parentPath);
    return isSameOrInside(top, target);
  } catch (_e) {
    return false;
  }
}

function safeReadDirSync (path, withFileTypes, onError, reportedPath) {
  let needBuffer = Buffer.isBuffer(path);
  const maxNameBytes = withFileTypes && !needBuffer ? MAX_FAST_PATH_BYTES - Buffer.byteLength(path) - 1 : 0;
  if (maxNameBytes > 0) {
    try {
      const entries = FS.readdirSync(path, READDIR_WITH_FILE_TYPES);
      let fallback = false;
      for (let i = 0; i < entries.length; i++) {
        const name = entries[i].name;
        if (name.includes('\uFFFD')) {
          needBuffer = PATH.sep === '/';
          fallback = true;
          break;
        }
        if (name.length * 3 > maxNameBytes && Buffer.byteLength(name) > maxNameBytes) {
          fallback = true;
          break;
        }
      }
      if (!fallback) {
        // Directory reads can succeed even when child lookups are denied.
        if (entries.length > 0) FS.lstatSync(PATH.join(path, entries[0].name));
        return entries;
      }
    } catch (_e) {
      // A typed read can fail while resolving an entry that a plain read could list.
    }
  }

  try {
    if (needBuffer) return FS.readdirSync(path, BUFFER_ENCODING);
    const entries = FS.readdirSync(path);
    if (PATH.sep === '/' && entries.some(name => name.includes('\uFFFD'))) {
      return FS.readdirSync(path, BUFFER_ENCODING);
    }
    return entries;
  } catch(ex) {
    if (isSkippedReadDirError(ex)) {
      if (onError) onError(ex, reportedPath);
      return null;
    }
    throw ex;
  }
}

async function resolveRealpathAsync(realpath, p) {
  const resolved = await realpath(p);
  return PATH.sep === '/' && resolved.includes('\uFFFD')
    ? realpath(p, BUFFER_ENCODING)
    : resolved;
}

async function canonicalKeyAsync(p) {
  return PATH.sep === '/'
    ? (await FSP.realpath(p, BUFFER_ENCODING)).toString('latin1')
    : FSP.realpath(p);
}

async function pointsToAncestorAsync(fsPath, parentCanonical) {
  if (parentCanonical) {
    return isSameOrInside(parentCanonical, fsPath);
  }
  try {
    let parentPath;
    if (Buffer.isBuffer(fsPath)) {
      const slash = fsPath.lastIndexOf(SLASH_BYTE);
      parentPath = slash === -1 ? '.' : fsPath.slice(0, slash || 1);
    } else {
      parentPath = PATH.dirname(fsPath);
    }
    const target = await resolveRealpathAsync(FSP.realpath, fsPath);
    const top = await resolveRealpathAsync(FSP.realpath, parentPath);
    return isSameOrInside(top, target);
  } catch (_e) {
    return false;
  }
}

async function safeReadDirAsync (path, withFileTypes, onError, reportedPath) {
  let needBuffer = Buffer.isBuffer(path);
  const maxNameBytes = withFileTypes && !needBuffer ? MAX_FAST_PATH_BYTES - Buffer.byteLength(path) - 1 : 0;
  if (maxNameBytes > 0) {
    try {
      const entries = await FSP.readdir(path, READDIR_WITH_FILE_TYPES);
      let fallback = false;
      for (let i = 0; i < entries.length; i++) {
        const name = entries[i].name;
        if (name.includes('\uFFFD')) {
          needBuffer = PATH.sep === '/';
          fallback = true;
          break;
        }
        if (name.length * 3 > maxNameBytes && Buffer.byteLength(name) > maxNameBytes) {
          fallback = true;
          break;
        }
      }
      if (!fallback) {
        if (entries.length > 0) await FSP.lstat(PATH.join(path, entries[0].name));
        return entries;
      }
    } catch (_e) {
      // A typed read can fail while resolving an entry that a plain read could list.
    }
  }

  try {
    if (needBuffer) return await FSP.readdir(path, BUFFER_ENCODING);
    const entries = await FSP.readdir(path);
    if (PATH.sep === '/' && entries.some(name => name.includes('\uFFFD'))) {
      return await FSP.readdir(path, BUFFER_ENCODING);
    }
    return entries;
  } catch (ex) {
    if (isSkippedReadDirError(ex)) {
      if (onError) await onError(ex, reportedPath);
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

function compareByName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function normalizeRegExpList(option, optionName) {
  if (!option) return null;
  const list = Array.isArray(option) ? option : [option];
  if (list.length === 0) return null;
  const normalized = [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!isRegExp(entry)) {
      throw new TypeError(`Expected "${optionName}" option to be a RegExp or an array of RegExp`);
    }
    normalized.push(cloneIfStateful(entry));
  }
  return normalized;
}

function isPlainRegExp(re) {
  if (Object.getPrototypeOf(re) !== RegExp.prototype) return false;
  const lastIndex = Object.getOwnPropertyDescriptor(re, 'lastIndex');
  return typeof (lastIndex && lastIndex.value) === 'number' && Object.getOwnPropertyNames(re).length === 1;
}

function walk (path, currentDepth, visited, state, isRoot, fsPath, name, dirent, parentCanonical) {
  const { options, excludes, extensions, matches, onEachFile, onEachDirectory, onError } = state;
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
    catch (err) {
      if (onError && !(excludes && excludes.some(exclusion => testRegExp(exclusion, reportedPath)))) {
        onError(err, reportedPath);
      }
      return null;
    }
  }

  if (excludes && excludes.some(exclusion => testRegExp(exclusion, reportedPath))) return null;

  const isSymlink = stats && stats.isSymbolicLink();
  if (isSymlink && options.followSymlinks !== true) return null;

  if (isRoot && options.stayInRoot === true) {
    state.realpath = FS.realpathSync.native;
    try {
      fsPath = resolveRealpath(state.realpath, path);
    } catch (err) {
      if (onError) onError(err, reportedPath);
      return null;
    }
    state.realRoot = fsPath;
    state.rootPrefix = Buffer.isBuffer(fsPath)
      ? null
      : (fsPath.endsWith(PATH.sep) ? fsPath : fsPath + PATH.sep);
  }

  let nextVisited = visited;

  if (isSymlink) {
    try {
      if (state.realRoot && !isRoot) {
        fsPath = resolveRealpath(state.realpath, fsPath);
        const inRoot = (state.rootPrefix && !Buffer.isBuffer(fsPath))
          ? (fsPath === state.realRoot || fsPath.startsWith(state.rootPrefix))
          : isSameOrInsideBuffer(toBuffer(fsPath), toBuffer(state.realRoot));
        if (!inRoot) {
          return null;
        }
      }
      stats = FS.statSync(fsPath);
    }
    catch (err) {
      if (onError) onError(err, reportedPath);
      return null;
    }
    if (stats.isDirectory()) {
      if (!isRoot && pointsToAncestor(fsPath, parentCanonical)) {
        return null;
      }
      let symlinkKey;
      if (hasUsableIno(stats)) {
        symlinkKey = `${stats.dev}:${stats.ino}`;
      } else {
        try {
          symlinkKey = state.realRoot ? pathKey(fsPath) : canonicalKey(fsPath);
        } catch (err) {
          if (onError) onError(err, reportedPath);
          return null;
        }
      }
      if (state.pendingRootKey !== undefined) {
        const pending = state.pendingRootKey;
        state.pendingRootKey = undefined;
        try {
          state.rootKey = state.realRoot ? pathKey(pending) : canonicalKey(pending);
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
    if (matches && !matches.some(pattern => testRegExp(pattern, name))) {
      return null;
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
    const withFileTypes = state.useFileTypes && !state.realRoot && !Buffer.isBuffer(fsPath) &&
      (!isRoot || PATH.normalize(fsPath) === fsPath) &&
      (options.depth === undefined || options.depth > currentDepth);
    dirData = safeReadDirSync(fsPath, withFileTypes, onError, reportedPath);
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
        const isBufferDir = Buffer.isBuffer(dirData[0]);
        const sameFsPath = !isBufferDir && fsPath === path;
        const fsPrefix = isBufferDir
          ? (Buffer.isBuffer(fsPath)
            ? (fsPath[fsPath.length - 1] === SLASH_BYTE ? fsPath : Buffer.concat([fsPath, SLASH_BUFFER]))
            : Buffer.from(fsPath === path ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1)))
          : (sameFsPath ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1));
        const nextParent = state.realRoot ? fsPath : null;
        for (let i = 0; i < dirData.length; i++) {
          const child = dirData[i];
          const isDirent = !isBufferDir && typeof child !== 'string';
          const childName = isBufferDir ? child.toString() : (isDirent ? child.name : child);
          const childPath = pathPrefix + childName;
          const childFsPath = isBufferDir
            ? Buffer.concat([fsPrefix, child])
            : (sameFsPath ? childPath : fsPrefix + childName);
          const entry = walk(childPath, currentDepth + 1, nextVisited, state, false, childFsPath, childName, isDirent ? child : null, nextParent);
          if (entry) item.children.push(entry);
          if (state.truncated) break;
        }
      }
      if (state.sortComparator && item.children.length > 1) {
        item.children.sort(state.sortComparator);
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

async function walkAsync (path, currentDepth, visited, state, isRoot, fsPath, name, dirent, parentCanonical) {
  const { options, excludes, extensions, matches, onEachFile, onEachDirectory, onError } = state;
  const reportedPath = options.normalizePath ? path.replace(/\\/g, '/') : path;

  let stats;
  let isFile = dirent && dirent.isFile();
  let isDirectory = dirent && !isFile && dirent.isDirectory();
  if (!isFile && !isDirectory) {
    try {
      const lstatPath = isRoot ? stripTrailingSeparators(fsPath) : fsPath;
      stats = await FSP.lstat(lstatPath);
      if (lstatPath !== fsPath && !stats.isSymbolicLink() && !stats.isDirectory()) {
        stats = await FSP.lstat(fsPath);
      }
    }
    catch (err) {
      if (onError && !(excludes && excludes.some(exclusion => testRegExp(exclusion, reportedPath)))) {
        await onError(err, reportedPath);
      }
      return null;
    }
  }

  if (excludes && excludes.some(exclusion => testRegExp(exclusion, reportedPath))) return null;

  const isSymlink = stats && stats.isSymbolicLink();
  if (isSymlink && options.followSymlinks !== true) return null;

  if (isRoot && options.stayInRoot === true) {
    state.realpath = FSP.realpath;
    try {
      fsPath = await resolveRealpathAsync(state.realpath, fsPath);
    } catch (err) {
      if (onError) await onError(err, reportedPath);
      return null;
    }
    state.realRoot = fsPath;
    state.rootPrefix = Buffer.isBuffer(fsPath)
      ? null
      : (fsPath.endsWith(PATH.sep) ? fsPath : fsPath + PATH.sep);
  }

  let nextVisited = visited;

  if (isSymlink) {
    try {
      if (state.realRoot && !isRoot) {
        fsPath = await resolveRealpathAsync(state.realpath, fsPath);
        const inRoot = (state.rootPrefix && !Buffer.isBuffer(fsPath))
          ? (fsPath === state.realRoot || fsPath.startsWith(state.rootPrefix))
          : isSameOrInsideBuffer(toBuffer(fsPath), toBuffer(state.realRoot));
        if (!inRoot) {
          return null;
        }
      }
      stats = await FSP.stat(fsPath);
    }
    catch (err) {
      if (onError) await onError(err, reportedPath);
      return null;
    }
    if (stats.isDirectory()) {
      if (!isRoot && await pointsToAncestorAsync(fsPath, parentCanonical)) {
        return null;
      }
      let symlinkKey;
      if (hasUsableIno(stats)) {
        symlinkKey = `${stats.dev}:${stats.ino}`;
      } else {
        try {
          symlinkKey = state.realRoot ? pathKey(fsPath) : await canonicalKeyAsync(fsPath);
        } catch (err) {
          if (onError) await onError(err, reportedPath);
          return null;
        }
      }
      if (state.pendingRootKey !== undefined) {
        const pending = state.pendingRootKey;
        state.pendingRootKey = undefined;
        try {
          state.rootKey = state.realRoot ? pathKey(pending) : await canonicalKeyAsync(pending);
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
    if (matches && !matches.some(pattern => testRegExp(pattern, name))) {
      return null;
    }
  } else if (isDirectory) {
    if (isRoot && !isSymlink) {
      if (hasUsableIno(stats)) {
        visited.add(`${stats.dev}:${stats.ino}`);
      } else {
        state.pendingRootKey = fsPath;
      }
    }
    const withFileTypes = state.useFileTypes && !state.realRoot && !Buffer.isBuffer(fsPath) &&
      (!isRoot || PATH.normalize(fsPath) === fsPath) &&
      (options.depth === undefined || options.depth > currentDepth);
    dirData = await safeReadDirAsync(fsPath, withFileTypes, onError, reportedPath);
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
      await onEachFile(item, reportedPath, stats);
    }
  } else {
    if (options.depth === undefined || options.depth > currentDepth) {
      item.children = [];
      if (dirData.length > 0) {
        const pathPrefix = isRoot ? PATH.join(path, 'a').slice(0, -1) : path + PATH.sep;
        const isBufferDir = Buffer.isBuffer(dirData[0]);
        const sameFsPath = !isBufferDir && fsPath === path;
        const fsPrefix = isBufferDir
          ? (Buffer.isBuffer(fsPath)
            ? (fsPath[fsPath.length - 1] === SLASH_BYTE ? fsPath : Buffer.concat([fsPath, SLASH_BUFFER]))
            : Buffer.from(fsPath === path ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1)))
          : (sameFsPath ? pathPrefix : PATH.join(fsPath, 'a').slice(0, -1));
        const nextParent = state.realRoot ? fsPath : null;
        for (let i = 0; i < dirData.length; i++) {
          const child = dirData[i];
          const isDirent = !isBufferDir && typeof child !== 'string';
          const childName = isBufferDir ? child.toString() : (isDirent ? child.name : child);
          const childPath = pathPrefix + childName;
          const childFsPath = isBufferDir
            ? Buffer.concat([fsPrefix, child])
            : (sameFsPath ? childPath : fsPrefix + childName);
          const entry = await walkAsync(childPath, currentDepth + 1, nextVisited, state, false, childFsPath, childName, isDirent ? child : null, nextParent);
          if (entry) item.children.push(entry);
          if (state.truncated) break;
        }
      }
      if (state.sortComparator && item.children.length > 1) {
        item.children.sort(state.sortComparator);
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
      await onEachDirectory(item, reportedPath, stats);
    }
  }
  return item;
}

function prepareState(options, onEachFile, onEachDirectory, currentDepth) {
  options = options || {};

  const excludes = normalizeRegExpList(options.exclude, 'exclude');
  const matches = normalizeRegExpList(options.match, 'match');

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

  const sortOption = options.sort;
  let sortComparator = null;
  if (sortOption !== undefined && sortOption !== null && sortOption !== false) {
    if (sortOption === true) {
      sortComparator = compareByName;
    } else if (typeof sortOption === 'function') {
      sortComparator = sortOption;
    } else {
      throw new TypeError('Expected "sort" option to be a boolean or a comparator function');
    }
  }

  const onErrorOption = options.onError;
  if (onErrorOption !== undefined && onErrorOption !== null && typeof onErrorOption !== 'function') {
    throw new TypeError('Expected "onError" option to be a function');
  }
  const onError = onErrorOption || null;

  let useFileTypes = !onEachFile && !onEachDirectory && !onError &&
    typeof sortOption !== 'function' &&
    typeof currentDepth === 'number' && !isProxy(options) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(options)) &&
    (!excludes || excludes.every(isPlainRegExp)) &&
    (!matches || matches.every(isPlainRegExp)) &&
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

  return {
    options, excludes, extensions, matches, onEachFile, onEachDirectory, onError,
    sortComparator,
    useFileTypes,
    remaining: maxEntries, truncated: false,
  };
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
  const state = prepareState(options, onEachFile, onEachDirectory, currentDepth);
  return walk(path, currentDepth, new Set(), state, true, path, PATH.basename(path), null, null);
}

function anchorFsPath(p) {
  if (!p) return p;
  if (process.platform === 'win32') {
    const winPath = PATH.win32;
    const parsedRoot = winPath.parse(p).root;
    if (/^[A-Za-z]:$/.test(parsedRoot)) {
      return winPath.resolve(p);
    }
    if (parsedRoot === '\\' || parsedRoot === '/') {
      const cwdRoot = winPath.parse(process.cwd()).root;
      return cwdRoot.replace(/[\\/]+$/, '') + p;
    }
    if (parsedRoot) {
      return p;
    }
    const cwd = process.cwd();
    return cwd.endsWith('\\') || cwd.endsWith('/') ? cwd + p : cwd + '\\' + p;
  }
  if (PATH.isAbsolute(p)) return p;
  const cwd = process.cwd();
  return cwd.endsWith(PATH.sep) ? cwd + p : cwd + PATH.sep + p;
}

/**
 * Asynchronously builds a tree for a file or directory.
 * @param {string} path
 * @param {Object} [options]
 * @param {function} [onEachFile] Receives the item, reported path, and fs.Stats (may return a Promise).
 * @param {function} [onEachDirectory] Receives the same arguments after visiting children (may return a Promise).
 * @returns {Promise<Object|null>}
 */
async function directoryTreeAsync (path, options, onEachFile, onEachDirectory, currentDepth = 0) {
  let snapshotOptions = options || {};
  if (options && typeof options === 'object') {
    const attrs = options.attributes;
    snapshotOptions = {
      normalizePath: options.normalizePath,
      exclude: options.exclude,
      extensions: options.extensions,
      match: options.match,
      attributes: Array.isArray(attrs) ? attrs.slice() : attrs,
      followSymlinks: options.followSymlinks,
      stayInRoot: options.stayInRoot,
      maxEntries: options.maxEntries,
      depth: options.depth,
      sort: options.sort,
      onError: options.onError,
    };
  }
  const state = prepareState(snapshotOptions, onEachFile, onEachDirectory, currentDepth);
  const initialFsPath = anchorFsPath(path);
  return walkAsync(path, currentDepth, new Set(), state, true, initialFsPath, PATH.basename(path), null, null);
}

module.exports = directoryTree;
module.exports.async = directoryTreeAsync;
