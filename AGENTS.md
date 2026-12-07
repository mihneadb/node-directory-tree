# AGENTS.md

`directory-tree` is a public CommonJS npm package (`lib/directory-tree.js`), CLI (`bin/index.js`), and TypeScript declaration (`index.d.ts`).

## Verification

`npm run verify` is the only local gate. CI runs the same lint, test, and type checks. Fix ESLint violations without disabling rules.

## Rules

- Use ES2018 syntax and APIs available in Node 10 in `lib/` and `bin/`.
- No breaking API, CLI, `engines`, or `index.d.ts` changes without explicit maintainer OK.
- Keep `index.d.ts`, `README.md`, and `bin/index.js` help text in sync with `lib/directory-tree.js`.
- Every bug or security fix requires a regression test that fails when the fix is reverted.
- Never run `npm publish`, create git tags, or bump `version` without explicit maintainer request.
- Do not add runtime `dependencies` without maintainer OK. Keep `package.json` `files` limited to `bin/`, `lib/`, and `index.d.ts`.
- Pin every GitHub Action to a full commit SHA with a `# vX.Y.Z` comment and least-privilege `permissions:`.
- Never commit secrets, tokens, private paths, or hostnames.

## Releasing

The owner runs the Publish to npm workflow with a bare tag such as `3.7.0` that matches `package.json`. The `verify` job runs `npm ci`, `npm run verify`, and a dry-run publish with `contents: read` (no OIDC). Publishing requires `confirm_publish` and runs in a separate `publish` job (`needs: verify`) with `id-token: write` and `--ignore-scripts`; prerelease tags containing `-` publish under the `next` dist-tag. The `npm-publish` environment requires approval once the owner adds required reviewers. Agents never publish.
