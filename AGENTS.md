# AGENTS.md

`directory-tree` is a public CommonJS npm package (`lib/directory-tree.js`), CLI (`bin/index.js`), and TypeScript declaration (`index.d.ts`).

## Gate

```bash
npm run verify
```

`npm run verify` (`lint` + `test` + `test-ts`) is the only local verification gate and runs in CI. All syntax, style, and Node-10-compatible ES2018 runtime checks for `lib/` and `bin/` are enforced by `eslint.config.mjs`—fix violations instead of disabling rules.

## Rules

- Runtime (`lib/`, `bin/`) must stay compatible with Node `>=10.0` (ES2018 syntax enforced by ESLint; avoid post-Node-10 runtime APIs).
- No breaking API, CLI, `engines`, or `index.d.ts` changes without explicit maintainer OK.
- Keep `index.d.ts`, `README.md`, and `bin/index.js` help text in sync with `lib/directory-tree.js`.
- Every bug or security fix requires a regression test that fails when the fix is reverted.
- Never run `npm publish`, create git tags, or bump `version` without explicit maintainer request.
- Do not add runtime `dependencies` without maintainer OK. Keep `package.json` `files` limited to `bin/`, `lib/`, and `index.d.ts`.
- Pin every GitHub Action to a full commit SHA with a `# vX.Y.Z` comment and least-privilege `permissions:`.
- Public repo: never commit secrets, tokens, private paths, or hostnames.

## Releasing

The owner dispatches the Publish to npm workflow with an existing bare version
tag such as `3.7.0` that matches `package.json`. Enable `confirm_publish` to publish
as the repository owner; the publish job is also meant to wait for approval in the `npm-publish` environment, which only gates once the owner has added required reviewers there. The default is a dry run without OIDC.
Agents never publish.
