# Threat model

## Assets and scope

Protect the integrity of the published npm package and its CI and release path,
along with users' filesystem paths, metadata, and CLI output files. This model
covers traversal through the library and CLI, JSON output, and the repository's
CI and publish workflows. Applications that embed the library and downstream
handling of the generated tree are outside this scope. [README](../README.md) ·
[CI workflow](../.github/workflows/node.js.yml) · [Publish workflow](../.github/workflows/publish.yml)

## Filesystem and caller inputs

- The caller supplies the input path and options. By default, the walk skips
  symlinks at the root entry and during traversal. Parent components of the
  supplied root path can still be symlinks. When following links, the walk uses
  best-effort ancestor checks and per-branch cycle detection. [README](../README.md#limitations)
- The library's opt-in `stayInRoot` starts the walk at the resolved root and
  skips followed links whose targets fail to resolve or fall outside it.
  Concurrent filesystem changes can race the check. The CLI exposes
  `--follow-symlinks` without `stayInRoot`. [README security notes](../README.md#security-notes) · [CLI](../bin/index.js)
- The library skips unreadable or vanished directories, broken symlinks,
  entries whose `lstat` fails, and devices, FIFOs, and sockets. Files with
  readable metadata can still be listed when their contents are unreadable.
  Unexpected `readdir` errors propagate. [README security notes](../README.md#security-notes)
- On POSIX, undecodable filename bytes are reported as `U+FFFD`. Reported
  `name` and `path` values can collide with siblings and cannot serve as unique
  keys or round-trip to the filesystem. [README limitations](../README.md#limitations)
- Trees expose paths and names by default. Requested `attributes` are limited
  to supported tree fields and non-function `fs.Stats` data. Unknown names,
  methods, `__proto__`, `constructor`, and `prototype` are ignored.
  [README options](../README.md#options)
- The library validates the types of its regex filters, and the CLI rejects
  invalid `--exclude` syntax. Valid patterns run as supplied and can still
  cause regular expression denial of service (ReDoS). Avoid untrusted
  patterns, including CLI `--exclude` input. `depth` limits directory depth,
  and the library-only `maxEntries` option caps included entries below the root.
  Work per directory remains uncapped. [README options](../README.md#options) · [README security notes](../README.md#security-notes) · [CLI](../bin/index.js)
- The CLI writes JSON to standard output by default. With `--output`, it
  writes to the caller-supplied path and overwrites an existing file.
  Destination selection is the caller's responsibility. [README CLI](../README.md#cli) · [CLI](../bin/index.js)

## CI and publishing

- The package has zero runtime dependencies and limits its `files` list to
  the library, CLI, and TypeScript declarations. Actions are pinned to full
  commit SHAs. CI has read-only contents access and checkout disables credential
  persistence. [Package manifest](../package.json) · [CI workflow](../.github/workflows/node.js.yml)
- Release verification checks that the tag matches the package version, installs
  dependencies, runs `npm run verify`, and dry-runs publishing. It has read-only
  contents access and no OIDC permission. [Publish workflow](../.github/workflows/publish.yml)
- Publishing requires an owner dispatch and explicit confirmation. The publish
  job checks out the verified commit, runs in the `npm-publish` environment,
  and publishes with provenance and `--ignore-scripts`. Only this job has
  `id-token: write`. The workflow is designed for npm Trusted Publishing via
  OIDC and references no stored npm token. Environment approval depends on
  configured required reviewers. [Publish workflow](../.github/workflows/publish.yml)
- Keep secrets, tokens, private paths, and hostnames out of commits.
  [AGENTS.md](../AGENTS.md#rules)

## Open questions

- Is the Trusted Publisher configured for this workflow in npm?
- Does the GitHub `npm-publish` environment currently have required reviewers?

The workflow documents both setup steps. The active settings are managed outside
the repository. [Publish workflow](../.github/workflows/publish.yml)
