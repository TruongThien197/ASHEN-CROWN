export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertFiniteNumber(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.push({ path, message: 'Expected a finite number.' });
    return false;
  }
  return true;
}

export function assertPositiveNumber(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): value is number {
  if (!assertFiniteNumber(value, path, issues)) {
    return false;
  }
  if (value <= 0) {
    issues.push({ path, message: 'Expected a strictly positive number (> 0).' });
    return false;
  }
  return true;
}

export function assertNonNegativeInt(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): value is number {
  if (!assertFiniteNumber(value, path, issues)) {
    return false;
  }
  if (!Number.isInteger(value) || value < 0) {
    issues.push({ path, message: 'Expected a non-negative integer.' });
    return false;
  }
  return true;
}

export function assertNonEmptyString(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    issues.push({ path, message: 'Expected a non-empty string.' });
    return false;
  }
  return true;
}

export function assertNoUnknownKeys(
  record: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
  path: string,
  issues: ValidationIssue[],
): void {
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      issues.push({ path: `${path}.${key}`, message: `Unknown property "${key}".` });
    }
  }
}

export function assertEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  issues: ValidationIssue[],
): value is T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    issues.push({
      path,
      message: `Expected one of [${allowed.join(', ')}], got ${JSON.stringify(value)}.`,
    });
    return false;
  }
  return true;
}

export function assertFiniteRange(
  value: unknown,
  minInclusive: number,
  maxInclusive: number,
  path: string,
  issues: ValidationIssue[],
): value is number {
  if (!assertFiniteNumber(value, path, issues)) {
    return false;
  }
  if (value < minInclusive || value > maxInclusive) {
    issues.push({
      path,
      message: `Expected value in [${minInclusive}, ${maxInclusive}], got ${value}.`,
    });
    return false;
  }
  return true;
}

export function assertUniqueIds<T extends { readonly id: string }>(
  items: readonly T[],
  path: string,
  issues: ValidationIssue[],
): ReadonlySet<string> {
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) continue;
    if (seen.has(item.id)) {
      issues.push({ path: `${path}[${i}].id`, message: `Duplicate ID "${item.id}".` });
    } else {
      seen.add(item.id);
    }
  }
  return seen;
}

export function assertAcyclicGraph(
  nodes: readonly { readonly id: string; readonly edges: readonly string[] }[],
  path: string,
  issues: ValidationIssue[],
): boolean {
  const adjacency = new Map<string, readonly string[]>();
  const knownIds = new Set<string>();

  for (const node of nodes) {
    knownIds.add(node.id);
    adjacency.set(node.id, node.edges);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let acyclic = true;

  function dfs(id: string): void {
    state.set(id, 1);
    stack.push(id);
    const edges = adjacency.get(id) ?? [];
    for (const target of edges) {
      if (!knownIds.has(target)) {
        issues.push({
          path: `${path}.${id}`,
          message: `Graph edge references unknown node "${target}".`,
        });
        continue;
      }
      const nextState = state.get(target) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(target);
        const cycle = stack.slice(cycleStart).concat(target);
        issues.push({
          path: `${path}.${id}`,
          message: `Cycle detected in DAG: ${cycle.join(' -> ')}.`,
        });
        acyclic = false;
      } else if (nextState === 0) {
        dfs(target);
      }
    }
    stack.pop();
    state.set(id, 2);
  }

  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      dfs(node.id);
    }
  }

  return acyclic;
}
