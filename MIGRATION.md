# Upgrading to 4.0.0

After upgrading, trees can be smaller and directory sizes can drop due to the symlink changes below. (3.x warned with `DIRTREE_DEP001`–`DIRTREE_DEP003`; those warnings are removed in 4.0.0.)

- **Node.js.** 4.0.0 requires Node.js 22 or later. Upgrade to Node.js 22+, or stay on 3.x if you need an older Node version.
- **Following symlinks.** `followSymlinks` defaults to `false`; only an explicit `followSymlinks: true` follows links, and a symlink root returns `null` by default. This applies to the root entry and entries found during traversal, not symlinks in parent components of the supplied root path (see [README.md](README.md#limitations)). Pass `{ followSymlinks: true }` in the API or `--follow-symlinks` in the CLI to keep following links (without `--follow-symlinks`, the CLI fails on a symlink root).
- **Links to ancestors.** Even with `followSymlinks: true`, 4.0.0 skips directory symlinks below the root that point back to the walk root or to a directory containing the link (see [README.md](README.md#limitations)). Exclude those link paths on 3.x to preview the smaller tree, or update code that expects their entries.
- **Package imports.** 4.0.0 defines an `exports` map that exposes only the CommonJS entry point `.` and `./package.json` and blocks deep imports such as `directory-tree/lib/directory-tree`. Import from `'directory-tree'` instead (`import dirTree from 'directory-tree'` works via Node's CommonJS interop).
- **Invalid UTF-8 filenames (POSIX).** Entries whose names are not valid UTF-8 are now typically listed (with `U+FFFD` in `name` and `path` for undecodable bytes) and read by raw bytes instead of dropped or confused with a literal `U+FFFD` sibling as in 3.x; see [README.md](README.md#limitations) for collisions and root-path caveats.
- **Nullable result and optional `type` (TypeScript).** `dirTree(...)` returns `DirectoryTree | null`, and `DirectoryTree.type` is optional. Guard against `null` before reading properties, check `type` before using it, and request the `type` attribute when you need it.
- **Other TypeScript typings.** `StatsDataKey` is exported as `dirTree.StatsDataKey` (rename your alias if you already declared or augmented `directoryTree.StatsDataKey`), and `options` accepts `null`. The array form of `DirectoryTreeOptions.exclude` (`RegExp | readonly RegExp[]`) and `DirectoryTreeOptions.attributes` are `readonly` arrays, so `.push()` on those arrays and narrowing the false branch of `Array.isArray(exclude)` to `RegExp` fail to type-check. Copy before mutating (or keep a local mutable array), and use a type predicate to narrow `exclude`:

  ```ts
  const isRegExpList = (v: RegExp | readonly RegExp[]): v is readonly RegExp[] =>
    Array.isArray(v);
  ```
