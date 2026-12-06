/* global __dirname, __filename, process, require */

const { Buffer } = require('node:buffer');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const scenarios = {
  wide: {},
  deep: {},
  balanced: {},
  attributes: { attributes: ['size', 'type', 'extension', 'mtime'] },
  extensions: { extensions: /^\.js$/ },
  exclude: {},
  depth: { depth: 2 },
};
const methods = ['lstatSync', 'statSync', 'readdirSync', 'realpathSync'];

function buildTrees(root) {
  let seed = 42;
  const extensions = ['js', 'json', 'md', 'txt'];

  function writeFile(dir, index) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const ext = extensions[seed >>> 30];
    fs.writeFileSync(path.join(dir, `f${index}.${ext}`), Buffer.alloc(1 + ((seed >>> 16) & 255)));
  }

  function buildBalanced(dir, depth) {
    fs.mkdirSync(dir);
    for (let i = 0; i < 10; i++) {
      if (depth === 3) {
        writeFile(dir, i);
      } else {
        buildBalanced(path.join(dir, `d${i}`), depth + 1);
      }
    }
  }

  const wide = path.join(root, 'wide');
  fs.mkdirSync(wide);
  for (let i = 0; i < 20000; i++) {
    writeFile(wide, i);
  }

  let deep = path.join(root, 'deep');
  fs.mkdirSync(deep);
  for (let i = 0; i < 300; i++) {
    deep = path.join(deep, 'd');
    fs.mkdirSync(deep);
  }

  buildBalanced(path.join(root, 'balanced'), 0);
}

function countEntries(tree) {
  return 1 + (tree.children || []).reduce((sum, child) => sum + countEntries(child), 0);
}

function scenarioOptions(root, name) {
  if (name !== 'exclude') return scenarios[name];
  const escaped = root.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  return { exclude: new RegExp(`^${escaped}[\\\\/](?:.*[\\\\/])?d0(?:[\\\\/]|$)`) };
}

function count(lib, root, name) {
  const calls = Object.fromEntries(methods.map(method => [method, 0]));
  const counted = (method, original) => function (...args) {
    calls[method]++;
    return original.apply(this, args);
  };
  for (const method of methods) {
    const original = fs[method];
    fs[method] = Object.assign(counted(method, original), original);
    if (original.native) fs[method].native = counted(method, original.native);
  }
  const tree = require(lib);
  const options = scenarioOptions(root, name);
  for (const method of methods) calls[method] = 0;
  const entries = countEntries(tree(root, options));
  return { entries, calls };
}

function time(lib, root, name, runs) {
  const tree = require(lib);
  const options = scenarioOptions(root, name);
  const startRss = process.resourceUsage().maxRSS;
  tree(root, options);
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    tree(root, options);
    times.push(performance.now() - start);
  }
  const peakRssKiB = process.resourceUsage().maxRSS - startRss;
  times.sort((a, b) => a - b);
  const middle = Math.floor(runs / 2);
  const medianMs = runs % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2;
  const p95Ms = times[Math.ceil(runs * 0.95) - 1];
  return { medianMs, p95Ms, peakRssKiB };
}

function main(args) {
  let lib = path.resolve(__dirname, '../lib/directory-tree.js');
  let runs = 15;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') {
      json = true;
    } else if (args[i] === '--lib' && args[i + 1] && !args[i + 1].startsWith('--')) {
      lib = path.resolve(args[++i]);
    } else if (args[i] === '--runs' && /^[1-9]\d*$/.test(args[i + 1]) && Number.isSafeInteger(Number(args[i + 1]))) {
      runs = Number(args[++i]);
    } else {
      process.stderr.write('Usage: node bench/run.js [--runs N] [--json] [--lib PATH]\n');
      process.exitCode = 1;
      return;
    }
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dt-bench-'));
  const results = [];
  try {
    buildTrees(root);
    for (const name of Object.keys(scenarios)) {
      const fixture = name === 'wide' || name === 'deep' ? name : 'balanced';
      const [counted, timed] = ['count', 'time'].map(mode => {
        const child = spawnSync(process.execPath, [
          __filename, '--worker', mode, lib, path.join(root, fixture), name, String(runs),
        ], { encoding: 'utf8' });
        if (child.error) throw child.error;
        if (child.status !== 0) throw new Error(`${name} benchmark failed: ${child.stderr || child.signal}`);
        return JSON.parse(child.stdout);
      });
      results.push({ name, ...counted, ...timed, entriesPerSecond: counted.entries * 1000 / timed.medianMs });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  const node = process.version;
  const cpus = os.cpus().length;
  if (json) {
    process.stdout.write(JSON.stringify({ node, cpus, runs, results }, null, 2) + '\n');
    return;
  }
  process.stdout.write([
    `Node ${node} · ${cpus} logical CPUs · ${runs} runs per scenario`,
    '',
    '| Scenario | Entries | Median ms | P95 ms | Entries/s | lstat | stat | readdir | realpath | Peak RSS Δ KiB |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...results.map(({ name, entries, medianMs, p95Ms, entriesPerSecond, calls, peakRssKiB }) =>
      `| ${name} | ${entries} | ${medianMs.toFixed(2)} | ${p95Ms.toFixed(2)} | ${Math.round(entriesPerSecond)} | ${methods.map(method => calls[method]).join(' | ')} | ${peakRssKiB} |`),
    '',
  ].join('\n'));
}

const args = process.argv.slice(2);
if (args[0] === '--worker') {
  const [, mode, lib, root, name, runs] = args;
  process.stdout.write(JSON.stringify(mode === 'count' ? count(lib, root, name) : time(lib, root, name, Number(runs))));
} else {
  main(args);
}
