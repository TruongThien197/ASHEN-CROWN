import fs from 'node:fs';
import path from 'node:path';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectTsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

const IMPORT_REGEX =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveLocalImport(fromFile, specifier) {
  if (!specifier.startsWith('.')) {
    return null;
  }
  const baseDir = path.dirname(fromFile);
  const rawTarget = path.resolve(baseDir, specifier);
  const candidates = [
    rawTarget,
    `${rawTarget}.ts`,
    `${rawTarget}.tsx`,
    path.join(rawTarget, 'index.ts'),
    path.join(rawTarget, 'index.tsx'),
  ];
  // Handle explicit .js/.jsx ESM specifiers mapping back to .ts/.tsx
  if (rawTarget.endsWith('.js')) {
    const stem = rawTarget.slice(0, -3);
    candidates.unshift(`${stem}.ts`, `${stem}.tsx`);
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.normalize(candidate);
    }
  }
  return null;
}

function findCycles() {
  const files = collectTsFiles(SRC_ROOT).map((f) => path.normalize(f));
  const adjacency = new Map();

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const deps = new Set();
    let match;
    IMPORT_REGEX.lastIndex = 0;
    while ((match = IMPORT_REGEX.exec(content)) !== null) {
      const spec = match[1] ?? match[2];
      if (!spec) continue;
      const resolved = resolveLocalImport(file, spec);
      if (resolved) {
        deps.add(resolved);
      }
    }
    adjacency.set(file, [...deps]);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map();
  const stack = [];
  const cycles = [];

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    const neighbors = adjacency.get(node) ?? [];
    for (const next of neighbors) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(next);
        const cycle = stack.slice(cycleStart).concat(next);
        cycles.push(cycle.map((p) => path.relative(process.cwd(), p)));
      } else if (nextState === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const file of files) {
    if ((state.get(file) ?? 0) === 0) {
      dfs(file);
    }
  }

  return { fileCount: files.length, cycles };
}

const { fileCount, cycles } = findCycles();
if (cycles.length > 0) {
  console.error(`Circular dependencies detected (${cycles.length}):`);
  for (const cycle of cycles) {
    console.error(`  - ${cycle.join(' -> ')}`);
  }
  process.exit(1);
}

console.log(`check-cycles: OK (${fileCount} files scanned, 0 cycles).`);
