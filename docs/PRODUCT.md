# Product principles

## Purpose

`directory-tree` turns a filesystem tree into a JavaScript object. Developers
can use the CommonJS API in Node.js, including from TypeScript, or invoke the
CLI to generate JSON. The package focuses on producing the tree, with options
for filtering, traversal, and metadata.
[README](../README.md) · [Package manifest](../package.json)

## Compatibility

- Releases follow SemVer. Breaking changes to the API, CLI, Node.js
  `engines`, or TypeScript declarations require explicit maintainer approval.
  [README](../README.md#node-support-and-compatibility) · [AGENTS.md](../AGENTS.md#rules)
- The package requires Node.js 22 or later. Users on older Node versions can
  stay on 3.x. Upgrade guidance and user-facing changes live in the migration
  guide and changelog. [Migration guide](../MIGRATION.md) · [Changelog](../CHANGELOG.md)
- Keep the README, TypeScript declarations, and CLI help in sync with library
  behavior. Use ES2018 syntax and APIs available in Node.js 22 in `lib/` and
  `bin/`. [AGENTS.md](../AGENTS.md#rules)
- The package has zero runtime dependencies. Adding one requires maintainer
  approval. Keep the package manifest's `files` list limited to `bin/`,
  `lib/`, and `index.d.ts`. [Package manifest](../package.json) · [AGENTS.md](../AGENTS.md#rules)

## Changes and releases

- Run `npm run verify` for lint, tests, and type checks. Fix ESLint violations
  without disabling rules. [AGENTS.md verification](../AGENTS.md#verification)
- Every bug or security fix needs a regression test that fails when the fix is
  reverted. [AGENTS.md rules](../AGENTS.md#rules)
- Pin GitHub Actions to full commit SHAs with version comments and use
  least-privilege permissions. Keep secrets, tokens, private paths, and hostnames
  out of commits. [AGENTS.md](../AGENTS.md#rules)
- The owner dispatches the publish workflow with a bare tag matching the
  package version. The workflow verifies the tagged commit before publishing,
  requires explicit confirmation, and sends prereleases to the `next` dist-tag.
  Agents never publish. Creating a tag or bumping the version requires an
  explicit maintainer request. [AGENTS.md](../AGENTS.md#releasing) · [Publish workflow](../.github/workflows/publish.yml)
