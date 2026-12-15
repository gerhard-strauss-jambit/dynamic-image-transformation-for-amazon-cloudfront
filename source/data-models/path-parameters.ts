// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Path parameters: regex segments in a mapping's path pattern capture values from the request path,
 * and transformation policies reference those values in expressions.
 *
 *   mapping pattern  /auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)_(?<left>[0-9]+)_(?<top>[0-9]+)/*
 *   request path     /auto_980/2400_1350_0_125/2026/04/14/image.jpg
 *   parameters       { width: "2400", height: "1350", left: "0", top: "125", "1": "2400", ... }
 *   policy value     extract: ["{left}", "{top}", "{left}+{width}", "{top}+{height}"]
 *
 * Shared by the management API (validation, cross-checks), the container (matching, evaluation) and the
 * Admin UI (live preview), so all three interpret patterns and expressions identically.
 */

export const PATH_PARAMETER_MAX_REGEX_LENGTH = 200;
export const PATH_PARAMETER_MAX_GROUPS = 9;
export const EXPRESSION_MAX_LENGTH = 200;

const LITERAL_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const NAMED_GROUP = /\(\?<([A-Za-z_][A-Za-z0-9_]*)>/g;
const PARAMETER_NAME = /^(?:[A-Za-z_][A-Za-z0-9_]*|[1-9])$/;

export type PathPatternSegment =
  | { type: "literal"; value: string }
  | { type: "wildcard" }
  | { type: "regex"; source: string; regex: RegExp; groupCount: number; names: string[] };

export type PathParameters = Record<string, string>;

export class PathPatternError extends Error {}
export class ExpressionError extends Error {}

const splitSegments = (path: string): string[] => path.split("/").filter((s) => s.length > 0);

/**
 * Rejects regex constructs that can backtrack exponentially: a quantified group whose body contains an
 * unbounded quantifier, e.g. (a+)+ or (\d*)*, and back-references. Conservative by design.
 */
const findUnsafeRegexConstruct = (source: string): string | null => {
  if (/\\[1-9]|\\k</.test(source)) return "back-references are not allowed";
  const groupHasQuantifier: boolean[] = [];
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") {
      inClass = true;
    } else if (c === "(") {
      groupHasQuantifier.push(false);
    } else if (c === ")") {
      const inner = groupHasQuantifier.pop() ?? false;
      const next = source[i + 1];
      const quantified = next === "*" || next === "+" || next === "{";
      if (inner && quantified) return "nested quantifiers such as (a+)+ are not allowed";
      if ((inner || quantified) && groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
    } else if ((c === "*" || c === "+" || c === "{") && groupHasQuantifier.length > 0) {
      groupHasQuantifier[groupHasQuantifier.length - 1] = true;
    }
  }
  return null;
};

const compileRegexSegment = (source: string): PathPatternSegment => {
  if (source.length > PATH_PARAMETER_MAX_REGEX_LENGTH) {
    throw new PathPatternError(`Regex segment longer than ${PATH_PARAMETER_MAX_REGEX_LENGTH} characters`);
  }
  const unsafe = findUnsafeRegexConstruct(source);
  if (unsafe) throw new PathPatternError(`Regex segment "${source}": ${unsafe}`);
  let regex: RegExp;
  let groupCount: number;
  try {
    // Anchored to the whole segment; case-insensitive like the literal segments of a pattern.
    regex = new RegExp(`^(?:${source})$`, "i");
    groupCount = (new RegExp(`${source}|`).exec("") as RegExpExecArray).length - 1;
  } catch (e) {
    throw new PathPatternError(`Regex segment "${source}" is not a valid regular expression`);
  }
  if (groupCount === 0) {
    throw new PathPatternError(
      `Segment "${source}" is neither a literal (letters, digits, . _ -) nor a regex with a capture group, e.g. ([0-9]+)`
    );
  }
  const names = [...source.matchAll(NAMED_GROUP)].map((m) => m[1]);
  return { type: "regex", source, regex, groupCount, names };
};

/**
 * Splits a path pattern into literal, regex and wildcard segments and validates it.
 * Throws PathPatternError with a user-facing message when the pattern is invalid.
 */
export const parsePathPattern = (pattern: string): PathPatternSegment[] => {
  if (!pattern.startsWith("/")) throw new PathPatternError("Path pattern must start with /");
  if (pattern.includes("//")) throw new PathPatternError("Path pattern must not contain //");
  if (pattern.endsWith("*/")) throw new PathPatternError("* is only allowed as the last segment");
  const raw = splitSegments(pattern);
  const segments = raw.map((segment, index): PathPatternSegment => {
    if (segment === "*") {
      if (index !== raw.length - 1) throw new PathPatternError("* is only allowed as the last segment");
      return { type: "wildcard" };
    }
    if (LITERAL_SEGMENT.test(segment)) return { type: "literal", value: segment };
    return compileRegexSegment(segment);
  });

  const regexSegments = segments.filter((s) => s.type === "regex");
  if (regexSegments.length > 0) {
    if (segments[0].type !== "literal") {
      throw new PathPatternError("A pattern with regex segments must start with a literal segment, e.g. /images/");
    }
    const total = regexSegments.reduce((n, s) => n + (s.type === "regex" ? s.groupCount : 0), 0);
    if (total > PATH_PARAMETER_MAX_GROUPS) {
      throw new PathPatternError(`At most ${PATH_PARAMETER_MAX_GROUPS} capture groups are allowed`);
    }
    const names = regexSegments.flatMap((s) => (s.type === "regex" ? s.names : []));
    const duplicate = names.find((name, i) => names.indexOf(name) !== i);
    if (duplicate) throw new PathPatternError(`Capture group name "${duplicate}" is used more than once`);
  }
  return segments;
};

/** Returns null when the pattern is valid, otherwise the error message. */
export const validatePathPattern = (pattern: string): string | null => {
  try {
    parsePathPattern(pattern);
    return null;
  } catch (e) {
    return e instanceof PathPatternError ? e.message : "Invalid path pattern";
  }
};

export const hasRegexSegments = (pattern: string): boolean => {
  try {
    return parsePathPattern(pattern).some((s) => s.type === "regex");
  } catch {
    return false;
  }
};

/**
 * Parameter names a pattern provides: every named group plus the positional numbers 1..n,
 * counted across all regex segments. Empty for invalid patterns.
 */
export const getParameterNames = (pattern: string | undefined | null): string[] => {
  if (!pattern) return [];
  let segments: PathPatternSegment[];
  try {
    segments = parsePathPattern(pattern);
  } catch {
    return [];
  }
  const names: string[] = [];
  let position = 0;
  for (const segment of segments) {
    if (segment.type !== "regex") continue;
    names.push(...segment.names);
    for (let i = 0; i < segment.groupCount; i++) names.push(String(++position));
  }
  return names;
};

/**
 * Normalizes a pattern for comparison and cache keys: repeated, leading and trailing slashes are removed and
 * literal segments are lower-cased. Regex segments keep their case (\d and \D differ).
 */
export const normalizePathPattern = (pattern: string): string =>
  pattern
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .replace(/^\//, "")
    .split("/")
    .map((segment) => (LITERAL_SEGMENT.test(segment) ? segment.toLowerCase() : segment))
    .join("/");

export interface PathPatternMatch {
  /** Named and positional capture values, taken from the request path with its original case */
  params: PathParameters;
  /** Number of leading request segments matched by the literal and regex segments of the pattern */
  consumedSegments: number;
}

/**
 * Matches a request path against a pattern with the semantics of the container's mapping lookup:
 * literal segments compare case-insensitively, a regex segment must match one whole segment, a trailing *
 * needs at least one more segment, and a pattern without * matches as a prefix.
 * Returns null when the path does not match or the pattern is invalid.
 */
export const matchPathPattern = (
  pattern: string | PathPatternSegment[],
  requestPath: string
): PathPatternMatch | null => {
  let segments: PathPatternSegment[];
  try {
    segments = typeof pattern === "string" ? parsePathPattern(pattern) : pattern;
  } catch {
    return null;
  }
  const requestSegments = splitSegments(requestPath);
  // No prototype, so a group named like an Object property (e.g. constructor) is just a key.
  const params: PathParameters = Object.create(null);
  let position = 0;
  let consumed = 0;

  for (const segment of segments) {
    if (segment.type === "wildcard") {
      return requestSegments.length > consumed ? { params, consumedSegments: consumed } : null;
    }
    const value = requestSegments[consumed];
    if (value === undefined) return null;
    if (segment.type === "literal") {
      if (segment.value.toLowerCase() !== value.toLowerCase()) return null;
    } else {
      const match = segment.regex.exec(value);
      if (!match) return null;
      for (let i = 1; i <= segment.groupCount; i++) params[String(++position)] = match[i] ?? "";
      for (const name of segment.names) params[name] = match.groups?.[name] ?? "";
    }
    consumed++;
  }
  return { params, consumedSegments: consumed };
};

/** Removes the segments matched by the pattern from the request path; unchanged when it does not match. */
export const stripMatchedSegments = (pattern: string, requestPath: string): string => {
  const match = matchPathPattern(pattern, requestPath);
  if (!match || match.consumedSegments === 0) return requestPath;
  const rest = splitSegments(requestPath).slice(match.consumedSegments);
  const trailingSlash = rest.length > 0 && requestPath.endsWith("/");
  return "/" + rest.join("/") + (trailingSlash ? "/" : "");
};

// ---------------------------------------------------------------------------------------------------------------
// Expressions: numbers, {name}, + - * /, parentheses, min(a, b, ...), max(a, b, ...), round(a)
// Evaluated by a small recursive-descent parser; never by eval.
// ---------------------------------------------------------------------------------------------------------------

type Node =
  | { kind: "number"; value: number }
  | { kind: "param"; name: string }
  | { kind: "unary"; op: "-"; operand: Node }
  | { kind: "binary"; op: "+" | "-" | "*" | "/"; left: Node; right: Node }
  | { kind: "call"; fn: "min" | "max" | "round"; args: Node[] };

const FUNCTIONS = { min: [1, Infinity], max: [1, Infinity], round: [1, 1] } as const;

export const isExpression = (value: unknown): value is string => typeof value === "string" && value.includes("{");

export const parseExpression = (input: string): Node => {
  if (input.length > EXPRESSION_MAX_LENGTH) {
    throw new ExpressionError(`Expression longer than ${EXPRESSION_MAX_LENGTH} characters`);
  }
  let pos = 0;
  const skip = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  };
  const peek = () => {
    skip();
    return input[pos];
  };
  const fail = (message: string): never => {
    throw new ExpressionError(`${message} at position ${pos + 1} in "${input}"`);
  };
  const expect = (c: string) => {
    if (peek() !== c) fail(`Expected "${c}"`);
    pos++;
  };

  const parseSum = (): Node => {
    let node = parseProduct();
    while (peek() === "+" || peek() === "-") {
      const op = input[pos++] as "+" | "-";
      node = { kind: "binary", op, left: node, right: parseProduct() };
    }
    return node;
  };
  const parseProduct = (): Node => {
    let node = parseUnary();
    while (peek() === "*" || peek() === "/") {
      const op = input[pos++] as "*" | "/";
      node = { kind: "binary", op, left: node, right: parseUnary() };
    }
    return node;
  };
  const parseUnary = (): Node => {
    if (peek() === "-") {
      pos++;
      return { kind: "unary", op: "-", operand: parseUnary() };
    }
    if (peek() === "+") {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };
  const parsePrimary = (): Node => {
    const c = peek();
    if (c === undefined) return fail("Unexpected end of expression");
    if (c === "(") {
      pos++;
      const node = parseSum();
      expect(")");
      return node;
    }
    if (c === "{") {
      const end = input.indexOf("}", pos);
      if (end < 0) fail("Missing }");
      const name = input.slice(pos + 1, end).trim();
      if (!PARAMETER_NAME.test(name)) fail(`Invalid parameter name "${name}"`);
      pos = end + 1;
      return { kind: "param", name };
    }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(input.slice(pos));
    if (number) {
      pos += number[0].length;
      return { kind: "number", value: Number(number[0]) };
    }
    const ident = /^[a-z]+/.exec(input.slice(pos));
    if (ident && Object.prototype.hasOwnProperty.call(FUNCTIONS, ident[0])) {
      const fn = ident[0] as keyof typeof FUNCTIONS;
      pos += fn.length;
      expect("(");
      const args = [parseSum()];
      while (peek() === ",") {
        pos++;
        args.push(parseSum());
      }
      expect(")");
      const [minArgs, maxArgs] = FUNCTIONS[fn];
      if (args.length < minArgs || args.length > maxArgs) fail(`Wrong number of arguments for ${fn}()`);
      return { kind: "call", fn, args };
    }
    return fail(`Unexpected "${c}"`);
  };

  const node = parseSum();
  if (peek() !== undefined) fail(`Unexpected "${input[pos]}"`);
  return node;
};

const collectParams = (node: Node, into: Set<string>): void => {
  switch (node.kind) {
    case "param":
      into.add(node.name);
      break;
    case "unary":
      collectParams(node.operand, into);
      break;
    case "binary":
      collectParams(node.left, into);
      collectParams(node.right, into);
      break;
    case "call":
      node.args.forEach((arg) => collectParams(arg, into));
      break;
  }
};

const evaluateNode = (node: Node, params: PathParameters): number => {
  switch (node.kind) {
    case "number":
      return node.value;
    case "param": {
      const raw = Object.prototype.hasOwnProperty.call(params, node.name) ? params[node.name] : undefined;
      if (typeof raw !== "string") throw new ExpressionError(`Path parameter {${node.name}} is not provided by the mapping`);
      const value = Number(raw);
      if (raw.trim() === "" || !Number.isFinite(value)) {
        throw new ExpressionError(`Path parameter {${node.name}} is not a number: "${raw}"`);
      }
      return value;
    }
    case "unary":
      return -evaluateNode(node.operand, params);
    case "binary": {
      const left = evaluateNode(node.left, params);
      const right = evaluateNode(node.right, params);
      if (node.op === "+") return left + right;
      if (node.op === "-") return left - right;
      if (node.op === "*") return left * right;
      if (right === 0) throw new ExpressionError("Division by zero");
      return left / right;
    }
    case "call": {
      const args = node.args.map((arg) => evaluateNode(arg, params));
      if (node.fn === "min") return Math.min(...args);
      if (node.fn === "max") return Math.max(...args);
      return Math.round(args[0]);
    }
  }
};

/** Evaluates an expression; the result is rounded to a whole number. Throws ExpressionError. */
export const evaluateExpression = (expression: string, params: PathParameters): number => {
  const result = evaluateNode(parseExpression(expression), params);
  if (!Number.isFinite(result)) throw new ExpressionError(`Expression "${expression}" has no finite result`);
  return Math.round(result);
};

/** Parameter names an expression references. Throws ExpressionError for invalid syntax. */
export const getExpressionParameters = (expression: string): string[] => {
  const names = new Set<string>();
  collectParams(parseExpression(expression), names);
  return [...names];
};

/** Calls fn for every expression string inside value, with its path relative to value. */
export const forEachExpression = (
  value: unknown,
  fn: (expression: string, path: (string | number)[]) => void,
  path: (string | number)[] = []
): void => {
  if (isExpression(value)) {
    fn(value, path);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => forEachExpression(item, fn, [...path, i]));
  } else if (value !== null && typeof value === "object") {
    Object.entries(value).forEach(([key, item]) => forEachExpression(item, fn, [...path, key]));
  }
};

/** Deep copy of value with every expression replaced by the result of replacer. */
export const mapExpressions = (value: unknown, replacer: (expression: string) => unknown): unknown => {
  if (isExpression(value)) return replacer(value);
  if (Array.isArray(value)) return value.map((item) => mapExpressions(item, replacer));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapExpressions(v, replacer)]));
  }
  return value;
};

/** Deep copy of a transformation value with all expressions evaluated. Throws ExpressionError. */
export const resolveParameters = <T>(value: T, params: PathParameters): T =>
  mapExpressions(value, (expression) => evaluateExpression(expression, params)) as T;

/** All parameter names referenced by the transformations of a policy JSON; invalid expressions are skipped. */
export const getReferencedParameters = (policyJSON: unknown): string[] => {
  const names = new Set<string>();
  const transformations = (policyJSON as { transformations?: unknown[] } | null)?.transformations;
  if (!Array.isArray(transformations)) return [];
  for (const transformation of transformations) {
    forEachExpression((transformation as { value?: unknown })?.value, (expression) => {
      try {
        getExpressionParameters(expression).forEach((name) => names.add(name));
      } catch {
        // syntax errors are reported by policy validation
      }
    });
  }
  return [...names];
};

/** Parameters the policy references that the mapping's path pattern does not provide. */
export const findMissingParameters = (pathPattern: string | undefined | null, policyJSON: unknown): string[] => {
  const provided = new Set(getParameterNames(pathPattern));
  return getReferencedParameters(policyJSON).filter((name) => !provided.has(name));
};
