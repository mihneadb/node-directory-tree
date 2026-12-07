# Upgrading to 4.0.0

3.x warns once per process (once per worker thread when used in workers) for the Node.js, `followSymlinks`, and ancestor-link changes below (`DIRTREE_DEP001`–`DIRTREE_DEP003`); the TypeScript and `exports` items do not emit warnings. `--no-deprecation` hides them, and under `--throw-deprecation` 3.x skips them rather than throwing.

- **Node.js (DIRTREE_DEP003).** Upgrade to Node.js 22 or later while using 3.x.
- **Following symlinks (DIRTREE_DEP001).** `followSymlinks` will default to `false`. Pass `{ followSymlinks: true }` in 3.x to keep following links and silence this warning. Pass `{ followSymlinks: false }` to adopt the new default now.
- **Links to ancestors (DIRTREE_DEP002).** The walk will skip symlinks to ancestor directories even with `followSymlinks: true`. Exclude those link paths in 3.x and update code that uses their entries.
- **TypeScript typings.** `StatsDataKey` is exported as `dirTree.StatsDataKey`; rename your alias if you already declared or augmented `directoryTree.StatsDataKey`. `options` accepts `null`. `DirectoryTreeOptions.exclude` and `DirectoryTreeOptions.attributes` are `readonly` arrays, so `.push()` on those properties and narrowing the false branch of `Array.isArray(exclude)` to `RegExp` fail to type-check; copy before mutating or keep a local mutable array.
- **TypeScript.** The return type will be `DirectoryTree | null`, and `DirectoryTree.type` will be optional. Handle a `null` result and check `type` before using it. Request the `type` attribute when you need it.
- **Package imports.** The package will define an `exports` map that blocks deep imports such as `directory-tree/lib/directory-tree`. Switch to the `directory-tree` package entry point in 3.x.
