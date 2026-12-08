# Changelog

Versions follow [semver](https://semver.org). Each entry lists what changed for users.

## 4.4.0

### Added

- Add `dirTree.async(path, options, onEachFile, onEachDirectory)` for non-blocking `Promise`-based directory traversal (with full option parity and async callback support).

## 4.3.0

### Added

- Add `onError` option (`(err, path) => void`) to observe skipped filesystem errors (such as permission errors, vanished directories, or broken followed symlinks).

## 4.2.0

### Added

- Add `sort` option (`boolean | ((a, b) => number)`) to sort each directory's `children` deterministically by `name` or with a custom comparator.

## 4.1.0

### Added

- Add `match` option (`RegExp | readonly RegExp[]`) to filter files by filename, including multi-part extensions (for example `/\.info\.mp3$/` or `/\.d\.ts$/`).

## 4.0.0

Trees can be smaller and directory sizes can drop compared to 3.x because of the symlink changes below. See [MIGRATION.md](MIGRATION.md) for upgrade steps.

### Breaking

- Require Node.js `>=22` (CI runs Node 22, 24, and 26 on Linux and Node 22 on Windows). Removed Node 10 compatibility shims.
- Add a package `exports` map exposing only the CommonJS entry point (`.`) and `./package.json`. Deep imports such as `directory-tree/lib/directory-tree` are blocked; `import dirTree from 'directory-tree'` works via Node's CommonJS interop.
- `followSymlinks` now defaults to `false`; only an explicit `followSymlinks: true` follows symbolic links encountered at the root entry or during traversal, and a symlink root returns `null` by default (symlinks in parent components of the supplied root path are still traversed; see [README.md](README.md#limitations)).
- CLI: add `--follow-symlinks`. Without it, passing a symlink as the root path fails with an error naming `--follow-symlinks`.
- Skip directory symlinks below the root that point back to the walk root or to a directory containing the link, even with `followSymlinks: true` (see [README.md](README.md#limitations)).
- Remove the 3.x deprecation warnings (`DIRTREE_DEP001`–`DIRTREE_DEP003`).

### Breaking (Types)

- Return `DirectoryTree | null` instead of `DirectoryTree`, and make `DirectoryTree.type` optional.
- Export `StatsDataKey` on the `directoryTree` namespace (`dirTree.StatsDataKey`).
- Accept `null` for `options`.
- Type the array form of `DirectoryTreeOptions.exclude` (`RegExp | readonly RegExp[]`) and `DirectoryTreeOptions.attributes` as `readonly` arrays.

### Fixed

- On POSIX, read directory entries with invalid UTF-8 names using raw byte paths so they are typically listed (with `U+FFFD` for undecodable bytes) instead of dropped or confused with a literal `U+FFFD` sibling; see [README.md](README.md#limitations) for collisions and path caveats.

## 3.9.0

### Changed

- Use directory entry types when stat metadata is unnecessary. Node 10.0–10.9 use plain directory reads. In the bundled benchmark (Node 26, 15 runs), median time fell from 96 to 11 ms (wide), 69 to 19 ms (balanced), 68 to 21 ms (extensions), and 52 to 16 ms (exclude). Peak RSS growth fell by 42%, 67%, 42%, and 47% in those runs, respectively. It also fell by 67% in the depth run. A regular file removed after `readdir` may still appear when its `lstat` is skipped.

## 3.8.1

### Internal

- Publish workflow: drop `registry-url` from `setup-node` so failed OIDC auth reports `ENEEDAUTH`, and assign `git rev-parse HEAD` before writing `GITHUB_OUTPUT`.
- Docs: clarify deprecation warning scope and `--throw-deprecation` behavior in `MIGRATION.md`, and note deprecation warnings on stderr in `README.md`.

## 3.8.0

### Added

- `stayInRoot` skips followed symlinks whose targets are outside the root.
- `maxEntries` caps the entries below the root and marks a partial tree with `truncated: true`.

## 3.7.2

### Fixed

- CLI: take inline `--flag=value` values whole instead of truncating at newlines.
- CLI: reject trailing junk in long-option tokens (such as `--pretty foo` and `--help trailing`).
- CLI: take dash-prefixed values for pending options (such as `-e -foo` and `-p -foo`) without short-flag cluster splitting.
- CLI: trim whitespace around comma-separated `--attributes` items.

### Internal

- Harden the npm publish workflow: separate `verify` from the OIDC `publish` job, publish with `--ignore-scripts`, tag prereleases (`-`) as `next`, and set top-level `permissions: {}` and job timeouts.

## 3.7.1

### Internal

- Simplify library traversal and CLI option parsing.

## 3.7.0

### Added

- Deprecation warnings for the 4.0.0 symlink and Node.js changes. See [MIGRATION.md](MIGRATION.md).

### Internal

- Add a manual npm Trusted Publishing workflow with a dry-run default.

## 3.6.8

- Removed all runtime dependencies. CLI parsing and JSON output are unchanged.
- Changed: help text is plain (no ANSI styling, including in color-capable terminals) and uses a fixed 80-column layout, and a pathologically long short-option cluster (over 100,000 characters), which used to crash with a stack overflow, is now parsed like any other argument (it can succeed or report a normal error). Exit codes for all other inputs are the same.

## 3.6.7

- Docs: README rewritten, FUNDING.yml and package.json funding added.

## 3.6.6

- Types: `onEachFile` and `onEachDirectory` now accept `null`, `DirectoryTree` includes optional non-function `fs.Stats` data properties, and `options.attributes` excludes `fs.Stats` method names.

## 3.6.5

- Fixed: the CLI reports errors on stderr as one `Error: ...` line and exits with code 1 (unknown flags, missing path, unreadable or nonexistent path, invalid `--exclude` regex, `--depth` that is not a non-negative integer, missing option values, unwritable `--output`). Previously these printed to stdout, exited 0, or crashed with a stack trace.
- Changed: a root path matched by `--exclude` now exits 1, like any other empty result. Output of successful runs is byte-identical to 3.6.4.
- Docs: README documents the positional path and `-h`; help text typos fixed.

## 3.6.4

- Docs: README corrected (callback arguments, `extensions` semantics, `exclude` on files, `followSymlinks`, `attributes`, `size`, TypeScript example) and CHANGELOG added. No runtime changes.

## 3.6.3

- Fixed: `exclude` and `extensions` patterns with the `g` or `y` flag no longer skip or misreport entries (matching is stateful on a shared RegExp); they now run on a per-call copy.
- Changed: a truthy `exclude` or `extensions` value that is not a `RegExp` (or, for `exclude`, an array of `RegExp`) now throws a `TypeError`. This includes duck-typed objects such as `{ test() {} }` and sparse arrays, which previously worked by accident. Falsy values (`undefined`, `null`, `false`, `''`, `0`) and an empty `exclude` array are still ignored.

## 3.6.2

- Fixed: symlinks are checked with `lstat` first, and symlink loops are detected per branch by device and inode, so repeated links to the same directory are handled consistently and cycles terminate.

## 3.6.1

- Fixed: `attributes` copies only plain `fs.Stats` data (no functions, `__proto__`, `constructor` or `prototype`).
- Fixed: directories that disappear or cannot be read during a walk (`ENOENT`, `ENOTDIR`, `EACCES`, `EPERM`, `EBUSY`) are skipped instead of aborting the walk. Other errors still throw.
- Fixed: callbacks and `exclude` receive the same path as `item.path`, normalized when `normalizePath` is set.
- Internal: ESLint, TypeScript type checks, CI on Node 20/22/24 and Windows, pinned GitHub Actions, `AGENTS.md`.
