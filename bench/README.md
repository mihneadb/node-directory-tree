# Directory tree benchmark

Use Node 18 or later. Run `npm run --silent bench` for Markdown or
`npm run --silent bench -- --json` for JSON. Use `--runs N` to change the
default of 15 timed traversals. The runner uses only Node built-ins and
`package.json` excludes `bench/` from the npm package.

The fixtures use a fixed seed for file extensions and sizes. The wide tree has
20,000 files in one directory. The deep tree has 300 levels below the root.
The balanced tree branches ten ways through depth four, with files at depth
four. Its variants request size, type, extension and mtime, keep only JS files,
exclude directories named `d0`, or stop at depth two.

Each scenario is timed in a fresh process with one warm-up. Setup and cleanup
are outside the timings. Entries/s divides the number of returned nodes, including
the root, by the median time. P95 uses nearest rank. The four filesystem columns
count Node fs calls (including `realpathSync.native`) for one traversal in a separate process, so the timed
process loads the library with untouched fs methods. Peak RSS is the increase
in the process high-water mark from immediately before warm-up through the
timed runs.

## Compare two refs

Run both refs on the same machine with the same Node version and compare
medians and call counts. Point `--lib` at another checkout's library file:

```bash
git worktree add ../dt-base master
npm run --silent bench -- --lib ../dt-base/lib/directory-tree.js
npm run --silent bench
```

## Baseline

Library at `3c079f8` (unchanged on `master` `f4cfedd`). Node v24.22.1 · 8 logical CPUs · 15 runs per scenario. P95 is noisy on a shared machine; compare medians.

| Scenario | Entries | Median ms | P95 ms | Entries/s | lstat | stat | readdir | realpath | Peak RSS Δ KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wide | 20001 | 53.61 | 98.02 | 373049 | 20001 | 0 | 1 | 0 | 150392 |
| deep | 301 | 6.68 | 9.21 | 45053 | 301 | 0 | 301 | 0 | 16780 |
| balanced | 11111 | 31.18 | 95.17 | 356309 | 11111 | 0 | 1111 | 0 | 86296 |
| attributes | 11111 | 53.28 | 70.64 | 208538 | 11111 | 0 | 1111 | 0 | 186616 |
| extensions | 3573 | 33.74 | 121.06 | 105885 | 11111 | 0 | 1111 | 0 | 49736 |
| exclude | 8110 | 21.71 | 28.03 | 373529 | 8201 | 0 | 820 | 0 | 50992 |
| depth | 111 | 0.82 | 1.74 | 134689 | 111 | 0 | 111 | 0 | 10532 |

## Performance opportunities

Estimates below are hypotheses for this workload. Compare each change against
the baseline, including exact serialized output and callback order and arguments.

1. **Use directory entries when stat metadata is unnecessary.** Reading with
   `withFileTypes` could avoid up to 20,000 child lstat calls in wide and 11,110
   in balanced, likely saving tens of milliseconds. Keep stats for the root,
   symlinks, requested stat attributes and callbacks that receive stats. Check
   special file handling. Skipping stat can retain files that vanished after
   readdir. `withFileTypes` arrived in Node 10.10. Node 10.0–10.9 need a fallback
   in 3.x.
2. **Reuse names from readdir.** Pass each raw child name to the walker to skip
   20,000 basename calls in wide and 11,110 in balanced. Expect low single-digit
   milliseconds on wide and zero filesystem call savings. Preserve the root
   basename, native path construction and the reported path passed to callbacks.
3. **Reduce Stats attribute lookup work.** For the attributes scenario, a fast
   path for ordinary Stats data fields could simplify 10,000 size lookups;
   mtime needs its getter semantics. Expect a small part of the
   attributes overhead and zero filesystem call savings. Preserve attribute
   order, accessor receivers and handling of custom or forbidden names.
