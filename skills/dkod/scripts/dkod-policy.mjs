// Built by packages/dkoder-plugin/scripts/build-policy.ts from dkod-app. Do not edit: run `bun run --cwd packages/dkoder-plugin build:policy`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

var STUBS = new Set(["git", "python3"]);
async function which(host, dirs, name) {
  for (const dir of dirs)
    if (await host.exists(`${dir}/${name}`).catch(() => false))
      return dir;
  return null;
}
async function realTool(host, tool) {
  if (!STUBS.has(tool) || host.path === undefined)
    return true;
  const path = await host.path().catch(() => {
    return;
  }) ?? "";
  const dirs = path.split(":").filter((d) => d !== "").map((d) => d.replace(/\/+$/, "") || "/");
  if (await which(host, dirs, tool) !== "/usr/bin")
    return true;
  const select = await which(host, dirs, "xcode-select");
  if (select === null)
    return true;
  const r = await host.run([`${select}/xcode-select`, "-p"], { timeoutMs: 5000 }).catch(() => null);
  if (r === null)
    return true;
  const developer = r.exitCode === 0 ? r.stdout.trim() : "";
  return developer !== "" && await host.exists(`${developer}/usr/bin/${tool}`).catch(() => false);
}
async function runReal(host, argv, init, known) {
  const tool = argv[0] ?? "";
  if (STUBS.has(tool)) {
    let real = known.get(tool);
    if (real === undefined)
      known.set(tool, real = realTool(host, tool));
    if (!await real)
      return { exitCode: 127, stdout: "", stderr: `${tool}: only the macOS stub is installed, so it did not run` };
  }
  return host.run(argv, init);
}

var MAX_PATTERN_LENGTH = 200;
var MAX_UNBOUNDED = 4;
var MAX_LINE_LENGTH = 2000;
function patternProblems(pattern, flags = "") {
  const problems = [];
  if (pattern.length === 0)
    problems.push("the pattern is empty");
  if (pattern.length > MAX_PATTERN_LENGTH)
    problems.push(`the pattern is longer than ${MAX_PATTERN_LENGTH} characters`);
  if (!/^i?$/.test(flags))
    problems.push('the only flag allowed is "i"');
  if (/\\[1-9]|\\k</.test(pattern))
    problems.push("back-references are not allowed");
  if (problems.length > 0)
    return problems;
  try {
    new RegExp(pattern, flags);
  } catch (err) {
    return [`the pattern does not compile: ${err.message}`];
  }
  const stack = [{ risky: false }];
  let unbounded = 0;
  let i = 0;
  const isQuant = (at) => {
    const c = pattern[at];
    if (c === "*" || c === "+" || c === "?")
      return true;
    return c === "{" && /^\{\d+(,\d*)?\}/.test(pattern.slice(at));
  };
  const unboundedAt = (at) => {
    const c = pattern[at];
    if (c === "*" || c === "+")
      return true;
    return c === "{" && /^\{\d+,\}/.test(pattern.slice(at));
  };
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === "\\") {
      i += 2;
    } else if (c === "[") {
      i += 1;
      while (i < pattern.length && pattern[i] !== "]")
        i += pattern[i] === "\\" ? 2 : 1;
      i += 1;
    } else if (c === "(") {
      stack.push({ risky: false });
      i += 1;
      if (pattern[i] === "?") {
        const next = pattern[i + 1];
        if (next === "<" && (pattern[i + 2] === "=" || pattern[i + 2] === "!"))
          i += 3;
        else if (next === "<")
          i = pattern.indexOf(">", i) + 1 || pattern.length;
        else
          i += 2;
      }
      continue;
    } else if (c === ")") {
      const inner = stack.pop() ?? { risky: false };
      i += 1;
      if (isQuant(i)) {
        if (inner.risky) {
          problems.push("a repeated group may not contain another repeat or a choice (|), because it can backtrack without end");
          break;
        }
        stack[stack.length - 1].risky = true;
      } else if (inner.risky) {
        stack[stack.length - 1].risky = true;
      }
      continue;
    } else if (c === "|") {
      stack[stack.length - 1].risky = true;
      i += 1;
      continue;
    } else {
      i += 1;
    }
    if (isQuant(i)) {
      stack[stack.length - 1].risky = true;
      if (unboundedAt(i))
        unbounded += 1;
    }
  }
  if (unbounded > MAX_UNBOUNDED)
    problems.push(`the pattern has more than ${MAX_UNBOUNDED} open-ended repeats (*, +)`);
  return problems;
}
function compileSafe(pattern, flags = "") {
  return patternProblems(pattern, flags).length === 0 ? new RegExp(pattern, flags) : null;
}

var cache = new Map;
function escapeChar(c) {
  return /[\\^$.|+()[\]{}*?]/.test(c) ? `\\${c}` : c;
}
function globToRegExp(glob) {
  const hit = cache.get(glob);
  if (hit)
    return hit;
  let out = "";
  let i = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          out += "(?:[^/]+/)*";
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i += 1;
      }
    } else if (c === "?") {
      out += "[^/]";
      i += 1;
    } else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end === -1) {
        out += "\\{";
        i += 1;
      } else {
        const words = glob.slice(i + 1, end).split(",").map((w) => [...w].map(escapeChar).join(""));
        out += `(?:${words.join("|")})`;
        i = end + 1;
      }
    } else {
      out += escapeChar(c);
      i += 1;
    }
  }
  const re = new RegExp(`^${out}$`);
  if (cache.size > 500)
    cache.clear();
  cache.set(glob, re);
  return re;
}
function matchGlob(glob, path) {
  const target = glob.includes("/") ? path : path.split("/").pop() ?? path;
  return globToRegExp(glob).test(target);
}
function matchAny(globs, path) {
  return globs.some((g) => matchGlob(g, path));
}
var ALWAYS_SKIPPED = ["**/node_modules/**", "node_modules/**", ".git/**", "**/.git/**", "**/vendor/**", "vendor/**"];

function yamlDocs(text) {
  const lines = text.split(/\r?\n/);
  const docs = [];
  let start = 0;
  const flush = (end) => {
    if (end <= start)
      return;
    const body = lines.slice(start, end);
    let kind = null;
    let kindLine = start + 1;
    for (let i = 0;i < body.length; i++) {
      const m = /^kind:\s*["']?([A-Za-z]+)/.exec(body[i]);
      if (m) {
        kind = m[1];
        kindLine = start + i + 1;
        break;
      }
    }
    docs.push({ text: body.join(`
`), startLine: start + 1, kind, kindLine });
  };
  for (let i = 0;i < lines.length; i++) {
    if (/^---\s*$/.test(lines[i])) {
      flush(i);
      start = i + 1;
    }
  }
  flush(lines.length);
  return docs;
}
function lineIn(doc, re) {
  const lines = doc.text.split(`
`);
  for (let i = 0;i < lines.length; i++)
    if (re.test(lines[i]))
      return doc.startLine + i;
  return null;
}
function templatedKey(doc, key) {
  const lines = doc.text.split(`
`);
  for (let i = 0;i < lines.length; i++) {
    if (!new RegExp(`^\\s*${key}:`).test(lines[i]))
      continue;
    if (lines[i].includes("{{"))
      return true;
    const next = lines.slice(i + 1).find((l) => l.trim() !== "");
    if (next !== undefined && next.trim().startsWith("{{"))
      return true;
  }
  return false;
}
function dockerInstructions(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i];
    const startLine = i + 1;
    if (/^\s*(#|$)/.test(first)) {
      i += 1;
      continue;
    }
    let joined = first;
    while (/\\\s*$/.test(joined) && i + 1 < lines.length) {
      joined = joined.replace(/\\\s*$/, " ") + lines[i + 1];
      i += 1;
    }
    i += 1;
    const m = /^\s*([A-Za-z]+)\s*(.*)$/.exec(joined);
    if (m)
      out.push({ op: m[1].toUpperCase(), args: m[2].trim(), line: startLine });
  }
  return out;
}
function fromLines(instructions) {
  const out = [];
  for (const ins of instructions) {
    if (ins.op !== "FROM")
      continue;
    const words = ins.args.split(/\s+/).filter((w) => w !== "" && !w.startsWith("--"));
    const image = words[0] ?? "";
    const asAt = words.findIndex((w) => w.toUpperCase() === "AS");
    out.push({ image, alias: asAt >= 0 ? words[asAt + 1] ?? null : null, line: ins.line });
  }
  return out;
}
function imageTag(ref) {
  const digest = ref.includes("@sha256:");
  const name = ref.split("@")[0];
  const slash = name.lastIndexOf("/");
  const colon = name.indexOf(":", slash + 1);
  if (colon === -1)
    return { tag: "latest", implicit: true, digest };
  return { tag: name.slice(colon + 1), implicit: false, digest };
}

var DOCKERFILES = ["Dockerfile", "Dockerfile.*", "*.Dockerfile", "*.dockerfile"];
var YAML = ["*.yaml", "*.yml"];
var TESTS = ["**/test/**", "**/tests/**", "**/__tests__/**", "**/fixtures/**", "*.test.*", "*.spec.*", "*_test.go", "test_*.py"];
var SOURCE = ["*.{ts,tsx,js,jsx,mjs,cjs,py,go,rb,java,kt,rs,php,cs,swift,scala}"];
var CONFIG = ["*.{yaml,yml,json,toml,ini,conf,properties}", ".env.example", "Dockerfile", "Dockerfile.*"];
var LONG_RUNNING = new Set(["Deployment", "StatefulSet", "DaemonSet"]);
var WORKLOADS = new Set(["Deployment", "StatefulSet", "DaemonSet", "Job", "CronJob", "Pod", "ReplicaSet"]);
function stringList(params, key) {
  const v = params[key];
  if (v === undefined)
    return null;
  if (!Array.isArray(v))
    return null;
  return v.filter((x) => typeof x === "string");
}
var MAX_LIST_ENTRIES = 32;
function listProblems(params, key, opts = {}) {
  const v = params[key];
  if (v === undefined)
    return opts.required ? [`"${key}" is required`] : [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x.length === 0 || x.length > 200))
    return [`"${key}" must be a list of short strings`];
  if (v.length > (opts.max ?? MAX_LIST_ENTRIES))
    return [`"${key}" may hold at most ${opts.max ?? MAX_LIST_ENTRIES} entries`];
  if (opts.required && v.length === 0)
    return [`"${key}" must not be empty`];
  return [];
}
function patternParam(params) {
  const p = params.pattern;
  if (typeof p !== "string")
    return ['"pattern" is required and must be a string'];
  const flags = params.flags === undefined ? "" : params.flags;
  if (typeof flags !== "string")
    return ['"flags" must be a string'];
  return patternProblems(p, flags).map((x) => `"pattern": ${x}`);
}
function lines(text) {
  return text.split(/\r?\n/).map((l) => l.length > MAX_LINE_LENGTH ? l.slice(0, MAX_LINE_LENGTH) : l);
}
function workloadDocs(file, kinds) {
  return yamlDocs(file.text).filter((d) => d.kind !== null && kinds.has(d.kind));
}
var DEFAULT_MOVING_TAGS = ["latest", "main", "master", "stable", "edge", "nightly"];
var DEFAULT_FOLDER_PREFIX = "dk-";
var DRIVER_ENGINE = {
  pg: "postgres",
  postgres: "postgres",
  sqlite3: "sqlite",
  "better-sqlite3": "sqlite",
  "@libsql/client": "sqlite",
  "bun:sqlite": "sqlite",
  "node:sqlite": "sqlite",
  mysql: "mysql",
  mysql2: "mysql",
  mariadb: "mysql",
  mongodb: "mongodb",
  mongoose: "mongodb",
  mssql: "mssql",
  oracledb: "oracle"
};
var ENGINE_ALIAS = { postgresql: "postgres", mongo: "mongodb", sqlite3: "sqlite" };
var DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
var LOCKFILE_BY_MANAGER = {
  npm: ["package-lock.json", "npm-shrinkwrap.json"],
  yarn: ["yarn.lock"],
  pnpm: ["pnpm-lock.yaml"],
  bun: ["bun.lock", "bun.lockb"]
};
var ALL_LOCKFILES = [...new Set(Object.values(LOCKFILE_BY_MANAGER).flat())];
var FILE_DATABASE = /\.(?:db|sqlite)$/;
var JS_SOURCE = "*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}";
var PY_SOURCE = "*.py";
var PY_DEPENDENCY_FILES = ["requirements.txt", "pyproject.toml"];
var PY_ENV_FOLDERS = [
  "**/.venv/**",
  "**/venv/**",
  "**/__pycache__/**",
  "**/.tox/**",
  "**/.mypy_cache/**",
  "**/.ruff_cache/**",
  "**/.pytest_cache/**",
  "**/*.egg-info/**"
];
var NOT_APP_SOURCE = [...TESTS, "**/dist/**", "**/build/**", "**/.next/**", "**/out/**", "**/coverage/**", "*.d.ts", ...PY_ENV_FOLDERS];
var IMPORT_SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"'\s]+)["']/g;
function databaseImports(text) {
  const out = [];
  lines(text).forEach((l, i) => {
    for (const m of l.matchAll(IMPORT_SPEC)) {
      const spec = m[1];
      const root = spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");
      const engine = DRIVER_ENGINE[spec] ?? DRIVER_ENGINE[root];
      if (engine !== undefined)
        out.push({ line: i + 1, module: spec, engine });
    }
  });
  return out;
}
function isAppSource(path) {
  return matchAny([JS_SOURCE, PY_SOURCE], path) && !matchAny(NOT_APP_SOURCE, path);
}
function pythonSqlite(text) {
  const out = [];
  const pyImport = /^\s*(?:import|from)\s+(sqlite3|aiosqlite)\b/;
  const pyUrl = /["']sqlite:\/\//;
  const pyDep = /^\s*-?\s*["']?aiosqlite["']?\s*(?:[=<>~!;]|$)/;
  const pyDepQuoted = /["']aiosqlite\s*(?:==|>=|<=|~=|!=|>|<)/;
  lines(text).forEach((l, i) => {
    const imp = pyImport.exec(l);
    if (imp !== null) {
      out.push({ line: i + 1, what: `imports ${imp[1]}, a SQLite file database` });
      return;
    }
    if (pyUrl.test(l)) {
      out.push({ line: i + 1, what: "names a sqlite:// URL, a SQLite file database" });
      return;
    }
    if (pyDep.test(l) || pyDepQuoted.test(l))
      out.push({ line: i + 1, what: "depends on aiosqlite, a SQLite file database" });
  });
  return out;
}
function isPythonAppFile(path) {
  if (matchAny(NOT_APP_SOURCE, path))
    return false;
  const base = path.split("/").pop() ?? path;
  return matchAny([PY_SOURCE], path) || PY_DEPENDENCY_FILES.includes(base);
}
function stackFiles(dir) {
  return [
    `${dir}/package.json`,
    `${dir}/{${ALL_LOCKFILES.join(",")}}`,
    `${dir}/*.db`,
    `${dir}/*.sqlite`,
    `${dir}/${JS_SOURCE}`,
    ...PY_DEPENDENCY_FILES.map((f) => `${dir}/${f}`),
    `${dir}/${PY_SOURCE}`
  ];
}
function stackGlobs(folderPrefix) {
  return stackFiles(`**/${folderPrefix}*/**`);
}
var STACK_FOLDER_PATHS = stackFiles("**");
function textProblem(params, key) {
  const v = params[key];
  return typeof v === "string" && v.length > 0 && v.length <= 200 ? [] : [`"${key}" must be a short string`];
}
var CATALOG = {
  "dockerfile.from_digest": {
    id: "dockerfile.from_digest",
    scope: "file",
    title: "Base images pinned by digest",
    summary: "Every FROM line names its image with @sha256:<digest>.",
    paths: DOCKERFILES,
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const froms = fromLines(dockerInstructions(file.text));
      const aliases = new Set;
      const hits = [];
      for (const f of froms) {
        const image = f.image;
        const isStage = aliases.has(image.toLowerCase());
        if (f.alias)
          aliases.add(f.alias.toLowerCase());
        if (isStage || image === "" || image.toLowerCase() === "scratch" || image.includes("$"))
          continue;
        if (!/@sha256:[0-9a-f]{64}\b/.test(image))
          hits.push({ path: file.path, line: f.line, detail: `FROM ${image} is not pinned by digest` });
      }
      return hits;
    }
  },
  "dockerfile.numeric_user": {
    id: "dockerfile.numeric_user",
    scope: "file",
    title: "Image runs as a numeric non-root user",
    summary: "The final stage sets USER to a numeric UID that is not 0.",
    paths: DOCKERFILES,
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const ins = dockerInstructions(file.text);
      let lastFrom = -1;
      for (let i = 0;i < ins.length; i++)
        if (ins[i].op === "FROM")
          lastFrom = i;
      if (lastFrom === -1)
        return [];
      const users = ins.slice(lastFrom).filter((x) => x.op === "USER");
      const last = users[users.length - 1];
      if (!last)
        return [{ path: file.path, line: ins[lastFrom].line, detail: "the final stage sets no USER, so it runs as root" }];
      const uid = last.args.split(":")[0].trim();
      if (!/^\d+$/.test(uid))
        return [{ path: file.path, line: last.line, detail: `USER ${last.args} is not a numeric UID` }];
      if (Number(uid) === 0)
        return [{ path: file.path, line: last.line, detail: "USER 0 is root" }];
      return [];
    }
  },
  "image.no_moving_tag": {
    id: "image.no_moving_tag",
    scope: "file",
    title: "No moving image tags",
    summary: "No image is referenced by a tag that moves, such as latest, or by no tag at all.",
    paths: [...YAML, ...DOCKERFILES],
    exclude: [],
    params: [{ name: "tags", kind: "strings", hint: "Tags that move. Default: latest, main, master, stable, edge, nightly." }],
    validate: (p) => listProblems(p, "tags"),
    runFile(file, params) {
      const moving = new Set((stringList(params, "tags") ?? DEFAULT_MOVING_TAGS).map((t) => t.toLowerCase()));
      const hits = [];
      const judge = (ref, line) => {
        if (ref === "" || ref.includes("{{") || ref.includes("$"))
          return;
        const t = imageTag(ref);
        if (t.digest)
          return;
        if (moving.has(t.tag.toLowerCase()))
          hits.push({ path: file.path, line, detail: t.implicit ? `image ${ref} has no tag, which means latest` : `image ${ref} uses the moving tag "${t.tag}"` });
      };
      const isDocker = matchAny(DOCKERFILES, file.path);
      if (isDocker) {
        const ins = dockerInstructions(file.text);
        const aliases = new Set;
        for (const f of fromLines(ins)) {
          const stage = aliases.has(f.image.toLowerCase());
          if (f.alias)
            aliases.add(f.alias.toLowerCase());
          if (!stage && f.image.toLowerCase() !== "scratch")
            judge(f.image, f.line);
        }
        return hits;
      }
      const ls = lines(file.text);
      for (let i = 0;i < ls.length; i++) {
        const l = ls[i];
        const img = /^\s*(?:-\s+)?image:\s*["']?([^"'\s#]+)/.exec(l);
        if (img)
          judge(img[1], i + 1);
        const tag = /^\s*tag:\s*["']?([^"'\s#]+)/.exec(l);
        if (tag && moving.has(tag[1].toLowerCase()))
          hits.push({ path: file.path, line: i + 1, detail: `tag: ${tag[1]} is a moving tag` });
      }
      return hits;
    }
  },
  "k8s.probes": {
    id: "k8s.probes",
    scope: "file",
    title: "Health probes on long-running workloads",
    summary: "Every Deployment, StatefulSet and DaemonSet sets the required probes. Jobs are exempt.",
    paths: YAML,
    exclude: [],
    params: [{ name: "require", kind: "strings", hint: "Default: readinessProbe, livenessProbe, startupProbe." }],
    validate: (p) => listProblems(p, "require"),
    runFile(file, params) {
      const need = stringList(params, "require") ?? ["readinessProbe", "livenessProbe", "startupProbe"];
      const hits = [];
      for (const d of workloadDocs(file, LONG_RUNNING)) {
        const missing = need.filter((k) => !d.text.includes(k));
        if (missing.length > 0)
          hits.push({ path: file.path, line: d.kindLine, detail: `${d.kind} has no ${missing.join(", ")}` });
      }
      return hits;
    }
  },
  "k8s.resources": {
    id: "k8s.resources",
    scope: "file",
    title: "Resource requests and memory limit",
    summary: "Every workload declares requests.cpu, requests.memory and limits.memory.",
    paths: YAML,
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const hits = [];
      for (const d of workloadDocs(file, WORKLOADS)) {
        if (templatedKey(d, "resources"))
          continue;
        if (!/^\s*resources:/m.test(d.text)) {
          hits.push({ path: file.path, line: d.kindLine, detail: `${d.kind} declares no resources` });
          continue;
        }
        const missing = [];
        const requests = /^\s*requests:/m.test(d.text);
        const limits = /^\s*limits:/m.test(d.text);
        const memories = (d.text.match(/^\s*memory:/gm) ?? []).length;
        if (!requests)
          missing.push("requests.cpu", "requests.memory");
        else if (!/^\s*cpu:/m.test(d.text))
          missing.push("requests.cpu");
        if (!limits)
          missing.push("limits.memory");
        if (requests && limits && memories < 2)
          missing.push("requests.memory or limits.memory");
        if (requests && !limits && memories < 1)
          missing.push("requests.memory");
        if (missing.length > 0)
          hits.push({ path: file.path, line: lineIn(d, /^\s*resources:/) ?? d.kindLine, detail: `${d.kind} resources miss ${missing.join(", ")}` });
      }
      return hits;
    }
  },
  "k8s.security_context": {
    id: "k8s.security_context",
    scope: "file",
    title: "Locked-down security context",
    summary: "Workloads run as non-root, drop ALL capabilities, use a read-only root filesystem, and never ask for privileged mode or host namespaces.",
    paths: YAML,
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const hits = [];
      for (const d of workloadDocs(file, WORKLOADS)) {
        const bad = [
          [/^\s*privileged:\s*true\b/, "privileged: true"],
          [/^\s*host(?:Network|PID|IPC):\s*true\b/, "a host namespace"],
          [/^\s*runAsUser:\s*0\b/, "runAsUser: 0"],
          [/^\s*allowPrivilegeEscalation:\s*true\b/, "allowPrivilegeEscalation: true"]
        ];
        for (const [re, what] of bad) {
          const line = lineIn(d, re);
          if (line !== null)
            hits.push({ path: file.path, line, detail: `${d.kind} asks for ${what}` });
        }
        if (templatedKey(d, "securityContext"))
          continue;
        const missing = [];
        if (!/^\s*runAsNonRoot:\s*true\b/m.test(d.text))
          missing.push("runAsNonRoot: true");
        if (!/^\s*readOnlyRootFilesystem:\s*true\b/m.test(d.text))
          missing.push("readOnlyRootFilesystem: true");
        if (!/drop:[^\n]*\bALL\b|drop:\s*\n\s*-\s*["']?ALL\b/.test(d.text))
          missing.push("capabilities.drop: [ALL]");
        if (missing.length > 0)
          hits.push({ path: file.path, line: d.kindLine, detail: `${d.kind} does not set ${missing.join(", ")}` });
      }
      return hits;
    }
  },
  "k8s.rbac_no_wildcards": {
    id: "k8s.rbac_no_wildcards",
    scope: "file",
    title: "No RBAC wildcards or cluster-admin",
    summary: 'No Role or ClusterRole grants "*", and nothing binds cluster-admin.',
    paths: YAML,
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const hits = [];
      for (const d of yamlDocs(file.text)) {
        if (d.kind === "Role" || d.kind === "ClusterRole") {
          const ls = d.text.split(`
`);
          for (let i = 0;i < ls.length; i++) {
            if (/["']\*["']/.test(ls[i]))
              hits.push({ path: file.path, line: d.startLine + i, detail: `${d.kind} grants the wildcard "*"` });
          }
        }
        if (d.kind === "RoleBinding" || d.kind === "ClusterRoleBinding") {
          const line = lineIn(d, /^\s*name:\s*["']?cluster-admin["']?\s*$/);
          if (line !== null)
            hits.push({ path: file.path, line, detail: `${d.kind} binds cluster-admin` });
        }
      }
      return hits;
    }
  },
  "k8s.labels": {
    id: "k8s.labels",
    scope: "file",
    title: "Required labels on workloads",
    summary: "Every workload carries each named label or annotation key.",
    paths: YAML,
    exclude: [],
    params: [{ name: "required", kind: "strings", hint: "Label or annotation keys, for example app.dkod.ai/owner." }],
    validate: (p) => listProblems(p, "required", { required: true }),
    runFile(file, params) {
      const need = stringList(params, "required") ?? [];
      const hits = [];
      for (const d of workloadDocs(file, WORKLOADS)) {
        const missing = need.filter((k) => !d.text.includes(k));
        if (missing.length > 0)
          hits.push({ path: file.path, line: d.kindLine, detail: `${d.kind} has no ${missing.join(", ")}` });
      }
      return hits;
    }
  },
  "file.exists": {
    id: "file.exists",
    scope: "tree",
    title: "A required file exists",
    summary: "At least one file matches one of the given paths.",
    paths: ["**"],
    exclude: [],
    params: [
      { name: "any_of", kind: "strings", hint: "Paths or globs, for example CODEOWNERS or .github/CODEOWNERS." },
      { name: "when_any", kind: "strings", hint: "Optional. Only check an app that has one of these files, for example **/package.json." }
    ],
    validate: (p) => [...listProblems(p, "any_of", { required: true }), ...listProblems(p, "when_any")],
    runTree(files, params) {
      const want = stringList(params, "any_of") ?? [];
      const when = stringList(params, "when_any");
      if (when && when.length > 0 && !files.some((f) => matchAny(when, f.path)))
        return [];
      if (files.some((f) => matchAny(want, f.path)))
        return [];
      return [{ path: null, line: null, detail: `none of ${want.join(", ")} exists` }];
    }
  },
  "content.forbid": {
    id: "content.forbid",
    scope: "file",
    title: "Forbidden text",
    summary: "No line in the matched files matches the pattern.",
    paths: ["**"],
    exclude: [],
    params: [
      { name: "pattern", kind: "string", hint: "A regular expression, matched line by line." },
      { name: "flags", kind: "string", hint: 'Optional. "i" ignores case.' }
    ],
    validate: patternParam,
    runFile(file, params) {
      const re = compileSafe(String(params.pattern), typeof params.flags === "string" ? params.flags : "");
      if (re === null)
        return [];
      let first = 0;
      let count = 0;
      const ls = lines(file.text);
      for (let i = 0;i < ls.length; i++)
        if (re.test(ls[i])) {
          count += 1;
          first ||= i + 1;
        }
      if (count === 0)
        return [];
      const detail = count === 1 ? "a forbidden pattern matches here" : `a forbidden pattern matches here and on ${(count - 1).toLocaleString("en-US")} more line${count === 2 ? "" : "s"}`;
      return [{ path: file.path, line: first, detail }];
    }
  },
  "content.require": {
    id: "content.require",
    scope: "file",
    title: "Required text",
    summary: "Each matched file has at least one line that matches the pattern.",
    paths: ["**"],
    exclude: [],
    params: [
      { name: "pattern", kind: "string", hint: "A regular expression, matched line by line." },
      { name: "flags", kind: "string", hint: 'Optional. "i" ignores case.' }
    ],
    validate: patternParam,
    runFile(file, params) {
      const re = compileSafe(String(params.pattern), typeof params.flags === "string" ? params.flags : "");
      if (re === null)
        return [];
      return lines(file.text).some((l) => re.test(l)) ? [] : [{ path: file.path, line: null, detail: "the required pattern is not in this file" }];
    }
  },
  "secrets.none": {
    id: "secrets.none",
    scope: "file",
    title: "No secret values",
    summary: "DKOD's secret detector finds no credential value. Test fixtures are skipped.",
    paths: ["**"],
    exclude: TESTS,
    params: [],
    validate: () => [],
    needsSecretScan: true,
    runFile(file, _params, opts) {
      if (!opts.secretScan)
        return [];
      return opts.secretScan(file).map((s) => ({ path: file.path, line: s.line, detail: `a ${s.kind} value is written here` }));
    }
  },
  "tls.no_insecure": {
    id: "tls.no_insecure",
    scope: "file",
    title: "TLS verification stays on",
    summary: "No code turns certificate checks off, and no URL uses plain http:// except to loopback.",
    paths: [...SOURCE, ...CONFIG],
    exclude: [...TESTS, "*.md", "*.svg", "*.lock", "bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"],
    params: [{ name: "allow_http_hosts", kind: "strings", hint: "Hosts that may use http://. Loopback is always allowed." }],
    validate: (p) => listProblems(p, "allow_http_hosts"),
    runFile(file, params) {
      const allow = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "www.w3.org", "json-schema.org", "schemas.xmlsoap.org", "schemas.microsoft.com", ...stringList(params, "allow_http_hosts") ?? []]);
      const off = [
        [/rejectUnauthorized\s*:\s*false\b/, "rejectUnauthorized: false turns certificate checks off"],
        [/NODE_TLS_REJECT_UNAUTHORIZED\s*[=:]\s*["']?0\b/, "NODE_TLS_REJECT_UNAUTHORIZED=0 turns certificate checks off"],
        [/InsecureSkipVerify\s*:\s*true\b/, "InsecureSkipVerify: true turns certificate checks off"],
        [/\bverify\s*=\s*False\b/, "verify=False turns certificate checks off"],
        [/insecure-skip-tls-verify\s*[:=]\s*true\b/, "insecure-skip-tls-verify turns certificate checks off"],
        [/\bsslmode\s*=\s*disable\b/, "sslmode=disable sends database traffic without TLS"]
      ];
      const hits = [];
      const ls = lines(file.text);
      for (let i = 0;i < ls.length; i++) {
        const l = ls[i];
        for (const [re, what] of off)
          if (re.test(l))
            hits.push({ path: file.path, line: i + 1, detail: what });
        const urls = l.matchAll(/\bhttp:\/\/([^/\s"'`:]+)/g);
        for (const m of urls) {
          const host = m[1].toLowerCase();
          if (!allow.has(host) && !host.endsWith(".localhost"))
            hits.push({ path: file.path, line: i + 1, detail: `http://${host} is plain HTTP` });
        }
      }
      return hits;
    }
  },
  "version.semver": {
    id: "version.semver",
    scope: "file",
    title: "MAJOR.MINOR.PATCH versions",
    summary: "package.json and Chart.yaml carry a version of the form MAJOR.MINOR.PATCH.",
    paths: ["package.json", "Chart.yaml"],
    exclude: [],
    params: [],
    validate: () => [],
    runFile(file) {
      const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
      const base = file.path.split("/").pop() ?? file.path;
      if (base === "package.json") {
        let doc;
        try {
          doc = JSON.parse(file.text);
        } catch {
          return [];
        }
        const v = typeof doc === "object" && doc !== null ? doc.version : undefined;
        const line = lines(file.text).findIndex((l) => /"version"\s*:/.test(l)) + 1 || null;
        if (typeof v !== "string")
          return [{ path: file.path, line: null, detail: "package.json has no version" }];
        return semver.test(v) ? [] : [{ path: file.path, line, detail: `version "${v}" is not MAJOR.MINOR.PATCH` }];
      }
      const ls = lines(file.text);
      const at = ls.findIndex((l) => /^version:/.test(l));
      if (at === -1)
        return [{ path: file.path, line: null, detail: "Chart.yaml has no version" }];
      const v = ls[at].replace(/^version:\s*/, "").replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "");
      return semver.test(v) ? [] : [{ path: file.path, line: at + 1, detail: `version "${v}" is not MAJOR.MINOR.PATCH` }];
    }
  },
  "migration.stack": {
    id: "migration.stack",
    scope: "file",
    title: "A dk- app uses only the stack in migration.yaml",
    summary: "Inside a dk- folder: no denied dependency, the stack's package manager and database only, and no file database.",
    paths: stackGlobs(DEFAULT_FOLDER_PREFIX),
    folderPaths: STACK_FOLDER_PATHS,
    pathsFor: (params) => stackGlobs(typeof params.folder_prefix === "string" && params.folder_prefix !== "" ? params.folder_prefix : DEFAULT_FOLDER_PREFIX),
    byName: true,
    textPaths: ["**/package.json", `**/${JS_SOURCE}`, `**/${PY_SOURCE}`, ...PY_DEPENDENCY_FILES.map((f) => `**/${f}`)],
    exclude: PY_ENV_FOLDERS,
    params: [
      { name: "folder_prefix", kind: "string", hint: "The prefix of a migration app folder, from migration.yaml." },
      { name: "deny_dependencies", kind: "strings", hint: "Package names the stack refuses, from migration.yaml." },
      { name: "database_engine", kind: "string", hint: "The database engine the stack uses, for example postgres." },
      { name: "package_manager", kind: "string", hint: "The one package manager the stack uses, for example bun." }
    ],
    validate: (p) => [
      ...p.folder_prefix === undefined ? [] : textProblem(p, "folder_prefix"),
      ...listProblems(p, "deny_dependencies"),
      ...textProblem(p, "database_engine"),
      ...textProblem(p, "package_manager")
    ],
    runFile(file, params) {
      const base = file.path.split("/").pop() ?? file.path;
      const deny = new Set(stringList(params, "deny_dependencies") ?? []);
      const engine = typeof params.database_engine === "string" ? params.database_engine.trim().toLowerCase() : "";
      const stack = ENGINE_ALIAS[engine] ?? engine;
      const manager = typeof params.package_manager === "string" ? params.package_manager.trim().toLowerCase() : "";
      if (ALL_LOCKFILES.includes(base) && !(LOCKFILE_BY_MANAGER[manager] ?? []).includes(base))
        return [{ path: file.path, line: null, detail: `${base} belongs to a package manager other than ${manager}` }];
      if (FILE_DATABASE.test(base))
        return [{ path: file.path, line: null, detail: `${base} is a file database; the stack uses ${engine}` }];
      if (matchAny([JS_SOURCE], file.path)) {
        if (!isAppSource(file.path) || stack === "")
          return [];
        return databaseImports(file.text).filter((d) => d.engine !== stack).map((d) => ({ path: file.path, line: d.line, detail: `${base} imports ${d.module}, a ${d.engine} driver; the stack uses ${engine}` }));
      }
      if (isPythonAppFile(file.path)) {
        if (stack !== "postgres")
          return [];
        return pythonSqlite(file.text).map((u) => ({ path: file.path, line: u.line, detail: `${base} ${u.what}; the stack uses ${engine}` }));
      }
      if (base !== "package.json")
        return [];
      let doc;
      try {
        doc = JSON.parse(file.text);
      } catch {
        return [];
      }
      const root = typeof doc === "object" && doc !== null && !Array.isArray(doc) ? doc : {};
      const lineOf = (key, from = 0) => {
        const at = file.text.indexOf(`"${key}"`, from);
        return at === -1 ? null : file.text.slice(0, at).split(/\r?\n/).length;
      };
      const hits = [];
      for (const field of DEPENDENCY_FIELDS) {
        const deps = root[field];
        if (typeof deps !== "object" || deps === null || Array.isArray(deps))
          continue;
        const fieldAt = Math.max(0, file.text.indexOf(`"${field}"`));
        for (const name of Object.keys(deps)) {
          const driver = DRIVER_ENGINE[name];
          if (deny.has(name) || driver !== undefined && driver !== stack)
            hits.push({ path: file.path, line: lineOf(name, fieldAt), detail: `${name} is not in the stack` });
        }
      }
      const pm = typeof root.packageManager === "string" ? root.packageManager : "";
      if (pm !== "" && manager !== "" && pm.replace(/@.*$/, "").toLowerCase() !== manager)
        hits.push({ path: file.path, line: lineOf("packageManager"), detail: `packageManager is not ${manager}` });
      return hits;
    }
  },
  "commit.conventional": {
    id: "commit.conventional",
    scope: "commit",
    title: "Conventional commit subjects",
    summary: "Each commit subject reads type(scope): summary, and a breaking change carries ! and a BREAKING CHANGE: footer.",
    paths: [],
    exclude: [],
    params: [{ name: "types", kind: "strings", hint: "Allowed types. Default: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert." }],
    validate: (p) => listProblems(p, "types"),
    runCommit(message, params) {
      const types = stringList(params, "types") ?? ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"];
      const subject = (message.split(/\r?\n/)[0] ?? "").trim();
      if (/^Merge /.test(subject) || /^Revert "/.test(subject))
        return [];
      const m = /^([a-z]+)(\([^()\s]+\))?(!)?: \S/.exec(subject);
      if (!m)
        return [{ path: null, line: 1, detail: `"${subject.slice(0, 80)}" does not read type(scope): summary` }];
      if (!types.includes(m[1]))
        return [{ path: null, line: 1, detail: `"${m[1]}" is not one of the allowed types (${types.join(", ")})` }];
      if (m[3] === "!" && !/^BREAKING CHANGE: \S/m.test(message))
        return [{ path: null, line: 1, detail: "a breaking change (!) needs a BREAKING CHANGE: footer" }];
      return [];
    }
  }
};

var MAX_FINDINGS = 200;
var MAX_FILE_BYTES = 512 * 1024;
function finish(findings, checked) {
  const capped = findings.slice(0, MAX_FINDINGS);
  return { findings: capped, blocked: capped.some((f) => f.level === "block"), checked };
}
function toFinding(rule, check, level, message, title, hit) {
  return { rule, check, level, path: hit.path, line: hit.line, message: message ? `${message} (${hit.detail})` : `${title}: ${hit.detail}` };
}
function tails(path) {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]+/).filter((p) => p !== "");
  return parts.map((_, i) => parts.slice(i).join("/"));
}
function exemptFolder(exclude, opts) {
  const names = [opts.folder, ...opts.folderPath === undefined ? [] : tails(opts.folderPath)].filter((n) => n !== undefined && n !== "");
  return names.some((name) => matchAny(exclude, name) || matchAny(exclude, `${name}/`));
}
function scopeOf(check, opts) {
  const def = CATALOG[check.use];
  const paths = stringList(check.with, "paths") ?? def.paths;
  const prefix = typeof check.with.folder_prefix === "string" ? check.with.folder_prefix : "";
  const exclude = [...ALWAYS_SKIPPED, ...def.exclude, ...stringList(check.with, "exclude") ?? []];
  const folder = opts.folder;
  const defaults = def.pathsFor?.(check.with) ?? def.paths;
  const narrowed = check.with.paths !== undefined && JSON.stringify(check.with.paths) !== JSON.stringify(defaults);
  const own = def.folderPaths !== undefined && prefix !== "" && folder !== undefined && folder.startsWith(prefix) && !narrowed && !exemptFolder(exclude, opts) ? def.folderPaths : null;
  return { paths: own === null ? paths : [...paths, ...own], exclude, ...def.textPaths === undefined ? {} : { text: def.textPaths } };
}
var cleanPath = (p) => p.replace(/^\.?\/+/, "");
function evaluate(pack, files, opts) {
  const usable = files.map((f) => ({ path: cleanPath(f.path), text: f.text.length <= MAX_FILE_BYTES ? f.text : "", big: f.text.length > MAX_FILE_BYTES }));
  const findings = [];
  let checked = 0;
  for (const rule of pack.rules) {
    for (const check of rule.checks) {
      const level = check.level ?? rule.level;
      if (level === "off")
        continue;
      const def = CATALOG[check.use];
      if (def.scope === "commit")
        continue;
      if (def.scope === "tree" && opts.stage !== "build")
        continue;
      if (def.needsSecretScan && !opts.secretScan)
        continue;
      const { paths, exclude } = scopeOf(check, opts);
      const scoped = usable.filter((f) => (def.byName === true || !f.big) && matchAny(paths, f.path) && !matchAny(exclude, f.path));
      checked += 1;
      const hits = [];
      if (def.scope === "tree" && def.runTree)
        hits.push(...def.runTree(scoped, check.with));
      if (def.scope === "file" && def.runFile) {
        const runOpts = opts.secretScan ? { secretScan: opts.secretScan } : {};
        for (const f of scoped)
          hits.push(...def.runFile(f, check.with, runOpts));
      }
      for (const h of hits)
        findings.push(toFinding(rule.name, check.use, level, check.message, def.title, h));
      if (findings.length >= MAX_FINDINGS)
        return finish(findings, checked);
    }
  }
  return finish(findings, checked);
}
function pathsToRead(pack, paths, opts) {
  const scopes = pack.rules.flatMap((rule) => rule.checks.filter((c) => (c.level ?? rule.level) !== "off" && CATALOG[c.use].scope === "file" && (!CATALOG[c.use].needsSecretScan || opts.secretScan !== undefined)).map((c) => scopeOf(c, opts)));
  return new Set(paths.filter((p) => scopes.some((s) => matchAny(s.paths, cleanPath(p)) && !matchAny(s.exclude, cleanPath(p)) && (s.text === undefined || matchAny(s.text, cleanPath(p))))));
}
function formatFindings(findings, max = 20) {
  const shown = findings.slice(0, max).map((f) => {
    const where = f.path === null ? "" : f.line === null ? `${f.path}: ` : `${f.path}:${f.line}: `;
    return `- [${f.level}] ${f.rule}: ${where}${f.message}`;
  });
  if (findings.length > max)
    shown.push(`- and ${findings.length - max} more`);
  return shown.join(`
`);
}

var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);

var POLICY_LEVELS = ["block", "warn", "off"];
var CHECK_IDS = [
  "dockerfile.from_digest",
  "dockerfile.numeric_user",
  "image.no_moving_tag",
  "k8s.probes",
  "k8s.resources",
  "k8s.security_context",
  "k8s.rbac_no_wildcards",
  "k8s.labels",
  "file.exists",
  "content.forbid",
  "content.require",
  "secrets.none",
  "tls.no_insecure",
  "version.semver",
  "commit.conventional",
  "migration.stack"
];

var MAX_CHECKS_PER_RULE = 32;
var MAX_RULES_PER_PACK = 200;
var MAX_MESSAGE = 300;
function isRecord(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isLevel(v) {
  return typeof v === "string" && POLICY_LEVELS.includes(v);
}
function genericPathProblems(params) {
  const out = [];
  for (const key of ["paths", "exclude"]) {
    const v = params[key];
    if (v === undefined)
      continue;
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x.length === 0 || x.length > 200) || v.length > 32)
      out.push(`"${key}" must be a list of at most 32 globs`);
  }
  return out;
}
function checkProblems(raw, where) {
  if (!isRecord(raw))
    return [`${where} must be a mapping with "use"`];
  const use = raw.use;
  if (typeof use !== "string" || !CHECK_IDS.includes(use))
    return [`${where}.use "${String(use)}" is not a known check`];
  const params = raw.with === undefined || raw.with === null ? {} : raw.with;
  if (!isRecord(params))
    return [`${where}.with must be a mapping`];
  const out = [...genericPathProblems(params), ...CATALOG[use].validate(params)].map((p) => `${where}.with: ${p}`);
  if (raw.message !== undefined && raw.message !== null && (typeof raw.message !== "string" || raw.message.length > MAX_MESSAGE))
    out.push(`${where}.message must be text of at most ${MAX_MESSAGE} characters`);
  if (raw.level !== undefined && raw.level !== null && !isLevel(raw.level))
    out.push(`${where}.level must be block, warn or off`);
  return out;
}
function parseEnforce(raw) {
  if (!isRecord(raw))
    return { ok: false, errors: ["enforce must be a mapping"] };
  const errors = [];
  const level = raw.level === undefined ? "block" : raw.level;
  if (!isLevel(level))
    errors.push("enforce.level must be block, warn or off");
  if (raw.source !== undefined && raw.source !== null && (typeof raw.source !== "string" || !/^sha256:[0-9a-f]{64}$/.test(raw.source)))
    errors.push("enforce.source must be sha256:<64 hex>");
  if (raw.translator !== undefined && typeof raw.translator !== "string")
    errors.push("enforce.translator must be text");
  const checksRaw = raw.checks === undefined || raw.checks === null ? [] : raw.checks;
  if (!Array.isArray(checksRaw))
    errors.push("enforce.checks must be a list");
  else if (checksRaw.length > MAX_CHECKS_PER_RULE)
    errors.push(`enforce.checks may hold at most ${MAX_CHECKS_PER_RULE} checks`);
  else
    checksRaw.forEach((c, i) => errors.push(...checkProblems(c, `enforce.checks[${i}]`)));
  if (errors.length > 0)
    return { ok: false, errors };
  const checks = checksRaw.map((c) => ({
    use: c.use,
    with: isRecord(c.with) ? c.with : {},
    message: typeof c.message === "string" && c.message.trim() !== "" ? c.message.trim() : null,
    level: isLevel(c.level) ? c.level : null
  }));
  return {
    ok: true,
    enforce: {
      level,
      source: typeof raw.source === "string" ? raw.source : null,
      translator: typeof raw.translator === "string" ? raw.translator : "manual",
      checks
    }
  };
}
function readPack(raw) {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.rules))
    return { version: 1, rules: [] };
  const rules = [];
  for (const r of raw.rules.slice(0, MAX_RULES_PER_PACK)) {
    if (!isRecord(r) || typeof r.name !== "string" || typeof r.path !== "string")
      continue;
    const parsed = parseEnforce({ level: r.level, checks: r.checks });
    if (!parsed.ok)
      continue;
    rules.push({ name: r.name, path: r.path, level: parsed.enforce.level, stale: r.stale === true, checks: parsed.enforce.checks });
  }
  return { version: 1, rules };
}

var ACCEPT = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json"
].join(", ");
var REGISTRY = "https://registry-1.docker.io/v2";
var TIMEOUT_MS = 5000;
var isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function fromDigests(text) {
  const out = [];
  const stages = new Set;
  text.split(`
`).forEach((raw, i) => {
    const m = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(raw);
    if (m === null)
      return;
    const image = m[1] ?? "";
    if (m[2] !== undefined)
      stages.add(m[2].toLowerCase());
    if (image.toLowerCase() === "scratch" || stages.has(image.toLowerCase()) && !image.includes("@"))
      return;
    const d = /^(.+?)(?::[^/@:]+)?@(sha256:[0-9a-f]{64})$/i.exec(image);
    if (d === null)
      return;
    let repo = d[1] ?? "";
    if (/^[^/]*(?:\.|:)|^localhost\//.test(repo))
      return;
    if (!repo.includes("/"))
      repo = `library/${repo}`;
    out.push({ line: i + 1, image, repo, digest: d[2] ?? "" });
  });
  return out;
}
async function getJson(fetchFn, url, headers, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${url}: no answer in ${String(timeoutMs)} ms`)), timeoutMs);
  });
  try {
    return await Promise.race([fetchJson(fetchFn, url, headers, timeoutMs), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
async function fetchJson(fetchFn, url, headers, timeoutMs) {
  const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status !== 200)
    throw new Error(`${url}: HTTP ${String(res.status)}`);
  const body = await res.json();
  if (!isRec(body))
    throw new Error(`${url}: not a JSON object`);
  return body;
}
async function hasAmd64(fetchFn, repo, digest, t) {
  const tokenRes = await getJson(fetchFn, `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`, {}, t);
  const token = typeof tokenRes.token === "string" ? tokenRes.token : typeof tokenRes.access_token === "string" ? tokenRes.access_token : "";
  const headers = { Accept: ACCEPT, ...token === "" ? {} : { Authorization: `Bearer ${token}` } };
  const manifest = await getJson(fetchFn, `${REGISTRY}/${repo}/manifests/${digest}`, headers, t);
  if (Array.isArray(manifest.manifests)) {
    return manifest.manifests.some((m) => isRec(m) && isRec(m.platform) && m.platform.os === "linux" && m.platform.architecture === "amd64");
  }
  if (isRec(manifest.config) && typeof manifest.config.digest === "string") {
    const config = await getJson(fetchFn, `${REGISTRY}/${repo}/blobs/${manifest.config.digest}`, headers, t);
    return config.os === "linux" && config.architecture === "amd64";
  }
  throw new Error(`${repo}@${digest}: not an index or an image manifest`);
}
async function checkFromArch(dockerfileText, fetchFn, path = "Dockerfile", timeoutMs = TIMEOUT_MS) {
  const result = { problems: [], warnings: [] };
  const cache = new Map;
  for (const f of fromDigests(dockerfileText)) {
    const key = `${f.repo}@${f.digest}`;
    let p = cache.get(key);
    if (p === undefined) {
      p = hasAmd64(fetchFn, f.repo, f.digest, timeoutMs);
      cache.set(key, p);
    }
    try {
      if (!await p)
        result.problems.push(`${path}:${String(f.line)}: pinned-base-images: FROM ${f.image} digest has no linux/amd64; pin the multi-arch index digest`);
    } catch (e) {
      result.warnings.push(`${path}:${String(f.line)}: FROM ${f.image}: architecture not checked (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return result;
}

var POLICY_CHECK_TOOL = "policy_check";
var POLICY_CHECK_TOOL_FULL = `mcp__dkod__${POLICY_CHECK_TOOL}`;
var MAX_FOLDER_FILES = 5000;
var PRUNE_DIRS = [
  "node_modules",
  ".git",
  "vendor",
  ".next",
  ".turbo",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  ".mypy_cache",
  ".ruff_cache",
  ".pytest_cache"
];
var isPrunedDir = (name) => PRUNE_DIRS.includes(name) || name.endsWith(".egg-info");
var isPrunedUnder = (path) => path.split("/").slice(0, -1).some(isPrunedDir);
var prunedNames = () => [...PRUNE_DIRS, "*.egg-info"];
var MAX_READ_BYTES = 64 * 1024 * 1024;
var MAX_SHOWN = 50;
var DOCKERFILE = /(^|\/)Dockerfile(\.[^/]+)?$/;
var DEV_DOCKERFILE = /(^|\/)Dockerfile\.dev$/;
function archFinding(text, level) {
  const m = /^(.+?):(\d+): (?:pinned-base-images: )?(.*)$/.exec(text);
  return {
    rule: "pinned-base-images",
    check: "dockerfile.from_digest",
    level,
    path: m?.[1] ?? null,
    line: m?.[2] === undefined ? null : Number(m[2]),
    message: m?.[3] ?? text
  };
}
var TEMPLATE_DOCKERFILE_ADVICE = "This unchanged Dockerfile came from the org's template. Do not edit it: deploy writes it again. Continue the app work. Ask an admin to update the template or merge the starter upgrade PR if one is open. The server's deploy policy still applies.";
function isUnchangedTemplateFile(path, sha256, raw) {
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return false;
  }
  if (typeof record !== "object" || record === null || !("files" in record))
    return false;
  const hashes = record.files;
  if (typeof hashes !== "object" || hashes === null || Array.isArray(hashes))
    return false;
  return hashes[path] === sha256;
}
async function templateAdvice(findings, raw, files) {
  const dockerfile = files.find((f) => f.path === "Dockerfile");
  if (!dockerfile)
    return findings;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(dockerfile.text));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  if (!isUnchangedTemplateFile("Dockerfile", hash, raw))
    return findings;
  return findings.map((f) => f.path === "Dockerfile" && (f.check === "dockerfile.from_digest" || f.check === "dockerfile.numeric_user") ? { ...f, level: "warn", origin: "template", message: `${f.message} ${TEMPLATE_DOCKERFILE_ADVICE}` } : f);
}
var refuse = (error, message) => ({ ok: false, error, message });
function packFromAnswer(raw) {
  const inner = typeof raw === "object" && raw !== null && "structuredContent" in raw ? raw.structuredContent : raw;
  const pack = typeof inner === "object" && inner !== null && "policy_pack" in inner ? inner.policy_pack : inner;
  return readPack(pack);
}
async function checkFolder(pack, dir, io) {
  if (!pack || pack.rules.length === 0) {
    return { ok: true, folder: dir, files: 0, skipped: 0, checked: 0, blocked: false, findings: [], summary: "", next: "Your organization's rules have no checks yet. Nothing to fix." };
  }
  const raw = await io.list(dir).catch(() => null);
  if (raw === null)
    return refuse("cannot_list", "Dkoder could not list the files of that folder. Check the path, then try again.");
  const listed = raw.filter((path) => !isPrunedUnder(path));
  if (listed.length > MAX_FOLDER_FILES) {
    const counts = new Map;
    for (const path of listed) {
      const top = path.includes("/") ? path.split("/")[0] : "(files loose in the folder)";
      counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    const biggest = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([folder, count]) => `${folder} (${String(count)} files)`);
    return refuse("too_many_files", `That folder has more than ${String(MAX_FOLDER_FILES)} files, even with ${prunedNames().join(", ")} skipped. Most files: ${biggest.join(", ")}. Move what is not the app's own code out of the folder, or run the check on a folder that holds only the app, then run it again.`);
  }
  const base = dir.replace(/[\\/]+$/, "").replace(/[\\/]\.$/, "");
  const folder = base.split(/[\\/]/).pop() ?? "";
  const wanted = pathsToRead(pack, listed, { stage: "build", folder, folderPath: base });
  let total = 0;
  let skipped = 0;
  const files = [];
  for (const path of listed) {
    if (!wanted.has(path)) {
      files.push({ path, text: "" });
      continue;
    }
    let text = null;
    try {
      text = total > MAX_READ_BYTES ? null : await io.read(`${base}/${path}`);
    } catch {
      text = null;
    }
    if (text === null || text.includes("\x00") || text.length > MAX_FILE_BYTES) {
      skipped += 1;
      files.push({ path, text: "" });
      continue;
    }
    total += text.length;
    files.push({ path, text });
  }
  const result = evaluate(pack, files, { stage: "build", folder, folderPath: base });
  const receipt = listed.includes(".dkod/rendered.json") ? await io.read(`${base}/.dkod/rendered.json`).catch(() => "") : "";
  const findings = await templateAdvice(result.findings, receipt, files);
  const fetchFn = io.fetch ?? globalThis.fetch;
  for (const f of files) {
    if (!DOCKERFILE.test(f.path) || DEV_DOCKERFILE.test(f.path) || f.text === "")
      continue;
    const arch = await checkFromArch(f.text, fetchFn, f.path);
    for (const p of arch.problems)
      findings.push(archFinding(p, "block"));
    for (const w of arch.warnings)
      findings.push(archFinding(w, "warn"));
  }
  const blocks = findings.filter((f) => f.level === "block").length;
  const next = blocks > 0 ? `Fix the ${String(blocks)} block finding${blocks === 1 ? "" : "s"}, then run this check again before you deploy.` : findings.length > 0 ? "No block finding. Tell the person about each warn finding." : "Every check passed.";
  return {
    ok: true,
    folder: dir,
    files: listed.length,
    skipped,
    checked: result.checked,
    blocked: blocks > 0,
    findings: findings.slice(0, MAX_SHOWN),
    summary: formatFindings(findings, MAX_SHOWN),
    next: skipped > 0 ? `${next} ${String(skipped)} file${skipped === 1 ? " was" : "s were"} not read (binary, over 512 KB, or past the read limit).` : next
  };
}
async function listWithShell(run, dir) {
  const git = await run(["git", "-C", dir, "ls-files", "-co", "--exclude-standard", "-z"], { timeoutMs: 20000 }).catch(() => null);
  if (git !== null && git.exitCode === 0)
    return git.stdout.split("\x00").filter(Boolean).filter((path) => !isPrunedUnder(path));
  const prune = [];
  for (const name of prunedNames())
    prune.push("-name", name, "-o");
  prune.pop();
  const find = await run(["find", ".", "(", ...prune, ")", "-prune", "-o", "-type", "f", "-print0"], { cwd: dir, timeoutMs: 20000 }).catch(() => null);
  if (find !== null && find.exitCode === 0)
    return find.stdout.split("\x00").filter(Boolean).map((p) => p.replace(/^\.\//, "")).filter((path) => !isPrunedUnder(path));
  return null;
}

var absolutePath = (cwd, path) => path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path) ? path : `${cwd.replace(/[\\/]+$/, "")}/${path}`;
var USAGE = "Usage: node dkod-policy.mjs check --saved [folder], or node dkod-policy.mjs check <policy file> [folder]";
var SAVED_POLICY = [".dkod", "policy", "last.json"];
var SAVED_POLICY_MAX_AGE_MS = 12 * 60 * 60 * 1000;
var NO_SAVED = "No saved answer of dkoder.policy from the last 12 hours on this computer. Only the dkod hook in Cursor saves the answer: with it, call dkoder.policy, then run this command again. Without the hook, or if it says this again, call dkoder.policy and write the answer with the Write tool (never node -e, echo or a heredoc) to a file in the run's scratch folder, and run: node dkod-policy.mjs check <that file> <the app's folder>.";
async function runPolicyCli(argv, io) {
  const [command, policyFile, folder, ...rest] = argv;
  if (command !== "check" || !policyFile || rest.length > 0) {
    io.print(JSON.stringify({ ok: false, error: "usage", message: USAGE }));
    return 2;
  }
  let raw;
  if (policyFile === "--saved") {
    let saved = null;
    try {
      saved = io.savedPath ? JSON.parse(io.read(io.savedPath)) : null;
    } catch {
      saved = null;
    }
    const at = typeof saved?.savedAt === "number" ? saved.savedAt : NaN;
    const now = (io.now ?? Date.now)();
    if (!saved || typeof saved.answer !== "object" || saved.answer === null || !(now - at <= SAVED_POLICY_MAX_AGE_MS)) {
      io.print(JSON.stringify({ ok: false, error: "no_saved_policy", message: NO_SAVED }));
      return 1;
    }
    raw = saved.answer;
  } else
    try {
      raw = JSON.parse(io.read(policyFile));
    } catch {
      io.print(JSON.stringify({ ok: false, error: "policy_unreadable", message: "The policy file is not the JSON answer of dkoder.policy. Call dkoder.policy, save its answer as it is, and try again." }));
      return 1;
    }
  const dir = absolutePath(io.cwd(), folder ?? ".").replace(/[\\/]+$/, "").replace(/[\\/]\.$/, "");
  const result = await checkFolder(packFromAnswer(raw), dir, { list: (d) => io.list(d), read: async (p) => io.read(p) });
  io.print(JSON.stringify(result));
  return result.ok ? 0 : 1;
}

function walk(dir) {
  const out = [];
  const visit = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      if (out.length > MAX_FOLDER_FILES)
        return;
      const path = rel === "" ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!isPrunedDir(e.name))
          visit(path);
      } else if (e.isFile())
        out.push(path);
    }
  };
  try {
    visit("");
    return out;
  } catch {
    return null;
  }
}
var host = {
  exists: async (path) => existsSync(path),
  run: async (argv, init) => {
    const r = spawnSync(argv[0], argv.slice(1), { cwd: init?.cwd, encoding: "utf8", timeout: init?.timeoutMs, maxBuffer: 64 * 1024 * 1024 });
    return { exitCode: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  },
  path: async () => process.platform === "win32" ? undefined : process.env.PATH
};
var known = new Map;
var run = (argv, init) => runReal(host, argv, init, known);
process.exitCode = await runPolicyCli(process.argv.slice(2), {
  read: (path) => readFileSync(path, "utf8"),
  savedPath: join(homedir(), ...SAVED_POLICY),
  list: async (dir) => await listWithShell(run, dir) ?? walk(dir),
  cwd: () => process.cwd(),
  print: (line) => process.stdout.write(`${line}
`)
});
