'use strict';

const PATH = require('path');

function stripTrailingSeparators(p) {
  const minLength = PATH.parse(p).root.length;
  let end = p.length;
  while (end > minLength && (p[end - 1] === '/' || (PATH.sep === '\\' && p[end - 1] === '\\'))) {
    end--;
  }
  return end === p.length ? p : p.slice(0, end);
}

module.exports = stripTrailingSeparators;
