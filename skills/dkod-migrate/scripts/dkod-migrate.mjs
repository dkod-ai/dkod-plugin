// Built by packages/dkoder-plugin/scripts/build-migrate.ts from dkod-app. Do not edit: run `bun run --cwd packages/dkoder-plugin build:migrate`.
import { spawn as spawn2 } from "node:child_process";
import { createHash as createHash6 } from "node:crypto";
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, openSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname as dirname2, join as join16 } from "node:path";

import { createHash as createHash5 } from "node:crypto";

var APP_MAP = {
  kind: "app.map",
  minWorkerVersion: "0.41.0",
  workerFreshMs: 120000,
  retryAfterMs: 10 * 60000,
  aiCostMaxUsd: 2,
  routeKinds: ["page", "api", "server_function", "webhook", "other"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"],
  storeEngines: ["postgres", "sqlite", "mysql", "mongodb", "redis", "file", "other"],
  backgroundKinds: ["job", "timer", "queue", "cron", "other"],
  localKinds: ["disk_write", "localhost_url", "in_memory_state", "other"],
  pageStates: ["default", "empty", "loading", "error", "signed_out"],
  componentKinds: ["icon", "tooltip", "dialog", "menu", "form", "table", "list", "button", "tabs", "toast", "other"],
  max: {
    summary: 3,
    routes: 60,
    routeRefs: 6,
    stores: 8,
    storeEnv: 8,
    services: 16,
    serviceSettings: 12,
    settings: 64,
    background: 16,
    localOnly: 16,
    flows: 12,
    flowSteps: 10,
    pages: 30,
    pageStates: 5,
    pageComponents: 24
  },
  maxMapBytes: 60000
};
var ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
var TEXT_MAX = 200;
var str = () => ({ type: "string", maxLength: TEXT_MAX });
var nullableStr = () => ({ type: ["string", "null"], maxLength: TEXT_MAX });
var bool = () => ({ type: "boolean" });
var pick = (values) => ({ type: "string", enum: [...values] });
var list = (items, maxItems) => ({ type: "array", maxItems, items });
var obj = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
var APP_MAP_RESPONSE_SCHEMA = obj({
  summary: list(str(), APP_MAP.max.summary),
  routes: list(obj({
    kind: pick(APP_MAP.routeKinds),
    method: pick(APP_MAP.methods),
    path: str(),
    does: str(),
    reads: list(str(), APP_MAP.max.routeRefs),
    writes: list(str(), APP_MAP.max.routeRefs),
    file: nullableStr()
  }), APP_MAP.max.routes),
  stores: list(obj({
    engine: pick(APP_MAP.storeEngines),
    where: str(),
    orm: nullableStr(),
    migrations: nullableStr(),
    env_names: list(str(), APP_MAP.max.storeEnv)
  }), APP_MAP.max.stores),
  services: list(obj({
    name: str(),
    for: str(),
    required: bool(),
    settings: list(str(), APP_MAP.max.serviceSettings)
  }), APP_MAP.max.services),
  settings: list(obj({
    name: str(),
    used_where: str(),
    required: bool(),
    secret: bool()
  }), APP_MAP.max.settings),
  background: list(obj({ kind: pick(APP_MAP.backgroundKinds), what: str(), file: nullableStr() }), APP_MAP.max.background),
  local_only: list(obj({ kind: pick(APP_MAP.localKinds), what: str(), file: nullableStr() }), APP_MAP.max.localOnly),
  flows: list(obj({ name: str(), steps: list(str(), APP_MAP.max.flowSteps) }), APP_MAP.max.flows),
  pages: list(obj({
    path: str(),
    name: str(),
    states: list(pick(APP_MAP.pageStates), APP_MAP.max.pageStates),
    components: list(obj({ kind: pick(APP_MAP.componentKinds), name: str() }), APP_MAP.max.pageComponents)
  }), APP_MAP.max.pages)
});
function isSettingName(s) {
  if (!ENV_NAME.test(s))
    return false;
  return !s.split("_").some((part) => /[0-9]{8}/.test(part) || part.length >= 16 && /[0-9]/.test(part) && /[A-Za-z]/.test(part));
}

import { randomBytes } from "node:crypto";

import { createHash } from "node:crypto";
var SEAL_FILE = ".dkod-snapshot-seal";
function sealOf(r, nonce) {
  const body = { mode: r.mode, scratch: r.scratch, files: r.files, databases: (r.databases ?? []).map((d) => ({ name: d.name, url: d.url, tables: d.tables ?? null, ...d.source === undefined ? {} : { source: d.source } })), env: r.env, message: r.message ?? null, ...r.bases === undefined ? {} : { bases: r.bases }, ...r.source === undefined ? {} : { source: r.source }, ...r.checks === undefined ? {} : { checks: r.checks }, ...r.needs_database === undefined ? {} : { needs_database: r.needs_database } };
  return createHash("sha256").update(JSON.stringify(body)).update(nonce).digest("hex");
}

var asText = (v) => {
  if (v === null || v === undefined)
    return null;
  if (typeof v === "string")
    return v;
  if (typeof v === "object")
    return JSON.stringify(v);
  return String(v);
};
function parseJsonRows(text) {
  let data;
  try {
    data = JSON.parse(text.charCodeAt(0) === 65279 ? text.slice(1) : text);
  } catch {
    return { ok: false, reason: "the file is not valid JSON" };
  }
  let list = data;
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    const arrays = Object.values(data).filter(Array.isArray);
    if (arrays.length !== 1)
      return { ok: false, reason: "the JSON is an object without exactly one array of rows" };
    list = arrays[0];
  }
  if (!Array.isArray(list))
    return { ok: false, reason: "the JSON is not an array of objects" };
  const cols = [];
  for (const item of list) {
    if (item === null || typeof item !== "object" || Array.isArray(item))
      return { ok: false, reason: "the JSON rows are not all objects" };
    for (const k of Object.keys(item))
      if (!cols.includes(k))
        cols.push(k);
  }
  if (cols.length === 0)
    return { ok: false, reason: "the JSON has no rows with keys" };
  return { ok: true, cols, rows: list.map((item) => cols.map((c) => asText(item[c]))) };
}

var NO_PASSWORD = "Postgres refused the connection, the key is missing or wrong. Put the right one in the PGPASSWORD env var or in ~/.pgpass, then run again.";
var isNoPassword = (stderr) => /fe_sendauth: no password supplied|password authentication failed/i.test(stderr);
var PG_TIMEOUT = { PGCONNECT_TIMEOUT: "10" };
var PG_SETTINGS = "SET TimeZone='UTC'; SET DateStyle='ISO, YMD'; SET extra_float_digits=1; SET bytea_output='hex'; SET IntervalStyle='postgres';";
var quoteIdent = (name) => `"${name.replace(/"/g, '""')}"`;
var quoteLit = (text) => `'${text.replace(/'/g, "''")}'`;
var join = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var json = (text) => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return null;
  }
};
var hashSql = (t) => {
  const cols = t.cols.map(quoteIdent).join(", ");
  const text = "convert_to(r::text,'UTF8')";
  return `SELECT count(*), md5(coalesce(string_agg(${text}, '\\x0a'::bytea ORDER BY ${text}), ''::bytea)) FROM (SELECT ${cols} FROM public.${quoteIdent(t.name)}) r;`;
};
function parseTallies(stdout) {
  const out = [];
  for (const l of stdout.split(`
`)) {
    const m = /^(\d+)[|\t]([0-9a-f]{32})$/.exec(l.trim());
    if (m)
      out.push({ rows: Number(m[1]), md5: m[2] });
  }
  return out;
}
function readMapTables(text) {
  let map = null;
  try {
    map = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  const m = map;
  if (!m || !Array.isArray(m.tables))
    return [];
  const nonSql = new Set;
  for (const s of Array.isArray(m.stores) ? m.stores : []) {
    if (typeof s.name === "string" && typeof s.engine === "string" && !/postgres|sql/i.test(s.engine))
      nonSql.add(s.name);
  }
  const names = [];
  for (const t of m.tables) {
    if (typeof t.name !== "string" || typeof t.store === "string" && nonSql.has(t.store))
      continue;
    if (!names.includes(t.name))
      names.push(t.name);
  }
  return names;
}
var PSQL = ["-w", "-X", "-q", "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1"];
async function readColumns(url, names, env, run, cwd = ".") {
  const filter = names === null ? "" : ` AND c.table_name IN (${names.map(quoteLit).join(",")})`;
  const sql = `SELECT c.table_name, c.column_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name AND t.table_type='BASE TABLE' WHERE c.table_schema='public' AND c.is_generated='NEVER'${filter} ORDER BY c.table_name, c.ordinal_position`;
  const res = await run("psql", [...PSQL, "--dbname", url, "-c", sql], env, cwd);
  if (res.status !== 0)
    return null;
  const out = new Map;
  for (const l of res.stdout.split(`
`)) {
    const [t, c] = l.split("\t");
    if (t && c)
      out.set(t, [...out.get(t) ?? [], c]);
  }
  return out;
}
var LIGHT_SKIP_TABLES = /^(?:_prisma_migrations|__drizzle_migrations|schema_migrations|knex_migrations(?:_lock)?|kysely_migration(?:_lock)?|alembic_version|flyway_schema_history|django_migrations)$/;
var HEAVY_TABLE_BYTES = 100 * 1024 * 1024;
async function tableSizes(url, env, run, cwd = ".") {
  const sql = "SELECT c.relname, CASE WHEN c.reltuples < 0 THEN '' ELSE c.reltuples::bigint::text END, pg_total_relation_size(c.oid), coalesce((SELECT string_agg(DISTINCT p.relname, ',') FROM pg_constraint k JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace WHERE k.contype='f' AND k.conrelid=c.oid AND p.oid<>c.oid AND pn.nspname='public'), '') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname";
  const res = await run("psql", [...PSQL, "--dbname", url, "-c", sql], env, cwd);
  if (res.status !== 0)
    return null;
  const out = [];
  for (const l of res.stdout.split(`
`)) {
    const p = l.split("\t");
    if (p.length !== 4 || !p[0] || !/^\d+$/.test(p[2]) || LIGHT_SKIP_TABLES.test(p[0]))
      continue;
    out.push({ name: p[0], rows: /^\d+$/.test(p[1]) ? Number(p[1]) : null, bytes: Number(p[2]), parents: p[3] === "" ? [] : p[3].split(",") });
  }
  return out;
}
function dataSuggest(tables) {
  const heavy = new Set(tables.filter((t) => t.bytes >= HEAVY_TABLE_BYTES).map((t) => t.name));
  const out = new Set(heavy);
  for (let grew = true;grew; ) {
    grew = false;
    for (const t of tables)
      if (!out.has(t.name) && t.parents.some((p) => out.has(p))) {
        out.add(t.name);
        grew = true;
      }
  }
  return { heavy: [...heavy], small: tables.filter((t) => !out.has(t.name)).map((t) => t.name), blocked: tables.filter((t) => out.has(t.name) && !heavy.has(t.name)).map((t) => t.name) };
}
async function tallies(url, tables, env, run, cwd = ".") {
  if (tables.length === 0)
    return {};
  const args = [...PSQL, "--dbname", url, "-c", PG_SETTINGS, ...tables.flatMap((t) => ["-c", hashSql(t)])];
  const res = await run("psql", args, env, cwd);
  if (res.status !== 0)
    return null;
  const got = parseTallies(res.stdout);
  if (got.length !== tables.length)
    return null;
  const out = {};
  tables.forEach((t, i) => {
    out[t.name] = got[i];
  });
  return out;
}
async function tallyNamed(url, names, env, run, cwd = ".") {
  const cols = await readColumns(url, names, env, run, cwd);
  if (cols === null)
    return null;
  const refs = names.filter((n) => cols.has(n)).map((name) => ({ name, cols: cols.get(name) }));
  const got = await tallies(url, refs, env, run, cwd);
  return got === null ? null : { tallies: got, cols };
}
var same = (a, b) => a.rows === b.rows && a.md5 === b.md5;
function changedTables(before, now) {
  return Object.keys(before).filter((n) => now[n] === undefined || !same(before[n], now[n]));
}
function readFreezeData(text) {
  const f = json(text);
  const d = isRec(f) ? f.data : null;
  if (!isRec(d) || !isRec(d.tables) || !Array.isArray(d.suite_writes))
    return null;
  const tablesOut = {};
  for (const [n, t] of Object.entries(d.tables)) {
    if (!isRec(t) || typeof t.rows !== "number" || typeof t.md5 !== "string")
      return null;
    tablesOut[n] = { rows: t.rows, md5: t.md5 };
  }
  return { database: typeof d.database === "string" ? d.database : "", tables: tablesOut, suite_writes: d.suite_writes.filter((s) => typeof s === "string") };
}
async function rowHashes(url, tables, env, run, cwd = ".") {
  const out = {};
  for (const t of tables) {
    const sql = `SELECT md5(r::text) FROM (SELECT ${t.cols.map(quoteIdent).join(", ")} FROM public.${quoteIdent(t.name)}) r ORDER BY 1;`;
    const res = await run("psql", [...PSQL, "--dbname", url, "-c", PG_SETTINGS, "-c", sql], env, cwd);
    if (res.status !== 0)
      return null;
    out[t.name] = res.stdout.split(`
`).map((l) => l.trim()).filter((l) => /^[0-9a-f]{32}$/.test(l));
  }
  return out;
}
async function devDrift(dir, io) {
  const snap = json(io.readFile(join(dir, ".dkod/snapshot.json")));
  if (!isRec(snap) || snap.mode !== "snapshot" || snap.imported !== true)
    return [];
  const imported = isRec(snap.imported_tables) ? snap.imported_tables : null;
  const devUrl = typeof snap.dev_url === "string" ? snap.dev_url : "";
  if (imported === null || devUrl === "") {
    return ["Dev data: snapshot.json has imported:true but not what was imported (imported_tables, dev_url). Run `node dkod-db.mjs import` again."];
  }
  const frozen = readFreezeData(io.readFile(join(dir, ".dkod/parity/freeze.json")));
  const allowed = new Set(frozen?.suite_writes ?? []);
  const refs = [];
  const before = {};
  for (const [name, t] of Object.entries(imported)) {
    if (allowed.has(name) || !isRec(t) || typeof t.rows !== "number" || typeof t.md5 !== "string" || !Array.isArray(t.cols))
      continue;
    refs.push({ name, cols: t.cols.filter((c) => typeof c === "string") });
    before[name] = { rows: t.rows, md5: t.md5 };
  }
  const unreadable = ["Dev data cannot be read to check it after the import: start `node dkod-db.mjs up --app <app key>` in the background and run this again."];
  let noPassword = false;
  const run = async (cmd, args, env, cwd) => {
    const res = await io.run(cmd, args, env, cwd);
    if (res.status !== 0 && isNoPassword(res.stderr))
      noPassword = true;
    return res;
  };
  const now = await tallies(devUrl, refs, { ...PG_TIMEOUT, PGSSLMODE: "disable" }, run, dir);
  if (now === null)
    return noPassword ? [NO_PASSWORD] : unreadable;
  const problems = changedTables(before, now).map((n) => {
    const t = now[n];
    return `Dev changed after the import: db:seed or hand-written rows (${n}: ${t === undefined ? "table missing" : `${String(t.rows)} rows`}, imported ${String(before[n].rows)}). Never run db:seed or insert rows after \`dkod-db.mjs import\`; import again into an empty Dev.`;
  });
  const rowRefs = [];
  for (const [name, t] of Object.entries(imported)) {
    if (!allowed.has(name) || !isRec(t) || !Array.isArray(t.cols) || !Array.isArray(t.row_md5))
      continue;
    rowRefs.push({ name, cols: t.cols.filter((c) => typeof c === "string"), rows: Number(t.rows), row_md5: t.row_md5.filter((h) => typeof h === "string") });
  }
  if (rowRefs.length > 0) {
    const nowRows = await rowHashes(devUrl, rowRefs, { ...PG_TIMEOUT, PGSSLMODE: "disable" }, run, dir);
    if (nowRows === null)
      return noPassword ? [NO_PASSWORD] : unreadable;
    for (const r of rowRefs) {
      const left = new Map;
      for (const h of nowRows[r.name])
        left.set(h, (left.get(h) ?? 0) + 1);
      let lost = 0;
      for (const h of r.row_md5) {
        const c = left.get(h) ?? 0;
        if (c > 0)
          left.set(h, c - 1);
        else
          lost++;
      }
      if (lost > 0)
        problems.push(`Dev changed after the import: ${String(lost)} imported rows of ${r.name} are missing or edited (${String(r.row_md5.length)} imported). Never edit or delete Dev rows by hand; import again into an empty Dev. The suite's own @data rows are fine.`);
    }
  }
  return problems;
}
var REFERENCE_CHANGED = (what) => `the original's reference data changed after the freeze (${what}): snapshot/import is the only source of reference rows. If the capture missed a fixture state, unfreeze, run snapshot again, redo the map and suite, and freeze again; never insert rows.`;
async function referenceDrift(dir, io) {
  const snap = json(io.readFile(join(dir, ".dkod/snapshot.json")));
  if (!isRec(snap) || snap.mode !== "snapshot")
    return [];
  const problems = [];
  const frozen = readFreezeData(io.readFile(join(dir, ".dkod/parity/freeze.json")));
  let noPassword = false;
  const run = async (cmd, args, env, cwd) => {
    const res = await io.run(cmd, args, env, cwd);
    if (res.status !== 0 && isNoPassword(res.stderr))
      noPassword = true;
    return res;
  };
  const env = { ...PG_TIMEOUT, PGSSLMODE: "disable" };
  const unreadable = ["The original's snapshot data cannot be read to check it after the freeze: start the snapshot's Postgres server and run this again."];
  if (frozen !== null && Object.keys(frozen.tables).length > 0 && Array.isArray(snap.databases)) {
    const pg = snap.databases.find((d) => isRec(d) && typeof d.url === "string" && /^postgres(ql)?:\/\//i.test(d.url));
    if (pg !== undefined) {
      const names = Object.keys(frozen.tables);
      const scratchNames = names.filter((n) => !frozen.suite_writes.includes(n));
      const scratch = await tallyNamed(pg.url, scratchNames, env, run, dir);
      if (scratch === null)
        return noPassword ? [NO_PASSWORD] : unreadable;
      for (const n of changedTables(Object.fromEntries(scratchNames.filter((s) => frozen.tables[s] !== undefined).map((s) => [s, frozen.tables[s]])), scratch.tallies))
        problems.push(REFERENCE_CHANGED(`${n} in the snapshot database`));
      const base = isRec(pg.base) && typeof pg.base.url === "string" ? pg.base.url : "";
      if (base !== "") {
        const copy = await tallyNamed(base, names, env, run, dir);
        if (copy === null)
          return noPassword ? [NO_PASSWORD] : unreadable;
        for (const n of changedTables(frozen.tables, copy.tallies))
          problems.push(REFERENCE_CHANGED(`${n} in the base copy`));
      }
    }
  }
  if (io.sha256 !== undefined && Array.isArray(snap.bases)) {
    for (const b of snap.bases) {
      if (!isRec(b) || typeof b.base !== "string" || typeof b.sha256 !== "string")
        continue;
      let now = "";
      try {
        now = io.sha256([b.base]);
      } catch {}
      if (now !== b.sha256)
        problems.push(REFERENCE_CHANGED(`the base file ${typeof b.rel === "string" ? b.rel : "?"}`));
    }
  }
  return problems;
}
async function migrationRows(dir, io) {
  let noPassword = false;
  const run = async (cmd, args, env, cwd) => {
    const res = await io.run(cmd, args, env, cwd);
    if (res.status !== 0 && isNoPassword(res.stderr))
      noPassword = true;
    return res;
  };
  const snap = json(io.readFile(join(dir, ".dkod/snapshot.json")));
  if (!isRec(snap) || snap.mode !== "snapshot" || !Array.isArray(snap.databases))
    return [];
  const found = snap.databases.map((d) => isRec(d) ? d.url : null).find((u) => typeof u === "string" && /^postgres(ql)?:\/\//i.test(u));
  if (found === undefined)
    return [];
  let source;
  try {
    source = new URL(found);
  } catch {
    return [];
  }
  const password = decodeURIComponent(source.password);
  source.password = "";
  const sourceUrl = source.toString();
  const fresh = `${decodeURIComponent(source.pathname.replace(/^\//, "")).slice(0, 50)}_dkod_build`;
  const freshObj = new URL(sourceUrl);
  freshObj.pathname = `/${fresh}`;
  const freshUrl = freshObj.toString();
  const env = { ...PG_TIMEOUT, PGSSLMODE: "disable", ...password ? { PGPASSWORD: password } : {} };
  const connect = ["-w", "-h", source.hostname.replace(/^\[|\]$/g, ""), "-p", source.port || "5432", ...source.username ? ["-U", decodeURIComponent(source.username)] : []];
  const failed = (step) => noPassword ? [NO_PASSWORD] : step === "bun run db:migrate" ? [`The dk- app's migrations could not be run on a fresh database (${step} failed): fix \`bun run db:migrate\` so it creates the schema and its rows on an empty database.`] : [`The snapshot's local Postgres could not be used to check the dk- app's migrations (${step} failed): start the snapshot's Postgres server, then run check-build again.`];
  await run("dropdb", ["--if-exists", ...connect, fresh], env, dir);
  try {
    if ((await run("createdb", [...connect, fresh], env, dir)).status !== 0)
      return failed("createdb");
    const migrateEnv = { ...env, DATABASE_URL: freshUrl, PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" };
    if ((await run("bun", ["run", "db:migrate"], migrateEnv, dir)).status !== 0)
      return failed("bun run db:migrate");
    const names = readMapTables(io.readFile(join(dir, ".dkod/map/app-map.json")));
    if (names.length === 0)
      return [];
    const mine = await tallyNamed(freshUrl, names, env, run, dir);
    if (mine === null)
      return failed("psql");
    const written = new Set(readFreezeData(io.readFile(join(dir, ".dkod/parity/freeze.json")))?.suite_writes ?? []);
    const filled = names.filter((n) => !written.has(n) && (mine.tallies[n]?.rows ?? 0) > 0);
    if (filled.length === 0)
      return [];
    const theirCols = await readColumns(sourceUrl, filled, env, run, dir);
    if (theirCols === null)
      return failed("psql");
    const refs = [];
    const absent = [];
    for (const n of filled) {
      const a = mine.cols.get(n) ?? [];
      if (!theirCols.has(n)) {
        absent.push(n);
        continue;
      }
      const shared = (theirCols.get(n) ?? []).filter((c) => a.includes(c));
      if (shared.length > 0)
        refs.push({ name: n, cols: shared });
    }
    const orig = await tallies(sourceUrl, refs, env, run, dir);
    const own = await tallies(freshUrl, refs, env, run, dir);
    if (orig === null || own === null)
      return failed("psql");
    const missing = absent.map((n) => `table ${n}: the dk- app's migrations insert ${String(mine.tallies[n].rows)} rows on an empty database, but the original has no such table. Change those migrations to insert no rows there; CI and Prod run them on an empty database. Never delete or edit Dev rows by hand.`);
    return [...missing, ...refs.filter((t) => !same(orig[t.name], own[t.name])).map((t) => `table ${t.name}: the dk- app's migrations insert ${String(own[t.name].rows)} rows on an empty database, unlike the original's ${String(orig[t.name].rows)} (count or md5 differ). Change those migrations to insert exactly the original's rows (or none); CI and Prod run them on an empty database. Never delete or edit Dev rows by hand.`)];
  } finally {
    await run("dropdb", ["--if-exists", ...connect, fresh], env, dir);
  }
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
function migrationStackParams(m) {
  return {
    folder_prefix: m.folderPrefix,
    paths: stackGlobs(m.folderPrefix),
    deny_dependencies: m.denyDependencies.slice(0, MAX_LIST_ENTRIES),
    database_engine: m.databaseEngine,
    package_manager: m.packageManager
  };
}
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

var rank = (priority, owner) => ({ priority, owner });
var STARTER_RANKS = {
  "no-plaintext-secrets": rank("must", "security"),
  "least-privilege-rbac": rank("must", "security"),
  "tls-everywhere": rank("must", "security"),
  "non-root-containers": rank("must", "security"),
  "pinned-base-images": rank("important", "platform"),
  "no-latest-tag": rank("important", "platform"),
  "health-probes-required": rank("important", "platform"),
  "resource-limits-required": rank("important", "platform"),
  "migration-stack": rank("important", "platform"),
  "every-service-has-an-owner": rank("nice", "platform"),
  "structured-logs-only": rank("nice", "platform"),
  "use-bun": rank("nice", "platform"),
  "conventional-commits": rank("nice", "platform"),
  "semantic-versioning": rank("nice", "platform")
};

var IGNORED_BASENAMES = new Set(["readme.md", "license", "license.md", "licence", "licence.md"]);
var MAX_ASSET_BYTES = 512 * 1024;
function splitFrontMatter(source) {
  const text = source.startsWith("\uFEFF") ? source.slice(1) : source;
  if (!/^---\r?\n/.test(text))
    return { front: null, body: text };
  const end = text.indexOf(`
---`, 3);
  if (end === -1)
    return { front: null, body: text };
  const after = text.slice(end + 4);
  if (!/^\r?\n/.test(after) && after !== "")
    return { front: null, body: text };
  const body = after.replace(/^\r?\n/, "").replace(/^\r?\n/, "");
  return { front: text.slice(4, end), body };
}

import { randomUUID } from "node:crypto";

class TemplateError extends Error {
  detail;
  constructor(message, detail = "") {
    super(message);
    this.name = "TemplateError";
    this.detail = detail;
  }
}
var NAMESPACES = new Set(["app", "policy", "answers", "dkod"]);
var PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
var TOKEN_RE = /\{\{([^{}]*)\}\}/g;
var EACH_OPEN_RE = /^#each\s+(.+)$/;
var IF_OPEN_RE = /^#if\s+(.+)$/;
function rootOf(path) {
  const dot = path.indexOf(".");
  return dot === -1 ? path : path.slice(0, dot);
}
function isOurPath(path) {
  if (path === "@index")
    return true;
  if (!PATH_RE.test(path))
    return false;
  const root = rootOf(path);
  return NAMESPACES.has(root) || root === "this";
}
function isLoopBound(path) {
  return path === "@index" || path === "this" || path.startsWith("this.");
}
function resolvePath(ctx, path) {
  let cursor = ctx;
  for (const segment of path.split(".")) {
    if (cursor === null || typeof cursor !== "object")
      return;
    if (!Object.prototype.hasOwnProperty.call(cursor, segment))
      return;
    cursor = cursor[segment];
  }
  return cursor;
}
function truthy(value) {
  if (value === undefined || value === null || value === false)
    return false;
  if (value === "" || value === 0)
    return false;
  if (Array.isArray(value))
    return value.length > 0;
  return Boolean(value);
}
function parse(source) {
  const root = [];
  const stack = [];
  const target = () => {
    const top = stack[stack.length - 1];
    if (!top)
      return root;
    return top.otherwise ?? top.body;
  };
  const insideEach = () => stack.some((frame) => frame.kind === "each");
  const assertBlockPath = (path, raw) => {
    if (!isOurPath(path)) {
      throw new TemplateError(`${raw} names ${path}, which is outside the app, policy, answers and dkod namespaces`, raw);
    }
    if (isLoopBound(path) && !insideEach()) {
      throw new TemplateError(`${raw} uses a loop binding outside an {{#each}}`, raw);
    }
  };
  TOKEN_RE.lastIndex = 0;
  let cut = 0;
  let match;
  while ((match = TOKEN_RE.exec(source)) !== null) {
    if (match.index > cut)
      target().push({ kind: "text", text: source.slice(cut, match.index) });
    cut = TOKEN_RE.lastIndex;
    const raw = match[0];
    const body = (match[1] ?? "").trim();
    const each = EACH_OPEN_RE.exec(body);
    if (each) {
      const path = each[1].trim();
      assertBlockPath(path, raw);
      if (stack.length >= 6)
        throw new TemplateError(`${raw} nests more than six blocks deep`, raw);
      stack.push({ kind: "each", path, body: [], otherwise: null, raw });
      continue;
    }
    const conditional = IF_OPEN_RE.exec(body);
    if (conditional) {
      const path = conditional[1].trim();
      assertBlockPath(path, raw);
      if (stack.length >= 6)
        throw new TemplateError(`${raw} nests more than six blocks deep`, raw);
      stack.push({ kind: "if", path, body: [], otherwise: null, raw });
      continue;
    }
    if (body === "else") {
      const top = stack[stack.length - 1];
      if (!top || top.kind !== "if")
        throw new TemplateError("{{else}} sits outside an {{#if}}", raw);
      if (top.otherwise)
        throw new TemplateError("an {{#if}} has two {{else}} branches", raw);
      top.otherwise = [];
      continue;
    }
    if (body === "/each" || body === "/if") {
      const closes = body === "/each" ? "each" : "if";
      const top = stack.pop();
      if (!top)
        throw new TemplateError(`${raw} closes a block that was never opened`, raw);
      if (top.kind !== closes)
        throw new TemplateError(`${top.raw} is closed by ${raw}`, raw);
      target().push(top.kind === "each" ? { kind: "each", path: top.path, body: top.body } : { kind: "if", path: top.path, then: top.body, otherwise: top.otherwise ?? [] });
      continue;
    }
    if (isLoopBound(body) && !insideEach()) {
      throw new TemplateError(`${raw} is only meaningful inside an {{#each}}`, raw);
    }
    if (!isOurPath(body)) {
      target().push({ kind: "text", text: raw });
      continue;
    }
    target().push({ kind: "scalar", path: body, raw });
  }
  if (cut < source.length)
    target().push({ kind: "text", text: source.slice(cut) });
  const unclosed = stack[stack.length - 1];
  if (unclosed)
    throw new TemplateError(`${unclosed.raw} is never closed`, unclosed.raw);
  return root;
}
function scalarText(value) {
  return typeof value === "string" ? value : String(value);
}
function renderNodes(nodes, scope, out, gaps) {
  for (const node of nodes) {
    if (node.kind === "text") {
      out.push(node.text);
      continue;
    }
    if (node.kind === "scalar") {
      const value = resolvePath(scope, node.path);
      if (value === undefined || value === null) {
        if (!gaps.includes(node.path))
          gaps.push(node.path);
        out.push(node.raw);
        continue;
      }
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        const shape = Array.isArray(value) ? "a list" : typeof value === "object" ? "a mapping" : typeof value;
        throw new TemplateError(`${node.raw} resolves to ${shape}; use {{#each}} or a scalar path`, node.raw);
      }
      out.push(scalarText(value));
      continue;
    }
    if (node.kind === "each") {
      const value = resolvePath(scope, node.path);
      if (!Array.isArray(value))
        continue;
      value.forEach((item, index) => {
        renderNodes(node.body, { ...scope, this: item, "@index": index }, out, gaps);
      });
      continue;
    }
    renderNodes(truthy(resolvePath(scope, node.path)) ? node.then : node.otherwise, scope, out, gaps);
  }
}
function render(source, ctx) {
  const out = [];
  const gaps = [];
  renderNodes(parse(source), ctx, out, gaps);
  return { text: out.join(""), gaps: gaps.map((path) => ({ path })) };
}

var INPUT_TYPES = new Set(["text", "number", "choice", "boolean", "list"]);
var MAX_REPO_PATH = 256;
function safeRepoPath(p) {
  if (typeof p !== "string")
    return false;
  if (p.trim() === "")
    return false;
  if (p.length > MAX_REPO_PATH)
    return false;
  if (p.startsWith("/"))
    return false;
  if (p.includes("\\"))
    return false;
  if (/[\n\r\u2028\u2029\0]/.test(p))
    return false;
  return !p.split("/").some((segment) => segment === "..");
}
var FENCE_OPEN_RE = /^(`{3,})([^\n]*)$/;
var PATH_ATTR_RE = /(?:^|\s)path=(?:"([^"]+)"|'([^']+)'|((?:\{\{[^{}]*\}\}|\S)+))/;
function scanFences(body, lineOffset) {
  const lines = body.split(`
`);
  const blocks = [];
  const errors = [];
  const prose = [];
  const seen = new Set;
  let i = 0;
  while (i < lines.length) {
    const start = i;
    const line = lines[i].replace(/\r$/, "");
    const open = FENCE_OPEN_RE.exec(line);
    if (!open) {
      prose.push(lines[i]);
      i += 1;
      continue;
    }
    const ticks = open[1].length;
    const info = (open[2] ?? "").trim();
    const closeRe = new RegExp("^`{" + String(ticks) + ",}[ \\t]*$");
    let end = i + 1;
    while (end < lines.length && !closeRe.test(lines[end].replace(/\r$/, "")))
      end += 1;
    if (end >= lines.length) {
      errors.push(`unclosed fence opened at line ${String(lineOffset + start + 1)}`);
      break;
    }
    const inner = lines.slice(start + 1, end);
    const attr = PATH_ATTR_RE.exec(info);
    const raw = attr ? (attr[1] ?? attr[2] ?? attr[3] ?? "").trim() : "";
    i = end + 1;
    if (raw === "") {
      prose.push(...lines.slice(start, end + 1));
      continue;
    }
    const firstWord = info.split(/\s+/)[0] ?? "";
    const lang = firstWord.includes("=") ? "" : firstWord;
    const literal = raw.replace(/\{\{[^{}]*\}\}/g, "x");
    if (!safeRepoPath(literal)) {
      errors.push(`unsafe path=${raw} in the fence at line ${String(lineOffset + start + 1)}`);
      continue;
    }
    if (seen.has(raw)) {
      errors.push(`path=${raw} is written by more than one block`);
      continue;
    }
    seen.add(raw);
    blocks.push({ path: raw, lang, body: inner.length > 0 ? inner.join(`
`) + `
` : "" });
  }
  return {
    blocks,
    errors,
    prose: prose.join(`
`).replace(/\n{3,}/g, `

`).trim()
  };
}
function isPlainObject(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function shieldValues(ctx) {
  const values = [];
  const nonce = randomUUID().replace(/-/g, "");
  const wrap = (value) => {
    if (typeof value === "string") {
      if (value === "")
        return value;
      values.push(value);
      return `dkodshield${nonce}x${String(values.length - 1)}x`;
    }
    if (Array.isArray(value))
      return value.map(wrap);
    if (typeof value === "object" && value !== null && isPlainObject(value)) {
      const out = {};
      for (const [key, member] of Object.entries(value))
        out[key] = wrap(member);
      return out;
    }
    return value;
  };
  const marker = new RegExp(`dkodshield${nonce}x(\\d+)x`, "g");
  return {
    ctx: wrap(ctx),
    restore: (text) => text.replace(marker, (whole, index) => values[Number(index)] ?? whole)
  };
}
function renderTemplateFiles(source, ctx) {
  const { body } = splitFrontMatter(source);
  const shield = shieldValues(ctx);
  let rendered;
  let gaps;
  try {
    const result = render(body, shield.ctx);
    rendered = result.text;
    gaps = result.gaps;
  } catch (err) {
    if (err instanceof TemplateError)
      return { files: [], gaps: [], errors: [err.message] };
    throw err;
  }
  const scan = scanFences(rendered, 0);
  const errors = scan.errors.map(shield.restore);
  const files = [];
  const seen = new Set;
  for (const block of scan.blocks) {
    const path = shield.restore(block.path);
    if (!safeRepoPath(path)) {
      errors.push(`path=${path} escapes the repository once its placeholders are resolved`);
      continue;
    }
    if (seen.has(path)) {
      errors.push(`path=${path} is written by more than one block`);
      continue;
    }
    seen.add(path);
    files.push({ path, lang: shield.restore(block.lang), content: shield.restore(block.body) });
  }
  if (gaps.length > 0)
    return { files: [], gaps, errors };
  return { files, gaps, errors };
}

var LOCKFILES = [
  { file: "bun.lock", manager: "bun" },
  { file: "bun.lockb", manager: "bun" },
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "package-lock.json", manager: "npm" }
];
var LOCKFILE_NAMES = LOCKFILES.map((l) => l.file);
function isTemplateInfraPath(path, keep = []) {
  if (path === "Dockerfile" || path === ".dockerignore" || path === "nginx.conf")
    return true;
  if (path.startsWith("charts/") || path.startsWith(".github/workflows/"))
    return true;
  return keep.some((k) => k.endsWith("/") ? path.startsWith(k) : path === k);
}

import { createHash as createHash2 } from "node:crypto";
import { dirname, resolve } from "node:path";
var join2 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var NOT_WRITTEN = new Set(["values.yaml", "README.md"]);
var DEFAULT_GITIGNORE = `node_modules
dist
.env.local
test-results/
playwright-report/
`;
var ROOTS = ["app", "answers", "policy", "dkod"];
var SOURCE_KEYS = ["package_manager", "install_command", "lockfile", "run_command", "build_command", "start_command", "lockfile_command", "fullstack", "app_start", "static_dir", "app_port"];
var UNWRITTEN_KEYS = ["org", "image_repository", "app_commit_sha", "governance_repo", "governance_sha"];
var isRec2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var json2 = (text) => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return null;
  }
};
function templateTokenLine(text) {
  const token = /\{\{\s*(?:#(?:if|each)\b|\/(?:if|each)\s*\}\}|else\s*\}\}|(?:dkod|answers|app|policy)\.[A-Za-z_])/;
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => token.test(line));
  return at === -1 ? null : at + 1;
}
function inputDefaults(source) {
  const { front } = splitFrontMatter(source);
  const out = {};
  if (front === null)
    return out;
  for (const chunk of front.split(/^\s*-\s+key:/m).slice(1)) {
    const key = chunk.split(`
`)[0].trim().replace(/^["']|["']$/g, "");
    if (key.includes("."))
      continue;
    const m = /^\s*default:\s*(.+?)\s*$/m.exec(chunk);
    const raw = m === null ? undefined : m[1].replace(/^["']|["']$/g, "");
    out[key] = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : raw === "true" || raw === "false" ? raw === "true" : raw;
  }
  return out;
}
var baseName = (folder) => folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? folder;
function contextFor(source, name, tables, values) {
  const given = isRec2(values) ? values : {};
  const defaults = inputDefaults(source);
  if ("queue_name" in defaults && defaults.queue_name === undefined)
    defaults.queue_name = "";
  const ctx = {
    app: { slug: name, name },
    answers: { ...defaults, needs_database: tables },
    policy: {},
    dkod: {}
  };
  for (const root of ROOTS) {
    const own = given[root];
    if (isRec2(own))
      ctx[root] = { ...ctx[root], ...own };
  }
  const dkod = ctx.dkod;
  const registry = ctx.policy.registry;
  if (dkod.image_repository === undefined && typeof registry === "string" && registry.trim() !== "")
    dkod.image_repository = `${registry.trim().replace(/\/+$/, "")}/${name}`;
  for (const key of UNWRITTEN_KEYS)
    if (dkod[key] === undefined)
      dkod[key] = "";
  if (ctx.app.template === undefined)
    ctx.app.template = "";
  for (const key of SOURCE_KEYS)
    dkod[key] = key === "fullstack" ? false : "";
  return ctx;
}
async function render2(args, io) {
  const force = args.includes("--force");
  const [templateFile, folder, valuesFile] = args.filter((a) => a !== "--force");
  if (templateFile === undefined || folder === undefined)
    return -1;
  const dir = folder === "" ? io.cwd : folder;
  const templatePath = resolve(io.cwd, templateFile);
  const source = io.readFile(templatePath);
  const fail = (errors, gaps = []) => {
    io.print(JSON.stringify({ ok: false, written: [], skipped: [], gaps, errors }));
    return 1;
  };
  if (source === null)
    return fail([`${templateFile}: not found or not a file. Save the template's content from dkoder.templates to this file first.`]);
  let values = {};
  if (valuesFile !== undefined) {
    values = json2(io.readFile(valuesFile));
    if (!isRec2(values))
      return fail([`${valuesFile}: not found or not a JSON object.`]);
  }
  const map = json2(io.readFile(join2(dir, ".dkod/map/app-map.json")));
  const tables = isRec2(map) && Array.isArray(map.tables) && map.tables.length > 0 || snapshotHasDatabase(json2(io.readFile(join2(dir, ".dkod/snapshot.json"))));
  const record = json2(io.readFile(join2(dir, ".dkod/migration.json")));
  const sampleDir = !isRec2(map) && isRec2(record) && typeof record.original === "string" && record.original !== "" ? join2(dirname(templatePath), "template-sample") : null;
  const name = baseName(dir === "." ? io.cwd : dir);
  const rendered = renderTemplateFiles(source, contextFor(source, name, tables, values));
  if (rendered.errors.length > 0 || rendered.gaps.length > 0) {
    const gaps = rendered.gaps.map((g) => g.path);
    const hint = gaps.some((g) => g.startsWith("policy.")) ? [`${valuesFile ?? "the values file"}: it has no value for ${gaps.filter((g) => g.startsWith("policy.")).join(", ")}. Copy the \`policy\` object of the dkoder.templates answer into it as "policy", then run render again.`] : [];
    return fail([...rendered.errors, ...hint], gaps);
  }
  const errors = [];
  const written = [];
  const skipped = [];
  const todo = rendered.files.filter((f) => !NOT_WRITTEN.has(f.path));
  if (!todo.some((f) => f.path === ".gitignore"))
    todo.push({ path: ".gitignore", lang: "", content: DEFAULT_GITIGNORE });
  for (const file of todo) {
    const line = templateTokenLine(file.content);
    if (line !== null)
      errors.push(`${file.path}: still has template text at line ${String(line)}.`);
  }
  if (errors.length > 0)
    return fail(errors);
  const sample = [];
  const out = [];
  for (const file of todo) {
    if (sampleDir !== null && !isAppFolderFile(file.path)) {
      out.push({ to: join2(sampleDir, file.path), content: file.content });
      sample.push(file.path);
      continue;
    }
    const path = join2(dir, file.path);
    if (file.path === ".gitignore") {
      const existing = io.readFile(path);
      if (existing !== null) {
        const merged = mergeGitignore(existing, file.content);
        if (merged === existing)
          skipped.push(file.path);
        else {
          out.push({ to: path, content: merged });
          written.push(file.path);
        }
        continue;
      }
    }
    if ((!force || isMigrationFile(file.path)) && io.readFile(path) !== null) {
      skipped.push(file.path);
      continue;
    }
    out.push({ to: path, content: file.content });
    written.push(file.path);
  }
  const infra = {};
  for (const file of todo)
    if (isTemplateInfraPath(file.path))
      infra[file.path] = renderedHash(file.content);
  out.push({ to: join2(dir, RENDERED_FILE), content: `${JSON.stringify({ files: infra }, null, 2)}
` });
  const failed = writeAll(out, io);
  if (failed !== null)
    return fail([failed]);
  io.print(JSON.stringify({
    ok: true,
    written,
    skipped,
    gaps: [],
    errors: [],
    ...sampleDir !== null ? { sample: { folder: sampleDir, files: sample, note: "The template's sample app was not written into the folder: the app keeps its own code and its own framework. Read these files for the wiring the template's CI and Dockerfile expect (the scripts in package.json, the probes, the JSON logs, the database client), and add only that to the app's code." } } : {}
  }));
  return 0;
}
function writeAll(out, io) {
  const stage = io.mkdtemp(join2(io.tmpdir(), "dkod-render-"));
  const done = [];
  const why = (e) => e instanceof Error ? e.message : String(e);
  try {
    try {
      out.forEach((f, i) => io.writeFile(join2(stage, String(i)), f.content));
    } catch (e) {
      return `render stopped before writing any file: ${why(e)}`;
    }
    try {
      out.forEach((f, i) => {
        const old = io.readFile(f.to);
        io.copyFile(join2(stage, String(i)), f.to);
        done.push({ to: f.to, old });
      });
    } catch (e) {
      for (const d of done.reverse()) {
        if (d.old === null)
          io.rm(d.to, { force: true });
        else
          io.writeFile(d.to, d.old);
      }
      return `render stopped and took back the ${String(done.length)} file(s) it had written: ${why(e)}`;
    }
    return null;
  } finally {
    io.rm(stage, { recursive: true, force: true });
  }
}
var isAppFolderFile = (path) => isTemplateInfraPath(path) || path === ".gitignore" || isMigrationFile(path);
var isMigrationFile = (path) => /^drizzle\.config\.[cm]?[jt]s$/.test(path) || path === "alembic.ini" || path.startsWith("migrations/");
function mergeGitignore(existing, template) {
  const key = (line) => line.trim().replace(/^\/+|\/+$/g, "");
  const have = new Set(existing.split(/\r?\n/).map(key));
  const missing = template.split(/\r?\n/).filter((l) => key(l) !== "" && !l.trim().startsWith("#") && !have.has(key(l)));
  if (missing.length === 0)
    return existing;
  const sep = existing === "" || existing.endsWith(`
`) ? "" : `
`;
  return `${existing}${sep}${missing.map((l) => l.trim()).join(`
`)}
`;
}
function snapshotHasDatabase(snapshot) {
  if (!isRec2(snapshot) || snapshot.mode !== "snapshot")
    return false;
  if (Array.isArray(snapshot.databases) && snapshot.databases.length > 0)
    return true;
  return Array.isArray(snapshot.bases) && snapshot.bases.some((b) => isRec2(b) && b.kind !== "csv" && b.kind !== "json");
}
var RENDERED_FILE = ".dkod/rendered.json";
var renderedHash = (text) => createHash2("sha256").update(text).digest("hex");
function changedInfra(rendered, read) {
  if (rendered === null || typeof rendered !== "object" || !("files" in rendered))
    return [];
  const files = rendered.files;
  if (files === null || typeof files !== "object")
    return [];
  const out = [];
  for (const [path, hash] of Object.entries(files)) {
    const text = read(path);
    if (typeof hash === "string" && text !== null && renderedHash(text) !== hash) {
      out.push(`${path}: changed after render. DKOD writes this file again from the org's template at deploy, so the change never ships. Put the change back (render again with --force) and fit the app's code instead: for example, listen on 0.0.0.0 when PORT is set, not only when HOST is.`);
    }
  }
  return out;
}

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

var ACCEPT = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json"
].join(", ");
var REGISTRY = "https://registry-1.docker.io/v2";
var TIMEOUT_MS = 5000;
var isRec3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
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
  if (!isRec3(body))
    throw new Error(`${url}: not a JSON object`);
  return body;
}
async function hasAmd64(fetchFn, repo, digest, t) {
  const tokenRes = await getJson(fetchFn, `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`, {}, t);
  const token = typeof tokenRes.token === "string" ? tokenRes.token : typeof tokenRes.access_token === "string" ? tokenRes.access_token : "";
  const headers = { Accept: ACCEPT, ...token === "" ? {} : { Authorization: `Bearer ${token}` } };
  const manifest = await getJson(fetchFn, `${REGISTRY}/${repo}/manifests/${digest}`, headers, t);
  if (Array.isArray(manifest.manifests)) {
    return manifest.manifests.some((m) => isRec3(m) && isRec3(m.platform) && m.platform.os === "linux" && m.platform.architecture === "amd64");
  }
  if (isRec3(manifest.config) && typeof manifest.config.digest === "string") {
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

var LOCAL_HOST = "(?:localhost|127(?:[.]\\d+){3}|0[.]0[.]0[.]0|\\[?::1\\]?|redis|valkey|memcached)";
var STORE_KEY = /^(?:export\s+)?(REDIS\w*|KV_\w*|CACHE_\w*|MEMCACHE\w*|VALKEY\w*)\s*[=:]\s*(.*)$/;
var LOCAL_URL = new RegExp(`^["']?(?:\\w+://)?(?:[^@/\\s]*@)?${LOCAL_HOST}(?::(?!//)|[/"']|$)`, "i");
var LOCAL_BLOB_KEY = /^(?:export\s+)?(STORAGE_DRIVER|FILE_STORAGE\w*|BLOB_DRIVER|BLOB_STORAGE\w*|UPLOAD_DRIVER)\s*[=:]\s*["']?(local|fs|file|disk|filesystem)["']?\s*$/i;
var CODE_HOST = "(?:localhost|127(?:[.]\\d+){3}|0[.]0[.]0[.]0|::1|redis)\\b";
var LOCAL_STORE_CODE = [
  /\bredis-server\b/,
  new RegExp(`\\bnew\\s+(?:Redis|IORedis)\\s*\\(\\s*(?:\\{[^)]*\\bhost\\s*:\\s*)?["'\`](?:\\w+://)?${CODE_HOST}`),
  /\bnew\s+(?:Redis|IORedis)\s*\(\s*\)/,
  new RegExp(`\\bcreateClient\\s*\\([^)]*["'\`](?:redis://)?${CODE_HOST}`),
  new RegExp(`\\bredis://${CODE_HOST}`),
  /\b(?:mkdir|mkdirSync|writeFile|writeFileSync|createWriteStream|appendFile|appendFileSync)\s*\([^)]*["'`][^"'`]*\b(?:uploads?|storage)\//
];
var ADVICE = "follow the migration.yaml cache/blob policy (stub, keep or refuse) and never start a local store.";
var ENV_FILE = /^\.env(?:\..+)?$/;
var COMPOSE = /(?:^|\/)(?:docker-)?compose[^/]*\.ya?ml$/i;
var SOURCE2 = /(?:\.[cm]?[jt]sx?|\.py|\.rb|\.sh)$|(?:^|\/)Dockerfile[^/]*$/;
var SELECTOR_KEY = /_(?:DRIVER|STORE|CLIENT|PREFIX|TYPE|PROVIDER)$/i;
var base = (p) => p.split("/").pop() ?? p;
var stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");
function localStoreProblems(sources, read) {
  const problems = [];
  for (const f of sources) {
    if (f.startsWith("tests/") || f.startsWith(".dkod/"))
      continue;
    if (ENV_FILE.test(base(f))) {
      for (const raw of read(f).split(`
`)) {
        const line = raw.trim();
        if (line === "" || line.startsWith("#"))
          continue;
        const store = STORE_KEY.exec(line);
        if (store !== null && !SELECTOR_KEY.test(store[1] ?? "") && LOCAL_URL.test((store[2] ?? "").trim()))
          problems.push(`${f}: ${store[1]} points at a local store (value masked). ${ADVICE[0].toUpperCase()}${ADVICE.slice(1)}`);
        const blob = LOCAL_BLOB_KEY.exec(line);
        if (blob !== null)
          problems.push(`${f}: ${blob[1]} is a local file store (value masked). ${ADVICE[0].toUpperCase()}${ADVICE.slice(1)}`);
      }
      continue;
    }
    let code;
    if (base(f) === "package.json") {
      try {
        const pkg = JSON.parse(read(f));
        code = Object.values(pkg.scripts ?? {}).filter((v) => typeof v === "string").join(`
`);
      } catch {
        continue;
      }
    } else if (COMPOSE.test(f)) {
      code = read(f).replace(/(^|\s)#.*$/gm, "$1");
      if (/^\s*image:\s*["']?(?:redis|valkey|memcached|minio)\b/im.test(code))
        problems.push(`${f}: a compose service runs a local store image. ${ADVICE[0].toUpperCase()}${ADVICE.slice(1)}`);
      continue;
    } else if (SOURCE2.test(f))
      code = stripComments(read(f));
    else
      continue;
    const hit = LOCAL_STORE_CODE.map((re) => re.exec(code)).find((m) => m !== null);
    if (hit)
      problems.push(`${f}: starts or connects to a local store (${hit[0].trim().slice(0, 60)}). ${ADVICE[0].toUpperCase()}${ADVICE.slice(1)}`);
  }
  return problems;
}

import { spawn } from "node:child_process";
import { createServer } from "node:net";

var REMOVED_SECRET = "DKOD_REMOVED_SECRET";
var ASSIGNMENT_RE = /^[\s\-*]*(?:(?:export|ENV|ARG|const|let|var|readonly|private|public|static|final)\s+)*["']?([A-Za-z_][A-Za-z0-9_.-]*)["']?[ \t]*(?::[ \t]*[A-Za-z_][A-Za-z0-9_<>[\]|]*[ \t]*)?[:=](.*)$/;
function normaliseKey(key) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[.-]/g, "_").toLowerCase();
}
function looksLikeReference(value) {
  const v = value.trim().replace(/^["'`]/, "").replace(/["'`],?;?$/, "").trim();
  if (v === "" || v === "null" || v === "~" || v === "true" || v === "false" || v === "{}" || v === "[]")
    return true;
  if (v.includes(REMOVED_SECRET))
    return true;
  if (v === "|" || v === ">" || v === "|-" || v === ">-")
    return true;
  if (/^\{\{[^}]*\}\}$/.test(v))
    return true;
  if (/\$\{[^}]*\}/.test(v) || /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v) || v.startsWith("$("))
    return true;
  if (/^%\([^)]*\)s$/.test(v))
    return true;
  if (/(process|Bun|Deno|import\.meta)\.env\b/.test(v) || v.includes("env[") || /\bos\.environ\b/.test(v) || /\bgetenv\b/i.test(v))
    return true;
  if (/\bsecretKeyRef\b|\bvalueFrom\b|\bexternalSecret\b/.test(v))
    return true;
  if (/^<[^<>]+>$/.test(v))
    return true;
  return false;
}
function nameWords(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toLowerCase().split(/[_.-]/).filter((w) => w !== "");
}
var SECRET_LAST_WORDS = new Set(["secret", "token", "apikey", "credential", "credentials"]);
var PASSWORD_WORDS = new Set(["password", "passwd", "pwd", "pass", "passphrase"]);
var KEY_QUALIFIERS = new Set(["api", "private", "secret", "access", "signing", "encryption", "master", "client"]);
var DESCRIBING_LAST_WORDS = new Set([
  "id",
  "ids",
  "hash",
  "ref",
  "refs",
  "name",
  "names",
  "path",
  "paths",
  "url",
  "uri",
  "file",
  "dir",
  "enc",
  "encrypted",
  "count",
  "kind",
  "type",
  "header",
  "headers",
  "state",
  "scope",
  "scopes",
  "label",
  "prefix",
  "length",
  "len",
  "env",
  "var",
  "field",
  "tag",
  "version",
  "digest",
  "ttl",
  "expiry",
  "expires",
  "at"
]);
function secretNameKind(name) {
  const words = nameWords(name);
  const last = words.at(-1);
  if (last === undefined || DESCRIBING_LAST_WORDS.has(last))
    return null;
  if (words.join("_").endsWith("key_name"))
    return null;
  if (words.length === 1 && last === "pass")
    return "secret";
  if (PASSWORD_WORDS.has(last))
    return "password";
  if (SECRET_LAST_WORDS.has(last))
    return "secret";
  if (last === "base" && words.at(-2) === "key" && words.at(-3) === "secret")
    return "secret";
  if (last !== "key" || words.length < 2)
    return null;
  return KEY_QUALIFIERS.has(words.at(-2)) ? "secret" : "any_key";
}
function isSecretName(name) {
  return secretNameKind(name) !== null;
}
function isFakeValue(value) {
  return /example/i.test(value) || /^(.)\1*$/.test(value) || /x{8}/i.test(value);
}
function entropy(value) {
  const counts = new Map;
  for (const ch of value)
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}
function charClasses(value) {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
}
var TIER_B_PLACEHOLDER = /test|example|sample|placeholder|dummy|fake|changeme|change_me|your|xxx|redacted|secret-value|todo|<|>|\.\.\./i;
var DEFAULT_PASSWORD = /^(password|passwd|secret|admin|root|postgres|mysql|redis|guest|default|changeit)$/i;
function looksRandom(value) {
  if (/^[0-9a-fA-F]+$/.test(value))
    return value.length >= 16 && entropy(value) >= 3;
  return entropy(value) >= 3.5 && charClasses(value) >= 2;
}
function notSecretShape(value) {
  if (value.includes(REMOVED_SECRET) || looksLikeReference(value))
    return true;
  if (/^(\/|\.\/|\.\.\/|~\/)/.test(value) || /\.[a-z0-9]{1,5}$/.test(value))
    return true;
  if (value.includes("://"))
    return true;
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[\w.-]+$/.test(value))
    return true;
  if (/\d\.\d/.test(value) || /sha256:/i.test(value))
    return true;
  if (/\$\{|\$\(|\{\{|process\.env|os\.environ|import\.meta\.env|%/.test(value))
    return true;
  return TIER_B_PLACEHOLDER.test(value);
}
var IDENTIFIER_PART = "(?:[a-z]+(?:[0-9]+[a-z]*)?|[0-9]+[a-z]*)";
var CAMEL_PART = "[a-z]+[0-9]*(?:[A-Z][a-z]+[0-9]*)*";
var DOTTED_CAMEL_KEY = new RegExp(`^${CAMEL_PART}(?:\\.${CAMEL_PART})+$`);
var CAMEL_KEY = new RegExp(`^${CAMEL_PART}$`);
var IDENTIFIER_VALUE = new RegExp(`^${IDENTIFIER_PART}(?:[._/-]${IDENTIFIER_PART})*$`);
var COLON_KEY = new RegExp(`^${IDENTIFIER_PART}(?:[._/:-]${IDENTIFIER_PART})*$`);
var WORD_PART = "[A-Za-z][a-z]+(?:[A-Z][a-z]+)*[0-9]*";
var WORDS_KEY = new RegExp(`^${WORD_PART}(?:[._/:-]${WORD_PART})*$`);
function looksLikeSecretLiteral(value, kind) {
  const password = kind === "password";
  if (value.length < (password ? 8 : 16) || /\s/.test(value))
    return false;
  if (notSecretShape(value))
    return false;
  if (password)
    return !DEFAULT_PASSWORD.test(value) && !/^\p{Lu}\p{Ll}+$/u.test(value) && !(/^[\p{L}\p{M}-]+$/u.test(value) && /[^\x00-\x7F]/.test(value));
  if (/^[A-Z][A-Z0-9_]+$/.test(value))
    return false;
  if (/\\[pPdDwWsSbB]|\(\?[:<=!]/.test(value))
    return false;
  if (kind === "any_key" && DOTTED_CAMEL_KEY.test(value))
    return false;
  if (kind === "any_key" && CAMEL_KEY.test(value))
    return false;
  if (kind === "any_key" && COLON_KEY.test(value.replace(/:$/, "")) && !/pass|pwd|secret|token/i.test(value))
    return false;
  if (kind === "any_key" && WORDS_KEY.test(value) && !/pass|pwd|secret|token/i.test(value))
    return false;
  if (IDENTIFIER_VALUE.test(value))
    return false;
  return looksRandom(value);
}
var TEST_OR_DOC_DIR = /(^|\/)(test|tests|__tests__|spec|specs|fixtures?|testdata|examples?|docs?)\//i;
var TEST_OR_DOC_FILE = /\.(test|spec)\.[a-z]+$|_test\.(go|py|rs)$|\.(md|mdx|txt|rst)$/i;
function isTestOrDocPath(path) {
  return TEST_OR_DOC_DIR.test(path) || TEST_OR_DOC_FILE.test(path);
}
var PEM_LABEL = "PRIV" + "ATE KEY";
var PEM_BEGIN_RE = new RegExp(`-----BEGIN ([A-Z0-9 ]{0,40})${PEM_LABEL}( BLOCK)?-----`, "g");
var PEM_BODY_RE = /(?:[A-Za-z0-9+/=\s]|\\[nr]){40,}/y;
var hasDigit = (v) => /\d/.test(v);
var VALUE_PATTERNS = [
  { rule: "aws_access_key_id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { rule: "github_token", re: /\bgh[pousr]_[A-Za-z0-9]{36,255}/g },
  { rule: "github_token", re: /\bgithub_pat_[A-Za-z0-9_]{50,255}/g },
  { rule: "gitlab_token", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { rule: "anthropic_key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { rule: "openrouter_key", re: /\bsk-or-[A-Za-z0-9_-]{20,}/g },
  { rule: "openai_key", re: /\bsk-proj-[A-Za-z0-9_-]{20,}/g },
  { rule: "openai_key", re: /\bsk-[A-Za-z0-9_-]{20,}/g, accept: hasDigit },
  { rule: "xai_key", re: /\bxai-[A-Za-z0-9]{20,}/g },
  { rule: "groq_key", re: /\bgsk_[A-Za-z0-9]{20,}/g },
  { rule: "huggingface_token", re: /\bhf_[A-Za-z0-9]{30,}/g },
  { rule: "npm_token", re: /\bnpm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g },
  { rule: "pypi_token", re: /\bpypi-[A-Za-z0-9_-]{50,}/g },
  { rule: "sendgrid_key", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { rule: "shopify_token", re: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}(?![a-fA-F0-9])/g },
  { rule: "aws_secret_access_key", re: /aws_secret_access_key["']?[ \t]*[:=][ \t]*["']?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])/dgi, group: 1 },
  { rule: "stripe_key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/g },
  { rule: "slack_token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { rule: "google_api_key", re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { rule: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { rule: "registry_auth", re: /:_(?:authToken|auth|password)[ \t]*=[ \t]*"?([^\s"#;]+)/dg, group: 1 },
  { rule: "db_url_password", re: /:\/\/[^\s:@/'"`]+:([^\s@/'"`]+)@/dg, group: 1 }
];
var TEST_PATH_RE = /(^|\/)(test|tests|__tests__|spec|specs|fixtures?|testdata)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py|rs)$/i;
var PUBLIC_TEST_VECTORS = new Set([
  "12345678901234567890",
  "12345678901234567890123456789012",
  "1234567890123456789012345678901234567890123456789012345678901234",
  "3132333435363738393031323334353637383930",
  "3132333435363738393031323334353637383930313233343536373839303132",
  "31323334353637383930313233343536373839303132333435363738393031323334353637383930313233343536373839303132333435363738393031323334",
  "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
  "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA",
  "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA"
]);
var FAKE_HOST_RE = /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|\[::1\]|(?:[a-z0-9-]+\.)*(?:example\.(?:com|net|org)|example|test|invalid|localhost))(?=[:/?#\s'"`]|$)/i;
var AWS_SECRET_RE = /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g;
var AWS_PAIR_WINDOW = 400;
var awsSecretShaped = (v) => /^[A-Za-z0-9/+=]{40}$/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v) && /[0-9/+]/.test(v);
var DOCKER_AUTH_RE = /"auth"[ \t]*:[ \t]*"([A-Za-z0-9+/=]{8,})"/dg;
var INLINE_ASSIGNMENT_RE = /(?<![A-Za-z0-9_.$-])["']?([A-Za-z_][A-Za-z0-9_.-]*)["']?[ \t]*(?::[ \t]*[A-Za-z_][A-Za-z0-9_<>[\]|]*[ \t]*)?[:=][ \t]*/g;
var LINE_START_PREFIX = /^[\s\-*]*(?:(?:export|ENV|ARG)\s+)*$/;
var BEARER_RE = /\bBearer[ \t]+([A-Za-z0-9._~+/-]{20,}=*)/dg;
var QUOTED = {
  '"': /^"((?:\\.|[^"\\\n])*)"/,
  "'": /^'((?:\\.|[^'\\\n])*)'/,
  "`": /^`((?:\\.|[^`\\\n])*)`/
};
var ASSIGNMENT_LINE_CAP = 20 * 1024;
function basename(path) {
  return (path.split("/").pop() ?? path).toLowerCase();
}
function isConfigFile(path) {
  const base = basename(path);
  if (base === "dockerfile" || base.startsWith("dockerfile.") || base.startsWith(".env") || base.endsWith(".env"))
    return true;
  if ([".npmrc", ".yarnrc", ".yarnrc.yml", ".pypirc", ".netrc", "_netrc", ".dev.vars", ".flaskenv", ".pgpass", ".my.cnf"].includes(base))
    return true;
  return /\.(ya?ml|properties|ini|cfg|conf|toml|env|envrc|example|sample|template|tfvars|vars)$/.test(base);
}
function lineStarts(content) {
  const starts = [0];
  for (let i = 0;i < content.length; i += 1)
    if (content.charCodeAt(i) === 10)
      starts.push(i + 1);
  return starts;
}
function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if (starts[mid] <= offset)
      lo = mid;
    else
      hi = mid - 1;
  }
  return lo + 1;
}
function pemHits(content) {
  const out = [];
  PEM_BEGIN_RE.lastIndex = 0;
  for (let m = PEM_BEGIN_RE.exec(content);m; m = PEM_BEGIN_RE.exec(content)) {
    const start = m.index;
    const after = start + m[0].length;
    const endMarker = `-----END ${m[1] ?? ""}${PEM_LABEL}${m[2] ?? ""}-----`;
    const endAt = content.indexOf(endMarker, after);
    if (endAt >= 0) {
      if ((content.slice(after, endAt).match(/[A-Za-z0-9+/]/g)?.length ?? 0) >= 32)
        out.push({ start, end: endAt + endMarker.length });
      PEM_BEGIN_RE.lastIndex = endAt + endMarker.length;
      continue;
    }
    PEM_BODY_RE.lastIndex = after;
    const body = PEM_BODY_RE.exec(content);
    if (body && (body[0].match(/[A-Za-z0-9+/]/g)?.length ?? 0) >= 32)
      out.push({ start, end: after + body[0].length });
  }
  return out;
}
function literalOf(rhs, config) {
  const quote = QUOTED[rhs[0] ?? ""];
  if (quote) {
    const quoted = quote.exec(rhs);
    if (!quoted)
      return null;
    if (rhs[0] === "`" && quoted[1].includes("${"))
      return null;
    return { value: quoted[1], offset: 1 };
  }
  if (!config)
    return null;
  const bare = /^[^\s#;,]+/.exec(rhs);
  return bare ? { value: bare[0], offset: 0 } : null;
}
function detectSecrets(path, content) {
  const starts = lineStarts(content);
  const lines = content.split(`
`);
  const raw = [];
  const nameOnLine = (index) => {
    const text = (lines[index] ?? "").slice(0, ASSIGNMENT_LINE_CAP).replace(/\r$/, "");
    const m = ASSIGNMENT_RE.exec(text);
    if (!m)
      return null;
    return isSecretName(m[1]) ? m[1] : null;
  };
  const nameAt = (offset) => nameOnLine(lineOf(starts, offset) - 1);
  for (const span of pemHits(content))
    raw.push({ rule: "private_key", name: nameAt(span.start), ...span });
  const testFile = TEST_PATH_RE.test(path);
  const awsIds = [];
  for (const p of VALUE_PATTERNS) {
    p.re.lastIndex = 0;
    for (let m = p.re.exec(content);m; m = p.re.exec(content)) {
      const value = m[p.group ?? 0] ?? "";
      if (value === "" || value.includes(REMOVED_SECRET) || isFakeValue(value))
        continue;
      if (p.accept && !p.accept(value))
        continue;
      if (p.rule === "db_url_password" && value.length < 6)
        continue;
      if (p.rule === "db_url_password" && testFile && FAKE_HOST_RE.test(content.slice(m.index + m[0].length, m.index + m[0].length + 256)))
        continue;
      if ((p.rule === "db_url_password" || p.rule === "registry_auth") && (looksLikeReference(value) || /%s|\{\{|^\$/.test(value) || /^(password|pass|secret|changeme)$/i.test(value)))
        continue;
      const start = p.group ? m.indices?.[p.group]?.[0] ?? -1 : m.index;
      if (start < 0)
        continue;
      raw.push({ rule: p.rule, name: nameAt(start), start, end: start + value.length });
      if (p.rule === "aws_access_key_id")
        awsIds.push({ start, end: start + value.length });
    }
  }
  for (const id of awsIds) {
    const from = Math.max(0, id.start - AWS_PAIR_WINDOW);
    const window = content.slice(from, Math.min(content.length, id.end + AWS_PAIR_WINDOW));
    AWS_SECRET_RE.lastIndex = 0;
    for (let m = AWS_SECRET_RE.exec(window);m; m = AWS_SECRET_RE.exec(window)) {
      if (!awsSecretShaped(m[0]) || isFakeValue(m[0]))
        continue;
      const start = from + m.index;
      raw.push({ rule: "aws_secret_access_key", name: nameAt(start), start, end: start + 40 });
    }
  }
  const base = basename(path);
  if (base === ".netrc" || base === "_netrc") {
    const re = /\bpassword[ \t]+([^\s]+)/dg;
    for (let m = re.exec(content);m; m = re.exec(content)) {
      const start = m.indices?.[1]?.[0] ?? -1;
      if (start >= 0 && !m[1].includes(REMOVED_SECRET) && !isFakeValue(m[1]))
        raw.push({ rule: "netrc_password", name: null, start, end: start + m[1].length });
    }
  }
  if (base === "config.json" && content.includes('"auths"')) {
    DOCKER_AUTH_RE.lastIndex = 0;
    for (let m = DOCKER_AUTH_RE.exec(content);m; m = DOCKER_AUTH_RE.exec(content)) {
      const start = m.indices?.[1]?.[0] ?? -1;
      if (start >= 0 && !isFakeValue(m[1]))
        raw.push({ rule: "registry_auth", name: null, start, end: start + m[1].length });
    }
  }
  const config = isConfigFile(path);
  const tierB = !isTestOrDocPath(path) && !SEALED_SECRET_RE.test(content);
  for (let i = 0;i < lines.length; i += 1) {
    const line = lines[i].slice(0, ASSIGNMENT_LINE_CAP).replace(/\r$/, "");
    const isComment = /^\s*(#|\/\/|\/\*|\*)/.test(line);
    INLINE_ASSIGNMENT_RE.lastIndex = 0;
    for (let m = INLINE_ASSIGNMENT_RE.exec(line);m; m = INLINE_ASSIGNMENT_RE.exec(line)) {
      const name = m[1];
      const rhsAt = m.index + m[0].length;
      const lineAssignment = config && LINE_START_PREFIX.test(line.slice(0, m.index));
      const literal = literalOf(line.slice(rhsAt), lineAssignment);
      if (!literal)
        continue;
      const at = rhsAt + literal.offset;
      INLINE_ASSIGNMENT_RE.lastIndex = Math.max(INLINE_ASSIGNMENT_RE.lastIndex, at + literal.value.length);
      const span = { start: starts[i] + at, end: starts[i] + at + literal.value.length };
      if (/aws.*secret/.test(normaliseKey(name)) && awsSecretShaped(literal.value) && !isFakeValue(literal.value)) {
        raw.push({ rule: "aws_secret_access_key", name: isSecretName(name) ? name : null, ...span });
        continue;
      }
      const kind = tierB && !isComment ? secretNameKind(name) : null;
      if (kind === null || !looksLikeSecretLiteral(literal.value, kind))
        continue;
      raw.push({ rule: "secret_assignment", name, ...span });
    }
    if (!tierB || isComment)
      continue;
    BEARER_RE.lastIndex = 0;
    for (let m = BEARER_RE.exec(line);m; m = BEARER_RE.exec(line)) {
      const token = m[1];
      const at = m.indices?.[1]?.[0] ?? -1;
      if (at < 0 || notSecretShape(token) || !looksRandom(token.replace(/=+$/, "")))
        continue;
      raw.push({ rule: "bearer_token", name: null, start: starts[i] + at, end: starts[i] + at + token.length });
    }
  }
  raw.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let reached = -1;
  for (const hit of raw) {
    if (hit.start < reached)
      continue;
    out.push({ ...hit, line: lineOf(starts, hit.start) });
    reached = hit.end;
  }
  return out;
}
function scrubContent(path, content) {
  const hits = detectSecrets(path, content);
  if (hits.length === 0)
    return { content, hits };
  let out = "";
  let at = 0;
  for (const hit of hits) {
    out += content.slice(at, hit.start) + REMOVED_SECRET;
    at = hit.end;
  }
  out += content.slice(at);
  return { content: out, hits };
}
var SEALED_SECRET_RE = /^kind:[ \t]*SealedSecret[ \t]*$/m;

import { spawnSync } from "node:child_process";
var join3 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var numbers = (text) => (text ?? "").split(/[\s,]+/).filter((s) => /^[0-9]+$/.test(s)).map(Number);
var KILL_WAIT_MS = 1500;
var alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
var signal = (pid, sig, group, platform = process.platform, run = spawnSync) => {
  if (platform === "win32") {
    if (!alive(pid))
      return;
    run("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try {
    process.kill(group ? -pid : pid, sig);
  } catch {}
};
function recorded(runDir, extraPorts, io) {
  const pids = new Set;
  const ports = new Set(numbers(extraPorts ?? ""));
  for (const n of numbers(io.readFile(join3(runDir, "pids"))))
    pids.add(n);
  for (const n of numbers(io.readFile(join3(runDir, "ports"))))
    ports.add(n);
  return { pids: [...pids], ports: [...ports] };
}
async function listeners(port, io) {
  if (!io.hasTool("lsof"))
    return null;
  const res = await io.run("lsof", ["-nP", `-iTCP:${String(port)}`, "-sTCP:LISTEN", "-t"], {}, io.cwd);
  return numbers(res.stdout);
}
async function stopServers(runDir, extraPorts, io) {
  const { pids, ports } = recorded(runDir, extraPorts, io);
  const problems = [];
  const table = new Map;
  if (io.hasTool("ps")) {
    for (const line of (await io.run("ps", ["-A", "-o", "pid=,ppid=,pgid="], {}, io.cwd)).stdout.split(`
`)) {
      const [pid, ppid, pgid] = numbers(line);
      if (pid !== undefined && ppid !== undefined && pgid !== undefined)
        table.set(pid, { ppid, pgid });
    }
  }
  const targets = new Map;
  const add = (pid) => {
    if (pid === process.pid || pid <= 1 || targets.has(pid))
      return;
    targets.set(pid, table.get(pid)?.pgid === pid && table.get(process.pid)?.pgid !== pid);
    for (const [child, info] of table)
      if (info.ppid === pid)
        add(child);
  };
  for (const pid of pids)
    if (table.has(pid))
      add(pid);
  const stopped = [...targets.keys()].filter(alive);
  for (const [pid, group] of targets)
    signal(pid, "SIGTERM", group);
  const deadline = Date.now() + KILL_WAIT_MS;
  while (Date.now() < deadline && stopped.some(alive))
    await new Promise((r) => setTimeout(r, 50));
  for (const [pid, group] of targets) {
    if (alive(pid))
      signal(pid, "SIGKILL", group);
  }
  if (pids.length > 0)
    io.writeFile(join3(runDir, "pids"), "");
  await new Promise((r) => setTimeout(r, 100));
  for (const port of ports) {
    const held = await listeners(port, io);
    if (held === null)
      problems.push(`port ${String(port)}: lsof is not installed, so the check that nothing listens there cannot run`);
    else if (held.length > 0)
      problems.push(`port ${String(port)} is still held by PID ${held.join(", ")}: stop it (it was not recorded in ${runDir}), then run stop-servers again`);
  }
  if (ports.length === 0)
    problems.push(`no port to check: ${runDir}/ports is empty or missing. Pass --ports <a,b> (the parity ports), or let restartApp() record them`);
  return { ok: problems.length === 0, ports, stopped, problems };
}
function flagValue(args, name) {
  for (let i = 0;i < args.length; i++) {
    const a = args[i];
    if (a === name)
      return args[i + 1];
    if (a.startsWith(`${name}=`))
      return a.slice(name.length + 1);
  }
  return;
}
async function stopServersCommand(args, io) {
  const runDir = flagValue(args, "--run-dir");
  if (runDir === undefined || runDir === "") {
    io.print("dkod-migrate: stop-servers needs --run-dir <the run's mktemp folder>: stop-servers <folder> --run-dir <dir> [--ports a,b]");
    return 2;
  }
  const res = await stopServers(runDir, flagValue(args, "--ports"), io);
  io.print(JSON.stringify({ ok: res.ok, ports: res.ports, stopped: res.stopped, problems: res.problems }));
  return res.ok ? 0 : 1;
}

var join4 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
var START_WAIT_MS = 60000;
var STDERR_LIMIT = 8000;
function envFileValues(text) {
  const out = {};
  for (const raw of (text ?? "").split(`
`)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
    if (m === null)
      continue;
    let v = m[2];
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2 || v.startsWith("'") && v.endsWith("'") && v.length >= 2)
      v = v.slice(1, -1);
    const key = m[1];
    out[process.platform === "win32" ? key.toUpperCase() : key] = v;
  }
  return out;
}
async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}
var answered = (a) => a !== null && a.status >= 200 && a.status < 400;
async function getBody(base, path, io) {
  const f = io.fetch ?? globalThis.fetch;
  try {
    const res = await f(`${base}${path}`, { signal: AbortSignal.timeout(15000) });
    return { status: res.status, text: await res.text() };
  } catch {
    return null;
  }
}
async function get(base, path, io, redirect) {
  const f = io.fetch ?? globalThis.fetch;
  try {
    const res = await f(`${base}${path}`, { redirect, signal: AbortSignal.timeout(15000) });
    const type = res.headers.get("content-type") ?? "";
    if (type.includes("text/html"))
      return { status: res.status, html: await res.text(), type };
    await res.arrayBuffer();
    return { status: res.status, html: "", type };
  } catch {
    return null;
  }
}
function startScript(dir, io) {
  const text = io.readFile(join4(dir, "package.json"));
  try {
    const start = text === null ? undefined : JSON.parse(text).scripts?.start;
    return typeof start === "string" && start.trim() !== "" ? start : null;
  } catch {
    return null;
  }
}
var STATIC_OUTPUT_DIRS = ["dist", "build", "out", "public"];
function staticApp(dir, io) {
  const docker = io.readFile(join4(dir, "Dockerfile"));
  if (docker === null || !/^\s*FROM\s+\S*nginx\S*/im.test(docker))
    return false;
  return io.readFile(join4(dir, "nginx.conf")) !== null;
}
function staticOutputDir(dir, io) {
  for (const name of STATIC_OUTPUT_DIRS)
    if (io.readFile(join4(dir, `${name}/index.html`)) !== null)
      return name;
  return null;
}
function nginxConf(conf) {
  const spaFallback = /\btry_files\b[^;]*\s\/index\.html\s*;/.test(conf);
  const block = /location\s+(?:=\s*)?\/healthz\s*\{((?:[^}"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*)\}/.exec(conf)?.[1];
  const ret = block === undefined ? null : /\breturn\s+200\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^;\s]+))\s*;/.exec(block);
  if (block === undefined || ret === null)
    return { healthz: null, spaFallback };
  const body = (ret[1] ?? ret[2] ?? ret[3] ?? "").replace(/\\n/g, `
`).replace(/\\(["'\\])/g, "$1");
  const type = /add_header\s+Content-Type\s+["']?([^"';\s]+)/i.exec(block)?.[1] ?? /\bdefault_type\s+["']?([^"';\s]+)/.exec(block)?.[1] ?? "text/plain";
  return { healthz: { body, type }, spaFallback };
}
var STATIC_SERVER = `const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { join, normalize, extname } = require("node:path");
const root = process.env.STATIC_DIR || "dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml", ".woff2": "font/woff2" };
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/healthz" && process.env.HEALTHZ_BODY !== undefined) { res.writeHead(200, { "content-type": process.env.HEALTHZ_TYPE || "text/plain" }); res.end(process.env.HEALTHZ_BODY); return; }
  const file = normalize(join(root, path));
  let body = null;
  try { body = await readFile(file); } catch {}
  if (body === null) { try { body = await readFile(join(root, path, "index.html")); } catch {} }
  if (body === null && process.env.SPA_FALLBACK === "1") { try { body = await readFile(join(root, "index.html")); } catch {} }
  if (body === null) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
  res.end(body);
}).listen(Number(process.env.PORT || "3000"), "127.0.0.1");
`;
var NO_START = 'no start command: a bun or Node app needs a "start" script in package.json; a Python app needs pyproject.toml or requirements.txt and a FastAPI or Starlette app (`app = FastAPI()`), started with uvicorn; a static nginx app needs its built output (dist/index.html) to serve. Or pass --start "<command>" that serves on the assigned PORT ($PORT on POSIX, %PORT% in cmd.exe).';
var PY_SKIP = [".venv", "venv", "node_modules", ".git", "__pycache__", ".dkod", "tests", "test", "dist", "build"];
var ASGI_APP = /^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=\s*(?:fastapi\.|starlette\.applications\.)?(?:FastAPI|Starlette)\(/m;
var UVICORN_TARGET = /\buvicorn\b[^\n]*?["'\s]([A-Za-z_][\w.]*:[A-Za-z_]\w*)\b/;
function asgiTarget(dir, io) {
  for (const f of ["Procfile", "Dockerfile", "start.sh"]) {
    const m = UVICORN_TARGET.exec(io.readFile(join4(dir, f)) ?? "");
    if (m !== null)
      return m[1];
  }
  const depth = (p) => p.split("/").length;
  const files = io.walk(dir, PY_SKIP).filter((f) => /^[\w/]+\.py$/.test(f)).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  for (const f of files) {
    const m = ASGI_APP.exec(io.readFile(join4(dir, f)) ?? "");
    if (m === null)
      continue;
    const src = f.startsWith("src/");
    const mod = (src ? f.slice(4) : f).slice(0, -3).replace(/\/__init__$/, "").replaceAll("/", ".");
    return `${src ? "--app-dir src " : ""}${mod}:${m[1]}`;
  }
  return null;
}
function startCommand(dir, io, override, platform = process.platform) {
  const windows = platform === "win32";
  if (override !== undefined && override.trim() !== "") {
    return windows ? { stack: "custom", cmd: "cmd.exe", args: ["/d", "/s", "/c", `"${override}"`], windowsVerbatimArguments: true, override } : { stack: "custom", cmd: "sh", args: ["-c", override], override };
  }
  if (startScript(dir, io) !== null)
    return { stack: "bun", cmd: "bun", args: ["run", "start"] };
  if (staticApp(dir, io)) {
    const out = staticOutputDir(dir, io);
    if (out !== null) {
      const conf = nginxConf(io.readFile(join4(dir, "nginx.conf")) ?? "");
      const env = { STATIC_DIR: out, SPA_FALLBACK: conf.spaFallback ? "1" : "0" };
      if (conf.healthz !== null)
        Object.assign(env, { HEALTHZ_BODY: conf.healthz.body, HEALTHZ_TYPE: conf.healthz.type });
      return { stack: "static", cmd: "bun", args: ["-e", STATIC_SERVER], env };
    }
  }
  const pyproject = io.readFile(join4(dir, "pyproject.toml")) !== null;
  if (!pyproject && io.readFile(join4(dir, "requirements.txt")) === null)
    return null;
  const target = asgiTarget(dir, io);
  if (target === null)
    return null;
  const executable = windows ? "Scripts/uvicorn.exe" : "bin/uvicorn";
  const venv = [".venv", "venv"].map((name) => io.realpath(join4(dir, `${name}/${executable}`))).find((path) => path !== null);
  const uv = windows ? "uv.exe" : "uv";
  const args = [...target.split(" "), "--host", "127.0.0.1"];
  if (venv)
    return { stack: "python", cmd: venv, args };
  if (pyproject && io.hasTool(uv))
    return { stack: "python", cmd: uv, args: ["run", "uvicorn", ...args] };
  return { stack: "python", cmd: windows ? "python" : "python3", args: ["-m", "uvicorn", ...args] };
}
function startEnvironment(parent, file, flags, port, platform = process.platform) {
  const entries = [...Object.entries(parent), ...Object.entries(file), ...flags, ["NODE_ENV", "production"], ["PORT", String(port)]];
  return Object.fromEntries(platform === "win32" ? entries.map(([key, value]) => [key.toUpperCase(), value]) : entries);
}
async function startApp(dir, io, start, flags = []) {
  const port = await freePort();
  const base = `http://127.0.0.1:${String(port)}`;
  const local = envFileValues(io.readFile(join4(dir, ".env.local")));
  const env = startEnvironment(process.env, local, [...flags, ...Object.entries(start.env ?? {})], port);
  const args = start.stack === "python" ? [...start.args, "--port", String(port)] : start.args;
  const child = spawn(start.cmd, args, { cwd: dir, env, windowsVerbatimArguments: start.windowsVerbatimArguments, detached: true, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  let rolled = false;
  child.stderr?.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
    if (stderr.length > STDERR_LIMIT) {
      rolled = true;
      stderr = stderr.slice(-STDERR_LIMIT);
    }
  });
  let exited = false;
  let status = "";
  child.once("exit", (code, sig) => {
    exited = true;
    status = code === null ? `signal ${String(sig)}` : `exit code ${String(code)}`;
  });
  child.once("error", (err) => {
    exited = true;
    status = `could not start ${start.cmd}: ${err.code ?? "spawn failed"}`;
  });
  const closed = new Promise((resolve) => child.once("close", () => resolve()));
  const pid = child.pid;
  const lastLine = async () => {
    if (exited || pid === undefined)
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 500).unref())]);
    let text = stderr;
    if (rolled) {
      const newline = text.indexOf(`
`);
      if (newline === -1)
        return status;
      text = text.slice(newline + 1);
    }
    const values = new Set([...Object.values(local), ...flags.map(([, value]) => value)]);
    if (start.override)
      values.add(start.override);
    for (const [key, value] of Object.entries(env))
      if (isSecretName(key) || value.includes("://"))
        values.add(value);
    for (const value of [...values])
      for (const line of value.split(/[\r\n]+/))
        values.add(line);
    for (const value of [...values].sort((a, b) => b.length - a.length))
      if (value)
        text = text.replaceAll(value, "…");
    const lines = scrubContent("stderr.yaml", text).content.split(`
`).map((l) => l.trim()).filter(Boolean);
    const first = lines.find((l) => /error/i.test(l));
    const tail = [...new Set([first, ...lines.slice(-3)].filter(Boolean))].join(" | ").slice(-400);
    return [status, tail].filter(Boolean).join(": ");
  };
  return {
    base,
    pid,
    exited: () => exited,
    lastLine,
    async waitUp(page) {
      const path = page ?? "/";
      if (pid === undefined)
        return { ok: false, why: `The app did not start. ${await lastLine()}`.trim() };
      const until = Date.now() + START_WAIT_MS;
      let last = null;
      while (Date.now() < until && !exited) {
        const a = await get(base, path, io, page === undefined ? undefined : "manual");
        if (a !== null && answered(a))
          return { ok: true, home: a };
        if (a !== null)
          last = a;
        await sleep(300);
      }
      const said = last === null ? "did not answer" : `answered ${String(last.status)} at ${path}`;
      const when = exited ? "before it stopped" : `within ${String(START_WAIT_MS / 1000)} seconds`;
      return { ok: false, why: `The app ${said} on ${base} ${when}. ${await lastLine()}`.trim() };
    },
    async stop() {
      try {
        for (const sig of ["SIGTERM", "SIGKILL"]) {
          if (pid === undefined || exited)
            break;
          signal(pid, sig, true);
          for (let i = 0;i < 20 && !exited; i++)
            await sleep(100);
        }
      } finally {
        child.stderr?.destroy();
        child.unref();
      }
    }
  };
}

var join5 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var MEMORY_FILE = ".dkod/memory.json";
var OTEL_AGENT_MI = 100;
var MIN_LIMIT_MI = 512;
var MAX_LIMIT_MI = 4096;
var MIN_REQUEST_MI = 128;
var SAMPLE_MS = 250;
var IDLE_MS = 3000;
var ROUNDS = 3;
var MAX_PAGES = 30;
var MAX_FILES = 20;
var PARALLEL = 8;
var up = (n, step) => Math.ceil(n / step) * step;
function memorySizing(peakMi) {
  const peak = Math.max(1, Math.ceil(peakMi));
  const limitMi = Math.min(MAX_LIMIT_MI, Math.max(MIN_LIMIT_MI, up(peak * 2 + OTEL_AGENT_MI, 128)));
  const requestMi = Math.min(limitMi, Math.max(MIN_REQUEST_MI, up(peak, 64)));
  return { requestMi, limitMi };
}
function treeRssKib(psText, root) {
  const kids = new Map;
  const rss = new Map;
  for (const line of psText.split(`
`)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (m === null)
      continue;
    const [pid, ppid, kib] = [Number(m[1]), Number(m[2]), Number(m[3])];
    rss.set(pid, kib);
    kids.set(ppid, [...kids.get(ppid) ?? [], pid]);
  }
  let total = 0;
  const seen = new Set;
  const stack = [root];
  while (stack.length > 0) {
    const pid = stack.pop();
    if (seen.has(pid))
      continue;
    seen.add(pid);
    total += rss.get(pid) ?? 0;
    stack.push(...kids.get(pid) ?? []);
  }
  return total;
}
function pagePaths(html, max = MAX_PAGES) {
  const out = new Set;
  for (const m of html.matchAll(/\b(?:href|src)\s*=\s*["']([^"'#]+)["']/gi)) {
    const p = m[1];
    if (!p.startsWith("/") || p.startsWith("//"))
      continue;
    out.add(p);
    if (out.size >= max)
      break;
  }
  return [...out];
}
function fileUrls(dir, io) {
  const text = io.readFile(join5(dir, ".dkod/files.json"));
  if (text === null)
    return [];
  let groups = [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed.groups))
      groups = parsed.groups;
  } catch {
    return [];
  }
  const out = [];
  for (const g of groups) {
    if (typeof g.url_prefix !== "string" || typeof g.source !== "string")
      continue;
    for (const rel of io.walk(g.source, [".git", "node_modules"]).slice(0, Math.ceil(MAX_FILES / groups.length))) {
      out.push(`${g.url_prefix}${rel.split("/").map(encodeURIComponent).join("/")}`);
    }
  }
  return out.slice(0, MAX_FILES);
}
function fail(why, io) {
  io.print(JSON.stringify({ ok: false, why }));
  return 1;
}
async function measureMemory(folder, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  const start = startCommand(dir, io, flagValue(args, "--start"));
  if (start === null)
    return fail(`${NO_START} Skip this step: the template's memory values stay.`, io);
  if (!io.hasTool("ps"))
    return fail("ps is not on this computer, so the memory cannot be measured.", io);
  const seconds = Number(flagValue(args, "--seconds") ?? "0");
  const app = await startApp(dir, io, start);
  const { base, pid } = app;
  let peakKib = 0;
  let sampling = true;
  const sample = async () => {
    if (pid === undefined)
      return 0;
    const res = await io.run("ps", ["-A", "-o", "pid=,ppid=,rss="], {}, dir);
    const kib = treeRssKib(res.stdout, pid);
    if (kib > peakKib)
      peakKib = kib;
    return kib;
  };
  try {
    const up = await app.waitUp();
    if (!up.ok)
      return fail(up.why, io);
    const home = up.home.html;
    let idleKib = 0;
    for (let t = 0;t < IDLE_MS; t += SAMPLE_MS) {
      idleKib = Math.max(idleKib, await sample());
      await sleep(SAMPLE_MS);
    }
    const loop = (async () => {
      while (sampling) {
        await sample();
        await sleep(SAMPLE_MS);
      }
    })();
    const urls = ["/", ...pagePaths(home).filter((p) => p !== "/"), ...fileUrls(dir, io)];
    const endAt = Date.now() + Math.max(0, seconds) * 1000;
    for (let round = 0;round < ROUNDS || Date.now() < endAt; round++) {
      for (let i = 0;i < urls.length; i += PARALLEL)
        await Promise.all(urls.slice(i, i + PARALLEL).map((u) => get(base, u, io)));
      if (app.exited())
        break;
    }
    await sleep(1000);
    sampling = false;
    await loop;
    if (app.exited())
      return fail(`The app stopped while it was measured. ${await app.lastLine()}`.trim(), io);
    const toMi = (kib) => Math.ceil(kib / 1024);
    const peakMi = toMi(peakKib);
    const record = { idleMi: toMi(idleKib), peakMi, ...memorySizing(peakMi), urls: urls.length, ...start.stack === "static" ? { server: "static (nginx)" } : {}, measuredAt: new Date().toISOString() };
    io.writeFile(join5(dir, MEMORY_FILE), `${JSON.stringify(record, null, 2)}
`);
    io.print(JSON.stringify({ ok: true, file: join5(dir, MEMORY_FILE), ...record }));
    return 0;
  } finally {
    sampling = false;
    await app.stop();
  }
}

var TITLE = /\b(?:test|it)(?:\.(?:only|fixme|slow))?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
function testBlocks(text) {
  const ms = [...text.matchAll(TITLE)];
  return ms.map((m, i) => {
    const start = m.index + m[0].length;
    let end = ms[i + 1]?.index ?? text.length;
    const indent = text.slice(text.lastIndexOf(`
`, m.index - 1) + 1, m.index).match(/^\s*/)[0];
    const close = text.slice(start, end).indexOf(`
${indent}});`);
    if (close >= 0)
      end = start + close;
    return { title: m[2], body: text.slice(start, end) };
  });
}
var stripComments2 = (code) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
function balanced(code, open) {
  const pair = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  let quote = "";
  for (let i = open;i < code.length; i++) {
    const c = code[i];
    if (quote !== "") {
      if (c === "\\")
        i += 1;
      else if (c === quote)
        quote = "";
      continue;
    }
    if (c === "'" || c === '"' || c === "`")
      quote = c;
    else if (pair[c] !== undefined)
      stack.push(pair[c]);
    else if (c === ")" || c === "]" || c === "}") {
      if (stack.pop() !== c)
        return null;
      if (stack.length === 0)
        return code.slice(open + 1, i);
    }
  }
  return null;
}
var IFRAME_MASK = /^\s*page\s*\.\s*locator\s*\(\s*(["'`])iframe\1\s*\)\s*,?\s*$/;
function designProblems(blocks, framed) {
  const out = [];
  for (const { title, body } of blocks) {
    if (!/@design\b/.test(title))
      continue;
    const code = stripComments2(body);
    const isFramed = framed(title);
    let sawMask = false;
    for (const m of code.matchAll(/\.toHaveScreenshot\s*\(/g)) {
      const before = code.slice(0, m.index).replace(/\s+$/, "");
      if (!/\bexpect\s*\(\s*page\s*\)(?:\s*\.\s*not)?$/.test(before)) {
        out.push(`${title}: a page baseline is a full-page shot of \`page\`: write \`await expect(page).toHaveScreenshot(...)\`, never a shot of one element or locator. Fix it the same on the original and the dk- app`);
      }
      const args = balanced(code, m.index + m[0].length - 1) ?? "";
      if (!/\bfullPage\s*:\s*true\b/.test(args) || /\bfullPage\s*:\s*false\b/.test(args)) {
        out.push(`${title}: a page baseline is a full-page shot: pass \`{ fullPage: true }\` as the options of toHaveScreenshot (the default and \`fullPage: false\` take only the viewport)`);
      }
      const second = splitTop(args).slice(1).join(",").trim();
      if (/\.\.\./.test(second) || /\b(?:style|stylePath)\s*:/.test(second) || second !== "" && !second.startsWith("{")) {
        out.push(`${title}: write the options of toHaveScreenshot as one object literal with no spread, no \`style\`/\`stylePath\` and no variable (they can hide content like a mask), and call it in the test body itself, not in a helper. \`expect.soft(page)\` is refused too`);
      }
      const mask = /\bmask\s*:\s*/.exec(args);
      if (mask === null)
        continue;
      sawMask = true;
      const at = mask.index + mask[0].length;
      const entries = args[at] === "[" ? balanced(args, at) : null;
      const parts = entries === null ? null : splitTop(entries);
      if (parts === null || parts.length === 0 || !parts.every((p) => IFRAME_MASK.test(p))) {
        out.push(`${title}: the only allowed mask is the cross-origin iframe, \`mask: [page.locator("iframe")]\`. Remove the other mask entries; fix times and dates with page.clock (one fixed time on the original and the dk- app), never a mask`);
      } else if (!isFramed) {
        out.push(`${title}: this state's json lists no cross-origin frames, so it takes no mask. Remove \`mask:\`; fix times and dates with page.clock, never a mask`);
      }
    }
    if (isFramed && !sawMask) {
      out.push(`${title}: the state json lists cross-origin frames, so add \`mask: [page.locator("iframe")]\` to this test's toHaveScreenshot, the same on the original and the dk- app`);
    }
  }
  return out;
}
function splitTop(text) {
  const parts = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (let i = 0;i < text.length; i++) {
    const c = text[i];
    if (quote !== "") {
      cur += c;
      if (c === "\\")
        cur += text[++i] ?? "";
      else if (c === quote)
        quote = "";
      continue;
    }
    if (c === "'" || c === '"' || c === "`")
      quote = c;
    else if ("([{".includes(c))
      depth += 1;
    else if (")]}".includes(c))
      depth -= 1;
    if (c === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else
      cur += c;
  }
  parts.push(cur);
  return parts.filter((p) => p.trim() !== "");
}

var PARITY_RESTART_SOURCE = `// Shipped by dkod-migrate.mjs install-restart. Part of the frozen parity suite: never edit it.
// restartApp() stops the app that listens on PARITY_BASE_URL's port and starts it again from PARITY_START_CMD
// (run from PARITY_START_CWD, else the current folder). The new server stays in this process's session and group
// (never detached), and its PID goes to $PARITY_RUN_DIR/pids and its port to $PARITY_RUN_DIR/ports, where
// \`dkod-migrate.mjs stop-servers\` finds them.
// The app gets a minimal env, not the runner's: PATH, HOME, PORT, TMPDIR, LANG, SHELL, PIP_CACHE_DIR, the PARITY_*
// names, and the variables of the file(s) named by PARITY_START_ENV (a path relative to PARITY_START_CWD or absolute,
// several separated by ':'). The runner's PORT and PARITY_* win over the file. So a dk- app never sees the original's
// DATABASE_URL or REDIS_URL, and the original's run names the snapshot's env file to keep running on the copy.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join, resolve } from "node:path";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function portOf(): number {
  const url = process.env.PARITY_BASE_URL;
  if (!url) throw new Error("restartApp: PARITY_BASE_URL is not set");
  const u = new URL(url);
  const port = u.port === "" ? (u.protocol === "https:" ? 443 : 80) : Number(u.port);
  if (!Number.isInteger(port) || port <= 0) throw new Error("restartApp: no port in PARITY_BASE_URL " + url);
  return port;
}

function appEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  const own: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && (/^(PATH|HOME|PORT|TMPDIR|LANG|SHELL|PIP_CACHE_DIR)$/.test(k) || k.startsWith("PARITY_"))) own[k] = v;
  }
  const files = process.env.PARITY_START_ENV;
  if (!files) return own;
  const cwd = process.env.PARITY_START_CWD || process.cwd();
  for (const f of files.split(":").filter((s) => s !== "")) {
    const path = resolve(cwd, f);
    if (!existsSync(path)) throw new Error("restartApp: PARITY_START_ENV names a file that does not exist: " + path);
    for (const raw of readFileSync(path, "utf8").split(/\\r?\\n/)) {
      const m = /^\\s*(?:export\\s+)?([A-Za-z_][A-Za-z0-9_]*)\\s*=\\s*(.*?)\\s*$/.exec(raw);
      if (!m || raw.trim().startsWith("#")) continue;
      let val = m[2] ?? "";
      if (val.length >= 2 && (val[0] === '"' || val[0] === "'") && val.endsWith(val[0])) val = val.slice(1, -1);
      else val = val.replace(/\\s+#.*$/, "");
      env[m[1] as string] = val;
    }
  }
  return { ...env, ...own };
}

function pidsOut(cmd: string, args: string[]): number[] {
  const res = spawnSync(cmd, args, { encoding: "utf8" });
  return String(res.stdout ?? "").split(/\\s+/).filter((s) => /^[0-9]+$/.test(s)).map(Number);
}

const listeners = (port: number): number[] => pidsOut("lsof", ["-ti", "tcp:" + String(port), "-sTCP:LISTEN"]);

function withChildren(pid: number): number[] {
  return [pid, ...pidsOut("pgrep", ["-P", String(pid)]).flatMap(withChildren)];
}

function tryHost(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createConnection({ port, host });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}

async function isUp(port: number): Promise<boolean> {
  return (await tryHost(port, "127.0.0.1")) || (await tryHost(port, "::1"));
}

let started: number | null = null;

export async function restartApp(): Promise<void> {
  const port = portOf();
  const cmd = process.env.PARITY_START_CMD;
  const runDir = process.env.PARITY_RUN_DIR;
  if (!cmd) throw new Error("restartApp: PARITY_START_CMD (the command that starts the app) is not set");
  if (!runDir) throw new Error("restartApp: PARITY_RUN_DIR (the run's mktemp folder) is not set");
  mkdirSync(runDir, { recursive: true });

  const old = [...new Set([...(started === null ? [] : [started]), ...listeners(port)].flatMap(withChildren))];
  for (const pid of old) try { process.kill(pid, "SIGTERM"); } catch { /* gone */ }
  for (let i = 0; i < 100 && (await isUp(port)); i++) await sleep(100);
  if (await isUp(port)) {
    for (const pid of old) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    for (let i = 0; i < 50 && (await isUp(port)); i++) await sleep(100);
  }
  if (await isUp(port)) throw new Error("restartApp: port " + String(port) + " is still in use after the app was stopped");

  const log = openSync(join(runDir, "app-" + String(port) + ".log"), "a");
  const child = spawn(cmd, { shell: true, detached: false, stdio: ["ignore", log, log], cwd: process.env.PARITY_START_CWD || process.cwd(), env: appEnv() });
  if (child.pid === undefined) throw new Error("restartApp: could not start: " + cmd);
  started = child.pid;
  appendFileSync(join(runDir, "pids"), String(child.pid) + "\\n");
  appendFileSync(join(runDir, "ports"), String(port) + "\\n");
  let exited = false;
  child.once("exit", () => { exited = true; });
  for (let i = 0; i < 300 && !exited && !(await isUp(port)); i++) await sleep(100);
  if (!(await isUp(port))) throw new Error("restartApp: the app did not answer on port " + String(port) + " (see " + join(runDir, "app-" + String(port) + ".log") + ")");
}
`;

import { createHash as createHash3 } from "node:crypto";

var isJson = (text) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};
var join6 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var VERIFY_FILE = ".dkod/verify.json";
var MAX_ROUTES = 60;
var MAX_BROWSER_PAGES = 15;
var PARALLEL2 = 8;
var BROWSER_SCRIPT = ".dkod-verify-browser.mjs";
var PLAYWRIGHT_HINT = '(mkdir -p "$HOME/.cache/dkod-verify" && cd "$HOME/.cache/dkod-verify" && bun add playwright@1.63.0 && bun node_modules/playwright/cli.js install chromium --only-shell)';
var SAMPLE_SOURCE = /useState\(\s*["']asking the API["']\s*\)/;
var SAMPLE_TEXT = /^(?:asking the API|no answer: .*)$/m;
function previousVerify(dir, io) {
  const out = { routes: [], websocket: [], cron: [] };
  let parsed = {};
  try {
    parsed = JSON.parse(io.readFile(join6(dir, VERIFY_FILE)) ?? "{}");
  } catch {
    parsed = {};
  }
  if (Array.isArray(parsed.routes))
    out.routes = parsed.routes.filter((r) => typeof r === "string" && r.startsWith("/"));
  if (Array.isArray(parsed.websocket))
    out.websocket = parsed.websocket.filter((r) => typeof r === "string");
  if (Array.isArray(parsed.cron))
    out.cron = parsed.cron.filter((r) => typeof r === "string");
  return out;
}
function verifyRoutes(found) {
  const out = new Set(["/"]);
  for (const r of found) {
    if (r.relative)
      continue;
    if (r.method !== "GET" && r.method !== "ANY")
      continue;
    if (/[:*[\]{}<>$]/.test(r.path))
      continue;
    out.add(r.path);
  }
  return [...out].sort((a, b) => a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)).slice(0, MAX_ROUTES);
}
var ROUTE_SKIP = [".git", "node_modules", "dist", "build", "out", "public", ".dkod"];
function staticRoutes(dir, io) {
  if (!staticApp(dir, io))
    return [];
  const out = new Set(["/"]);
  const add = (p) => {
    if (p.startsWith("/") && !p.startsWith("//") && !/[\s{}<>]/.test(p))
      out.add(p);
  };
  const nginx = io.readFile(join6(dir, "nginx.conf")) ?? "";
  for (const m of nginx.matchAll(/location\s+(?:=\s*)?(?:\^~\s*)?(\/[^\s{]*)/g))
    add(m[1]);
  const output = staticOutputDir(dir, io);
  if (output !== null) {
    for (const f of io.walk(join6(dir, output), [])) {
      if (f === "index.html")
        continue;
      if (f.endsWith("/index.html"))
        add(`/${f.slice(0, -"index.html".length).replace(/\/$/, "")}`);
      else if (f.endsWith(".html"))
        add(`/${f.slice(0, -5)}`);
      else if (f === "robots.txt" || f === "sitemap.xml" || f === "sitemap.txt")
        add(`/${f}`);
    }
    const sitemap = io.readFile(join6(dir, `${output}/sitemap.xml`));
    if (sitemap !== null) {
      for (const m of sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        try {
          add(new URL(m[1], "http://x").pathname);
        } catch {}
      }
    }
  }
  for (const f of io.walk(dir, ROUTE_SKIP)) {
    if (!/\.(?:tsx?|jsx?|vue|svelte|astro|html)$/.test(f))
      continue;
    const text = io.readFile(join6(dir, f)) ?? "";
    for (const m of text.matchAll(/\bpath\s*[:=]\s*["'](\/[^"'\s]*)["']/g))
      add(m[1]);
  }
  return [...out].sort((a, b) => a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)).slice(0, MAX_ROUTES);
}
function replacedByQuery(listed, roots, io) {
  const queried = listed.filter((r) => r.includes("?")).map(normalizeRoute);
  const paths = new Set(queried);
  for (const root of queried.length === 0 ? [] : new Set(roots)) {
    for (const f of io.walk(root, ROUTE_SKIP)) {
      if (!/(?:^|\/)netlify\.toml$/.test(f))
        continue;
      for (const block of (io.readFile(join6(root, f)) ?? "").split(/^\s*(?=\[)/m)) {
        if (!block.startsWith("[[redirects]]"))
          continue;
        const [from, to] = ["from", "to"].map((key) => new RegExp(`^\\s*${key}\\s*=\\s*(["'])(/[^"']*)\\1`, "m").exec(block)?.[2]);
        if (from === undefined || to === undefined || from.startsWith("/.netlify/") || !to.startsWith("/.netlify/functions/") || to.includes("?"))
          continue;
        const splat = from.endsWith("/*") && to.endsWith("/:splat");
        const a = splat ? from.slice(0, -1) : normalizeRoute(from);
        const b = splat ? to.slice(0, -":splat".length) : normalizeRoute(to);
        for (const p of queried) {
          for (const [x, y] of [[a, b], [b, a]]) {
            if (splat ? p.startsWith(x) : p === x)
              paths.add(splat ? y + p.slice(x.length) : y);
          }
        }
      }
    }
  }
  return (route) => !route.includes("?") && route !== "/" && !HEALTH.has(route) && paths.has(normalizeRoute(route));
}
function pageRoutes(routes, html = new Set, hasPackage = true) {
  const pages = routes.filter((r) => html.has(r));
  const candidates = hasPackage ? routes.filter((r) => !/^\/(?:api|healthz|readyz|livez|metrics)(?:[/?]|$)/.test(r) && !/\.[a-z0-9]{1,5}$/i.test(r.replace(/\?.*$/, ""))) : [];
  return [...new Set([...pages, ...candidates])].slice(0, MAX_BROWSER_PAGES);
}
function isSamplePage(source, renderedText) {
  if (source !== null && SAMPLE_SOURCE.test(source))
    return true;
  return renderedText !== undefined && SAMPLE_TEXT.test(renderedText.trim());
}
function browserFailures(pages) {
  const out = [];
  for (const p of pages) {
    if (p.status === null || p.status >= 400)
      out.push({ route: p.route, why: `the browser got ${p.status === null ? "no answer" : String(p.status)}` });
    for (const e of p.errors.slice(0, 3))
      out.push({ route: p.route, why: `console error: ${e.slice(0, 200)}` });
    for (const c of p.calls.slice(0, 5))
      out.push({ route: p.route, why: `the page called ${c.url} and got ${String(c.status)}` });
    if (p.status !== null && p.status < 400 && p.text.trim() === "")
      out.push({ route: p.route, why: "the page is blank" });
    if (isSamplePage(null, p.text))
      out.push({ route: p.route, why: "the page is still the template's sample page" });
  }
  return out;
}
var BROWSER_SOURCE = String.raw`import { homedir } from "node:os";
import { join } from "node:path";
const [base, routesJson, mode] = process.argv.slice(2);
let browser;
let missing = "playwright";
for (const name of ["playwright", "@playwright/test", join(homedir(), ".cache/dkod-verify/node_modules/playwright/index.mjs")]) {
  try {
    const pw = await import(name);
    missing = "chromium";
    browser = await pw.chromium.launch();
    break;
  } catch {}
}
if (!browser) { console.log(JSON.stringify({ missing })); process.exit(0); }
const origin = new URL(base).origin;
const pages = [];
for (const route of JSON.parse(routesJson)) {
  const page = await browser.newPage();
  const errors = [];
  const calls = [];
  const streams = new Set();
  const received = new Set();
  page.on("websocket", (ws) => {
    const url = new URL(ws.url());
    url.protocol = url.protocol === "wss:" ? "https:" : "http:";
    if (url.origin !== origin) return;
    ws.on("socketerror", () => errors.push("WebSocket failed: " + url.pathname));
    if (!url.pathname.endsWith("/_stcore/stream")) return;
    streams.add(url.pathname);
    ws.on("framereceived", () => received.add(url.pathname));
  });
  const report = (msg) => errors.push(/websocket|wss?:\/\//i.test(msg) ? "WebSocket error" : msg);
  page.on("console", (m) => { if (m.type() === "error") report(m.text()); });
  page.on("pageerror", (e) => report(String(e && e.message || e)));
  page.on("response", (r) => {
    const t = r.request().resourceType();
    if ((t === "fetch" || t === "xhr") && r.status() >= 400 && new URL(r.url()).origin === origin) calls.push({ url: new URL(r.url()).pathname, status: r.status() });
  });
  let status = null;
  try {
    const res = await page.goto(base + route, { waitUntil: "networkidle", timeout: 30000 });
    status = res ? res.status() : null;
    if (res) {
      if (mode === "web" && (new URL(res.url()).origin !== origin || !res.ok() || !/^(?:text\/html|application\/xhtml\+xml)\s*(?:;|$)/i.test(res.headers()["content-type"] ?? ""))) {
        errors.push("the browser did not receive same-origin HTML");
      }
      const shell = /<title>\s*Streamlit\s*<\/title>|Copyright \(c\) Streamlit Inc\./i.test(await res.text());
      const stream = new URL("./_stcore/stream", res.url()).pathname;
      if (shell || streams.has(stream) || await page.locator('[data-testid="stApp"]').count()) {
        const deadline = Date.now() + 10000;
        const content = page.locator('[data-testid="stElementContainer"]:visible:not(:has([data-testid="stSpinner"], [data-testid="stSkeleton"], [data-testid="stException"]))');
        while (Date.now() < deadline && (!received.has(stream) || !(await content.count()))) await page.waitForTimeout(100);
        if (!received.has(stream)) errors.push("Streamlit received no app stream frame");
        if (!(await content.count())) errors.push("Streamlit rendered no app content");
      }
      if (await page.locator('[data-testid="stException"]:visible').count()) errors.push("visible Streamlit exception");
      if (mode === "web" && new URL(page.url()).origin !== origin) errors.push("the browser left the local app");
    }
  } catch (e) { report("load: " + String(e && e.message || e)); }
  let text = "";
  try { text = (await page.evaluate(() => document.body?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? document.body.innerText : "")).slice(0, 2000); } catch {}
  pages.push({ route, status, errors, calls, text });
  await page.close();
}
await browser.close();
console.log(JSON.stringify({ pages }));
`;
var HEALTH = new Set(["/healthz", "/readyz", "/livez"]);
var BOTH_5XX_PASSES = false;
function routeVerdict(route, dk, original, dkRoutes, source) {
  if (dk === null)
    return "no answer";
  if (HEALTH.has(route))
    return dk.status >= 200 && dk.status < 300 ? null : `answered ${String(dk.status)}; a health endpoint must answer 2xx`;
  if (original === undefined)
    return dk.status >= 200 && dk.status < 400 ? null : `answered ${String(dk.status)}`;
  if (dk.status !== original.status)
    return `answered ${String(dk.status)}, the original answers ${String(original.status)} (captured from ${source})`;
  if (dk.final_path !== original.final_path)
    return `landed on ${dk.final_path}, the original lands on ${original.final_path} (captured from ${source})`;
  if (dk.status === 404 && !dkRoutes.has(route.replace(/\?.*$/, "")))
    return `answered 404 like the original, but the dk- app has no route ${route}`;
  if (dk.status >= 500 && !BOTH_5XX_PASSES)
    return `answered ${String(dk.status)}, and the original answers ${String(original.status)} too (captured from ${source}): a server error is never a pass`;
  return null;
}
async function checkBrowser(dir, base, browse, record, io) {
  const script = join6(dir, BROWSER_SCRIPT);
  io.writeFile(script, BROWSER_SOURCE);
  try {
    const res = await io.run("bun", [BROWSER_SCRIPT, base, JSON.stringify(browse), record.mode ?? ""], {}, dir);
    const last = res.stdout.trim().split(`
`).pop() ?? "";
    let parsed = {};
    try {
      parsed = JSON.parse(last);
    } catch {
      parsed = {};
    }
    if (parsed?.missing !== undefined) {
      record.failures.push({ route: browse[0], why: `no headless ${parsed.missing} to open the pages. Install it outside the app: ${PLAYWRIGHT_HINT}` });
    } else if (res.status !== 0 || !Array.isArray(parsed?.pages) || parsed.pages.length !== browse.length || parsed.pages.some((p, i) => p?.route !== browse[i])) {
      record.failures.push({ route: browse[0], why: "the browser check did not finish every requested page" });
    } else {
      record.browserPages = parsed.pages.length;
      record.failures.push(...browserFailures(parsed.pages));
    }
  } finally {
    io.rm(script, { force: true });
  }
}
function finish2(dir, record, io) {
  const file = join6(dir, record.mode === "web" ? ".dkod/web-verify.json" : VERIFY_FILE);
  io.writeFile(file, `${JSON.stringify(record, null, 2)}
`);
  io.print(JSON.stringify({ file, ...record }));
  return record.ok ? 0 : 1;
}
var envFlag = (arg) => arg === "--env" || arg.startsWith("--env=");
async function verifyWeb(dir, io, args) {
  const record = { mode: "web", ok: false, routes: [], websocket: [], cron: [], results: [], assets: 0, browserPages: 0, failures: [], verifiedAt: new Date().toISOString() };
  const pages = args.filter((arg) => arg === "--page" || arg.startsWith("--page="));
  const route = pages.length === 0 ? "/" : flagValue(args, "--page");
  if (!args.includes("--web") || pages.length > 1 || !route || !/^\/(?!\/)[^\\?#\s]*$/.test(route) || new URL(route, "http://localhost").pathname !== route) {
    record.failures.push({ route: "", why: "Use --web with one local --page path, such as /dashboard, without a query or fragment." });
    return finish2(dir, record, io);
  }
  const flags = [];
  for (let i = 0;i < args.length; i++) {
    const arg = args[i];
    if (!envFlag(arg))
      continue;
    const pair = arg === "--env" ? args[++i] : arg.slice("--env=".length);
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(pair ?? "");
    if (!match) {
      record.failures.push({ route, why: "Use --env KEY=VALUE for each non-secret flag." });
      return finish2(dir, record, io);
    }
    flags.push([match[1], match[2]]);
  }
  record.routes.push(route);
  const start = startCommand(dir, io, flagValue(args, "--start"));
  if (start === null) {
    record.failures.push({ route, why: NO_START });
    return finish2(dir, record, io);
  }
  const app = await startApp(dir, io, start, flags);
  try {
    const up = await app.waitUp(route);
    if (!up.ok) {
      record.failures.push({ route, why: up.why });
      return finish2(dir, record, io);
    }
    let html = false;
    const answer = await probe(app.base, route, io, () => {
      html = true;
    });
    record.results.push({ route, status: answer?.status ?? null, final_path: answer?.final_path ?? null });
    if (!html)
      record.failures.push({ route, why: "the declared page must return same-origin HTML with a 2xx status" });
    else
      await checkBrowser(dir, app.base, record.routes, record, io);
    if (app.exited())
      record.failures.push({ route, why: `the app stopped while it was checked. ${await app.lastLine()}`.trim() });
  } finally {
    await app.stop();
  }
  record.ok = record.failures.length === 0 && record.browserPages === 1;
  return finish2(dir, record, io);
}
async function verifyApp(folder, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  if (args.some(envFlag) && !args.includes("--web")) {
    io.print("Use --env KEY=VALUE only with verify --web.");
    return 2;
  }
  if (args.some((arg) => arg === "--web" || arg === "--page" || arg.startsWith("--page=")))
    return verifyWeb(dir, io, args);
  const original = flagValue(args, "--original") ?? originalOf(io.readFile(join6(dir, ".dkod/migration.json"))) ?? dir;
  const previous = previousVerify(dir, io);
  const extrasOriginal = discoverRouteExtras(original, io);
  const extrasDir = original === dir ? { websocket: [], cron: [], branchesOnPath: false } : discoverRouteExtras(dir, io);
  const extras = { websocket: [...new Set([...extrasOriginal.websocket, ...extrasDir.websocket])].sort(), cron: [...new Set([...extrasOriginal.cron, ...extrasDir.cron])].sort(), branchesOnPath: extrasOriginal.branchesOnPath || extrasDir.branchesOnPath };
  const replaced = replacedByQuery(previous.routes, [original, dir], io);
  const dropped = new Set;
  const kept = (route) => {
    if (!replaced(route))
      return true;
    if (!dropped.has(route))
      io.print(`${route}: replaced by the entry with a query in .dkod/verify.json`);
    dropped.add(route);
    return false;
  };
  const routes = [...new Set([...verifyRoutes(discoverRoutes(original, io)), ...original === dir ? [] : verifyRoutes(discoverRoutes(dir, io)), ...staticRoutes(dir, io), ...staticRoutes(original, io), ...previous.routes])].filter(kept).sort((a, b) => a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)).slice(0, MAX_ROUTES);
  const record = { ok: false, routes, websocket: [...new Set([...extras.websocket, ...previous.websocket])].sort(), cron: [...new Set([...extras.cron, ...previous.cron])].sort(), results: [], assets: 0, browserPages: 0, failures: [], verifiedAt: new Date().toISOString() };
  if (extras.branchesOnPath && routes.length === 1 && routes[0] === "/") {
    record.incomplete = true;
    record.warning = "verify is incomplete: the fetch handler branches on the request path but only / was discovered. Add the missing routes to `routes` in .dkod/verify.json (or confirm the count against the app) and run verify again; it checks every listed route.";
    record.failures.push({ route: "/", why: record.warning });
  }
  let frozen = {};
  try {
    frozen = JSON.parse(io.readFile(join6(dir, ".dkod/parity/freeze.json")) ?? "{}");
  } catch {
    frozen = {};
  }
  const baseline = readBaseline(dir, io, frozen.original_routes_sha256);
  if (typeof baseline === "string") {
    record.failures.push({ route: "/", why: baseline });
    return finish2(dir, record, io);
  }
  const live = baseline === null ? parityBase(io) : null;
  let source = baseline === null ? typeof live === "string" ? live : "" : baseline.captures[baseline.captures.length - 1]?.source_url ?? "";
  const dkRoutes = new Set([...discoverRoutes(dir, io).map((r) => r.path), ...staticRoutes(dir, io)]);
  const start = startCommand(dir, io, flagValue(args, "--start"));
  if (start === null) {
    record.failures.push({ route: "/", why: NO_START });
    return finish2(dir, record, io);
  }
  if (isSamplePage(io.readFile(join6(dir, "src/web/main.tsx")))) {
    record.failures.push({ route: "/", why: "src/web/main.tsx is still the template's sample page" });
  }
  const app = await startApp(dir, io, start);
  try {
    const up = await app.waitUp();
    if (!up.ok) {
      record.failures.push({ route: "/", why: up.why });
      return finish2(dir, record, io);
    }
    if (baseline === null && source !== "") {
      if (sameAddress(source, app.base)) {
        record.failures.push({ route: "/", why: `PARITY_BASE_URL (${source}) is the dk- app's own address (${app.base}), not the original. Start the original on another port and set PARITY_BASE_URL to it, or unset it for the strict rule.` });
        return finish2(dir, record, io);
      }
      if (await probe(source, "/", io) === null)
        source = "";
    }
    record.mode = baseline !== null ? "baseline" : source !== "" ? "live" : "strict";
    record.source_url = source === "" ? null : source;
    io.print(source === "" ? "no original: strict rule" : `compared with the original at ${source}`);
    io.print("only GET routes are checked");
    const html = new Set;
    const check = async (paths, compare) => {
      for (let i = 0;i < paths.length; i += PARALLEL2) {
        await Promise.all(paths.slice(i, i + PARALLEL2).map(async (p) => {
          const [a, live] = await Promise.all([probe(app.base, p, io, () => html.add(p)), compare && baseline === null && source !== "" ? probe(source, p, io) : Promise.resolve(null)]);
          const original = compare ? baseline?.routes[p] ?? live ?? undefined : undefined;
          record.results.push({ route: p, status: a === null ? null : a.status, final_path: a === null ? null : a.final_path, original: original ?? null });
          const why = routeVerdict(p, a, original, dkRoutes, source);
          if (why !== null)
            record.failures.push({ route: p, why });
          else if (original !== undefined && original.status >= 400)
            io.print(`passed on an equal ${String(original.status)}: ${p}`);
        }));
      }
    };
    await check(routes, true);
    if (start.stack === "static") {
      const conf = nginxConf(io.readFile(join6(dir, "nginx.conf")) ?? "");
      if (routes.includes("/healthz")) {
        const hz = await getBody(app.base, "/healthz", io);
        const body = (hz?.text ?? "").trim();
        if (hz === null || body === "" || body === up.home.html.trim() || /^<!doctype html/i.test(body) || /^<html[\s>]/i.test(body)) {
          record.failures.push({ route: "/healthz", why: "answered the SPA fallback (index.html), not its own body: the health endpoint is masked by the wildcard" });
        } else if (conf.healthz !== null && /json/i.test(conf.healthz.type) && !isJson(body)) {
          record.failures.push({ route: "/healthz", why: `nginx.conf says /healthz is ${conf.healthz.type}, but its body is not JSON: ${JSON.stringify(body.slice(0, 80))}` });
        }
      }
      if (conf.spaFallback) {
        const nope = `/__dkod_nope_${Date.now().toString(36)}`;
        const [fb, shell] = [await getBody(app.base, nope, io), await getBody(app.base, "/", io)];
        record.results.push({ route: nope, status: fb === null ? null : fb.status });
        if (fb === null || fb.status !== 200 || fb.text.trim() !== (shell?.text ?? "").trim()) {
          record.failures.push({ route: nope, why: `the SPA fallback did not answer 200 with the app shell (index.html): ${fb === null ? "no answer" : `answered ${String(fb.status)}`}` });
        }
      }
    }
    const assets = [...new Set([...pagePaths(up.home.html), ...fileUrls(dir, io)])].filter((p) => !routes.includes(p) && kept(p));
    record.assets = assets.length;
    await check(assets, false);
    if (app.exited())
      record.failures.push({ route: "/", why: `the app stopped while it was checked. ${await app.lastLine()}`.trim() });
    const browse = pageRoutes(routes, html, io.readFile(join6(dir, "package.json")) !== null);
    if (browse.length === 0) {
      record.browserSkipped = "no HTML pages to open: checked the routes over HTTP only";
      record.ok = record.failures.length === 0;
      return finish2(dir, record, io);
    }
    await checkBrowser(dir, app.base, browse, record, io);
  } finally {
    await app.stop();
  }
  record.ok = record.failures.length === 0;
  return finish2(dir, record, io);
}

var join7 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var BASELINE_FILE = ".dkod/original-routes.json";
var MAX_HOPS = 10;
var TIMEOUT_MS2 = 15000;
var PARALLEL3 = 8;
var HEADERS = { accept: "*/*", "user-agent": "dkod-migrate" };
var RETRY = new Set([429, 502, 503, 504]);
var pathOf = (u) => u.pathname.replace(/\/+$/, "") || "/";
async function once(url, io) {
  const f = io.fetch ?? globalThis.fetch;
  for (let attempt = 0;attempt < 2; attempt += 1) {
    try {
      const res = await f(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS2), headers: HEADERS });
      if (!RETRY.has(res.status))
        return res;
      await res.arrayBuffer().catch(() => {
        return;
      });
    } catch {}
  }
  return null;
}
async function probe(base, path, io, onHtml) {
  let url = new URL(path, base);
  const origin = new URL(base).origin;
  const seen = new Set;
  for (let hop = 0;hop <= MAX_HOPS; hop += 1) {
    if (seen.has(url.href))
      return null;
    seen.add(url.href);
    const res = await once(url.href, io);
    if (res === null)
      return null;
    await res.arrayBuffer().catch(() => {
      return;
    });
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || location === null) {
      if (res.ok && /^(?:text\/html|application\/xhtml\+xml)\s*(?:;|$)/i.test(res.headers.get("content-type") ?? ""))
        onHtml?.();
      return { status: res.status, final_path: pathOf(url) };
    }
    const next = new URL(location, url);
    if (next.origin !== origin)
      return { status: res.status, final_path: `${next.host}${pathOf(next)}` };
    url = next;
  }
  return null;
}
var routesSha256 = (routes) => createHash3("sha256").update(JSON.stringify(Object.keys(routes).sort().map((k) => [k, routes[k].status, routes[k].final_path]))).digest("hex");
function originalRoutes(original, io) {
  return [...new Set([...verifyRoutes(discoverRoutes(original, io)), ...staticRoutes(original, io)])];
}
async function captureRoutes(base, original, io) {
  const paths = originalRoutes(original, io);
  const routes = {};
  for (let i = 0;i < paths.length; i += PARALLEL3) {
    await Promise.all(paths.slice(i, i + PARALLEL3).map(async (p) => {
      const r = await probe(base, p, io);
      if (r !== null)
        routes[p] = r;
    }));
  }
  if (Object.keys(routes).length === 0)
    return `the original on PARITY_BASE_URL (${base}) answered none of its ${paths.length} routes (or only 429/502/503/504). Start the original there and run it again.`;
  return routes;
}
function parityBase(io) {
  const base = io.env?.("PARITY_BASE_URL") ?? "";
  try {
    if (/^https?:$/.test(new URL(base).protocol))
      return base.replace(/\/+$/, "");
  } catch {}
  return { error: "PARITY_BASE_URL is not set to the running original's URL (http://localhost:<port>). Start the original and set it, as for the suite run." };
}
async function writeBaseline(dir, original, io) {
  const base = parityBase(io);
  if (typeof base !== "string")
    return base.error;
  const routes = await captureRoutes(base, original, io);
  if (typeof routes === "string")
    return routes;
  const capture = { source_url: base, captured_at: new Date().toISOString(), sha256: routesSha256(routes) };
  io.writeFile(join7(dir, BASELINE_FILE), `${JSON.stringify({ captures: [capture], routes }, null, 2)}
`);
  return capture;
}
function readBaseline(dir, io, frozenSha) {
  const text = io.readFile(join7(dir, BASELINE_FILE));
  if (text === null)
    return null;
  const bad = `${BASELINE_FILE}: the baseline was changed after its capture (sha256 differs) or is not valid. Never edit it; unfreeze, then freeze again with the original running on PARITY_BASE_URL.`;
  try {
    const b = JSON.parse(text);
    const last = Array.isArray(b.captures) ? b.captures[b.captures.length - 1] : undefined;
    if (last === undefined || typeof b.routes !== "object" || b.routes === null || routesSha256(b.routes) !== last.sha256)
      return bad;
    if (typeof frozenSha === "string" && !b.captures.some((c) => c.sha256 === frozenSha))
      return bad;
    return b;
  } catch {
    return bad;
  }
}
var LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"]);
function sameAddress(a, b) {
  const key = (s) => {
    const u = new URL(s);
    return `${LOOPBACK.has(u.hostname) ? "loopback" : u.hostname}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  };
  return key(a) === key(b);
}

var join8 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
var DETACHING = /\b(?:setsid|nohup|disown)\b|\bdetached\s*:\s*true\b|\.unref\s*\(/;
var isRec4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var list2 = (v) => Array.isArray(v) ? v.filter(isRec4) : [];
var same2 = (a, b) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
var ORIGINAL_SKIP = ["node_modules", ".git", ".venv", ".next", "dist", "build", "vendor", ".dkod", "__pycache__", "test-results", "out", ".output", ".svelte-kit", ".nuxt", ".turbo", "coverage", "next-env.d.ts"];
function originalSha256(original, io) {
  const files = io.walk(original, ORIGINAL_SKIP).filter((f) => !f.endsWith(".tsbuildinfo")).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return io.sha256(files.map((f) => join8(original, f)));
}
var COPY_ADVICE = "Run the original from an unchanged copy; to run a production build, set env, never edit its code.";
var tryHash = (dir, io) => {
  try {
    return originalSha256(dir, io);
  } catch {
    return null;
  }
};
var serveCopyPath = (dir) => join8(dir, ".dkod/serve-copy.json");
function serveCopyOf(dir, io) {
  try {
    const r = JSON.parse(io.readFile(serveCopyPath(dir)) ?? "null");
    return isRec4(r) && typeof r.copy === "string" && r.copy !== "" ? r.copy : null;
  } catch {
    return null;
  }
}
function serveCopy(folder, copy, io) {
  const dir = folder === "" ? io.cwd : folder;
  const original = originalOf(io.readFile(join8(dir, ".dkod/migration.json")));
  if (original === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  if (copy === undefined || copy === "") {
    io.print("dkod-migrate: serve-copy needs the folder of the copy: serve-copy <folder> <copy folder>");
    return 2;
  }
  const there = tryHash(copy, io);
  const here = tryHash(original, io);
  if (there === null || here === null || there !== here)
    return fail2(io, { problems: [`${copy}: the copy does not hold the original's source files (sha256 differs, or it is missing). Copy the original without .git again, before any edit. ${COPY_ADVICE}`] });
  io.writeFile(serveCopyPath(dir), `${JSON.stringify({ copy, sha256: here, recordedAt: new Date().toISOString() }, null, 2)}
`);
  io.print(JSON.stringify({ ok: true, copy, sha256: here }));
  return 0;
}
function originalDrift(original, frozen, io) {
  if (typeof frozen.original_sha256 !== "string")
    return [];
  const out = [];
  if (typeof frozen.original_copy === "string" && tryHash(frozen.original_copy, io) !== frozen.original_sha256) {
    out.push(`original: the copy that served the original (${frozen.original_copy}) differs from the one frozen, or it was moved or removed (sha256 differs). ${COPY_ADVICE}`);
  }
  if (tryHash(original, io) !== frozen.original_sha256)
    out.push(`original: the original differs from the one frozen (sha256 differs). It is read only. ${COPY_ADVICE}`);
  return out;
}
function mapFiles(dir, io) {
  return io.walk(join8(dir, ".dkod/map"), ["node_modules"]).map((rel) => `.dkod/map/${rel}`).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
var mapSha256 = (dir, io) => io.sha256([...mapFiles(dir, io)].map((f) => join8(dir, f)));
function mapDrift(dir, frozen, io) {
  if (typeof frozen.map_sha256 !== "string")
    return [];
  let now = "";
  try {
    now = mapSha256(dir, io);
  } catch {}
  return now === frozen.map_sha256 ? [] : [".dkod/map: the migration map (app-map.json or the design files) changed after the freeze (sha256 differs). Put the frozen map back; to change it, unfreeze, redo the map and the suite, and freeze again."];
}
var freezePath = (dir) => join8(dir, ".dkod/parity/freeze.json");
function hasRestart(body) {
  const code = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const call = /\b(?:fetch|request\.\w+|page\.\w+|api\.\w+|post|put|patch|delete|get)\s*\(/;
  const restart = /\brestart\w*\s*\(/i.exec(code);
  return restart !== null && call.test(code.slice(0, restart.index)) && call.test(code.slice(restart.index + restart[0].length));
}
var REPORT_REFUSAL = "not a raw Playwright JSON report; a hand-written summary is refused. Save the real one with `bunx playwright test --reporter=json > report.json` (PLAYWRIGHT_JSON_OUTPUT_NAME=report.json also works).";
function isReporterShape(json) {
  if (!isRec4(json) || !isRec4(json.config) || !isRec4(json.stats) || !Array.isArray(json.suites) || json.suites.length === 0)
    return false;
  for (const k of ["expected", "unexpected", "skipped", "flaky"])
    if (typeof json.stats[k] !== "number")
      return false;
  const suiteOk = (suite) => {
    if (!isRec4(suite))
      return false;
    if (suite.specs !== undefined) {
      if (!Array.isArray(suite.specs))
        return false;
      for (const spec of suite.specs) {
        if (!isRec4(spec) || !Array.isArray(spec.tests))
          return false;
        for (const t of spec.tests)
          if (!isRec4(t) || !Array.isArray(t.results))
            return false;
      }
    }
    if (suite.suites !== undefined) {
      if (!Array.isArray(suite.suites))
        return false;
      for (const sub of suite.suites)
        if (!suiteOk(sub))
          return false;
    }
    return true;
  };
  return json.suites.every(suiteOk);
}
function reportTests(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isReporterShape(json))
    return null;
  const out = [];
  const visit = (suite) => {
    for (const spec of list2(suite.specs)) {
      const title = typeof spec.title === "string" ? spec.title : "";
      const tests = list2(spec.tests);
      const statuses = tests.map((t) => typeof t.status === "string" ? t.status : "unexpected");
      const status = statuses.length === 0 ? "skipped" : statuses.find((s) => s !== "expected") ?? "expected";
      out.push({ title, ok: spec.ok === true && status === "expected", status });
    }
    for (const sub of list2(suite.suites))
      visit(sub);
  };
  for (const s of list2(json.suites))
    visit(s);
  return out;
}
function suiteFiles(dir, io) {
  const files = io.walk(join8(dir, "tests/parity"), ["node_modules"]).map((rel) => `tests/parity/${rel}`);
  return files.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
function tagsOf(title) {
  const out = [];
  let m;
  if ((m = /@api\s+([A-Za-z]+)\s+(\/\S*)/.exec(title)) !== null)
    out.push({ kind: "api", key: `${m[1].toUpperCase()} ${normalizeRoute(m[2])}` });
  if ((m = /@page\s+(\/\S*)/.exec(title)) !== null)
    out.push({ kind: "page", key: normalizeRoute(m[1]) });
  if ((m = /@flow\s+(.+)$/.exec(title)) !== null)
    out.push({ kind: "flow", key: m[1].trim() });
  if (/@data\b/.test(title))
    out.push({ kind: "data", key: "" });
  if ((m = /@design\s+(\/\S*)\s+([a-z_]+)/.exec(title)) !== null)
    out.push({ kind: "design", key: `${normalizeRoute(m[1])} ${m[2]}` });
  return out;
}
var fail2 = (io, report) => {
  io.print(JSON.stringify({ ok: false, missing: { routes: [], pages: [], flows: [], data: [], design: [] }, original_failures: [], ...report }));
  return 1;
};
var PACKAGE_FILES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"]);
async function freeze(folder, reportFile, io) {
  const dir = folder === "" ? io.cwd : folder;
  const packaged = new Set;
  for (const f of io.walk(join8(dir, "tests/parity"), [])) {
    const parts = f.split("/");
    const nm = parts.indexOf("node_modules");
    if (nm >= 0)
      packaged.add(parts.slice(0, nm + 1).join("/"));
    else if (PACKAGE_FILES.has(parts[parts.length - 1]))
      packaged.add(f);
  }
  if (packaged.size > 0) {
    return fail2(io, { problems: [...packaged].map((f) => `tests/parity/${f}: a package file or node_modules does not belong in the suite. Keep package.json, the lockfile and node_modules at the dk- folder root, and delete this.`) });
  }
  const originalDir = originalOf(io.readFile(join8(dir, ".dkod/migration.json")));
  if (originalDir === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const copyDir = serveCopyOf(dir, io);
  if (copyDir === null)
    return fail2(io, { problems: [".dkod/serve-copy.json: missing. Right after copying the original to the run's scratch folder (step 1), run `dkod-migrate.mjs serve-copy <folder> <copy folder>`, then run the suite on that copy."] });
  const copyHash = tryHash(copyDir, io);
  const origHash = tryHash(originalDir, io);
  if (copyHash === null || origHash === null || copyHash !== origHash)
    return fail2(io, { problems: [`original: the copy that served the original (${copyDir}) differs from the original, or one of them cannot be read (sha256 differs). ${COPY_ADVICE}`] });
  if (reportFile === undefined)
    return fail2(io, { problems: ["freeze needs the Playwright JSON report of the run on the original: freeze <folder> <report.json>"] });
  let map;
  try {
    const parsed = JSON.parse(io.readFile(join8(dir, ".dkod/map/app-map.json")) ?? "");
    if (!isRec4(parsed))
      throw new Error("not an object");
    map = parsed;
  } catch {
    return fail2(io, { problems: [".dkod/map/app-map.json: missing or not valid JSON. Do the map step, and run check-map, first."] });
  }
  const overlays = devOverlayStates(join8(dir, ".dkod/map"), io);
  if (overlays.length > 0) {
    return fail2(io, { problems: overlays.map((s) => `.dkod/map/design/pages/${s}.json: the capture shows a framework dev overlay. Capture the original's production build and start (Next.js: next build, then next start), never a dev server, then run freeze again.`), dev_overlay_pages: overlays });
  }
  const framed = new Set(frameStates(join8(dir, ".dkod/map"), io));
  const specs = io.walk(join8(dir, "tests/parity"), []).filter((f) => TEST_FILE.test(f));
  if (specs.length === 0)
    return fail2(io, { problems: ["tests/parity: no test file found. Write the parity suite there first."] });
  const reportText = io.readFile(reportFile);
  if (reportText === null)
    return fail2(io, { problems: [`${reportFile}: not found. Run the suite on the original with --reporter=json and write the output there.`] });
  const run = reportTests(reportText);
  if (run === null || run.length === 0)
    return fail2(io, { problems: [`${reportFile}: ${REPORT_REFUSAL}`] });
  const failures = run.filter((t) => !t.ok).map((t) => `${t.title} (${t.status})`);
  const passed = new Set(run.filter((t) => t.ok).map((t) => t.title));
  const have = new Map;
  const notRun = [];
  const problems = [];
  let tagged = 0;
  for (const f of io.walk(join8(dir, "tests/parity"), ["node_modules"])) {
    if (!/\.[cm]?[jt]sx?$|\.sh$/.test(f))
      continue;
    const text = io.readFile(join8(dir, `tests/parity/${f}`)) ?? "";
    if (f === "restart.ts" && text === PARITY_RESTART_SOURCE)
      continue;
    const hit = DETACHING.exec(text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1"));
    if (hit !== null)
      problems.push(`tests/parity/${f}: \`${hit[0]}\` detaches a server from the run, so nothing stops it later. Delete this restart and call restartApp() from tests/parity/restart.ts (\`dkod-migrate.mjs install-restart <folder>\`)`);
  }
  for (const f of specs) {
    const blocks = testBlocks(io.readFile(join8(dir, `tests/parity/${f}`)) ?? "");
    problems.push(...designProblems(blocks, designFramed(framed)));
    for (const { title, body } of blocks) {
      let tags = tagsOf(title);
      if (tags.length === 0)
        continue;
      if (tags.some((t) => t.kind === "data") && !hasRestart(body)) {
        problems.push(`${title}: an @data test must write, read back, restart the app, then read again; this body has no restart between the write and the second read. Add the restart step (a restartApp() helper) and run the suite on the original again`);
        tags = tags.filter((t) => t.kind !== "data");
      }
      if (!run.some((t) => t.title === title)) {
        notRun.push(`${title} (not in the report)`);
        continue;
      }
      if (!passed.has(title))
        continue;
      tagged += 1;
      for (const t of tags)
        have.set(t.kind, (have.get(t.kind) ?? new Set).add(t.key));
    }
  }
  const got = (kind) => [...have.get(kind) ?? []];
  const routes = [];
  const pages = [];
  for (const r of list2(map.routes)) {
    if (typeof r.path !== "string")
      continue;
    const path = normalizeRoute(r.path);
    const method = typeof r.method === "string" ? r.method.toUpperCase() : "ANY";
    if (r.kind === "api") {
      const hit = got("api").some((k) => method === "ANY" ? k.endsWith(` ${path}`) : k === `${method} ${path}`);
      if (!hit && !routes.includes(`${method} ${path}`))
        routes.push(`${method} ${path}`);
    } else if (r.kind === "page" && !got("page").includes(path) && !pages.includes(path))
      pages.push(path);
  }
  const designFiles = new Set(io.walk(join8(dir, ".dkod/map/design"), []));
  const design = [];
  for (const p of list2(map.pages)) {
    if (typeof p.path !== "string")
      continue;
    const path = normalizeRoute(p.path);
    if (!got("page").includes(path) && !pages.includes(path))
      pages.push(path);
    const states = new Set(["default", ...Array.isArray(p.states) ? p.states.filter((s) => typeof s === "string") : []]);
    for (const state of states) {
      if (!designFiles.has(`pages/${pageSlug(p.path)}/${state}.png`))
        continue;
      if (!got("design").includes(`${path} ${state}`))
        design.push(`${path} ${state}`);
    }
  }
  const flows = list2(map.flows).flatMap((f) => typeof f.name === "string" && !got("flow").some((k) => same2(k, f.name)) ? [f.name] : []);
  const data = list2(map.stores).length > 0 && got("data").length === 0 ? ["@data"] : [];
  const missing = { routes, pages, flows, data, design };
  const gaps = routes.length + pages.length + flows.length + data.length + design.length;
  const original_failures = [...failures, ...notRun];
  if (gaps > 0 || original_failures.length > 0 || problems.length > 0) {
    return fail2(io, { problems, missing, original_failures, counts: { tests: run.length, original_passed: passed.size, original_failed: original_failures.length } });
  }
  let frozenData = null;
  let snap = null;
  try {
    snap = JSON.parse(io.readFile(join8(dir, ".dkod/snapshot.json")) ?? "null");
  } catch {}
  const dbs = isRec4(snap) && snap.mode === "snapshot" ? list2(snap.databases) : [];
  const pg = dbs.find((d) => typeof d.url === "string" && /^postgres(ql)?:\/\//i.test(d.url));
  if (pg !== undefined) {
    const again = "Run `dkod-migrate.mjs snapshot` again, rerun the suite on the original and freeze again.";
    if (!isRec4(pg.tables))
      return fail2(io, { problems: [`.dkod/snapshot.json: the Postgres scratch database has no table tallies. ${again}`] });
    const before = {};
    for (const [n, t] of Object.entries(pg.tables))
      if (isRec4(t) && typeof t.rows === "number" && typeof t.md5 === "string")
        before[n] = { rows: t.rows, md5: t.md5 };
    const mapped = readMapTables(io.readFile(join8(dir, ".dkod/map/app-map.json"))).filter((n) => before[n] !== undefined);
    const now = await tallyNamed(pg.url, mapped, {}, io.run, dir);
    if (now === null)
      return fail2(io, { problems: [`The scratch database cannot be read to record its data. ${again}`] });
    const frozenTables = {};
    for (const n of mapped)
      frozenTables[n] = before[n];
    frozenData = { database: typeof pg.name === "string" ? pg.name : "", tables: frozenTables, suite_writes: changedTables(frozenTables, now.tallies) };
    if (isRec4(pg.base) && typeof pg.base.url === "string") {
      const copy = await tallyNamed(pg.base.url, mapped, {}, io.run, dir);
      if (copy === null)
        return fail2(io, { problems: [`The snapshot's base copy cannot be read to check it. ${again}`] });
      const moved = changedTables(frozenTables, copy.tallies);
      if (moved.length > 0)
        return fail2(io, { problems: [`The snapshot's base copy differs from the snapshot's tallies (${moved.join(", ")}): the reference data was changed. ${again}`] });
    }
  }
  const flatBases = isRec4(snap) && snap.mode === "snapshot" ? list2(snap.bases).filter((b) => (b.kind === "csv" || b.kind === "json") && typeof b.file === "string" && typeof b.rel === "string" && typeof b.sha256 === "string") : [];
  if (pg === undefined && flatBases.length > 0) {
    const mapped = readMapTables(io.readFile(join8(dir, ".dkod/map/app-map.json")));
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
    const writes = new Set;
    for (const b of flatBases) {
      if (io.sha256([b.file]) === b.sha256)
        continue;
      const stem = norm((b.rel.split("/").pop() ?? "").replace(/\.(?:csv|json)$/i, ""));
      const hit = mapped.filter((n) => norm(n) === stem);
      for (const n of hit.length > 0 ? hit : mapped)
        writes.add(n);
    }
    frozenData = { database: "", tables: {}, suite_writes: [...writes] };
  }
  const files = suiteFiles(dir, io);
  const sha256 = io.sha256(files.map((f) => join8(dir, f)));
  const capture = await writeBaseline(dir, originalDir, io);
  if (typeof capture === "string")
    return fail2(io, { problems: [`original-routes: ${capture}`] });
  const record = { sha256, files, baseline: { tests: run.map((t) => t.title), passed: passed.size }, frozenAt: new Date().toISOString(), platform: process.platform, data: frozenData, map_sha256: mapSha256(dir, io), original_sha256: origHash, original_copy: copyDir, original_routes_sha256: capture.sha256 };
  io.writeFile(freezePath(dir), `${JSON.stringify(record, null, 2)}
`);
  io.print(JSON.stringify({ ok: true, sha256, counts: { tests: run.length, tagged, original_passed: passed.size, original_failed: 0 }, missing, original_failures: [] }));
  return 0;
}
function archiveParity(dir, had, io) {
  if (io.rename === undefined) {
    io.print("dkod-migrate: this computer cannot move the parity files.");
    return 2;
  }
  let n = 1;
  while (io.walk(join8(dir, `.dkod/full-parity-${n}`), []).length > 0)
    n += 1;
  const to = `.dkod/full-parity-${n}`;
  io.writeFile(join8(join8(dir, to), "README.txt"), "The full parity path's freeze, map and suite, set aside by `unfreeze --short-path`. Nothing reads them.\n");
  const moved = [];
  const move = (from, name) => {
    io.rename(join8(dir, from), join8(join8(dir, to), name));
    moved.push(from);
  };
  if (had)
    move(".dkod/parity/freeze.json", "freeze.json");
  if (io.readFile(join8(dir, ".dkod/map/app-map.json")) !== null)
    move(".dkod/map/app-map.json", "app-map.json");
  if (suiteFiles(dir, io).length > 0)
    move("tests/parity", "tests-parity");
  io.print(JSON.stringify({
    ok: true,
    mode: "unfreeze",
    short_path: true,
    moved,
    to,
    message: "This app is on the short path: no parity suite. When the record does not say the data is in Dev, run `snapshot` again before the import. Then build, run check-build, and call dkoder.migrate.confirm when the builder says deploy."
  }));
  return 0;
}
async function unfreeze(folder, io, shortPath = false) {
  const dir = folder === "" ? io.cwd : folder;
  if (originalOf(io.readFile(join8(dir, ".dkod/migration.json"))) === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const had = io.readFile(freezePath(dir)) !== null;
  if (shortPath)
    return archiveParity(dir, had, io);
  io.rm(freezePath(dir), { force: true });
  io.print(JSON.stringify({
    ok: true,
    mode: "unfreeze",
    was_frozen: had,
    message: "The parity suite is open again. A changed suite has a new sha256 that the server will not match: start the attempt again (dkoder.migrate.start), write the changes, run the suite on the original, and freeze again."
  }));
  return 0;
}

var STARTER_PACK = {
  version: 1,
  rules: [
    {
      name: "pinned-base-images",
      path: "rules/pinned-base-images.md",
      level: "block",
      stale: false,
      checks: [{ use: "dockerfile.from_digest", with: { exclude: ["Dockerfile.dev"] }, message: "Pin the base image by digest: FROM image:tag@sha256:<digest>", level: null }]
    }
  ]
};
var join9 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var SKIP = ["node_modules", ".git", ".venv", ".next", "dist", "build", "vendor", ".dkod"];
var SOURCE3 = /\.[cm]?[jt]sx?$/;
var DATA = /\.(?:sqlite|sqlite3|db|db3)$/i;
var IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;
var HTML = /\.html?$/i;
var CODE = /\.(?:js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|css)$/i;
var DESTRUCTIVE_SEED = [
  /\bdelete\s+from\b/i,
  /\btruncate\b(?!\s*\()/i,
  /\.truncate\s*\(/i,
  /\bdrop\s+(?:table|schema)\b/i,
  /\.delete\s*\(/i,
  /\.deleteMany\s*\(/i,
  /\bdeleteFrom\s*\(/i,
  /\.destroy\s*\(\s*\{/i,
  /\.del\s*\(/i
];
var stripComments3 = (text) => text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/(^|\s)--.*$/gm, "$1");
var SEED_FILE = /\.(?:[cm]?[jt]s|sql|py)$/i;
var NEXT_MARKERS = ["__NEXT_DATA__", "/_next/static/", "next-route-announcer"];
var TEST_PATH = /(^|\/)(?:tests?|__tests__|__fixtures__|fixtures|testdata|test-data|spec)\//i;
var isRec5 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var json3 = (text) => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return null;
  }
};
var base2 = (p) => p.split("/").pop() ?? p;
function ignoresEnvLocal(text) {
  return text.split(`
`).some((raw) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("!"))
      return false;
    const pattern = line.replace(/^\//, "");
    return pattern === ".env.local" || pattern === ".env*" || pattern === ".env.*" || pattern === "*.local" || pattern === ".env*.local";
  });
}
function ignoresDir(text, dir) {
  return text.split(`
`).some((raw) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("!"))
      return false;
    return [dir, `${dir}/`, `/${dir}`, `/${dir}/`, `**/${dir}`, `**/${dir}/`].includes(line);
  });
}
function memoryMissing(dir, io) {
  let start;
  try {
    start = JSON.parse(io.readFile(join9(dir, "package.json")) ?? "{}").scripts?.start;
  } catch {
    return [];
  }
  if ((typeof start !== "string" || start.trim() === "") && !staticApp(dir, io))
    return [];
  return io.readFile(join9(dir, MEMORY_FILE)) === null ? [`${MEMORY_FILE}: missing. Build the app, then run \`node <migrate> memory <folder>\`: DKOD sizes the app's memory from it.`] : [];
}
function importMissing(dir, io, dataInDev = false) {
  if (dataInDev)
    return [];
  const rec = json3(io.readFile(join9(dir, ".dkod/snapshot.json")));
  if (!isRec5(rec))
    return [".dkod/snapshot.json: missing. Run `dkod-migrate.mjs snapshot` first."];
  if (rec.mode !== "snapshot" || rec.imported === true || rec.data_choice === "none")
    return [];
  const databases = Array.isArray(rec.databases) ? rec.databases : [];
  const bases = Array.isArray(rec.bases) ? rec.bases : [];
  const flatOnly = databases.length === 0 && bases.length > 0 && bases.every((b) => isRec5(b) && (b.kind === "json" || b.kind === "csv"));
  const tool = ["drizzle.config.ts", "drizzle.config.js", "drizzle.config.mjs", "alembic.ini", "app/alembic.ini"].some((f) => io.readFile(join9(dir, f)) !== null);
  if (flatOnly && !tool)
    return [];
  return ["the original's data is not in Dev yet: run `dkod-db.mjs import --app <key> --from snapshot --dir <folder>` after db:migrate (add `--no-data` when the builder chose to bring no data)."];
}
async function checkBuild(folder, reportFile, io, opts = {}) {
  const dir = folder === "" ? io.cwd : folder;
  const original = originalOf(io.readFile(join9(dir, ".dkod/migration.json")));
  if (original === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const problems = [];
  const new_failed = [];
  let tests = 0;
  let newPassed = 0;
  let visual = 0;
  problems.push(...checkSnapshot(dir, io));
  const frozenText = io.readFile(freezePath(dir));
  const light = frozenText === null;
  const frozen = json3(frozenText);
  if (light) {} else if (!isRec5(frozen) || typeof frozen.sha256 !== "string" || !isRec5(frozen.baseline) || !Array.isArray(frozen.baseline.tests)) {
    problems.push(".dkod/parity/freeze.json: missing. Freeze the suite (step 3) before the build is checked.");
  } else {
    const record = frozen;
    const before = problems.length;
    const files = suiteFiles(dir, io);
    if (files.length === 0 || io.sha256(files.map((f) => join9(dir, f))) !== record.sha256) {
      problems.push("tests/parity: the suite changed after the freeze (sha256 differs). Put the frozen files back; never edit them.");
    }
    problems.push(...mapDrift(dir, record, io));
    problems.push(...originalDrift(original, record, io));
    const reportText = reportFile === undefined ? null : io.readFile(reportFile);
    const run = reportText === null ? null : reportTests(reportText);
    if (reportFile === undefined)
      problems.push("check-build needs the Playwright JSON report of the frozen suite run on the dk- app: check-build <folder> <report.json>");
    else if (run === null)
      problems.push(`${reportFile}: not found, or ${REPORT_REFUSAL}`);
    else {
      const byTitle = new Map(run.map((t) => [t.title, t]));
      for (const title of record.baseline.tests) {
        tests += 1;
        const t = byTitle.get(title);
        if (t?.ok === true) {
          newPassed += 1;
          continue;
        }
        new_failed.push(title);
        if (tagsOf(title).some((tag) => tag.kind === "design") && t !== undefined)
          visual += 1;
        problems.push(`${title}: ${t === undefined ? "not in the report" : `failed (${t.status})`} on the dk- app`);
      }
    }
    if (problems.length > before)
      problems.push("tests/parity: this folder is on the full parity path (a frozen suite). Only when the builder chooses the short path: call dkoder.migrate.start with short_path: true, then run `dkod-migrate.mjs unfreeze <folder> --short-path` (and `snapshot` again before the import, when the data is not in Dev).");
  }
  const sources = io.walk(dir, SKIP);
  const map = json3(io.readFile(join9(dir, ".dkod/map/app-map.json")));
  const tables = isRec5(map) && Array.isArray(map.tables) ? map.tables.filter(isRec5).flatMap((t) => typeof t.name === "string" ? [t.name] : []) : [];
  if (!light && tables.length > 0) {
    const text = sources.filter((f) => SOURCE3.test(f) && !/^(?:tests|migrations)\//.test(f)).map((f) => io.readFile(join9(dir, f)) ?? "").join(`
`);
    for (const name of tables) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp(`(["'\`])${esc}\\1`).test(text))
        problems.push(`table ${name}: named in no source file of the dk- app. Write its schema.`);
    }
  }
  if (!light && !sources.some((f) => /^migrations\/0001_baseline[^/]*$/.test(f)))
    problems.push("migrations/: no 0001_baseline migration. Generate it from the schema.");
  if (!light && tables.length > 0) {
    const pkg = json3(io.readFile(join9(dir, "package.json")));
    const scripts = isRec5(pkg) && isRec5(pkg.scripts) ? pkg.scripts : {};
    const seedCmd = scripts["db:seed"];
    if (typeof seedCmd !== "string")
      problems.push("package.json: no db:seed script. CI runs the suite on an empty database: write db:seed to insert the rows the suite reads (the original's rows it ran green on), run it on the Dev data, and never insert rows by hand.");
    else {
      const named = seedCmd.split(/\s+/).map((t) => t.replace(/^\.\//, "")).filter((t) => SEED_FILE.test(t) && sources.includes(t));
      const seeds = new Set([
        ...named,
        ...sources.filter((f) => SEED_FILE.test(f) && !f.startsWith("tests/") && !f.startsWith(".dkod/") && (/^seed/i.test(base2(f)) || /(^|\/)seeders?\/|(^|\/)seeds\//.test(f)))
      ]);
      for (const f of seeds) {
        const text = io.readFile(join9(dir, f)) ?? "";
        const code = stripComments3(/\.py$/i.test(f) ? text.replace(/(^|\s)#.*$/gm, "$1") : text);
        const hit = DESTRUCTIVE_SEED.map((re) => re.exec(code)).find((m) => m !== null);
        if (hit)
          problems.push(`${f}: db:seed deletes, truncates or drops rows (${hit[0].trim()}). Dev is shared by every builder in the org and CI runs db:seed too: insert the original's rows idempotently (insert ... on conflict do nothing, or skip a table that already has rows) and never delete, truncate or update rows.`);
      }
    }
  }
  for (const f of sources)
    if (DATA.test(f))
      problems.push(`${f}: a file database in the dk- folder. The data lives in the Dev data service.`);
  problems.push(...localStoreProblems(sources, (f) => io.readFile(join9(dir, f)) ?? ""));
  const assets = json3(io.readFile(join9(dir, ".dkod/map/assets/assets.json")));
  if (!light && Array.isArray(assets)) {
    for (const a of assets.filter(isRec5)) {
      if (typeof a.path !== "string")
        continue;
      const source = join9(original, a.path);
      if (io.readFile(source) === null) {
        problems.push(`asset ${a.path}: not readable in the original at ${source}.`);
        continue;
      }
      const want = io.sha256([source]);
      const same = sources.some((f) => base2(f) === base2(a.path) && io.sha256([join9(dir, f)]) === want);
      if (!same)
        problems.push(`asset ${a.path}: no byte-identical copy in the dk- folder. Copy the file as it is; never redraw it.`);
    }
  }
  const declared = new Set(Array.isArray(assets) ? assets.filter(isRec5).flatMap((a) => typeof a.path === "string" ? [a.path] : []) : []);
  const originalCode = new Map;
  const blank = (path) => (io.readFile(path) ?? "").trim() === "";
  if (!light) {
    for (const rel of io.walk(original, SKIP))
      if (CODE.test(rel) && !declared.has(rel) && !blank(join9(original, rel)))
        originalCode.set(io.sha256([join9(original, rel)]), rel);
  }
  if (!light && originalCode.size > 0) {
    for (const f of sources) {
      if (!CODE.test(f) || f.startsWith("tests/parity/") || f.startsWith(".dkod/") || blank(join9(dir, f)))
        continue;
      const orig = originalCode.get(io.sha256([join9(dir, f)]));
      if (orig !== undefined)
        problems.push(`${f}: byte-identical to ${orig}, a code file of the original. The map and the frozen suite are the spec, not the original's code; rebuild it on the stack.`);
    }
  }
  for (const f of sources) {
    const infra = f === "Dockerfile" || f === ".dockerignore" || f === "package.json" || /^\.github\/workflows\//.test(f);
    if (!infra && !(SOURCE3.test(f) && !f.startsWith("tests/")))
      continue;
    const line = templateTokenLine(io.readFile(join9(dir, f)) ?? "");
    if (line !== null)
      problems.push(`${f}: still has template text ({{...}} at line ${String(line)}). Render the template with dkod-migrate.mjs render; never copy its source.`);
  }
  {
    const raw = io.readFile(join9(dir, RENDERED_FILE));
    let rec = null;
    try {
      rec = raw === null ? null : JSON.parse(raw);
    } catch {
      rec = null;
    }
    problems.push(...changedInfra(rec, (p) => io.readFile(join9(dir, p))));
  }
  const appName = base2((dir === "." ? io.cwd : dir).replace(/[\\/]+$/, ""));
  if (appName.startsWith("dk-") && sources.includes("package.json") && !sources.includes("bun.lock")) {
    problems.push("bun.lock: missing. Run `bun install` in the dk- folder and keep bun.lock; without it the deploy installs without a lock file.");
  }
  const designDir = join9(dir, ".dkod/map/design/pages");
  const designs = new Map;
  for (const rel of io.walk(designDir, []))
    if (IMAGE.test(rel))
      designs.set(io.sha256([join9(designDir, rel)]), rel);
  if (!light && designs.size > 0) {
    for (const f of sources) {
      if (f.startsWith("tests/parity/") || !IMAGE.test(f))
        continue;
      const name = designs.get(io.sha256([join9(dir, f)]));
      if (name !== undefined)
        problems.push(`${f}: byte-identical to the design screenshot ${name} of the map. Rebuild the page; never serve the design image.`);
    }
  }
  for (const f of sources) {
    if (/(^|\/)_next(\/|$)/.test(f) || /(^|\/)webpack-[^/]*\.js$/.test(f) || /(^|\/)chunks\//.test(f) || base2(f).includes("buildManifest")) {
      problems.push(`${f}: the original's build output in the dk- folder. Never copy build output; rebuild every page on the stack.`);
    }
  }
  const pages = sources.filter((f) => HTML.test(f) && !TEST_PATH.test(f));
  if (pages.length > 0) {
    const rendered = new Set(io.walk(original, SKIP).filter((f) => HTML.test(f)).map((f) => io.sha256([join9(original, f)])));
    for (const f of pages) {
      const marker = NEXT_MARKERS.find((m) => (io.readFile(join9(dir, f)) ?? "").includes(m));
      if (marker !== undefined)
        problems.push(`${f}: served HTML with the original's ${marker}. Never serve the original's rendered pages; rebuild every page on the stack.`);
      else if (!light && rendered.has(io.sha256([join9(dir, f)])))
        problems.push(`${f}: a copy of a page the original rendered. Never serve the original's HTML; rebuild every page on the stack.`);
    }
  }
  if (!light) {
    problems.push(...await devDrift(dir, io));
    problems.push(...await referenceDrift(dir, io));
    problems.push(...await migrationRows(dir, io));
  } else {
    problems.push(...importMissing(dir, io, opts.dataInDev === true));
    problems.push(...memoryMissing(dir, io));
  }
  if (io.readFile(join9(dir, ".env.local")) !== null && !ignoresEnvLocal(io.readFile(join9(dir, ".gitignore")) ?? "")) {
    problems.push(".env.local: not covered by .gitignore. Add it before anything is committed.");
  }
  const gitignore = io.readFile(join9(dir, ".gitignore")) ?? "";
  for (const out of ["test-results", "playwright-report"]) {
    if (sources.some((f) => f.startsWith(`${out}/`)) && !ignoresDir(gitignore, out)) {
      problems.push(`${out}/: Playwright output is in the dk- folder and .gitignore does not ignore it. Add ${out}/ to .gitignore and delete the folder (git rm -r --cached if it is tracked).`);
    }
  }
  const warnings = [];
  const policy = await checkFolder(STARTER_PACK, dir, { list: async (d) => [...io.walk(d, SKIP), ...io.readFile(join9(d, RENDERED_FILE)) === null ? [] : [RENDERED_FILE]], read: async (p) => io.readFile(p) ?? "", fetch: io.fetch });
  if (policy.ok) {
    for (const f of policy.findings) {
      const text = `${f.path ?? "(folder)"}${f.line === null ? "" : `:${String(f.line)}`}: ${f.rule}: ${f.message}`;
      if (f.level === "block")
        problems.push(text);
      else
        warnings.push(text);
    }
  } else
    problems.push(`policy check: ${policy.message}`);
  const ok = problems.length === 0;
  io.print(JSON.stringify({ ok, ...light ? { mode: "light" } : {}, problems, ...warnings.length > 0 ? { warnings } : {}, new_failed, counts: { tests, new_passed: newPassed, new_failed: new_failed.length, visual_diff: visual } }));
  return ok ? 0 : 1;
}

var join10 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var isRec6 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var json4 = (text) => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return null;
  }
};
var READY = "Ready to deploy";
var NOT_YET = "Not yet";
async function sideBySide(folder, originalReport, dkReport, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  if (originalOf(io.readFile(join10(dir, ".dkod/migration.json"))) === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const problems = [];
  const original = { tests: 0, passed: 0, failed: 0 };
  const dk = { tests: 0, passed: 0, failed: 0 };
  let visual = 0;
  let restart = { original: "n/a", dk: "n/a" };
  let restartFailed = 0;
  const frozen = json4(io.readFile(freezePath(dir)));
  if (!isRec6(frozen) || typeof frozen.sha256 !== "string" || !isRec6(frozen.baseline) || !Array.isArray(frozen.baseline.tests)) {
    problems.push(".dkod/parity/freeze.json: missing. Freeze the suite (step 3) first.");
  } else {
    const record = frozen;
    const files = suiteFiles(dir, io);
    if (files.length === 0 || io.sha256(files.map((f) => join10(dir, f))) !== record.sha256) {
      problems.push("tests/parity: the suite changed after the freeze (sha256 differs). Put the frozen files back; never edit them.");
    }
    problems.push(...mapDrift(dir, record, io));
    const load = (file, label) => {
      const text = file === undefined ? null : io.readFile(file);
      const run = text === null ? null : reportTests(text);
      if (file === undefined)
        problems.push("side-by-side needs both reports: side-by-side <folder> <original report.json> <dk report.json>");
      else if (run === null)
        problems.push(`${file}: not found, or ${REPORT_REFUSAL} (the ${label} report)`);
      return run === null ? null : new Map(run.map((t) => [t.title, t]));
    };
    const onOriginal = load(originalReport, "original app");
    const onDk = load(dkReport, "dk- app");
    for (const title of record.baseline.tests) {
      if (onOriginal !== null) {
        original.tests += 1;
        if (onOriginal.get(title)?.ok === true)
          original.passed += 1;
        else {
          original.failed += 1;
          const o = onOriginal.get(title);
          problems.push(`${title}: ${o === undefined ? "not in the report" : `failed (${o.status})`} on the original app`);
        }
      }
      if (onDk !== null) {
        dk.tests += 1;
        const t = onDk.get(title);
        if (t?.ok === true)
          dk.passed += 1;
        else {
          dk.failed += 1;
          if (t !== undefined && tagsOf(title).some((tag) => tag.kind === "design"))
            visual += 1;
          problems.push(`${title}: ${t === undefined ? "not in the report" : `failed (${t.status})`} on the dk- app`);
        }
      }
    }
    const baseline = new Set(record.baseline.tests);
    const dataTests = files.filter((f) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f)).flatMap((f) => testBlocks(io.readFile(join10(dir, f)) ?? "")).filter((t) => baseline.has(t.title) && tagsOf(t.title).some((tag) => tag.kind === "data"));
    const verdict = (run, label) => {
      if (dataTests.length === 0)
        return "n/a";
      let pass = true;
      for (const t of dataTests) {
        const has = hasRestart(t.body);
        if (has && run?.get(t.title)?.ok === true)
          continue;
        pass = false;
        restartFailed += 1;
        if (!has)
          problems.push(`${t.title}: has no restart between write and read (restart: fail on the ${label})`);
      }
      return pass ? "pass" : "fail";
    };
    restart = { original: verdict(onOriginal, "original app"), dk: verdict(onDk, "dk- app") };
  }
  const map = json4(io.readFile(join10(dir, ".dkod/map/app-map.json")));
  const count = (key) => isRec6(map) && Array.isArray(map[key]) ? map[key].length : 0;
  const snapshot = json4(io.readFile(join10(dir, ".dkod/snapshot.json")));
  const dataImported = isRec6(snapshot) && snapshot.mode === "snapshot" && snapshot.imported === true;
  problems.push(...await devDrift(dir, io));
  problems.push(...await referenceDrift(dir, io));
  const runDir = flagValue(args, "--run-dir");
  let serversStopped = null;
  if (runDir !== undefined && runDir !== "") {
    const stop = await stopServers(runDir, flagValue(args, "--ports"), io);
    serversStopped = stop.ok;
    problems.push(...stop.problems);
  }
  const ok = problems.length === 0;
  io.print(JSON.stringify({
    ok,
    problems,
    report: { routes: count("routes"), flows: count("flows"), pages: count("pages"), original, dk, visual_diff: visual, data_imported: dataImported, restart, ...serversStopped === null ? {} : { servers_stopped: serversStopped } },
    counts: { tests: dk.tests, original_passed: original.passed, original_failed: original.failed, new_passed: dk.passed, new_failed: dk.failed, visual_diff: visual, restart_failed: restartFailed },
    question: { text: "The dk- app is running next to the original. Does it match, and is it ready to deploy?", options: [READY, NOT_YET] }
  }));
  return ok ? 0 : 1;
}

var DKOD_FILES_SOURCE = `// Shipped by DKOD (dkod-migrate.mjs install-files). The app's files: images, JSON, text, any asset it reads, writes
// or serves. Never a folder on disk: in prod they are in the app's own private bucket, in dev in its dev bucket.
//
//   prod  DKOD_FILES_BUCKET and AWS_REGION (the chart sets them). Credentials come from EKS Pod Identity; nothing
//         secret is in the app. Only this app's pods reach the bucket.
//   dev   DKOD_FILES_URL (dkod-db.mjs up writes it into .env.local): a local port that reaches the dev bucket.
//
// Keys are paths in the bucket, without a leading slash: "media/players/7.png". Serve a file to the browser from the
// app's own host (same origin, so the sign-in cookie goes with it) with serveFile(request, key); never hand out a
// bucket URL. It runs on Bun (Bun.S3Client); it needs no package.

export type FileInfo = { size: number; etag: string; type: string; lastModified: string };

const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif", ico: "image/x-icon",
  json: "application/json", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", csv: "text/csv; charset=utf-8", html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", xml: "application/xml", pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm",
  mp3: "audio/mpeg", wav: "audio/wav", woff: "font/woff", woff2: "font/woff2", zip: "application/zip",
};
/** The content type of a key, from its extension. */
export function contentTypeOf(key: string): string {
  const dot = key.lastIndexOf(".");
  return (dot > key.lastIndexOf("/") ? TYPES[key.slice(dot + 1).toLowerCase()] : undefined) ?? "application/octet-stream";
}

/** A key the bucket and the URL both take: no leading slash, no empty, "." or ".." part, no control character. */
export function validKey(key: string): boolean {
  if (key === "" || key.startsWith("/") || key.length > 1024 || /[\\u0000-\\u001f\\u007f\\\\]/.test(key)) return false;
  return key.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** A URL path under a prefix as a key, or null for a path that leaves it ("/media/a.png" with "/media/" is "a.png"). */
export function keyFromPath(path: string, urlPrefix: string): string | null {
  if (!path.startsWith(urlPrefix)) return null;
  let rest: string;
  try { rest = decodeURIComponent(path.slice(urlPrefix.length)); } catch { return null; }
  return validKey(rest) ? rest : null;
}

interface Store {
  head(key: string): Promise<FileInfo | null>;
  get(key: string, range?: { start: number; end: number }): Promise<Response | null>;
  put(key: string, body: Uint8Array | ArrayBuffer | string, type: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken: string; expiresAt: number };
let cached: Creds | null = null;
/** The pod's credentials from the EKS Pod Identity agent, kept until five minutes before they end. */
async function podIdentity(): Promise<Creds> {
  if (cached && cached.expiresAt - 5 * 60_000 > Date.now()) return cached;
  const uri = process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI, tokenFile = process.env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE;
  if (!uri || !tokenFile) throw new Error("dkod-files: this pod has no Pod Identity credentials (the app's files bucket is not set up)");
  const token = (await Bun.file(tokenFile).text()).trim();
  const res = await fetch(uri, { headers: { authorization: token } });
  if (!res.ok) throw new Error("dkod-files: the Pod Identity agent answered " + res.status);
  const b = (await res.json()) as { AccessKeyId?: string; SecretAccessKey?: string; Token?: string; Expiration?: string };
  if (!b.AccessKeyId || !b.SecretAccessKey || !b.Token || !b.Expiration) throw new Error("dkod-files: the Pod Identity answer is not whole");
  cached = { accessKeyId: b.AccessKeyId, secretAccessKey: b.SecretAccessKey, sessionToken: b.Token, expiresAt: Date.parse(b.Expiration) };
  return cached;
}

const missing = (err: unknown) => ["NoSuchKey", "NotFound", "ENOENT"].includes(String((err as { code?: string })?.code));

function bucketStore(bucket: string, region: string): Store {
  const client = async () => {
    const c = await podIdentity();
    return new Bun.S3Client({ accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken, region, bucket });
  };
  return {
    async head(key) {
      try {
        const s = await (await client()).file(key).stat();
        return { size: s.size, etag: s.etag, type: s.type || contentTypeOf(key), lastModified: s.lastModified.toUTCString() };
      } catch (err) { if (missing(err)) return null; throw err; }
    },
    async get(key, range) {
      const file = (await client()).file(key);
      try { return new Response((range ? file.slice(range.start, range.end + 1) : file).stream()); } catch (err) { if (missing(err)) return null; throw err; }
    },
    async put(key, body, type) { await (await client()).file(key).write(body, { type }); },
    async remove(key) { await (await client()).file(key).delete(); },
    async list(prefix) {
      const c = await client();
      const out: string[] = [];
      let after: string | undefined;
      for (;;) {
        const r = await c.list({ prefix, maxKeys: 1000, ...(after === undefined ? {} : { startAfter: after }) });
        for (const o of r.contents ?? []) out.push(o.key);
        if (r.isTruncated !== true || !r.contents?.length) return out;
        after = r.contents[r.contents.length - 1]!.key;
      }
    },
  };
}

function devStore(base: string): Store {
  const at = (key: string) => base.replace(/\\/+$/, "") + "/" + key.split("/").map(encodeURIComponent).join("/");
  return {
    async head(key) {
      const r = await fetch(at(key), { method: "HEAD" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("dkod-files: the dev files port answered " + r.status);
      return { size: Number(r.headers.get("content-length") ?? 0), etag: r.headers.get("etag") ?? "", type: r.headers.get("content-type") ?? contentTypeOf(key), lastModified: r.headers.get("last-modified") ?? "" };
    },
    async get(key, range) {
      const r = await fetch(at(key), range ? { headers: { range: "bytes=" + range.start + "-" + range.end } } : {});
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("dkod-files: the dev files port answered " + r.status);
      return r;
    },
    async put(key, body, type) {
      const r = await fetch(at(key), { method: "PUT", headers: { "content-type": type }, body });
      if (!r.ok) throw new Error("dkod-files: the dev files port answered " + r.status);
    },
    async remove(key) {
      const r = await fetch(at(key), { method: "DELETE" });
      if (!r.ok && r.status !== 404) throw new Error("dkod-files: the dev files port answered " + r.status);
    },
    async list(prefix) {
      const out: string[] = [];
      let after = "";
      for (;;) {
        const r = await fetch(base.replace(/\\/+$/, "") + "/?list&prefix=" + encodeURIComponent(prefix) + (after ? "&after=" + encodeURIComponent(after) : ""));
        if (!r.ok) throw new Error("dkod-files: the dev files port answered " + r.status);
        const b = (await r.json()) as { keys: { key: string }[]; truncated: boolean };
        for (const k of b.keys) out.push(k.key);
        if (!b.truncated || b.keys.length === 0) return out;
        after = b.keys[b.keys.length - 1]!.key;
      }
    },
  };
}

// Under bun test (NODE_ENV=test) the dev port is off, even when .env.local names it: Bun loads .env.local for tests
// too, and an app's tests must never reach the dev bucket. A test that needs it sets DKOD_FILES_IN_TESTS=1.
function devUrl(): string | undefined {
  if (process.env.NODE_ENV === "test" && process.env.DKOD_FILES_IN_TESTS !== "1") return undefined;
  return process.env.DKOD_FILES_URL || undefined;
}

/** True when the app has its files: the bucket in prod, the dev port in dev. Switch a feature on files with this,
 * never by reading DKOD_FILES_URL or DKOD_FILES_BUCKET yourself. */
export function filesOn(): boolean {
  return !!(process.env.DKOD_FILES_BUCKET || devUrl());
}

let store: Store | null = null;
function files(): Store {
  if (store) return store;
  const bucket = process.env.DKOD_FILES_BUCKET, dev = devUrl();
  if (bucket) store = bucketStore(bucket, process.env.AWS_REGION || "us-east-1");
  else if (dev) store = devStore(dev);
  else throw new Error("dkod-files: no DKOD_FILES_BUCKET (prod) and no DKOD_FILES_URL (dev). In dev, run dkod-db.mjs up and load .env.local.");
  return store;
}

const check = (key: string) => { if (!validKey(key)) throw new Error("dkod-files: not a file key: " + JSON.stringify(key)); };

/** The file's facts, or null when it is not there. */
export async function statFile(key: string): Promise<FileInfo | null> { check(key); return files().head(key); }
/** True when the file is there. */
export async function fileExists(key: string): Promise<boolean> { return (await statFile(key)) !== null; }
/** The file's bytes, or null when it is not there. */
export async function readFile(key: string): Promise<Uint8Array | null> {
  check(key);
  const r = await files().get(key);
  return r === null ? null : new Uint8Array(await r.arrayBuffer());
}
/** The file as text (UTF-8), or null. */
export async function readText(key: string): Promise<string | null> {
  const b = await readFile(key);
  return b === null ? null : new TextDecoder().decode(b);
}
/** The file as JSON, or null when it is not there. */
export async function readJson<T = unknown>(key: string): Promise<T | null> {
  const t = await readText(key);
  return t === null ? null : (JSON.parse(t) as T);
}
/** Writes the file (replacing it). The type comes from the key's extension unless given. */
export async function writeFile(key: string, body: Uint8Array | ArrayBuffer | string, type?: string): Promise<void> {
  check(key);
  await files().put(key, body, type ?? contentTypeOf(key));
}
/** Writes a value as JSON. */
export async function writeJson(key: string, value: unknown): Promise<void> { await writeFile(key, JSON.stringify(value, null, 2), "application/json"); }
/** Deletes the file. The bucket keeps old versions for 30 days. */
export async function deleteFile(key: string): Promise<void> { check(key); await files().remove(key); }
/** Every key under the prefix ("media/"), sorted as the bucket lists them. */
export async function listFiles(prefix = ""): Promise<string[]> { return files().list(prefix); }

/**
 * Serves one file to the browser: the right type, ETag and If-None-Match (304), private caching (the app is behind
 * sign-in: no shared cache may keep it), one byte range (video), 404 when it is not there. GET and HEAD only.
 */
export async function serveFile(req: Request, key: string): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (!validKey(key)) return new Response("Not found", { status: 404 });
  const info = await files().head(key);
  if (info === null) return new Response("Not found", { status: 404 });
  const headers: Record<string, string> = { "content-type": contentTypeOf(key) === "application/octet-stream" ? info.type : contentTypeOf(key), "cache-control": "private, max-age=3600", "accept-ranges": "bytes", "x-content-type-options": "nosniff" };
  if (info.etag) headers.etag = info.etag.startsWith('"') || info.etag.startsWith("W/") ? info.etag : '"' + info.etag + '"';
  if (info.lastModified) headers["last-modified"] = info.lastModified;
  const inm = req.headers.get("if-none-match");
  if (inm && headers.etag && inm.split(",").map((s) => s.trim()).includes(headers.etag)) return new Response(null, { status: 304, headers });
  const m = /^bytes=(\\d+)-(\\d*)$/.exec((req.headers.get("range") ?? "").trim());
  if (m) {
    const start = Number(m[1]), end = m[2] === "" ? info.size - 1 : Math.min(Number(m[2]), info.size - 1);
    if (start > end || start >= info.size) return new Response(null, { status: 416, headers: { "content-range": "bytes */" + info.size } });
    headers["content-range"] = "bytes " + start + "-" + end + "/" + info.size;
    headers["content-length"] = String(end - start + 1);
    if (req.method === "HEAD") return new Response(null, { status: 206, headers });
    const part = await files().get(key, { start, end });
    return part === null ? new Response("Not found", { status: 404 }) : new Response(part.body, { status: 206, headers });
  }
  headers["content-length"] = String(info.size);
  if (req.method === "HEAD") return new Response(null, { status: 200, headers });
  const body = await files().get(key);
  return body === null ? new Response("Not found", { status: 404 }) : new Response(body.body, { status: 200, headers });
}
`;

import { resolve as resolve2 } from "node:path";
var base3 = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
var parent = (p) => {
  const s = p.replace(/[\\/]+$/, "");
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return i <= 0 ? "/" : s.slice(0, i);
};
var join11 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var ARCHIVE_SUFFIX = "-archive";
function recordedOriginal(dk, original, io) {
  try {
    const recorded = JSON.parse(io.readFile(join11(dk, ".dkod/files.json")) ?? "null")?.original;
    if (typeof recorded !== "string" || recorded === "")
      return false;
    const key = (p) => process.platform === "win32" ? resolve2(p).toLowerCase() : resolve2(p);
    return [recorded, io.realpath(recorded)].some((p) => p !== null && key(p) === key(original));
  } catch {
    return false;
  }
}
function switchRefusal(dk, original, io) {
  const name = base3(original);
  const dkName = base3(dk);
  const byName = dkName.toLowerCase() !== name.toLowerCase() && dkName.toLowerCase().endsWith(name.toLowerCase()) && dkName.length !== name.length;
  if (name === "" || dk === original || !byName && !recordedOriginal(dk, original, io)) {
    return `${dk} is not the dk- folder of ${original}: its name must be the prefix (dk-) and then ${name}, or its .dkod/files.json (step 4b) must name ${original} as the original.`;
  }
  if (parent(dk) !== parent(original))
    return `${dk} and ${original} are not in the same folder, so nothing was renamed.`;
  if (io.readFile(join11(dk, ".dkod/migration.json")) !== null) {
    return `The migration is still open in ${dk} (.dkod/migration.json is there). Report the step shipped and run dkod-migrate.mjs clean ${dk} first.`;
  }
  if (io.realpath(join11(parent(original), `${name}${ARCHIVE_SUFFIX}`)) !== null) {
    return `${join11(parent(original), `${name}${ARCHIVE_SUFFIX}`)} is already there, so nothing was renamed. Ask the builder what to do with it; never delete it.`;
  }
  return null;
}
function switchFolders(dkFolder, originalFolder, io) {
  if (!dkFolder || !originalFolder) {
    io.print("dkod-migrate: switch needs the dk- app's folder and the original folder.");
    return 2;
  }
  if (io.rename === undefined) {
    io.print("dkod-migrate: this computer cannot rename folders here.");
    return 1;
  }
  const dk = io.realpath(dkFolder);
  const original = io.realpath(originalFolder);
  const archive = join11(parent(originalFolder), `${base3(originalFolder)}${ARCHIVE_SUFFIX}`);
  if (dk === null && original !== null && io.realpath(archive) !== null) {
    io.print(JSON.stringify({ ok: true, mode: "switch", already: true, folder: original, archive: io.realpath(archive) }));
    return 0;
  }
  if (dk === null) {
    io.print(`dkod-migrate: ${dkFolder} is not there, so nothing was renamed.`);
    return 1;
  }
  if (original === null) {
    io.print(`dkod-migrate: ${originalFolder} is not there, so nothing was renamed.`);
    return 1;
  }
  const refusal = switchRefusal(dk, original, io);
  if (refusal !== null) {
    io.print(`dkod-migrate: ${refusal}`);
    return 1;
  }
  const here = io.realpath(io.cwd) ?? io.cwd;
  if (here === dk || here.startsWith(dk) && ["/", "\\"].includes(here.slice(dk.length, dk.length + 1))) {
    io.print(JSON.stringify({ ok: false, mode: "switch", cd_first: parent(dk), message: `This shell stands in ${dk}, which the switch renames. Run \`cd ${parent(dk)}\` as a command on its own, then run the switch again. Nothing was renamed.` }));
    return 3;
  }
  const archived = join11(parent(original), `${base3(original)}${ARCHIVE_SUFFIX}`);
  io.rename(original, archived);
  try {
    io.rename(dk, original);
  } catch (e) {
    io.rename(archived, original);
    throw e;
  }
  io.print(JSON.stringify({ ok: true, mode: "switch", folder: original, archive: archived }));
  return 0;
}

import { join as join12, resolve as resolve3, relative, sep, isAbsolute } from "node:path";
var ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local"];
var ENV_KEY = /(^|_)(DIR|PATH|ROOT|FOLDER|DIRECTORY)$/;
var PATHLIKE = /^(\/|~\/|\.\.?\/)/;
var SKIP2 = ["node_modules", ".git", ".dkod", ".worktrees", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", "dist", "build", "coverage", "__pycache__", ".venv", "venv", ".pytest_cache"];
var NOT_FILES = /(^|\/)(node_modules|\.git|\.dkod|\.worktrees|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.parcel-cache|dist|build|out|coverage|__pycache__|\.venv|venv|env|\.pytest_cache|\.mypy_cache|\.idea|\.vscode|\.cursor|\.claude|tmp|temp|logs?|\.DS_Store|graft|\.vercel|\.netlify|\.terraform|target)(\/|$)/i;
var CODE2 = /\.(m?[jt]sx?|cjs|py|go|rb|php)$/;
function envPaths(original, io) {
  const out = [];
  const seen = new Set;
  for (const name of ENV_FILES) {
    const text = io.readFile(join12(original, name));
    if (text === null)
      continue;
    for (const line of text.split(`
`)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!m)
        continue;
      const key = m[1];
      const value = m[2].trim().replace(/\s+#.*$/, "").replace(/^(['"])(.*)\1$/, "$2").trim();
      if (value === "" || seen.has(key))
        continue;
      if (!ENV_KEY.test(key.toUpperCase()) && !PATHLIKE.test(value))
        continue;
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value))
        continue;
      seen.add(key);
      out.push({ key, value });
    }
  }
  return out;
}
var JUNK_FILE = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$/;
var DB_FILE = /(\.(db|db3|sqlite3?)|-(shm|wal|journal))$/i;
var SQLITE_HEADER = "SQLite format 3\x00";
var DB_NOTE = "Database files are never put in the files bucket: the app's data moves through the Postgres import (steps 2 and 4).";
var isDbFile = (full, io) => DB_FILE.test(full) || io.head?.(full, SQLITE_HEADER.length) === SQLITE_HEADER;
var appFiles = (dir, io) => io.walk(dir, SKIP2).filter((p) => !JUNK_FILE.test(p) && !isDbFile(join12(dir, p), io));
function stats(dir, io) {
  const all = io.walk(dir, SKIP2).filter((p) => !JUNK_FILE.test(p));
  const excluded = all.filter((p) => isDbFile(join12(dir, p), io)).sort();
  const paths = all.filter((p) => !excluded.includes(p));
  const counts = new Map;
  let bytes = 0;
  for (const p of paths) {
    bytes += io.size?.(join12(dir, p)) ?? 0;
    const dot = p.lastIndexOf(".");
    const ext = dot > p.lastIndexOf("/") ? p.slice(dot + 1).toLowerCase() : "(none)";
    counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }
  const types = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8));
  return { files: paths.length, bytes, types, excluded };
}
function urlPrefixes(original, io) {
  const out = new Set;
  for (const p of io.walk(original, SKIP2)) {
    if (!CODE2.test(p) || /(^|\/)(tests?|__tests__)\//.test(p) || /\.(test|spec)\.[a-z]+$/.test(p))
      continue;
    const text = io.readFile(join12(original, p));
    if (text === null)
      continue;
    for (const m of text.matchAll(/["'`]\/([A-Za-z0-9_-]+)\/(?:\*|["'`]|\$\{|:)/g))
      out.add(m[1]);
  }
  return out;
}
function movedFolder(named, root, io) {
  const parts = named.split(/[\\/]/).filter(Boolean);
  const bases = [root, resolve3(root, ".."), resolve3(root, "../..")];
  for (let i = 0;i <= parts.length - 2; i++) {
    const tail = parts.slice(i).join("/");
    for (const base of bases) {
      const real = io.realpath(join12(base, tail));
      if (real !== null && io.walk(real, SKIP2).length > 0)
        return real;
    }
  }
  return null;
}
var within = (inner, outer) => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);
var toPosix = (p) => p.split(sep).join("/");
var baseName2 = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? "files";
async function findFileGroups(original, io, notFound, given = {}, excluded) {
  const root = io.realpath(original) ?? original;
  const found = [];
  const home = (io.env?.("HOME") ?? "").replace(/\/+$/, "");
  const named = envPaths(root, io).filter((e) => given[e.key] === undefined);
  for (const [key, value] of Object.entries(given))
    named.push({ key, value });
  for (const { key, value } of named) {
    const raw = value.startsWith("~/") && home !== "" ? join12(home, value.slice(2)) : value;
    const target = isAbsolute(raw) ? raw : resolve3(root, raw);
    let real = io.realpath(target);
    let movedFrom = null;
    if (real === null) {
      real = movedFolder(target, root, io);
      if (real === null) {
        if (raw.split(/[\\/]/).filter(Boolean).length >= 2)
          notFound?.push({ env: key, path: target });
        continue;
      }
      movedFrom = target;
    }
    if (real === "/" || within(root, real) || NOT_FILES.test(toPosix(real)))
      continue;
    if (io.walk(real, SKIP2).length === 0)
      continue;
    if (found.some((g) => g.source === real))
      continue;
    found.push({ env: key, reason: "env", source: real, movedFrom });
  }
  if (io.readFile(join12(root, ".git/HEAD")) !== null || io.realpath(join12(root, ".git")) !== null) {
    const res = await io.run("git", ["-C", root, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "--no-empty-directory"], {}, root);
    if (res.status === 0) {
      for (const line of res.stdout.split(`
`)) {
        const rel = line.trim().replace(/\/+$/, "");
        if (rel === "" || !line.trim().endsWith("/") || NOT_FILES.test(rel) || rel.split("/").some((part) => part.startsWith(".")))
          continue;
        const real = io.realpath(join12(root, rel));
        if (real === null || found.some((g) => within(real, g.source)))
          continue;
        if (io.walk(real, SKIP2).length === 0)
          continue;
        found.push({ env: null, reason: "ignored", source: real });
      }
    }
  }
  const served = urlPrefixes(root, io);
  found.sort((a, b) => a.source.length - b.source.length || a.source.localeCompare(b.source));
  const groups = [];
  const usedPrefixes = new Set;
  for (const f of found) {
    const outer = groups.find((g) => g.inside === null && within(f.source, g.source) && g.source !== f.source);
    const name = baseName2(f.source);
    const url = [...served].find((s) => s.toLowerCase() === name.toLowerCase()) ?? null;
    let key;
    if (outer)
      key = `${outer.key_prefix}${toPosix(relative(outer.source, f.source))}/`;
    else {
      key = `${name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}/`;
      for (let i = 2;usedPrefixes.has(key); i++)
        key = `${name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}-${i}/`;
    }
    const st = stats(f.source, io);
    for (const p of st.excluded) {
      const full = join12(f.source, p);
      const path = within(full, root) ? toPosix(relative(root, full)) : full;
      if (!excluded?.some((e) => e.path === path))
        excluded?.push({ path, bytes: io.size?.(full) ?? 0 });
    }
    if (st.files === 0)
      continue;
    if (!outer)
      usedPrefixes.add(key);
    groups.push({ env: f.env, reason: f.reason, source: f.source, moved_from: f.movedFrom ?? null, key_prefix: key, url_prefix: url === null ? null : `/${url}/`, inside: outer ? outer.env ?? outer.key_prefix : null, ...st });
  }
  for (const p of io.walk(root, SKIP2)) {
    if (JUNK_FILE.test(p) || !isDbFile(join12(root, p), io))
      continue;
    const path = toPosix(p);
    if (!excluded?.some((e) => e.path === path))
      excluded?.push({ path, bytes: io.size?.(join12(root, p)) ?? 0 });
  }
  excluded?.sort((a, b) => a.path.localeCompare(b.path));
  return groups;
}
async function dbScan(url, pattern, flags, io, cwd) {
  const env = { ...PG_TIMEOUT, PGSSLMODE: "disable" };
  const psql = ["-w", "-X", "-q", "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1", "--dbname", url];
  const tables = await io.run("psql", [...psql, "-c", "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1"], env, cwd);
  if (tables.status !== 0)
    return { error: isNoPassword(tables.stderr) ? "the Dev database refused this login" : "the Dev database could not be read" };
  const names = tables.stdout.split(`
`).map((l) => l.trim()).filter(Boolean);
  const lines = [];
  for (const name of names) {
    const sql = `SELECT DISTINCT array_to_string(m, E'\\t') FROM ${quoteIdent(name)} t, regexp_matches(row_to_json(t)::text, '${pattern.replace(/'/g, "''")}', '${flags}') m`;
    const res = await io.run("psql", [...psql, "-c", sql], env, cwd);
    if (res.status !== 0)
      continue;
    lines.push(...res.stdout.split(`
`).filter(Boolean));
  }
  return { lines };
}
var decoded = (path) => {
  let clean = path;
  try {
    clean = decodeURIComponent(path);
  } catch {}
  return clean.replace(/\\\//g, "/");
};
async function dbLinks(url, prefixes, io, cwd) {
  const pattern = `/(${prefixes.map((p) => p.replace(/[^A-Za-z0-9_-]/g, "")).join("|")})/([^"'\\s?#)<>\\\\]+)`;
  const read = await dbScan(url, pattern, "g", io, cwd);
  if ("error" in read)
    return read;
  const links = new Map;
  for (const line of read.lines) {
    const [prefix, path] = line.split("\t");
    if (!prefix || !path)
      continue;
    if (!links.has(prefix))
      links.set(prefix, new Set);
    links.get(prefix).add(decoded(path));
  }
  return { links };
}
async function dbNames(url, groups, original, io, cwd) {
  const have = new Set;
  const exts = new Set;
  for (const g of groups) {
    for (const p of appFiles(g.source, io)) {
      have.add(p);
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(p)?.[1];
      if (ext)
        exts.add(ext.toLowerCase());
    }
  }
  const bases = [...new Set(groups.map((g) => baseName2(g.source).replace(/[^A-Za-z0-9_-]/g, "")).filter(Boolean))];
  const parts = [...bases.length > 0 ? [`(?:${bases.join("|")})/[^"'\\s?#)<>\\\\]+`] : [], ...exts.size > 0 ? [`[A-Za-z0-9._~:/-]+\\.(?:${[...exts].join("|")})(?![A-Za-z0-9])`] : []];
  if (parts.length === 0)
    return { links: 0, missing: [] };
  const read = await dbScan(url, `(${parts.join("|")})`, "gi", io, cwd);
  if ("error" in read)
    return read;
  const names = new Set(read.lines.map(decoded).filter((n) => !n.includes("://")));
  const tails = (n) => {
    const s = n.split("/").filter(Boolean);
    return s.map((_, i) => s.slice(i).join("/"));
  };
  const own = (t) => io.realpath(join12(original, t)) !== null || io.realpath(join12(original, "public", t)) !== null;
  let links = 0;
  const missing = [];
  for (const n of names) {
    const t = tails(n);
    if (t.length === 0 || t.some(own) && !t.some((x) => have.has(x)))
      continue;
    links++;
    if (!t.some((x) => have.has(x)))
      missing.push(n);
  }
  return { links, missing };
}
async function switchedOriginal(dir, io) {
  const here = io.realpath(dir);
  if (here === null)
    return null;
  const archive = io.realpath(`${resolve3(here, "..")}${sep}${baseName2(here)}-archive`);
  if (archive === null)
    return null;
  if (io.readFile(join12(archive, "package.json")) !== null)
    return archive;
  const res = await io.run("find", [archive, "-mindepth", "2", "-maxdepth", "2", "-name", "package.json", "-type", "f"], {}, archive);
  if (res.status !== 0)
    return null;
  const apps = res.stdout.split(`
`).map((l) => l.trim()).filter(Boolean).map((p) => resolve3(p, ".."));
  return apps.length === 1 ? apps[0] : null;
}
async function filesCommand(folder, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  const record = io.readFile(join12(dir, ".dkod/migration.json"));
  let original = null;
  try {
    const parsed = JSON.parse(record ?? "null");
    original = typeof parsed?.original === "string" && parsed.original !== "" ? parsed.original : null;
  } catch {
    original = null;
  }
  if (original === null)
    original = await switchedOriginal(dir, io);
  if (original === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder, and no <name>-archive beside it. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const given = {};
  for (let i = 0;i < args.length; i++) {
    if (args[i] !== "--dir")
      continue;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(args[i + 1] ?? "");
    if (!m) {
      io.print("dkod-migrate: --dir takes NAME=<folder>, the env name and where its folder is now.");
      return 2;
    }
    given[m[1]] = m[2];
    i++;
  }
  const notFound = [];
  const excluded = [];
  const groups = await findFileGroups(original, io, notFound, given, excluded);
  const upload = groups.filter((g) => g.inside === null).map((g) => ({ from: g.source, prefix: g.key_prefix }));
  const bucket = groups.length > 0 || notFound.length > 0;
  const report = {
    ok: true,
    original,
    groups,
    upload,
    db_refs: { checked: false, links: 0, missing: [], missing_count: 0 },
    not_found: notFound,
    step_4b: bucket ? "bucket" : "skip",
    say: bucket ? "Step 4b: bucket. These files go into the app's own private files bucket: run install-files and route the folders through src/dkod-files.ts." : "Step 4b: skip. The original has no uploads or other files outside its code (database files such as data/app.db are data, brought by step 4). There is nothing to seed and no bucket to use.",
    excluded: { database: excluded }
  };
  if (excluded.length > 0)
    report.database_note = DB_NOTE;
  const served = groups.filter((g) => g.url_prefix !== null);
  const named = groups.filter((g) => g.url_prefix === null && g.inside === null);
  const dbUrl = (io.readFile(join12(dir, ".env.local")) ?? "").split(`
`).map((l) => /^\s*(?:export\s+)?DATABASE_URL\s*=\s*["']?([^"'\s]+)/.exec(l)?.[1]).find(Boolean);
  if (groups.length === 0)
    report.db_refs.note = "no file group, so the data's links were not read";
  else if (!dbUrl)
    report.db_refs.note = "no DATABASE_URL in .env.local: run `dkod-db.mjs up` first to check the data's links";
  else if (!io.hasTool("psql"))
    report.db_refs.note = "psql is not on PATH, so the data's links were not read";
  else {
    const missing = [];
    let error = null;
    if (served.length > 0) {
      const read = await dbLinks(dbUrl, served.map((g) => g.url_prefix.replace(/\//g, "")), io, dir);
      if ("error" in read)
        error = read.error;
      else {
        for (const g of served) {
          const linked = read.links.get(g.url_prefix.replace(/\//g, "")) ?? new Set;
          report.db_refs.links += linked.size;
          const have = new Set(io.walk(g.source, SKIP2));
          for (const p of linked)
            if (!have.has(p))
              missing.push(`${g.url_prefix}${p}`);
        }
      }
    }
    if (error === null && named.length > 0) {
      const read = await dbNames(dbUrl, named, io.realpath(original) ?? original, io, dir);
      if ("error" in read)
        error = read.error;
      else {
        report.db_refs.links += read.links;
        missing.push(...read.missing);
      }
    }
    if (error !== null)
      report.db_refs.note = `${error}, so the data's links were not read`;
    else {
      report.db_refs.checked = true;
      missing.sort();
      report.db_refs.missing_count = missing.length;
      report.db_refs.missing = missing.slice(0, 50);
      if (missing.length > 0)
        report.ok = false;
    }
  }
  if (notFound.length > 0)
    report.ok = false;
  io.writeFile(join12(dir, ".dkod/files.json"), `${JSON.stringify(report, null, 2)}
`);
  if (excluded.length > 0)
    io.print(`${DB_NOTE} Left out: ${excluded.map((e) => e.path).join(", ")}.`);
  io.print(JSON.stringify(report));
  return report.ok ? 0 : 1;
}

import { createHash as createHash4 } from "node:crypto";
import * as nodePath from "node:path";
var MIGRATION_STACK_DEFAULTS = {
  folderPrefix: "dk-",
  denyDependencies: ["express", "sqlite3", "better-sqlite3", "mongoose", "mysql2", "prisma", "npm"],
  packageManager: "bun",
  databaseEngine: "postgres"
};
function check(use, params = {}, extra = {}) {
  return { use, with: params, message: extra.message ?? null, level: extra.level ?? null };
}
var has = (h, ...words) => words.some((w) => {
  let at = h.indexOf(w);
  while (at !== -1) {
    if (at === 0 || !/[a-z0-9]/.test(h[at - 1]))
      return true;
    at = h.indexOf(w, at + 1);
  }
  return false;
});
var RECOGNISERS = [
  {
    id: "pinned-base-images",
    label: "Base images pinned by digest",
    test: (h) => has(h, "digest") && has(h, "from", "base image"),
    checks: [check("dockerfile.from_digest", { exclude: ["Dockerfile.dev"] }, { message: "Pin the base image by digest: FROM image:tag@sha256:<digest>" })]
  },
  {
    id: "no-moving-tags",
    label: "No moving image tags",
    test: (h) => has(h, "tag") && has(h, "latest", "floating", "moves", "moving"),
    checks: [
      check("image.no_moving_tag", { tags: ["latest", "main", "master", "stable", "edge", "nightly"], exclude: ["docker-compose*.y*ml", "compose*.y*ml", "Dockerfile.dev"] }, { message: "Use a fixed image version or a digest, never a tag that moves" })
    ]
  },
  {
    id: "non-root",
    label: "Non-root containers",
    test: (h) => has(h, "non-root", "nonroot", "runasnonroot", "as root"),
    checks: [
      check("dockerfile.numeric_user", { exclude: ["Dockerfile.dev"] }, { message: "Run the image as a numeric non-root user: USER 10001" }),
      check("k8s.security_context", {}, { message: "Run as non-root, drop ALL capabilities, read-only root filesystem, no privileged mode" })
    ]
  },
  {
    id: "probes",
    label: "Health probes",
    test: (h) => has(h, "probe", "liveness", "readiness"),
    checks: [check("k8s.probes", { require: ["readinessProbe", "livenessProbe", "startupProbe"] }, { message: "Long-running workloads need readiness, liveness and startup probes" })]
  },
  {
    id: "resources",
    label: "Resource requests and limits",
    test: (h) => has(h, "requests") && has(h, "memory") || has(h, "resource limit", "memory limit"),
    checks: [check("k8s.resources", {}, { message: "Declare requests.cpu, requests.memory and limits.memory" })]
  },
  {
    id: "rbac",
    label: "Least-privilege RBAC",
    test: (h) => has(h, "rbac", "wildcard", "cluster-admin", "least privilege", "least-privilege"),
    checks: [check("k8s.rbac_no_wildcards", {}, { message: 'Name each permission; no "*" and no cluster-admin' })]
  },
  {
    id: "secrets",
    label: "No secret values in code",
    test: (h) => has(h, "secret value", "plaintext secret", "plain text secret", "hardcoded secret", "hard-coded secret", "secret in code"),
    checks: [check("secrets.none", {}, { message: "Never write a secret value; read it by name at run time" })]
  },
  {
    id: "tls",
    label: "TLS with verification",
    test: (h) => has(h, "tls", "https", "certificate verification"),
    checks: [check("tls.no_insecure", {}, { message: "Use TLS with certificate checks on; plain HTTP only to loopback" })]
  },
  {
    id: "structured-logs",
    label: "Structured JSON logs",
    test: (h) => has(h, "log") && has(h, "json"),
    checks: [
      check("content.forbid", { pattern: "\\bconsole\\.(?:log|info|debug)\\(", paths: ["*.{ts,tsx,js,jsx,mjs,cjs}"], exclude: ["**/test/**", "**/tests/**", "*.test.*", "*.spec.*", "**/scripts/**"] }, { message: "Log through the JSON logger, not console.log.", level: "warn" })
    ]
  },
  {
    id: "semver",
    label: "Semantic versions",
    test: (h) => has(h, "major.minor.patch", "semver", "semantic version"),
    checks: [check("version.semver", {}, { message: "Version every artifact as MAJOR.MINOR.PATCH" })]
  },
  {
    id: "conventional-commits",
    label: "Conventional commits",
    test: (h) => has(h, "commit") && has(h, "conventional", "type(scope)"),
    checks: [check("commit.conventional", { types: ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"] }, { message: "Write the commit subject as type(scope): summary" })]
  },
  {
    id: "owner",
    label: "Every service has an owner",
    test: (h) => has(h, "owner", "owning team", "ownership"),
    checks: [check("k8s.labels", { required: ["app.dkod.ai/owner"] }, { message: "Every deployed workload names its owner", level: "warn" })]
  },
  {
    id: "package-manager",
    label: "bun is the only package manager",
    test: (h) => has(h, "bun") && has(h, "npm", "yarn", "pnpm", "package manager", "package step"),
    checks: [
      check("content.forbid", { pattern: "\\S", paths: ["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"] }, { message: "Use bun: delete this lockfile; bun keeps bun.lock" }),
      check("content.forbid", {
        pattern: "^[^#]*(?:^|[\\s;&|(\"'`=])(?:npm|npx|yarn|pnpm)(?:\\s|$)",
        paths: ["Dockerfile*", "*.Dockerfile", "Containerfile*", ".github/workflows/*.y*ml", ".gitlab-ci.y*ml", "package.json", "Makefile", "*.sh"]
      }, { message: "Use bun, bunx and bun run here, not npm, npx, yarn or pnpm" }),
      check("content.forbid", { pattern: "^\\s*FROM.*[\\s/]node[:@]", flags: "i", paths: ["Dockerfile*", "*.Dockerfile", "Containerfile*"] }, { message: "Build from the official oven/bun image, not node" })
    ]
  },
  {
    id: "migration-stack",
    label: "A dk- app uses only the stack in migration.yaml",
    test: (h) => has(h, "dk-") && has(h, "stack", "migration.yaml"),
    checks: [
      check("migration.stack", migrationStackParams(MIGRATION_STACK_DEFAULTS), {
        message: "Use only the stack in migration.yaml: no denied dependency, the stack's database and package manager, no file database"
      })
    ]
  }
];
var PREFLIGHT_RULE_IDS = [
  "bind-loopback",
  "start-download",
  "start-writes",
  "second-process",
  "fk-target",
  "sqlite-wal",
  "template-page",
  "dockerfile-policy",
  "probe-paths",
  "two-app-keys",
  "files-database"
];

var join13 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var PREFLIGHT_FILE = ".dkod/preflight.json";
var PREFLIGHT_FIX = {
  "bind-loopback": "Listen on 0.0.0.0 (or on HOST, which the Dockerfile sets to 0.0.0.0). A server on 127.0.0.1 or localhost never answers the pod's probes.",
  "start-download": "Install and build in the Dockerfile, not at start. The container's root file system is read only, so npx, bunx, an install or a download at start fails.",
  "start-writes": "Build in the Dockerfile and write only under /tmp at start. The container's root file system is read only.",
  "second-process": "Run one process per container. Start only the server; move a worker or a second server to its own app or into the server's own code.",
  "fk-target": "Point every foreign key at a primary key or a unique column. When two tables point at each other, make one constraint DEFERRABLE INITIALLY DEFERRED, or the data import fails.",
  "sqlite-wal": "Do not ship a SQLite file. The app's data goes to its database; the snapshot copies the original's data, with its -wal file folded in.",
  "template-page": "Replace the template's sample page (src/web/main.tsx) with the original app's pages before you deploy.",
  "dockerfile-policy": "Pin every FROM by digest (image:tag@sha256:...) and set USER to a number (USER 10001). An unchanged template Dockerfile only warns: deploy pins FROM digests in a Dockerfile it wrote again, so do not edit it.",
  "probe-paths": "Answer GET /healthz (the process is up) and GET /readyz (it can serve), with no sign-in, fast. Without them the pod gets no HTTP probes and is never Ready.",
  "two-app-keys": "Use one app key. The dk- folder is named after the app key in .dkod/migration.json; rename nothing by hand, and ask the builder before you go on.",
  "files-database": "Never put a database file in the files bucket: the app's data moves through the Postgres import. Run `node <migrate> files <folder>` again, which leaves database files out, and never add a database folder to `upload` by hand."
};
function overridesOf(raw) {
  const inner = typeof raw === "object" && raw !== null && "structuredContent" in raw ? raw.structuredContent : raw;
  const map = typeof inner === "object" && inner !== null && "rules" in inner ? inner.rules : inner;
  const out = {};
  if (typeof map !== "object" || map === null || Array.isArray(map))
    return out;
  for (const [id, value] of Object.entries(map)) {
    if (!PREFLIGHT_RULE_IDS.includes(id) || typeof value !== "object" || value === null)
      continue;
    const v = value;
    out[id] = {
      ...v.off === true ? { off: true } : {},
      ...typeof v.text === "string" && v.text.trim() !== "" ? { text: v.text.slice(0, 600) } : {}
    };
  }
  return out;
}
var SKIP3 = ["node_modules", ".git", "dist", "build", ".next", ".dkod", "coverage", ".turbo", ".cache", ".venv", "venv", "__pycache__", ".tox", ".mypy_cache", ".ruff_cache", ".pytest_cache"];
var SOURCE4 = /\.(?:[cm]?[jt]sx?|py|go|rb)$/i;
var SQL = /\.sql$/i;
var DB_FILE2 = /\.(?:db|sqlite3?)$/i;
var MAX_FILES2 = 4000;
var MAX_BYTES = 512 * 1024;
function at(text, re) {
  const lines = text.split(`
`);
  for (let i = 0;i < lines.length; i++)
    if (re.test(lines[i]))
      return i + 1;
  return null;
}
function startCommands(f) {
  const out = [];
  const pkg = f.read("package.json");
  if (pkg !== null) {
    try {
      const scripts = JSON.parse(pkg).scripts ?? {};
      const start = scripts.start;
      if (typeof start === "string") {
        out.push({ file: "package.json", text: start });
        for (const m of start.matchAll(/\b(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?([A-Za-z0-9:_-]+)/g)) {
          const next = scripts[m[1]];
          if (m[1] !== "start" && typeof next === "string")
            out.push({ file: "package.json", text: next });
        }
      }
    } catch {}
  }
  for (const name of ["start.sh", "entrypoint.sh", "docker-entrypoint.sh", "scripts/start.sh"]) {
    const text = f.read(name);
    if (text !== null)
      out.push({ file: name, text });
  }
  const docker = f.read("Dockerfile");
  if (docker !== null) {
    for (const line of docker.split(`
`))
      if (/^\s*(?:CMD|ENTRYPOINT)\b/i.test(line))
        out.push({ file: "Dockerfile", text: line });
  }
  return out;
}
var DOWNLOAD = /(?:^|[\s;&|("'`])(?:npx|bunx|pnpx|(?:pnpm|yarn)\s+dlx|npm\s+(?:exec|install|i|ci)|bun\s+(?:install|add|x)|yarn\s+(?:install|add)|pnpm\s+(?:install|add)|pip3?\s+install|curl|wget|apk\s+add|apt(?:-get)?\s+install)(?=\s|$|["'`;)])/;
var BUILD_AT_START = /(?:^|[\s;&|(])(?:(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?build|next\s+build|vite\s+build|tsc(?:\s|$)|prisma\s+generate)/;
var WRITE_AT_START = /(?:^|[\s;&|(])(?:mkdir|touch|cp|mv|tee|chmod|chown)\s+(?:-\S+\s+)*(?!-|\/tmp\b|\/dev\b|"\$TMPDIR|\$TMPDIR)\S/;
var REDIRECT = /(?:^|[^0-9&>])>{1,2}\s*(?!\/tmp\b|\/dev\b|&)[^\s&|;]+/;
var BACKGROUND = /(?:^|[^&|>])&(?!&|>)\s*(?:$|[;\n]|\w)/m;
function startRules(f) {
  const out = [];
  for (const c of startCommands(f)) {
    const text = c.text.split(`
`).filter((l) => !/^\s*#/.test(l)).join(`
`);
    if (DOWNLOAD.test(text))
      out.push(finding("start-download", c.file, at(c.text, DOWNLOAD), "The start command downloads or installs a package."));
    if (BUILD_AT_START.test(text))
      out.push(finding("start-writes", c.file, at(c.text, BUILD_AT_START), "The start command runs a build, which writes files."));
    else if (WRITE_AT_START.test(text) || REDIRECT.test(text.replace(/\d?>&\d/g, "")))
      out.push(finding("start-writes", c.file, null, "The start command writes a file outside /tmp."));
    if (BACKGROUND.test(text.replace(/&&/g, "").replace(/\d?>&\d/g, "").replace(/&>/g, ""))) {
      out.push(finding("second-process", c.file, null, "The start command runs a process in the background with &."));
    }
  }
  return out;
}
var SERVES = /\b(?:listen|serve)\s*\(|Bun\.serve\b|\bapp\.run\s*\(|uvicorn|createServer\s*\(/;
var LOOPBACK_LITERAL = /(?:\b(?:host|hostname)\s*[:=]\s*["'](?:127\.0\.0\.1|localhost)["']|\blisten\s*\([^)\n]{0,80}["'](?:127\.0\.0\.1|localhost)["'])/;
var LOOPBACK_FALLBACK = /\bHOST(?:NAME)?\b[^\n]{0,20}(?:\?\?|\|\|)\s*["'](?:127\.0\.0\.1|localhost)["']/;
var LOOPBACK_FLAG = /--(?:host|hostname|bind)[=\s]+(?:127\.0\.0\.1|localhost)\b/;
function bindRule(f, sources) {
  const docker = f.read("Dockerfile") ?? "";
  const hostSet = /\bHOST(?:NAME)?\s*=?\s*["']?0\.0\.0\.0/.test(docker);
  for (const rel of sources) {
    const text = f.read(rel);
    if (text === null || !SERVES.test(text))
      continue;
    if (LOOPBACK_LITERAL.test(text))
      return [finding("bind-loopback", rel, at(text, LOOPBACK_LITERAL), "The server listens on 127.0.0.1 or localhost.")];
    if (!hostSet && LOOPBACK_FALLBACK.test(text)) {
      return [finding("bind-loopback", rel, at(text, LOOPBACK_FALLBACK), "The server falls back to 127.0.0.1 or localhost, and the Dockerfile does not set HOST=0.0.0.0.")];
    }
  }
  for (const c of startCommands(f)) {
    if (LOOPBACK_FLAG.test(c.text))
      return [finding("bind-loopback", c.file, at(c.text, LOOPBACK_FLAG), "The start command binds to 127.0.0.1 or localhost.")];
  }
  return [];
}
var ident = (s) => s.replace(/^[`"[]|[`"\]]$/g, "").toLowerCase();
function sqlTables(files) {
  const tables = new Map;
  for (const { rel, text } of files) {
    const lines = text.split(`
`);
    let current = null;
    let depth = 0;
    for (let i = 0;i < lines.length; i++) {
      const line = lines[i];
      const create = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`"\w]+\.)?([`"\w]+)/i.exec(line);
      if (create !== null) {
        current = { file: rel, keys: new Set, refs: [] };
        tables.set(ident(create[1]), current);
        depth = 0;
      }
      if (current === null)
        continue;
      const col = /^\s*([`"\w]+)\s+\w+/.exec(line);
      const name = col === null ? null : ident(col[1]);
      if (name !== null && /\b(?:PRIMARY\s+KEY|UNIQUE)\b/i.test(line) && !/^\s*(?:CONSTRAINT|PRIMARY|UNIQUE|FOREIGN)\b/i.test(line))
        current.keys.add(name);
      const tableKey = /^\s*(?:CONSTRAINT\s+[`"\w]+\s+)?(?:PRIMARY\s+KEY|UNIQUE)\s*\(\s*([`"\w]+)\s*\)/i.exec(line);
      if (tableKey !== null)
        current.keys.add(ident(tableKey[1]));
      const ref = /\bREFERENCES\s+(?:[`"\w]+\.)?([`"\w]+)\s*\(\s*([`"\w]+)\s*\)/i.exec(line);
      if (ref !== null)
        current.refs.push({ table: ident(ref[1]), column: ident(ref[2]), deferrable: /\bDEFERRABLE\b/i.test(line) && !/\bNOT\s+DEFERRABLE\b/i.test(line), line: i + 1 });
      for (const ch of line) {
        if (ch === "(")
          depth++;
        else if (ch === ")")
          depth--;
      }
      if (depth <= 0 && /\)\s*;?\s*$/.test(line) && create === null)
        current = null;
    }
    for (let i = 0;i < lines.length; i++) {
      const alter = /^\s*ALTER\s+TABLE\s+(?:ONLY\s+)?(?:[`"\w]+\.)?([`"\w]+)[^\n]*?\bREFERENCES\s+(?:[`"\w]+\.)?([`"\w]+)\s*\(\s*([`"\w]+)\s*\)([^\n]*)/i.exec(`${lines[i]} ${lines[i + 1] ?? ""}`);
      if (alter === null)
        continue;
      const t = tables.get(ident(alter[1]));
      if (t !== undefined && !t.refs.some((r) => r.line === i + 1)) {
        t.refs.push({ table: ident(alter[2]), column: ident(alter[3]), deferrable: /\bDEFERRABLE\b/i.test(alter[4]) && !/\bNOT\s+DEFERRABLE\b/i.test(alter[4]), line: i + 1 });
      }
    }
  }
  return tables;
}
function drizzleTables(files) {
  const tables = new Map;
  for (const { rel, text } of files) {
    const lines = text.split(`
`);
    let current = null;
    for (let i = 0;i < lines.length; i++) {
      const line = lines[i];
      const start = /\b(?:const|let)\s+(\w+)\s*=\s*(?:pg|sqlite|mysql)Table\s*\(/.exec(line);
      if (start !== null) {
        current = { file: rel, keys: new Set, refs: [] };
        tables.set(start[1].toLowerCase(), current);
      }
      if (current === null)
        continue;
      const col = /^\s*(\w+)\s*:\s*\w+\s*\(/.exec(line);
      if (col !== null && /\.(?:primaryKey|unique)\s*\(/.test(line))
        current.keys.add(col[1].toLowerCase());
      const ref = /\.references\s*\(\s*\(\)\s*(?::\s*\w+\s*)?=>\s*(\w+)\.(\w+)/.exec(line);
      if (ref !== null)
        current.refs.push({ table: ref[1].toLowerCase(), column: ref[2].toLowerCase(), deferrable: false, line: i + 1 });
      if (/^\s*\}\s*(?:,|\))/.test(line) && start === null)
        current = null;
    }
  }
  return tables;
}
function fkFindings(tables) {
  const out = [];
  for (const [name, t] of tables) {
    for (const r of t.refs) {
      const target = tables.get(r.table);
      if (target !== undefined && !target.keys.has(r.column)) {
        out.push(finding("fk-target", t.file, r.line, `${name} points at ${r.table}.${r.column}, which is not a primary key or unique.`));
      }
    }
  }
  const seen = new Set;
  const reported = new Set;
  const walk = (node, path, deferred) => {
    const t = tables.get(node);
    if (t === undefined)
      return;
    for (const r of t.refs) {
      if (r.table === node)
        continue;
      const i = path.indexOf(r.table);
      if (i >= 0) {
        const cycle = [...path.slice(i), r.table];
        const key = [...cycle.slice(0, -1)].sort().join(",");
        if (!reported.has(key) && !deferred.slice(i).some(Boolean) && !r.deferrable) {
          reported.add(key);
          out.push(finding("fk-target", t.file, r.line, `These tables point at each other with no DEFERRABLE constraint: ${cycle.join(" -> ")}.`));
        }
        continue;
      }
      if (path.length < 12)
        walk(r.table, [...path, r.table], [...deferred, r.deferrable]);
    }
  };
  for (const name of tables.keys()) {
    if (seen.has(name))
      continue;
    seen.add(name);
    walk(name, [name], []);
  }
  return out;
}
var DIGEST_FROM = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i;
function dockerfileFindings(rel, text, unchangedTemplate = false) {
  const out = [];
  const level = unchangedTemplate ? "warn" : "block";
  const tail = unchangedTemplate ? ` ${TEMPLATE_DOCKERFILE_ADVICE}` : "";
  const stages = new Set;
  const lines = text.split(`
`);
  let lastUser = null;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const from = DIGEST_FROM.exec(line);
    if (from !== null) {
      const image = from[1];
      const alias = /\bAS\s+(\S+)/i.exec(line);
      if (!stages.has(image.toLowerCase()) && image.toLowerCase() !== "scratch" && !/@sha256:[0-9a-f]{64}\b/.test(image)) {
        out.push(finding("dockerfile-policy", rel, i + 1, `FROM ${image} has no @sha256 digest.${tail}`, level));
      }
      if (alias !== null)
        stages.add(alias[1].toLowerCase());
      lastUser = null;
    }
    const user = /^\s*USER\s+(\S+)/i.exec(line);
    if (user !== null)
      lastUser = user[1];
  }
  if (stages.size > 0 || lines.some((l) => DIGEST_FROM.test(l))) {
    if (lastUser === null)
      out.push(finding("dockerfile-policy", rel, null, `The final stage sets no USER, so the container runs as root.${tail}`, level));
    else if (!/^\d+(?::\d+)?$/.test(lastUser))
      out.push(finding("dockerfile-policy", rel, at(text, new RegExp(`^\\s*USER\\s+${lastUser.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i")), `USER ${lastUser} is not a number.${tail}`, level));
  }
  return out;
}
function probeRule(f, sources) {
  let healthz = false;
  let readyz = false;
  for (const rel of sources) {
    const text = f.read(rel);
    if (text === null)
      continue;
    if (/["'`]\/healthz["'`]/.test(text))
      healthz = true;
    if (/["'`]\/readyz["'`]/.test(text))
      readyz = true;
    if (healthz && readyz)
      break;
  }
  const out = [];
  const missing = [healthz ? null : "/healthz", readyz ? null : "/readyz"].filter((p) => p !== null);
  if (missing.length > 0)
    out.push(finding("probe-paths", null, null, `No route for ${missing.join(" and ")} was found in the app's code.`));
  const verify = f.read(VERIFY_FILE);
  if (verify !== null) {
    try {
      const record = JSON.parse(verify);
      for (const x of record.failures ?? []) {
        if (typeof x.route === "string" && /^\/(?:healthz|readyz)\b/.test(x.route)) {
          out.push(finding("probe-paths", VERIFY_FILE, null, `verify saw ${x.route} fail: ${typeof x.why === "string" ? x.why.slice(0, 160) : "no answer"}.`));
        }
      }
    } catch {}
  }
  return out;
}
var trimSeps = (p) => p.replace(/[\\/]+$/, "");
var baseName3 = (p) => trimSeps(p).split(/[\\/]/).pop() ?? "";
function appKeyRule(f, io) {
  const text = f.read(".dkod/migration.json");
  if (text === null)
    return [];
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return [];
  }
  const out = [];
  const name = baseName3(io.realpath(f.dir) ?? f.dir).toLowerCase();
  const appKey = typeof record.appKey === "string" ? record.appKey.toLowerCase() : null;
  if (appKey !== null && appKey !== "" && name !== appKey && !name.endsWith(`-${appKey}`)) {
    out.push(finding("two-app-keys", ".dkod/migration.json", null, `The folder is ${name}, but the migration record's app key is ${appKey}.`));
  }
  if (typeof record.original === "string" && record.original !== "") {
    const original = baseName3(record.original);
    const archive = `${trimSeps(record.original)}-archive`;
    if (io.realpath(archive) !== null) {
      out.push(finding("two-app-keys", null, null, `${archive} is there while this migration is still open: an earlier switch left a second copy of ${original}.`, "warn"));
    }
  }
  return out;
}
function filesDatabaseRule(f, io, path = nodePath) {
  let plan;
  try {
    plan = JSON.parse(f.read(".dkod/files.json") ?? "null") ?? {};
  } catch {
    return [];
  }
  const original = typeof plan.original === "string" ? io.realpath(plan.original) ?? plan.original : "";
  const left = new Set((Array.isArray(plan.excluded?.database) ? plan.excluded.database : []).map((e) => typeof e?.path !== "string" ? "" : path.resolve(original, e.path)));
  const out = [];
  for (const u of Array.isArray(plan.upload) ? plan.upload : []) {
    if (typeof u?.from !== "string")
      continue;
    for (const rel of io.walk(u.from, []).filter((p) => !JUNK_FILE.test(p))) {
      const full = path.resolve(u.from, rel);
      if (!left.has(full) && isDbFile(full, io))
        out.push(finding("files-database", ".dkod/files.json", null, `${full} is a database file in the upload of ${typeof u.prefix === "string" ? u.prefix : u.from}.`));
    }
  }
  return out;
}
function finding(rule, file, line, why, level = "block") {
  return { rule, level, file, line, why, fix: PREFLIGHT_FIX[rule] };
}
function preflightFindings(dir, io, overrides = {}) {
  const all = io.walk(dir, SKIP3).slice(0, MAX_FILES2);
  const readable = (rel) => (io.size?.(join13(dir, rel)) ?? 0) <= MAX_BYTES;
  const f = { dir, files: all, read: (rel) => readable(rel) ? io.readFile(join13(dir, rel)) : null };
  const sources = all.filter((p) => SOURCE4.test(p) && !/(?:^|\/)(?:test|tests|__tests__|e2e)\//.test(p) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(p) && !/\.d\.ts$/.test(p));
  const texts = (paths) => paths.map((rel) => ({ rel, text: f.read(rel) })).filter((x) => x.text !== null);
  const findings = [];
  findings.push(...bindRule(f, sources));
  findings.push(...startRules(f));
  const tables = new Map([...drizzleTables(texts(sources.filter((p) => /schema|db|model|table/i.test(p)))), ...sqlTables(texts(all.filter((p) => SQL.test(p))))]);
  findings.push(...fkFindings(tables));
  for (const rel of all.filter((p) => DB_FILE2.test(p))) {
    const wal = all.includes(`${rel}-wal`);
    findings.push(finding("sqlite-wal", rel, null, wal ? `${rel} and its -wal file are in the app's folder.` : `${rel} is a SQLite file in the app's folder.`));
  }
  for (const { rel, text } of texts(all.filter(isAppSource))) {
    for (const d of databaseImports(text).filter((x) => x.engine === "sqlite"))
      findings.push(finding("sqlite-wal", rel, d.line, `${rel} imports ${d.module}, a SQLite file database.`));
  }
  for (const { rel, text } of texts(all.filter(isPythonAppFile))) {
    for (const hit of pythonSqlite(text))
      findings.push(finding("sqlite-wal", rel, hit.line, `${rel} ${hit.what}.`));
  }
  const main = f.read("src/web/main.tsx");
  if (main !== null && isSamplePage(main))
    findings.push(finding("template-page", "src/web/main.tsx", null, "src/web/main.tsx is still the template's sample page."));
  const rendered = f.read(".dkod/rendered.json") ?? "";
  for (const rel of all.filter((p) => /(?:^|\/)(?:Dockerfile|Containerfile)(?:\.[\w-]+)?$/.test(p) && !/\.dev$/i.test(p))) {
    const text = f.read(rel);
    if (text !== null)
      findings.push(...dockerfileFindings(rel, text, rel === "Dockerfile" && isUnchangedTemplateFile(rel, createHash4("sha256").update(text).digest("hex"), rendered)));
  }
  findings.push(...probeRule(f, sources));
  findings.push(...appKeyRule(f, io));
  findings.push(...filesDatabaseRule(f, io));
  const off = PREFLIGHT_RULE_IDS.filter((id) => overrides[id]?.off === true);
  return {
    off,
    findings: findings.filter((x) => !off.includes(x.rule)).map((x) => overrides[x.rule]?.text === undefined ? x : { ...x, fix: overrides[x.rule].text })
  };
}
var fromCwd = (cwd, p, path = nodePath) => path.resolve(cwd, p);
function preflight(folder, io, args = [], path) {
  if (!folder) {
    io.print("dkod-migrate: preflight needs the dk- app's folder.");
    return 2;
  }
  const dir = fromCwd(io.cwd, folder, path);
  if (io.readFile(join13(dir, "package.json")) === null && io.readFile(join13(dir, "Dockerfile")) === null) {
    io.print(`dkod-migrate: ${dir} has no package.json and no Dockerfile. Run preflight on the dk- app's folder.`);
    return 2;
  }
  const rulesArg = flagValue(args, "--rules");
  const rulesFile = rulesArg === undefined ? undefined : fromCwd(io.cwd, rulesArg, path);
  let overrides = {};
  if (rulesFile !== undefined) {
    const text = io.readFile(rulesFile);
    if (text === null) {
      io.print(`dkod-migrate: ${rulesFile} is not there. Save the answer of dkoder.preflight.rules to it, or run preflight with no --rules.`);
      return 2;
    }
    try {
      overrides = overridesOf(JSON.parse(text));
    } catch {
      io.print(`dkod-migrate: ${rulesFile} is not JSON. Save the answer of dkoder.preflight.rules as it came.`);
      return 2;
    }
  }
  const { findings, off } = preflightFindings(dir, io, overrides);
  const record = { ok: !findings.some((x) => x.level === "block"), findings, off, checkedAt: new Date().toISOString() };
  io.writeFile(join13(dir, PREFLIGHT_FILE), `${JSON.stringify(record, null, 2)}
`);
  for (const x of findings) {
    io.print(`${x.level === "block" ? "BLOCK" : "warn"} ${x.rule}${x.file === null ? "" : ` ${x.file}${x.line === null ? "" : `:${String(x.line)}`}`}: ${x.why} Fix: ${x.fix}`);
  }
  io.print(JSON.stringify({ ok: record.ok, blocks: findings.filter((x) => x.level === "block").length, warnings: findings.filter((x) => x.level === "warn").length, file: join13(dir, PREFLIGHT_FILE) }));
  return record.ok ? 0 : 1;
}

var ENV_FILE2 = ".dkod-snapshot.env";
var USAGE = [
  "Usage:",
  "  node dkod-migrate.mjs snapshot <the dk- app's folder> [--db-url [KEY=]<url>] [--original-url http://localhost:<port>]",
  "  node dkod-migrate.mjs check-map <the dk- app's folder> [--original-url http://localhost:<port>]",
  "  node dkod-migrate.mjs serve-copy <the dk- app's folder> <the folder of the original's copy>",
  "  node dkod-migrate.mjs freeze <the dk- app's folder> <report.json>",
  "  node dkod-migrate.mjs unfreeze <the dk- app's folder> [--short-path]",
  "  node dkod-migrate.mjs render <template.md> <the dk- app's folder> [values.json] [--force]",
  "  node dkod-migrate.mjs check-build <the dk- app's folder> <report.json>",
  "  node dkod-migrate.mjs install-restart <the dk- app's folder>",
  "  node dkod-migrate.mjs side-by-side <the dk- app's folder> <original report.json> <dk report.json> [--run-dir <mktemp folder>]",
  "  node dkod-migrate.mjs stop-servers <the dk- app's folder> --run-dir <mktemp folder> [--ports a,b]",
  "  node dkod-migrate.mjs clean <the dk- app's folder> [--run-dir <mktemp folder>]",
  "  node dkod-migrate.mjs switch <the dk- app's folder> <the original folder>",
  "  node dkod-migrate.mjs files <the dk- app's folder> [--dir NAME=<folder>]...",
  "  node dkod-migrate.mjs install-files <the dk- app's folder>",
  `  node dkod-migrate.mjs memory <the dk- app's folder> [--seconds N] [--start "<command>"]`,
  `  node dkod-migrate.mjs verify <the dk- app's folder> [--original <folder>] [--start "<command>"]`,
  '  node dkod-migrate.mjs verify <app folder> --web [--page /dashboard] [--env KEY=VALUE]... [--start "<command>"]',
  "  node dkod-migrate.mjs preflight <the dk- app's folder> [--rules <file.json>]"
].join(`
`);
var SOURCE_MAX_AGE_MIN = 10;
var SCRATCH_NAME = /_dkod_migrate(_[A-Za-z0-9_]+)?(_base)?$/;
var CHECKS = ["name", "age (pg_database file time / pg_stat_database.stats_reset, when readable)"];
var USE_OWN_STORE = "Snapshot the original's own store: its .env/.env.local URL, its running process (--original-url), or the --db-url the builder gives. Never make a database for the original or run its seed, fixtures, db push or reset to get data.";
var NEW_APP_ONLY = "The original app has no data files and no local database this computer can copy. The migration is new-app-only: its tests run only on the dk- app. Ask the builder how the original reads its data. If it reads its database from its environment, run snapshot again with --db-url <url> or, with the original running, --original-url http://localhost:<port>. Never write .dkod/snapshot.json by hand.";
var NO_DATABASE = "No database URL was found either. When the builder says the app keeps no data (a static app), and unless `dkod-db.mjs detect` says `uses_database: true`, it needs no database: skip step 4 (dkod-db.mjs import skips too). A JSON file in build_inputs is only imported by the code at build time: copy it with the code.";
var join14 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var norm = (p) => p.replace(/\/\.\//g, "/").replace(/\/+/g, "/");
var snapshotPath = (dir) => join14(dir, ".dkod/snapshot.json");
var recordPath = (dir) => join14(dir, ".dkod/migration.json");
var SKIP4 = ["node_modules", ".git", ".venv", ".next", "dist", "build", "vendor", ".worktrees"];
var DATA2 = /\.(?:sqlite|sqlite3|db|db3)$/i;
var FLAT = /\.(?:csv|json)$/i;
var NOT_DATA = /(?:^|\/)(?:package(?:-lock)?|composer(?:\.lock)?|tsconfig[^/]*|jsconfig[^/]*|app|vercel|now|firebase|deno|bun|manifest|renovate|[^/]*\.config|\.eslintrc[^/]*|\.prettierrc[^/]*|\.babelrc)\.json$|(?:^|\/)\.dkod\/|(?:^|\/)composer\.lock$|(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures?|__fixtures__|__mocks__|mocks?|testdata|test-data)\//i;
var CODE3 = /\.(?:py|js|mjs|cjs|jsx|ts|tsx|rb|php|go|java|cs|rs|sh)$/i;
var CODE_CAP = 256 * 1024;
var LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
var DB_SCHEMES = new Set(["postgres:", "postgresql:", "mysql:", "mariadb:"]);
function checkSnapshot(dir, io) {
  const text = io.readFile(snapshotPath(dir));
  if (text === null)
    return [];
  const bad = [".dkod/snapshot.json was not written by dkod-migrate.mjs snapshot (no seal, or changed after it): run snapshot again; never write it by hand."];
  let r;
  try {
    r = JSON.parse(text);
  } catch {
    return bad;
  }
  if (typeof r !== "object" || r === null || typeof r.seal !== "string" || typeof r.nonce !== "string" || sealOf(r, r.nonce) !== r.seal)
    return bad;
  if (r.mode === "snapshot" && typeof r.scratch === "string" && r.scratch !== "" && io.readFile(join14(r.scratch, SEAL_FILE))?.trim() !== r.seal)
    return bad;
  return [];
}
function snapshotArgs(args) {
  const pairs = [];
  let originalUrl = "";
  for (let i = 0;i < args.length; i++) {
    const a = args[i];
    const joined = /^(--db-url|--original-url)=(.*)$/.exec(a);
    const flag = joined?.[1] ?? a;
    if (flag !== "--db-url" && flag !== "--original-url")
      continue;
    const value = joined !== null ? joined[2] : args[++i] ?? "";
    if (flag === "--original-url")
      originalUrl = value;
    else {
      const kv = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(value);
      pairs.push(kv !== null ? [kv[1], kv[2]] : ["DATABASE_URL", value]);
    }
  }
  return { pairs, originalUrl };
}
async function processPairs(originalUrl, io) {
  let port = "";
  try {
    port = new URL(originalUrl).port;
  } catch {
    return [];
  }
  if (port === "" || !io.hasTool("lsof") || !io.hasTool("ps"))
    return [];
  const pid = (await io.run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {}, io.cwd)).stdout.trim().split(/\s+/)[0] ?? "";
  if (!/^[0-9]+$/.test(pid))
    return [];
  const out = [];
  for (const token of (await io.run("ps", ["eww", "-o", "command=", "-p", pid], {}, io.cwd)).stdout.split(/\s+/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=([a-z][a-z0-9+.-]*:.*)$/i.exec(token);
    if (m !== null)
      out.push([m[1], m[2]]);
  }
  return out;
}
function originalOf(text) {
  if (text === null)
    return null;
  try {
    const parsed = JSON.parse(text);
    const original = typeof parsed?.original === "string" ? parsed.original.replace(/\/+$/, "") : "";
    return original === "" ? null : original;
  } catch {
    return null;
  }
}
function envFiles(walked) {
  const hits = walked.filter((f) => /(?:^|\/)\.env(?:\.local)?$/.test(f) && f.split("/").length <= 4 && !f.split("/").slice(0, -1).some((d) => d.startsWith(".")));
  const rank = (f) => f.split("/").length * 2 + (f.endsWith(".local") ? 0 : 1);
  return hits.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
function envPairs(text) {
  const out = [];
  for (const line of (text ?? "").split(`
`)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m === null)
      continue;
    out.push([m[1], m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]);
  }
  return out;
}
function localDatabase(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return DB_SCHEMES.has(url.protocol) && LOCAL_HOSTS.has(url.hostname) ? url : null;
}
var databaseOf = (url) => decodeURIComponent(url.pathname.replace(/^\//, "")) || "app";
var scratchName = (source, id) => `${source.replace(/[^A-Za-z0-9_]/g, "_")}_dkod_migrate_${id}`.slice(0, 63);
function connection(url) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const port = url.port || (url.protocol.startsWith("postgres") ? "5432" : "3306");
  const pg = url.protocol.startsWith("postgres");
  const password = url.password === "" ? null : { [url.protocol.startsWith("postgres") ? "PGPASSWORD" : "MYSQL_PWD"]: decodeURIComponent(url.password) };
  return { host, port, user: decodeURIComponent(url.username), env: { ...pg ? PG_TIMEOUT : {}, ...password ?? {} } };
}
function withDatabase(value, name) {
  const url = new URL(value);
  url.pathname = `/${name}`;
  url.password = "";
  return url.toString();
}
function copiedFile(original, files, value) {
  const isUrl = value.startsWith("file:");
  const raw = isUrl ? value.slice(5) : value;
  if (raw === "" || !isUrl && /^[a-z][a-z0-9+.-]*:/i.test(raw))
    return null;
  const rel = norm(raw.startsWith("/") ? raw : join14(original, raw)).slice(norm(original).length).replace(/^\//, "");
  if (rel === "")
    return null;
  const copy = files.find((f) => norm(f).endsWith(`/${rel}`));
  return copy === undefined ? null : `${isUrl ? "file:" : ""}${copy}`;
}
function relOfValue(original, value) {
  const isUrl = value.startsWith("file:");
  const raw = isUrl ? value.slice(5) : value;
  if (raw === "" || !isUrl && /^[a-z][a-z0-9+.-]*:/i.test(raw))
    return null;
  const rel = norm(raw.startsWith("/") ? raw : join14(original, raw)).slice(norm(original).length).replace(/^\//, "");
  return rel === "" ? null : rel;
}
var ENV_READ = /(?:os\.environ(?:\.get)?\s*[\[(]\s*|os\.getenv\s*\(\s*|process\.env\s*\[\s*)["']([A-Za-z_][A-Za-z0-9_]*)["']|process\.env\.([A-Za-z_][A-Za-z0-9_]*)/;
function flatData(original, rels, named, mapText, io) {
  const found = new Map;
  const flat = rels.filter((r) => FLAT.test(r) && !NOT_DATA.test(r));
  if (flat.length === 0)
    return found;
  for (const [key, value] of named) {
    const rel = relOfValue(original, value);
    const hit = rel === null ? undefined : flat.find((f) => f === rel || norm(`/${f}`).endsWith(norm(`/${rel}`)));
    if (hit === undefined || found.has(hit))
      continue;
    if (/\.json$/i.test(hit)) {
      const text = io.readFile(join14(original, hit));
      if (text === null || !parseJsonRows(text).ok)
        continue;
    }
    found.set(hit, { how: "env", key });
  }
  const rest = flat.filter((f) => !found.has(f));
  if (rest.length > 0) {
    for (const file of rels) {
      if (!CODE3.test(file))
        continue;
      const text = io.readFile(join14(original, file));
      if (text === null || text.length > CODE_CAP)
        continue;
      for (const f of rest) {
        const name = f.split("/").pop();
        if (!found.has(f) && (text.includes(`"${f}"`) || text.includes(`'${f}'`) || text.includes(`"${name}"`) || text.includes(`'${name}'`))) {
          const line = text.split(`
`).find((l) => (l.includes(f) || l.includes(name)) && ENV_READ.test(l));
          const at = line === undefined ? 0 : Math.max(line.indexOf(f), line.indexOf(name));
          let key;
          let best = Infinity;
          for (const m of line === undefined ? [] : line.matchAll(new RegExp(ENV_READ.source, "g"))) {
            const k = m[1] ?? m[2];
            if (k === undefined || /^(?:NODE_ENV|FLASK_ENV|PORT)$/.test(k))
              continue;
            const d = Math.abs(m.index - at);
            if (d < best) {
              best = d;
              key = k;
            }
          }
          found.set(f, { how: "code", file, ...key !== undefined ? { key } : {} });
        }
      }
    }
  }
  for (const f of flat)
    if (!found.has(f) && /(?:^|\/)data\//.test(f))
      found.set(f, { how: "data-folder" });
  if (mapText !== null) {
    for (const f of flat)
      if (!found.has(f) && mapText.includes(`"${f}"`))
        found.set(f, { how: "map" });
  }
  return found;
}
function buildInputs(original, rels, candidates, io) {
  const imported = new Set;
  const other = new Set;
  for (const file of rels) {
    if (!CODE3.test(file))
      continue;
    const text = io.readFile(join14(original, file));
    if (text === null || text.length > CODE_CAP)
      continue;
    for (const f of candidates) {
      const name = f.split("/").pop();
      for (const line of text.split(`
`)) {
        if (!line.includes(name))
          continue;
        if (staticImport(name).test(line))
          imported.add(f);
        else
          other.add(f);
      }
    }
  }
  return new Set([...imported].filter((f) => !other.has(f)));
}
var staticImport = (name) => new RegExp(`^\\s*(?:import|export)\\s[^;]*?\\bfrom\\s*["'](?:[^"']*/)?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`);
var DB_VALUE = /^(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?):\/\//i;
async function copyDatabase(value, scratch, id, io, schemaOnly = false) {
  const url = localDatabase(value);
  if (url === null)
    return null;
  const source = databaseOf(url);
  const name = scratchName(source, id);
  const { host, port, user, env } = connection(url);
  if (url.protocol.startsWith("postgres")) {
    if (!io.hasTool("psql"))
      return null;
    const dump = `${scratch}/${name}.sql`;
    const ok = async (cmd, args) => {
      const res = await io.run(cmd, args, env, io.cwd);
      if (res.status !== 0 && isNoPassword(res.stderr))
        throw new Error(NO_PASSWORD);
      return res.status === 0;
    };
    const dumped = io.hasTool("pg_dump") && await ok("pg_dump", ["-w", "--dbname", withDatabase(value, source), "--file", dump, ...schemaOnly ? ["--schema-only"] : []]);
    if (!dumped && !await ok("psql", ["-w", "--dbname", withDatabase(value, source), "-tAc", "SELECT 1"]))
      return null;
    return { name: source, url: withDatabase(value, source), base: { name: source, url: withDatabase(value, source) }, read_only: true, ...dumped ? { dump } : {} };
  }
  for (const tool of ["mysqldump", "mysql"])
    if (!io.hasTool(tool))
      return null;
  const dump = `${scratch}/${name}.sql`;
  const connect = ["-h", host, "-P", port, ...user ? ["-u", user] : []];
  const dumped = await io.run("mysqldump", [...connect, source], env, io.cwd);
  if (dumped.status !== 0)
    return null;
  io.writeFile(dump, dumped.stdout);
  if ((await io.run("mysql", [...connect, "-e", `CREATE DATABASE \`${name}\``], env, io.cwd)).status !== 0)
    return null;
  if ((await io.run("mysql", [...connect, name, "-e", `source ${dump}`], env, io.cwd)).status !== 0)
    return null;
  return { name, url: withDatabase(value, name) };
}
var PRINT_CAP = 50;
function printable(record) {
  const long = record.files.length > PRINT_CAP || (record.bases?.length ?? 0) > PRINT_CAP;
  const manyTables = (record.data_tables?.length ?? 0) > PRINT_CAP;
  if (manyTables)
    record = { ...record, data_tables: [...record.data_tables].sort((a, b) => b.bytes - a.bytes).slice(0, PRINT_CAP), ...{ data_tables_total: record.data_tables.length } };
  if (!long)
    return record;
  return {
    ...record,
    files: record.files.slice(0, PRINT_CAP),
    files_total: record.files.length,
    ...record.bases ? { bases: record.bases.slice(0, PRINT_CAP), bases_total: record.bases.length } : {},
    lists_cut: `files and bases list the first ${PRINT_CAP}; .dkod/snapshot.json has all of them`
  };
}

class CopyFailed extends Error {
}
async function dropDatabase(db, io) {
  let named = "";
  try {
    named = databaseOf(new URL(db.url));
  } catch {
    return;
  }
  if (!SCRATCH_NAME.test(db.name) || !SCRATCH_NAME.test(named))
    return;
  const url = localDatabase(db.url);
  if (url === null)
    return;
  const { host, port, user, env } = connection(url);
  if (url.protocol.startsWith("postgres"))
    await io.run("dropdb", ["-w", "-h", host, "-p", port, ...user ? ["-U", user] : [], db.name], env, io.cwd);
  else
    await io.run("mysql", ["-h", host, "-P", port, ...user ? ["-u", user] : [], "-e", `DROP DATABASE IF EXISTS \`${db.name}\``], env, io.cwd);
}
async function refusedSource(value, io) {
  const url = localDatabase(value);
  if (url === null)
    return null;
  const database = databaseOf(url);
  if (database.endsWith("_dkod_migrate"))
    return `the source database ${database} was refused: its name ends in _dkod_migrate. ${USE_OWN_STORE}`;
  if (SCRATCH_NAME.test(database))
    return `the source database ${database} was refused: it has a dkod-migrate scratch name. ${USE_OWN_STORE}`;
  if (!url.protocol.startsWith("postgres") || !io.hasTool("psql"))
    return null;
  const { host, port, user, env } = connection(url);
  const queries = [
    "select extract(epoch from now()-(pg_stat_file('base/'||oid||'/PG_VERSION')).modification) from pg_database where datname=current_database()",
    "select extract(epoch from now()-stats_reset) from pg_stat_database where datname=current_database()"
  ];
  let text = "";
  for (const sql of queries) {
    const res = await io.run("psql", ["-w", "-h", host, "-p", port, ...user ? ["-U", user] : [], "-d", database, "-At", "-c", sql], env, io.cwd).catch(() => null);
    if (res !== null && res.status === 0 && /^\d+(\.\d+)?$/.test(res.stdout.trim())) {
      text = res.stdout.trim();
      break;
    }
  }
  if (text === "")
    return null;
  const minutes = Math.floor(Number(text) / 60);
  if (minutes >= SOURCE_MAX_AGE_MIN)
    return null;
  return `the source database ${database} was refused: it was created ${String(minutes)} minutes ago (under ${String(SOURCE_MAX_AGE_MIN)}), so the agent probably made it. ${USE_OWN_STORE}`;
}
async function removeSnapshot(dir, io) {
  const text = io.readFile(snapshotPath(dir));
  if (text === null)
    return null;
  let record = null;
  try {
    record = JSON.parse(text);
  } catch {
    record = null;
  }
  if (record !== null) {
    if (typeof record.scratch === "string" && record.scratch !== "")
      io.rm(record.scratch, { recursive: true, force: true });
    for (const db of record.databases ?? []) {
      await dropDatabase(db, io);
      if (db.base)
        await dropDatabase(db.base, io);
    }
  }
  io.rm(snapshotPath(dir), { force: true });
  return record;
}
async function snapshot(folder, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  const original = originalOf(io.readFile(recordPath(dir))) ?? await switchedOriginal(dir, io);
  if (original === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder, and no <name>-archive beside it. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const scratch = io.mkdtemp(join14(io.tmpdir(), "dkod-migrate-"));
  const id = (scratch.split(/[\\/]/).pop() ?? "run").replace(/^dkod-migrate-/, "").replace(/[^A-Za-z0-9]/g, "_");
  const files = [];
  const bases = [];
  const flags = snapshotArgs(args);
  const named = flags.pairs.map(([k, v]) => [k, v, "db-url"]);
  if (flags.originalUrl !== "")
    for (const [k, v] of await processPairs(flags.originalUrl, io))
      named.push([k, v, "process"]);
  const walked = io.walk(original, SKIP4);
  for (const file of envFiles(walked))
    for (const [k, v] of envPairs(io.readFile(join14(original, file))))
      named.push([k, v, file]);
  const flatFound = flatData(original, walked, named.map(([k, v]) => [k, v]), io.readFile(join14(dir, ".dkod/map/app-map.json")), io);
  const guessed = [...flatFound].filter(([f, how]) => /\.json$/i.test(f) && (how.how === "code" || how.how === "data-folder")).map(([f]) => f);
  const inputs = guessed.length === 0 ? [] : [...buildInputs(original, walked, guessed, io)].sort();
  for (const f of inputs)
    flatFound.delete(f);
  const picked = walked.filter((rel) => DATA2.test(rel) || flatFound.has(rel));
  const present = new Set(walked);
  const short = diskShort(picked, present, original, io);
  if (short !== null) {
    io.rm(scratch, { recursive: true, force: true });
    io.print(`dkod-migrate: ${short}`);
    return 1;
  }
  for (const rel of picked) {
    const flat = flatFound.get(rel);
    const to = join14(scratch, rel);
    await copyData(original, rel, to, present, io);
    files.push(to);
    const base = join14(scratch, `.dkod-base/${rel}`);
    io.copyFile(to, base);
    for (const side of SQLITE_SIDECARS)
      if (present.has(`${rel}${side}`) && io.size?.(`${to}${side}`) != null)
        io.copyFile(`${to}${side}`, `${base}${side}`);
    bases.push({ file: to, base, rel, sha256: io.sha256([base]), ...flat !== undefined ? { kind: /\.csv$/i.test(rel) ? "csv" : "json", found: flat } : {} });
  }
  const env = { DKOD_MIGRATE_DATA: scratch };
  for (const b of bases)
    if (b.found?.how === "code" && b.found.key !== undefined && !(b.found.key in env))
      env[b.found.key] = b.file;
  const databases = [];
  let noPassword = false;
  let refused = null;
  const seenKeys = new Set;
  let dataTables;
  const pair = async (key, value, how) => {
    if (key in env || seenKeys.has(key))
      return;
    const copied = copiedFile(original, files, value);
    if (copied !== null) {
      env[key] = copied;
      return;
    }
    if (noPassword || refused !== null)
      return;
    if (localDatabase(value) !== null) {
      try {
        refused = await refusedSource(value, io);
      } catch {
        refused = null;
      }
      if (refused !== null)
        return;
    }
    const pgSource = localDatabase(value);
    const sizes = pgSource !== null && pgSource.protocol.startsWith("postgres") && io.hasTool("psql") ? await tableSizes(withDatabase(value, databaseOf(pgSource)), connection(pgSource).env, io.run, io.cwd).catch(() => null) : null;
    const heavy = sizes !== null && dataSuggest(sizes).heavy.length > 0;
    let db;
    try {
      db = await copyDatabase(value, scratch, id, io, heavy);
    } catch (e) {
      if (e instanceof Error && e.message === NO_PASSWORD) {
        noPassword = true;
        return;
      }
      if (e instanceof CopyFailed) {
        refused = e.message;
        return;
      }
      throw e;
    }
    if (db === null)
      return;
    const source = localDatabase(value);
    if (source.protocol.startsWith("postgres")) {
      const env2 = connection(source).env;
      const from = db.base?.url ?? db.url;
      if (sizes !== null && sizes.length > 0)
        dataTables ??= sizes;
      const cols = heavy ? null : await readColumns(from, null, env2, io.run, io.cwd);
      const got = cols === null ? null : await tallies(from, [...cols].map(([name, c]) => ({ name, cols: c })), env2, io.run, io.cwd);
      if (got !== null)
        Object.assign(db, { tables: got });
    }
    const from0 = connection(source);
    db.source = { host: from0.host, port: from0.port, database: databaseOf(source), how, ...how !== "db-url" && how !== "process" ? { file: how, key } : { key } };
    databases.push(db);
    if (db.read_only !== true)
      env[key] = db.url;
    else
      seenKeys.add(key);
  };
  for (const [key, value, how] of named)
    await pair(key, value, how);
  if (refused !== null) {
    for (const db of databases) {
      await dropDatabase(db, io);
      if (db.base)
        await dropDatabase(db.base, io);
    }
    io.rm(scratch, { recursive: true, force: true });
    io.print(`dkod-migrate: ${refused}`);
    return 1;
  }
  if (noPassword) {
    for (const db of databases) {
      await dropDatabase(db, io);
      if (db.base)
        await dropDatabase(db.base, io);
    }
    io.rm(scratch, { recursive: true, force: true });
    io.print(`dkod-migrate: ${NO_PASSWORD}`);
    return 1;
  }
  const empty = files.length === 0 && databases.length === 0;
  if (empty)
    io.rm(scratch, { recursive: true, force: true });
  const noDatabase = empty && !named.some(([k, v]) => k === "DATABASE_URL" || DB_VALUE.test(v));
  const record = {
    ok: true,
    mode: empty ? "new-app-only" : "snapshot",
    original,
    scratch: empty ? "" : scratch,
    files,
    databases,
    ...bases.length > 0 ? { bases } : {},
    env: empty ? {} : env,
    ...databases[0]?.source ? { source: databases[0].source } : files.length > 0 ? { source: { how: "file", file: files[0] } } : {},
    ...empty ? {} : { checks: CHECKS },
    ...empty ? { message: noDatabase ? `${NEW_APP_ONLY} ${NO_DATABASE}` : NEW_APP_ONLY } : {},
    ...noDatabase ? { needs_database: false } : {},
    ...inputs.length > 0 ? { build_inputs: inputs } : {},
    ...dataTables !== undefined ? { data_tables: dataTables, suggest: dataSuggest(dataTables) } : {}
  };
  await removeSnapshot(dir, io);
  record.nonce = randomBytes(16).toString("hex");
  record.seal = sealOf(record, record.nonce);
  if (!empty)
    io.writeFile(join14(scratch, SEAL_FILE), record.seal);
  if (!empty)
    io.writeFile(join14(scratch, ENV_FILE2), Object.entries(env).map(([k, v]) => `${k}=${v.includes("'") ? `"${v}"` : `'${v}'`}
`).join(""));
  io.writeFile(snapshotPath(dir), `${JSON.stringify(record, null, 2)}
`);
  io.print(JSON.stringify(printable(record)));
  return 0;
}
var SQLITE_SIDECARS = ["-wal"];
async function copyData(original, rel, to, present, io) {
  io.copyFile(join14(original, rel), to);
  if (!DATA2.test(rel) || !present.has(`${rel}-wal`))
    return;
  io.copyFile(join14(original, `${rel}-wal`), `${to}-wal`);
  if (!io.hasTool("sqlite3"))
    return;
  const res = await io.run("sqlite3", [to, "PRAGMA journal_mode=DELETE;"], {}, io.cwd).catch(() => null);
  if (res !== null && res.status === 0) {
    io.rm(`${to}-wal`, { force: true });
    io.rm(`${to}-shm`, { force: true });
  }
}
var GB = 1024 ** 3;
var gb = (n) => `${(n / GB).toFixed(1)} GB`;
function diskShort(picked, present, original, io) {
  if (!io.freeBytes || !io.size)
    return null;
  let need = 0;
  for (const rel of picked) {
    need += io.size(join14(original, rel)) ?? 0;
    for (const side of SQLITE_SIDECARS)
      if (present.has(`${rel}${side}`))
        need += io.size(join14(original, `${rel}${side}`)) ?? 0;
  }
  need = need * 2 + 256 * 1024 * 1024;
  const dir = io.tmpdir();
  const free = io.freeBytes(dir);
  if (free === null || free >= need)
    return null;
  return `the snapshot needs about ${gb(need)} in ${dir} (each data file is stored twice: the copy the original runs on and its untouched base), and only ${gb(free)} is free there. Free space on that disk, or point the temp folder at a disk with room (TMPDIR on macOS and Linux; TEMP and TMP on Windows), then run snapshot again. Nothing was copied.`;
}
function runDirRefusal(runDir, dkDir, io) {
  const norm = (p) => {
    const s = p.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[A-Za-z]:/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  };
  const realRaw = io.realpath(runDir);
  if (realRaw === null)
    return null;
  const real = norm(realRaw);
  const tmp = io.realpath(io.tmpdir());
  let root = tmp === null ? null : norm(tmp);
  if (root !== null && real === root && /^tmp\.[A-Za-z0-9]{6,}$/.test(real.slice(real.lastIndexOf("/") + 1)))
    root = real.slice(0, real.lastIndexOf("/"));
  const rest = root !== null && real.startsWith(`${root}/`) ? real.slice(root.length + 1) : "";
  if (rest === "" || rest.includes("/"))
    return `${runDir} is not a folder directly under ${tmp ?? "$TMPDIR"}, so it was not removed and nothing else was cleaned. Pass the folder \`mktemp -d\` printed.`;
  const original = originalOf(io.readFile(recordPath(dkDir)));
  for (const other of [dkDir, ...original === null ? [] : [original]]) {
    const o = norm(io.realpath(other) ?? other);
    if (o === real || o.startsWith(`${real}/`) || real.startsWith(`${o}/`))
      return `${runDir} is, holds or sits inside ${other}, so nothing was removed. Pass the folder \`mktemp -d\` printed, not an app folder.`;
  }
  if (io.walk(real, SKIP4).some((f) => f === ".dkod/migration.json" || f.endsWith("/.dkod/migration.json")))
    return `${runDir} holds another migration's .dkod/migration.json, so nothing was removed. Pass the folder \`mktemp -d\` printed for this run.`;
  return null;
}
async function clean(folder, io, args = []) {
  const dir = folder === "" ? io.cwd : folder;
  const runDir = flagValue(args, "--run-dir");
  let runReal = null;
  if (runDir !== undefined) {
    const refusal = runDirRefusal(runDir, dir, io);
    if (refusal !== null) {
      io.print(`dkod-migrate: ${refusal}`);
      return 1;
    }
    runReal = io.realpath(runDir);
  }
  const record = await removeSnapshot(dir, io);
  io.rm(recordPath(dir), { force: true });
  if (runReal !== null)
    io.rm(runReal, { recursive: true, force: true });
  const removed = [record?.scratch, runReal].filter((p) => typeof p === "string" && p !== "");
  io.print(JSON.stringify({ ok: true, mode: "clean", removed, databases: (record?.databases ?? []).flatMap((d) => d.base ? [d.name, d.base.name] : [d.name]) }));
  return 0;
}
async function runMigrateCli(argv, io) {
  const [command, folder, reportFile, dkReportFile] = argv;
  if (command === "render") {
    const code = await render2(argv.slice(1), io);
    if (code >= 0)
      return code;
  }
  if (command === "side-by-side" && folder !== undefined)
    return await sideBySide(folder, reportFile, dkReportFile, io, argv.slice(2));
  if (command === "stop-servers" && folder !== undefined)
    return await stopServersCommand(argv.slice(2), io);
  if (command === "install-restart" && folder !== undefined) {
    const to = join14(folder === "" ? io.cwd : folder, "tests/parity/restart.ts");
    io.writeFile(to, PARITY_RESTART_SOURCE);
    io.print(JSON.stringify({ ok: true, file: to }));
    return 0;
  }
  if (command === "install-files" && folder !== undefined) {
    const to = join14(folder === "" ? io.cwd : folder, "src/dkod-files.ts");
    io.writeFile(to, DKOD_FILES_SOURCE);
    io.print(JSON.stringify({ ok: true, file: to }));
    return 0;
  }
  if (command === "serve-copy" && folder !== undefined)
    return serveCopy(folder, reportFile, io);
  if (command === "freeze" && folder !== undefined)
    return await freeze(folder, reportFile, io);
  if (command === "unfreeze" && folder !== undefined)
    return await unfreeze(folder, io, argv.includes("--short-path"));
  if (command === "check-build" && folder !== undefined) {
    const rest = argv.slice(2);
    return await checkBuild(folder, rest.find((a) => !a.startsWith("--")), io, { dataInDev: rest.includes("--data-in-dev") });
  }
  if (command === "snapshot" && folder !== undefined)
    return await snapshot(folder, io, argv.slice(2));
  if (command === "clean" && folder !== undefined)
    return await clean(folder, io, argv.slice(2));
  if (command === "switch" && folder !== undefined)
    return switchFolders(folder, reportFile, io);
  if (command === "check-map" && folder !== undefined)
    return await checkMap(folder, io, argv.slice(2));
  if (command === "files" && folder !== undefined)
    return await filesCommand(folder, io, argv.slice(2));
  if (command === "memory" && folder !== undefined)
    return await measureMemory(folder, io, argv.slice(2));
  if (command === "verify" && folder !== undefined)
    return await verifyApp(folder, io, argv.slice(2));
  if (command === "preflight" && folder !== undefined)
    return preflight(folder, io, argv.slice(2));
  io.print(USAGE);
  return 2;
}

var TIMEOUT_MS3 = 5000;
var PAGE_CAP = 300;
var ASSET_CAP = 100;
var BODY_MAX = 2000000;
var HOPS = 3;
var same3 = (a, b) => b !== null && a.status === b.status && a.type === b.type && a.body.trim() === b.body.trim();
var isHtml = (a) => /html/i.test(a.type);
async function discoverRuntime(baseUrl, mapped, codeRoutes, io) {
  const out = { answered: false, pages: [], routes: [], colors: [], fonts: [], buttons: [], tooltips: [] };
  let origin;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return out;
  }
  const doFetch = io.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const get = async (url) => {
    let cur = url;
    for (let hop = 0;hop <= HOPS; hop++) {
      if (new URL(cur).origin !== origin)
        return null;
      const ctl = new AbortController;
      const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS3);
      try {
        const res = await doFetch(cur, { redirect: "manual", signal: ctl.signal });
        const loc = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && loc !== null) {
          const next = new URL(loc, cur).href;
          if (new URL(next).origin !== origin)
            return { status: res.status, type: "", body: "" };
          cur = next;
          continue;
        }
        return { status: res.status, type: res.headers.get("content-type") ?? "", body: (await res.text()).slice(0, BODY_MAX) };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  };
  const root = await get(`${origin}/`);
  if (root === null)
    return out;
  out.answered = true;
  const fallback = await get(`${origin}/__dkod_probe_${Math.random().toString(36).slice(2, 10)}`);
  const colors = new Set;
  const fonts = new Map;
  const buttons = new Set;
  const tooltips = new Set;
  const assets = [];
  const seenAssets = new Set;
  const readMarkup = (html, base) => {
    for (const c of colorsInCode(html))
      colors.add(c);
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
      for (const c of colorsInCss(m[1]))
        colors.add(c);
    for (const f of fontsIn(html, false))
      fonts.set(f.toLowerCase(), f);
    idsIn(html, buttons, tooltips);
    const refs = [
      ...[...html.matchAll(/<link\b[^>]*>/gi)].filter((m) => /rel\s*=\s*["']?stylesheet/i.test(m[0])).map((m) => /href\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1]),
      ...[...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1])
    ];
    for (const ref of refs)
      addAsset(ref, base);
  };
  const addAsset = (ref, base) => {
    if (ref === undefined || assets.length >= ASSET_CAP)
      return;
    try {
      const u = new URL(ref, base);
      u.hash = "";
      if (u.origin === origin && !seenAssets.has(u.href)) {
        seenAssets.add(u.href);
        assets.push(u.href);
      }
    } catch {}
  };
  const queue = ["/", ...mapped.filter((p) => !p.includes(":"))];
  const seen = new Set;
  const pages = new Set;
  const routes = new Set;
  let fetched = 0;
  while (queue.length > 0 && fetched < PAGE_CAP) {
    const path = queue.shift();
    if (seen.has(path))
      continue;
    seen.add(path);
    fetched++;
    const ans = path === "/" ? root : await get(origin + path);
    if (ans === null)
      continue;
    if (path !== "/" && !same3(ans, fallback) && (ans.status !== 200 || !isHtml(ans)) && (ans.status >= 200 && ans.status < 300 || ans.status === 401 || ans.status === 403))
      routes.add(normalizeRoute(path));
    if (ans.status !== 200 || !isHtml(ans))
      continue;
    const isFallback = same3(ans, fallback);
    if (!isFallback)
      pages.add(normalizeRoute(path));
    if (!isFallback || path === "/") {
      readMarkup(ans.body, origin + path);
      for (const m of ans.body.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)) {
        try {
          const u = new URL(m[1], origin + path);
          if (u.origin === origin && !seen.has(u.pathname) && /^[\w./~%:@!$&'()*+,;=-]*$/.test(u.pathname))
            queue.push(u.pathname);
        } catch {}
      }
    }
  }
  if (fallback !== null && fallback.status === 200 && isHtml(fallback))
    readMarkup(fallback.body, `${origin}/`);
  for (const p of new Set([...mapped, ...codeRoutes])) {
    if (p.includes(":") || p.includes("*"))
      continue;
    const ans = await get(origin + p);
    if (ans === null || same3(ans, fallback))
      continue;
    if (ans.status >= 200 && ans.status < 400 || ans.status === 401 || ans.status === 403)
      routes.add(normalizeRoute(p));
  }
  for (let i = 0;i < assets.length; i++) {
    const url = assets[i];
    const ans = await get(url);
    if (ans === null || ans.status !== 200)
      continue;
    const isCss = /css/i.test(ans.type) || /\.css(?:$|\?)/i.test(url);
    if (isCss) {
      for (const c of colorsInCss(ans.body))
        colors.add(c);
      for (const f of fontsIn(ans.body, true))
        fonts.set(f.toLowerCase(), f);
      for (const m of ans.body.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi))
        addAsset(m[1], url);
    } else {
      for (const c of colorsInCode(ans.body))
        colors.add(c);
      for (const f of fontsIn(ans.body, false))
        fonts.set(f.toLowerCase(), f);
      idsIn(ans.body, buttons, tooltips);
    }
  }
  out.pages = [...pages].sort();
  out.routes = [...routes].sort();
  out.colors = [...colors].sort();
  out.fonts = [...fonts.values()].sort();
  out.buttons = [...buttons].sort();
  out.tooltips = [...tooltips].sort();
  return out;
}

var join15 = (dir, name) => dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
var SKIP5 = ["node_modules", ".git", ".venv", ".next", "dist", "build", "vendor", ".dkod", "__pycache__"];
var ASSET_KINDS = ["css", "font", "icon", "image"];
var TEXT_MAX2 = 200;
var FULL_MAP = {
  max: { summary: 20, routes: 2000, routeRefs: 64, stores: 64, storeEnv: 64, services: 500, serviceSettings: 128, settings: 2000, background: 500, localOnly: 500, flows: 500, flowSteps: 100, pages: 1000, pageStates: 5, pageComponents: 500 },
  maxMapBytes: 16 * 1024 * 1024
};
var QUERY_MAX = 4000;
var LOCAL_KEYS = ["tables", "queries", "functions", "design", "original_cannot_run", "not_mapped"];
var NOT_MAPPED_KINDS = ["route", "page", "table", "column", "setting", "color", "function", "query", "font", "button", "service"];
var isRec7 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var CONTROL_ANY = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]");
function safeFile(s) {
  if (s.length === 0 || s.length > 512 || CONTROL_ANY.test(s) || s.startsWith("/") || s.includes("\\"))
    return false;
  return s.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}
function validateMap(json) {
  const problems = [];
  const bad = (path, why) => {
    problems.push(`${path}: ${why}`);
  };
  if (!isRec7(json))
    return ["app-map.json: must be a JSON object"];
  const text = (v, path, opts = {}) => {
    if (typeof v !== "string")
      return bad(path, "must be a string");
    if (v.length > TEXT_MAX2)
      bad(path, `must be at most ${TEXT_MAX2} characters`);
    else if (CONTROL_ANY.test(v))
      bad(path, "must be one line");
    else if (!opts.empty && v.trim() === "")
      bad(path, "must not be empty");
  };
  const file = (v, path) => {
    if (v === null)
      return;
    if (typeof v !== "string" || !safeFile(v))
      bad(path, "must be null or a path inside the original, with no '..' and no leading '/'");
  };
  const pick = (v, values, path) => {
    if (typeof v !== "string" || !values.includes(v))
      bad(path, `must be one of ${values.join(", ")}`);
  };
  const bool = (v, path) => {
    if (typeof v !== "boolean")
      bad(path, "must be true or false");
  };
  const array = (v, path, max, min = 0) => {
    if (!Array.isArray(v)) {
      bad(path, "must be a list");
      return [];
    }
    if (v.length > max)
      bad(path, `must have at most ${max} items`);
    if (v.length < min)
      bad(path, `must have at least ${min} item${min === 1 ? "" : "s"}`);
    return v;
  };
  const texts = (v, path, max, min = 0) => {
    array(v, path, max, min).forEach((t, i) => text(t, `${path}[${i}]`));
  };
  const names = (v, path, max) => {
    array(v, path, max).forEach((n, i) => {
      if (typeof n !== "string" || !isSettingName(n))
        bad(`${path}[${i}]`, "must be a setting NAME (letters, digits, _), never a value");
    });
  };
  const items = (key, max, each) => {
    array(json[key], key, max).forEach((r, i) => {
      if (!isRec7(r))
        return bad(`${key}[${i}]`, "must be an object");
      each(r, `${key}[${i}]`);
    });
  };
  const fields = (r, path, allowed) => {
    for (const k of allowed)
      if (!(k in r))
        bad(`${path}.${k}`, "is missing");
    for (const k of Object.keys(r))
      if (!allowed.includes(k))
        bad(`${path}.${k}`, "is not a field of the app map");
  };
  const keys = ["summary", "routes", "stores", "services", "settings", "background", "local_only", "flows", "pages"];
  for (const k of keys)
    if (!(k in json))
      bad(k, "is missing");
  for (const k of Object.keys(json))
    if (!keys.includes(k) && !LOCAL_KEYS.includes(k))
      bad(k, "is not a field of the app map");
  const max = FULL_MAP.max;
  if ("summary" in json)
    texts(json.summary, "summary", max.summary, 1);
  if ("routes" in json) {
    items("routes", max.routes, (r, p) => {
      fields(r, p, ["kind", "method", "path", "does", "reads", "writes", "file"]);
      pick(r.kind, APP_MAP.routeKinds, `${p}.kind`);
      pick(r.method, APP_MAP.methods, `${p}.method`);
      text(r.path, `${p}.path`);
      text(r.does, `${p}.does`, { empty: true });
      texts(r.reads, `${p}.reads`, max.routeRefs);
      texts(r.writes, `${p}.writes`, max.routeRefs);
      file(r.file, `${p}.file`);
    });
  }
  if ("stores" in json) {
    items("stores", max.stores, (r, p) => {
      fields(r, p, ["engine", "where", "orm", "migrations", "env_names"]);
      pick(r.engine, APP_MAP.storeEngines, `${p}.engine`);
      text(r.where, `${p}.where`);
      for (const k of ["orm", "migrations"])
        if (r[k] !== null)
          text(r[k], `${p}.${k}`);
      names(r.env_names, `${p}.env_names`, max.storeEnv);
    });
  }
  if ("services" in json) {
    items("services", max.services, (r, p) => {
      fields(r, p, ["name", "for", "required", "settings"]);
      text(r.name, `${p}.name`);
      text(r.for, `${p}.for`, { empty: true });
      bool(r.required, `${p}.required`);
      names(r.settings, `${p}.settings`, max.serviceSettings);
    });
  }
  if ("settings" in json) {
    const seen = new Set;
    items("settings", max.settings, (r, p) => {
      fields(r, p, ["name", "used_where", "required", "secret"]);
      if (typeof r.name !== "string" || !isSettingName(r.name))
        bad(`${p}.name`, "must be a setting NAME (letters, digits, _), never a value");
      else if (seen.has(r.name))
        bad(`${p}.name`, `${r.name} is listed twice`);
      else
        seen.add(r.name);
      text(r.used_where, `${p}.used_where`, { empty: true });
      bool(r.required, `${p}.required`);
      bool(r.secret, `${p}.secret`);
    });
  }
  for (const [key, kinds, cap] of [["background", APP_MAP.backgroundKinds, max.background], ["local_only", APP_MAP.localKinds, max.localOnly]]) {
    if (!(key in json))
      continue;
    items(key, cap, (r, p) => {
      fields(r, p, ["kind", "what", "file"]);
      pick(r.kind, kinds, `${p}.kind`);
      text(r.what, `${p}.what`);
      file(r.file, `${p}.file`);
    });
  }
  if ("flows" in json) {
    items("flows", max.flows, (r, p) => {
      fields(r, p, ["name", "steps"]);
      text(r.name, `${p}.name`);
      texts(r.steps, `${p}.steps`, max.flowSteps);
    });
  }
  if ("pages" in json) {
    items("pages", max.pages, (r, p) => {
      fields(r, p, ["path", "name", "states", "components"]);
      text(r.path, `${p}.path`);
      text(r.name, `${p}.name`);
      const states = array(r.states, `${p}.states`, max.pageStates, 1);
      states.forEach((s, i) => pick(s, APP_MAP.pageStates, `${p}.states[${i}]`));
      if (new Set(states).size !== states.length)
        bad(`${p}.states`, "lists a state twice");
      array(r.components, `${p}.components`, max.pageComponents).forEach((c, i) => {
        if (!isRec7(c))
          return bad(`${p}.components[${i}]`, "must be an object");
        fields(c, `${p}.components[${i}]`, ["kind", "name"]);
        pick(c.kind, APP_MAP.componentKinds, `${p}.components[${i}].kind`);
        text(c.name, `${p}.components[${i}].name`);
      });
    });
  }
  if ("tables" in json) {
    array(json.tables, "tables", 200).forEach((t, i) => {
      if (!isRec7(t))
        return bad(`tables[${i}]`, "must be an object");
      fields(t, `tables[${i}]`, ["store", "name", "columns"]);
      text(t.store, `tables[${i}].store`);
      text(t.name, `tables[${i}].name`);
      texts(t.columns, `tables[${i}].columns`, 500);
    });
  }
  if ("queries" in json) {
    array(json.queries, "queries", 2000).forEach((q, i) => {
      if (typeof q !== "string" || q.trim() === "")
        bad(`queries[${i}]`, "must be the SQL string as written in the code");
      else if (q.length > QUERY_MAX)
        bad(`queries[${i}]`, `must be at most ${QUERY_MAX} characters`);
    });
  }
  if ("functions" in json) {
    array(json.functions, "functions", 5000).forEach((f, i) => {
      if (typeof f !== "string" || !/^[\w$.:<>-]{1,120}$/.test(f))
        bad(`functions[${i}]`, "must be a function name");
    });
  }
  if ("original_cannot_run" in json)
    text(json.original_cannot_run, "original_cannot_run");
  if ("not_mapped" in json) {
    items("not_mapped", 2000, (r, p) => {
      fields(r, p, ["kind", "name", "why"]);
      pick(r.kind, NOT_MAPPED_KINDS, `${p}.kind`);
      text(r.name, `${p}.name`);
      text(r.why, `${p}.why`);
    });
  }
  if ("design" in json) {
    const d = json.design;
    if (!isRec7(d))
      bad("design", "must be an object");
    else {
      fields(d, "design", ["colors", "fonts", "buttons", "tooltips"]);
      array(d.colors, "design.colors", 500).forEach((c, i) => {
        if (typeof c !== "string" || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(c))
          bad(`design.colors[${i}]`, "must be a lowercase hex color like #1a2b3c");
      });
      texts(d.fonts, "design.fonts", 100);
      texts(d.buttons, "design.buttons", 1000);
      texts(d.tooltips, "design.tooltips", 1000);
    }
  }
  if (Buffer.byteLength(JSON.stringify(json)) > FULL_MAP.maxMapBytes)
    bad("app-map.json", `must stay under ${FULL_MAP.maxMapBytes} bytes`);
  return problems;
}
function normalizeRoute(path) {
  let p = path.trim().replace(/[?#].*$/, "");
  p = p.replace(/\[\[?\.\.\.[^\]]*\]?\]/g, ":param");
  p = p.replace(/\[[^\]]+\]/g, ":param");
  p = p.replace(/<[^>/]+>/g, ":param");
  p = p.replace(/\{[^}/]+\}/g, ":param");
  p = p.replace(/\/\$[A-Za-z_][\w]*/g, "/:param").replace(/\/:[A-Za-z_][\w]*\??/g, "/:param");
  p = p.replace(/\/\*[\w]*/g, "/:param");
  p = `/${p.replace(/^\/+/, "")}`.replace(/\/+/g, "/");
  return p.length > 1 ? p.replace(/\/$/, "") : p;
}
var CODE4 = /\.(?:[cm]?[jt]sx?|svelte)$/;
var PY = /\.py$/;
var VUE = /\.vue$/i;
var scriptsOf = (text) => [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join(`
`);
var codeOf = (f, text) => VUE.test(f) ? scriptsOf(text) : text;
var IS_TEST = /(?:^|\/)(?:tests?|__tests__|e2e|spec)\/|\.(?:test|spec)\.[a-z]+$|(?:^|\/)test_[^/]*\.py$|_test\.py$/;
var IS_TEST_FILE = /\.(?:test|spec)\.[a-z]+$|(?:^|\/)test_[^/]*\.py$|_test\.py$/;
var ROUTER_FILE = /createBrowserRouter|createHashRouter|createMemoryRouter|createRoutesFromElements|useRoutes|<Routes|<Route\b|RouteObject|\broutes\s*[:=]/;
var RECEIVER = "(?:app|router|routes?|server|fastify|api|[A-Za-z_$][\\w$]*(?:Router|App|Server|Routes))";
var HTTP = /^\.(?:get|post|put|patch|delete|all)$/;
var BOUND_RECEIVER = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[\w$.]+(?:<[^<>=]*>)?\s*)?=\s*(?:express\s*\(|express\.Router\s*\(|Router\s*\()/g;
var SPA_CATCH_ALL = /^\/(?:\*\w*|\(\.\*\)|\{\*\w*\})$/;
function skipArgs(text, from) {
  let depth = 1;
  let i = from;
  while (i < text.length && depth > 0) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== `
`)
        i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === "'" || c === '"' || c === "`") {
      i++;
      while (i < text.length && text[i] !== c)
        i += text[i] === "\\" ? 2 : 1;
    } else if (c === "(")
      depth++;
    else if (c === ")")
      depth--;
    i++;
  }
  return i;
}
var HEALTH2 = "(?:\\/[\\w.-]+)*\\/(?:health|healthz|readyz|ready|readiness|livez|live|ping)";
var HEALTH_OPTION = new RegExp(`\\b(?:[\\w$]*(?:health|probe|readiness|liveness)[\\w$]*|path)["']?\\s*[:=]\\s*(["'\`])(${HEALTH2})\\1`, "gi");
var HEALTH_URL = new RegExp(`\\b(?:req|request)\\.url\\s*(?:={2,3}\\s*|\\.startsWith\\(\\s*)(["'\`])(${HEALTH2})\\1`, "g");
var toMethod = (m) => {
  const up = m.toUpperCase();
  return up === "GET" || up === "POST" || up === "PUT" || up === "PATCH" || up === "DELETE" ? up : "ANY";
};
function packageDirs(files, needle, io, original) {
  const out = [];
  for (const f of files) {
    if (f !== "package.json" && !f.endsWith("/package.json"))
      continue;
    if (needle.test(io.readFile(join15(original, f)) ?? ""))
      out.push(f.slice(0, f.length - "package.json".length));
  }
  return out;
}
var under = (file, dirs) => dirs.find((d) => file.startsWith(d)) ?? null;
var HANDLER_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE)$/;
function handlerMethods(text) {
  const methods = new Set;
  for (const m of text.matchAll(/\bexport\s+(?:async\s+)?(?:function\s*\*?|const|let|var)\s+(GET|POST|PUT|PATCH|DELETE)\b/g))
    methods.add(m[1]);
  for (const m of text.matchAll(/\bexport\s+(?:const|let|var)\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(/[:=]/)[0].trim();
      if (HANDLER_METHOD.test(name))
        methods.add(name);
    }
  }
  for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (HANDLER_METHOD.test(name))
        methods.add(name);
    }
  }
  return methods.size > 0 ? [...methods].sort() : ["ANY"];
}
function fileRoutes(files, io, original) {
  const out = [];
  const add = (path, file, method = "GET") => out.push({ path: normalizeRoute(path), method, file, relative: false });
  const addHandler = (path, file) => {
    for (const method of handlerMethods(io.readFile(join15(original, file)) ?? ""))
      add(path, file, method);
  };
  const next = packageDirs(files, /"next"\s*:/, io, original);
  const remix = packageDirs(files, /"@remix-run\/|"@react-router\/|"react-router"\s*:/, io, original);
  const dropGroups = (segs) => segs.filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@"));
  for (const f of files) {
    if (IS_TEST.test(f) && (IS_TEST_FILE.test(f) || /(?:^|\/)(?:tests|__tests__|e2e)\//.test(f)))
      continue;
    let m;
    if ((m = /^((?:.*\/)?)(?:src\/)?app\/(?:(.*)\/)?(page|route)\.(?:[jt]sx?|mdx)$/.exec(f)) !== null && under(f, next) !== null) {
      const path = dropGroups((m[2] ?? "").split("/").filter(Boolean)).join("/");
      if (m[3] === "route")
        addHandler(path, f);
      else
        add(path, f);
    } else if ((m = /^((?:.*\/)?)(?:src\/)?pages\/(.+)\.(?:[jt]sx?|mdx)$/.exec(f)) !== null && under(f, next) !== null) {
      const segs = m[2].split("/");
      if (/^_(?:app|document|error|middleware)$/.test(segs[segs.length - 1]) || segs[0] === "_next")
        continue;
      if (segs[segs.length - 1] === "index")
        segs.pop();
      add(segs.join("/"), f);
    } else if ((m = /(?:^|\/)src\/routes\/(?:(.*)\/)?\+(?:page|server)\.(?:svelte|[jt]s)$/.exec(f)) !== null) {
      const path = dropGroups((m[1] ?? "").split("/").filter(Boolean)).join("/");
      if (f.includes("+server."))
        addHandler(path, f);
      else
        add(path, f);
    } else if ((m = /(?:^|\/)app\/routes\/(?:([^/]+)\.(?:[jt]sx?|mdx)|([^/]+)\/(?:route|index)\.(?:[jt]sx?|mdx))$/.exec(f)) !== null && under(f, remix) !== null) {
      const flat = m[1] ?? m[2];
      if (flat === "root" || flat.startsWith("__"))
        continue;
      const segs = flat.split(".").map((s) => s.replace(/_$/, "")).filter((s) => s !== "" && !s.startsWith("_") && s !== "route");
      add(segs.join("/"), f);
    }
  }
  return out;
}
function routesObjectPaths(text) {
  const out = [];
  for (const m of text.matchAll(/\broutes\s*:\s*\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < text.length && depth > 0) {
      const c = text[i];
      if (c === "/" && text[i + 1] === "/") {
        const end = text.indexOf(`
`, i + 2);
        i = end < 0 ? text.length : end;
        continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        i = end < 0 ? text.length : end + 2;
        continue;
      }
      if (c === "'" || c === '"' || c === "`") {
        const start = i;
        i++;
        while (i < text.length && text[i] !== c)
          i += text[i] === "\\" ? 2 : 1;
        if (depth === 1) {
          let j = i + 1;
          while (j < text.length && /\s/.test(text[j]))
            j++;
          if (text[j] === ":")
            out.push(text.slice(start + 1, i));
        }
        i++;
        continue;
      }
      if (c === "{")
        depth++;
      else if (c === "}")
        depth--;
      i++;
    }
  }
  return out;
}
function sourceRoutes(files, io, original) {
  const out = [];
  for (const f of files) {
    if (IS_TEST.test(f))
      continue;
    if (/(?:^|\/)netlify\.toml$/.test(f)) {
      const toml = io.readFile(join15(original, f));
      for (const m of (toml ?? "").matchAll(/^\s*from\s*=\s*(["'])(\/[^"']*)\1/gm)) {
        if (!SPA_CATCH_ALL.test(m[2]) && !/\s/.test(m[2]))
          out.push({ path: normalizeRoute(m[2]), method: "ANY", file: f, relative: false });
      }
      continue;
    }
    if (!CODE4.test(f) && !PY.test(f))
      continue;
    const text = io.readFile(join15(original, f));
    if (text === null)
      continue;
    const add = (path, method = "GET") => {
      if (path === "" || path === "*" || SPA_CATCH_ALL.test(path) || path.includes("${") || /^https?:/.test(path) || /\s/.test(path))
        return;
      out.push({ path: normalizeRoute(path), method: toMethod(method), file: f, relative: !path.startsWith("/") });
    };
    for (const m of text.matchAll(HEALTH_OPTION))
      add(m[2]);
    for (const m of text.matchAll(HEALTH_URL))
      add(m[2]);
    if (/\bcreateServer\s*\(|from\s+["'](?:node:)?https?["']|require\(\s*["'](?:node:)?https?["']\s*\)/.test(text)) {
      for (const m of text.matchAll(/\b(?:pathname|path|url)\s*(?:={2,3}\s*|\.startsWith\(\s*)(["'`])(\/[^"'`]*)\1/g))
        add(m[2]);
      if (/switch\s*\(\s*(?:[\w$.]*\.)?(?:pathname|path|url)\s*\)/.test(text)) {
        for (const m of text.matchAll(/\bcase\s+(["'`])(\/[^"'`]*)\1\s*:/g))
          add(m[2]);
      }
    }
    if (/\bBun\s*\.\s*serve\s*\(/.test(text)) {
      for (const p of routesObjectPaths(text))
        add(p, "ANY");
      for (const m of text.matchAll(/\b(?:pathname|path|url)\s*(?:={2,3}\s*|!==?\s*|\.startsWith\(\s*|\.includes\(\s*)(["'`])(\/[^"'`]*)\1/g))
        add(m[2], "ANY");
      for (const m of text.matchAll(/(["'`])(\/[^"'`]*)\1\s*(?:==={1,3}\s*|!==?)\s*(?:[\w$.]*\.)?(?:pathname|path|url)\b/g))
        add(m[2], "ANY");
      if (/switch\s*\(\s*(?:[\w$.]*\.)?(?:pathname|path|url)\s*\)/.test(text)) {
        for (const m of text.matchAll(/\bcase\s+(["'`])(\/[^"'`]*)\1\s*:/g))
          add(m[2], "ANY");
      }
      for (const m of text.matchAll(/\/\^\\\/([\w-]+(?:\/[\w-]+)*)/g))
        add(`/${m[1]}`, "ANY");
    }
    const fn = /(?:^|\/)netlify\/functions\/([^/]+?)(?:\/index)?\.[cm]?[jt]s$/.exec(f);
    if (fn !== null)
      add(`/.netlify/functions/${fn[1]}`, "ANY");
    if (PY.test(f)) {
      for (const m of text.matchAll(/@[A-Za-z_][\w.]*\.(get|post|put|patch|delete|route|api_route)\(\s*(["'])(\/[^"']*)\2/g))
        add(m[3], m[1]);
      continue;
    }
    if (ROUTER_FILE.test(text)) {
      for (const m of text.matchAll(/<Route\b[^>]*?\bpath=(?:\{\s*)?(["'`])([^"'`]*)\1/g))
        add(m[2]);
      for (const m of text.matchAll(/\bpath:\s*(["'`])([^"'`]*)\1/g))
        add(m[2]);
    }
    const bound = [...text.matchAll(BOUND_RECEIVER)].map((m) => m[1].replace(/\$/g, "\\$"));
    const receiver = bound.length > 0 ? `(?:${RECEIVER}|${bound.join("|")})` : RECEIVER;
    const chain = new RegExp(`(?<![\\w$.])${receiver}\\s*\\.route\\(\\s*(["'\`])(\\/[^"'\`]*)\\1\\s*\\)`, "g");
    for (const m of text.matchAll(chain)) {
      let i = m.index + m[0].length;
      for (;; ) {
        const step = /\s*\.(get|post|put|patch|delete|all)\s*\(/y;
        step.lastIndex = i;
        const next = step.exec(text);
        if (next === null)
          break;
        add(m[2], next[1]);
        i = skipArgs(text, i + next[0].length);
      }
    }
    const call = new RegExp(`\\b${receiver}(\\.(?:get|post|put|patch|delete|all))\\(\\s*(["'\`])(\\/[^"'\`]*)\\2`, "g");
    for (const m of text.matchAll(call))
      if (HTTP.test(m[1]))
        add(m[3], m[1].slice(1));
    for (const m of text.matchAll(/\bfastify\.route\(\s*\{([^}]*?)\burl:\s*(["'`])(\/[^"'`]*)\2([^}]*)\}/g)) {
      const given = /\bmethod:\s*(\[[^\]]*\]|["'`]\w+["'`])/.exec(`${m[1]}${m[4]}`);
      const methods = given === null ? [] : [...given[1].matchAll(/\w+/g)].map((x) => x[0]);
      for (const method of methods.length > 0 ? methods : ["ANY"])
        add(m[3], method);
    }
  }
  return out;
}
function discoverRoutes(original, io) {
  const files = io.walk(original, SKIP5);
  const all = [...fileRoutes(files, io, original), ...sourceRoutes(files, io, original)];
  const seen = new Set;
  return all.filter((r) => {
    const key = `${r.method} ${r.path}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}
function discoverRouteExtras(original, io) {
  const websocket = new Set;
  const cron = new Set;
  let branchesOnPath = false;
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f) || !CODE4.test(f) && !PY.test(f))
      continue;
    const text = io.readFile(join15(original, f));
    if (text === null)
      continue;
    if (PY.test(f)) {
      for (const m of text.matchAll(/@[A-Za-z_][\w.]*\.websocket\(\s*(["'])(\/[^"']*)\1/g))
        websocket.add(m[2]);
      continue;
    }
    if (/\bpathname\s*(?:==|===|!=|!==)/.test(text) || /(?:==|===|!=|!==)\s*(?:[\w$.]*\.)?pathname\b/.test(text))
      branchesOnPath = true;
    if (/\bpathname\b[^;\n]{0,40}?\.(?:startsWith|includes|match|endsWith)\s*\(/.test(text))
      branchesOnPath = true;
    if (/switch\s*\(\s*(?:[\w$.]*\.)?(?:pathname|path|url)\s*\)/.test(text))
      branchesOnPath = true;
    if (/\/\^\\\/[\w/-]/.test(text) && /\bpathname\b|\burl\b/.test(text))
      branchesOnPath = true;
    const upgrades = [...text.matchAll(/\.upgrade\s*\(/g)];
    for (const u of upgrades) {
      const before = text.slice(Math.max(0, u.index - 800), u.index);
      const checks = [...before.matchAll(/\bpathname\s*(?:==|===|!=|!==)\s*(["'`])(\/[^"'`]*)\1/g)];
      websocket.add(checks.length > 0 ? checks[checks.length - 1][2] : "(upgrade)");
    }
    if (upgrades.length === 0 && /\bBun\s*\.\s*serve\s*\(/.test(text) && /\bwebsocket\s*:/.test(text))
      websocket.add("(websocket)");
    for (const m of text.matchAll(/\bBun\s*\.\s*cron\s*\(\s*(["'`])((?:(?!\1).)*)\1/g))
      cron.add(m[2]);
    for (const m of text.matchAll(/\bBun\s*\.\s*cron\s*\(\s*\{([\s\S]*?)\}\s*\)/g)) {
      const s = /\bschedule\s*:\s*(["'`])((?:(?!\1).)*)\1/.exec(m[1]);
      if (s !== null)
        cron.add(s[2]);
    }
    for (const m of text.matchAll(/\bcron\s*\.\s*schedule\s*\(\s*(["'`])((?:(?!\1).)*)\1/g))
      cron.add(m[2]);
  }
  return { websocket: [...websocket].sort(), cron: [...cron].sort(), branchesOnPath };
}
var bare = (s) => s.replace(/[`"'[\]]/g, "");
var CONSTRAINT = /^(?:primary|foreign|unique|constraint|check|key|index|fulltext|exclude)$/i;
function discoverTables(original, io) {
  const out = new Map;
  const put = (name, cols) => {
    const set = out.get(name) ?? new Set;
    for (const c of cols)
      set.add(c);
    out.set(name, set);
  };
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f))
      continue;
    if (/(?:^|\/)data\/.+\.csv$/i.test(f)) {
      const header = (io.readFile(join15(original, f)) ?? "").split(/\r?\n/, 1)[0] ?? "";
      put((f.split("/").pop() ?? f).replace(/\.csv$/i, ""), header.split(",").map((c) => bare(c.trim())).filter((c) => c !== ""));
      continue;
    }
    if (!/\.sql$/i.test(f) && !CODE4.test(f) && !PY.test(f))
      continue;
    const raw = io.readFile(join15(original, f));
    if (raw === null)
      continue;
    const text = raw.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
    for (const m of text.matchAll(/CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[\]\w.]+)\s*\(/gi)) {
      const name = bare(m[1]).split(".").pop();
      const cols = [];
      let depth = 1;
      let cur = "";
      const flush = () => {
        const first = bare(cur.trim().split(/[\s(]+/)[0] ?? "");
        if (first !== "" && !CONSTRAINT.test(first))
          cols.push(first);
        cur = "";
      };
      for (let i = m.index + m[0].length;i < text.length; i++) {
        const ch = text[i];
        if (ch === "(")
          depth++;
        else if (ch === ")" && --depth === 0)
          break;
        if (ch === "," && depth === 1)
          flush();
        else
          cur += ch;
      }
      flush();
      put(name, cols);
    }
  }
  return out;
}
var ENV_READS = [
  /\bprocess\.env\.([A-Za-z_]\w*)/g,
  /\bprocess\.env\[\s*(["'`])([A-Za-z_]\w*)\1\s*\]/g,
  /\bimport\.meta\.env\.([A-Za-z_]\w*)/g,
  /\bos\.environ\[\s*(["'])([A-Za-z_]\w*)\1\s*\]/g,
  /\bos\.environ\.get\(\s*(["'])([A-Za-z_]\w*)\1/g,
  /\bos\.getenv\(\s*(["'])([A-Za-z_]\w*)\1/g
];
var VITE_BUILTIN = new Set(["MODE", "DEV", "PROD", "SSR", "BASE_URL"]);
var ENV_FILE3 = /^(?:.*\.)?env(?:\..+)?$|\.example$/;
var ENV_SCHEMA = /^env\.[cm]?[jt]s$/;
function discoverSettings(original, io) {
  const names = new Set;
  for (const f of io.walk(original, SKIP5)) {
    const base = f.split("/").pop();
    if (IS_TEST.test(f) && ENV_FILE3.test(base))
      continue;
    if (ENV_FILE3.test(base) && !CODE4.test(base) && !PY.test(base) && !VUE.test(base)) {
      for (const line of (io.readFile(join15(original, f)) ?? "").split(/\r?\n/)) {
        const key = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/.exec(line)?.[1];
        if (key !== undefined)
          names.add(key);
      }
      continue;
    }
    if (IS_TEST.test(f) || !CODE4.test(f) && !PY.test(f) && !VUE.test(f))
      continue;
    const raw = io.readFile(join15(original, f));
    if (raw === null)
      continue;
    const text = codeOf(f, raw);
    for (const re of ENV_READS)
      for (const m of text.matchAll(re))
        if (!VITE_BUILTIN.has(m[2] ?? m[1]))
          names.add(m[2] ?? m[1]);
    for (const m of text.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g)) {
      for (const part of m[1].split(",")) {
        const name = part.split(/[:=]/)[0].trim();
        if (/^[A-Za-z_]\w*$/.test(name) && !VITE_BUILTIN.has(name))
          names.add(name);
      }
    }
    if (ENV_SCHEMA.test(base))
      for (const m of text.matchAll(/^\s*["']?([A-Z][A-Z0-9_]*)["']?\s*:/gm))
        names.add(m[1]);
  }
  return [...names].sort();
}
function colorsInCode(raw) {
  const HEX = /(?<=[:(,]\s*)#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|(?<!(?:href|id)\s*=\s*['"`])(?<=['"`])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=['"`])/g;
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
  return [...code.matchAll(HEX)].map((c) => `#${(c[1] ?? c[2]).toLowerCase()}`);
}
function colorsInCss(raw) {
  const out = [];
  const text = raw.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const d of text.matchAll(/[\w-]+\s*:\s*([^;{}]+)(?=[;}]|$)/g)) {
    for (const c of d[1].replace(/url\([^)]*\)/gi, " ").matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g))
      out.push(`#${c[1].toLowerCase()}`);
  }
  return out;
}
function discoverColors(original, io) {
  const colors = new Set;
  for (const f of io.walk(original, SKIP5)) {
    if (/\.[cm]?[jt]sx?$/.test(f)) {
      if (IS_TEST.test(f))
        continue;
      for (const c of colorsInCode(io.readFile(join15(original, f)) ?? ""))
        colors.add(c);
      continue;
    }
    if (!/\.(?:css|scss|sass|less)$/i.test(f))
      continue;
    for (const c of colorsInCss(io.readFile(join15(original, f)) ?? ""))
      colors.add(c);
  }
  return [...colors].sort();
}
var KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "constructor", "return", "function", "with", "else", "do", "try", "super", "await", "typeof", "new"]);
var MARKUP = /\.(?:html?|vue)$/i;
function discoverFunctions(original, io) {
  const names = new Set;
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f) || !CODE4.test(f) && !PY.test(f) && !VUE.test(f))
      continue;
    const raw = io.readFile(join15(original, f));
    if (raw === null)
      continue;
    const text = codeOf(f, raw);
    const add = (n) => {
      if (n !== undefined && !KEYWORDS.has(n))
        names.add(n);
    };
    if (PY.test(f)) {
      for (const m of text.matchAll(/^[ \t]*(?:async[ \t]+)?def[ \t]+(\w+)/gm))
        add(m[1]);
      continue;
    }
    for (const m of text.matchAll(/\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/g))
      add(m[1]);
    for (const m of text.matchAll(/(?<![\w$.=!<>])([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=\n]+)?=>|[A-Za-z_$][\w$]*\s*=>)/g))
      add(m[1]);
    for (const m of text.matchAll(/^[ \t]*(?:(?:public|private|protected|static|async|override|get|set)\s+)*([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*(?::\s*[^{;=\n]+)?\{/gm))
      add(m[1]);
  }
  return [...names].sort();
}
function queryId(q) {
  return `q:${createHash5("sha256").update(normalizeQuery(q)).digest("hex").slice(0, 12)}`;
}
function normalizeQuery(sql) {
  return sql.replace(/\s+/g, " ").trim().replace(/\s*;$/, "");
}
var SQL_START = /^\s*(?:(?:select|insert|update|delete)\s[\s\S]*\b(?:from|into|set)\b|update\s+(?:only\s+)?\S+(?:\s+(?:as\s+)?\w+)?\s+set\s|with\s+(?:recursive\s+)?\w+\s+as\s*\()/i;
var LITERAL = /"""([\s\S]*?)"""|'''([\s\S]*?)'''|`([^`]*)`|"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g;
function discoverQueries(original, io) {
  const out = new Set;
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f) || !CODE4.test(f) && !PY.test(f) && !VUE.test(f) && !/\.(?:html?|sql)$/i.test(f))
      continue;
    const text = io.readFile(join15(original, f));
    if (text === null)
      continue;
    for (const m of text.matchAll(LITERAL)) {
      const body = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? "";
      if (SQL_START.test(body))
        out.add(normalizeQuery(body));
    }
  }
  return [...out].sort();
}
var GENERIC_FONT = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|inherit|initial|unset|revert|-[\w-]+|blinkmacsystemfont)$/i;
function normalizeFontStack(list) {
  return list.replace(/!important/gi, "").split(",").map((p) => p.trim().replace(/^["'`]+|["'`]+$/g, "").trim().toLowerCase()).filter((p) => p !== "").join(",");
}
function fontsIn(text, isStyle, stacks) {
  const out = [];
  const put = (list) => {
    let named = false;
    for (const part of list.replace(/!important/gi, "").split(",")) {
      const name = part.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
      if (name === "" || GENERIC_FONT.test(name) || /var\(|\$\{|[(){}]/.test(name))
        continue;
      out.push(name);
      named = true;
    }
    if (named)
      stacks?.add(list.replace(/!important/gi, "").trim());
  };
  for (const m of text.matchAll(/font-family\s*:\s*([^;{}\n]+)/gi))
    put(m[1].replace(/["'`,)\s]+$/, ""));
  if (!isStyle)
    for (const m of text.matchAll(/\bfontFamily\s*:\s*(["'`])([^"'`]*)\1/g))
      put(m[2]);
  return out;
}
function scanFonts(original, io) {
  const fonts = new Map;
  const stacks = new Set;
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f) || !STYLE.test(f) && !CODE4.test(f) && !MARKUP.test(f))
      continue;
    const text = io.readFile(join15(original, f));
    if (text === null)
      continue;
    for (const name of fontsIn(text, STYLE.test(f), stacks))
      fonts.set(name.toLowerCase(), name);
  }
  return { families: [...fonts.values()].sort(), stacks: [...stacks].sort() };
}
function discoverFonts(original, io) {
  return scanFonts(original, io).families;
}
function discoverFontStacks(original, io) {
  return scanFonts(original, io).stacks;
}
var STYLE = /\.(?:css|scss|sass|less)$/i;
var TAG = /<([A-Za-z][\w.]*)((?:\s[^<>]*?)?)\/?>/g;
var BUTTON_NAME = /(?:^|\s)name\s*=\s*(?:\{\s*)?["'`]([^"'`{}$]+)["'`]/;
var TOOLTIP_ATTR = /\b(data-tooltip-id|data-tip-id|data-tooltip|aria-describedby)\s*=\s*(?:\{\s*)?["'`]([^"'`{}$]+)["'`]/g;
var TOOLTIP_FLAG = /(?:^|\s)(?:title|data-tooltip|data-tip)(?=[\s=/>]|$)/;
var ELEMENT_ID = /\b(?:id|data-testid)\s*[=:]\s*(?:\{\s*)?["'`]([^"'`{}$]+)["'`]/;
function idsIn(text, buttons, tooltips) {
  for (const m of text.matchAll(TAG)) {
    const attrs = m[2];
    const isButton = /^button$/i.test(m[1]) || /\brole\s*=\s*["']button["']/.test(attrs);
    if (isButton) {
      const name = BUTTON_NAME.exec(attrs)?.[1];
      if (name !== undefined)
        buttons.add(name);
    }
    for (const t of attrs.matchAll(TOOLTIP_ATTR)) {
      const ids = t[1] === "aria-describedby" ? t[2].trim().split(/\s+/) : [t[2]];
      for (const id of ids)
        if (id !== "")
          tooltips.add(id);
    }
    const id = ELEMENT_ID.exec(attrs)?.[1];
    if (id === undefined)
      continue;
    if (isButton)
      buttons.add(id);
    else if (m[1] === "Tooltip" || TOOLTIP_FLAG.test(attrs.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "")))
      tooltips.add(id);
    else if (/^tip-/.test(id))
      tooltips.add(id);
  }
}
function discoverButtons(original, io) {
  const buttons = new Set;
  const tooltips = new Set;
  for (const f of io.walk(original, SKIP5)) {
    if (IS_TEST.test(f) || !CODE4.test(f) && !MARKUP.test(f))
      continue;
    const text = io.readFile(join15(original, f));
    if (text === null)
      continue;
    idsIn(text, buttons, tooltips);
  }
  return { buttons: [...buttons].sort(), tooltips: [...tooltips].sort() };
}
var HOST_URL = /https?:\/\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
var HOST_FILE = /\.(?:html?|vue|css|scss|sass|less|sql)$/i;
var SKIP_HOST = /^(?:localhost|127\.|0\.0\.0\.0|(?:www\.)?w3\.org$|(?:www\.)?schema\.org$|json-schema\.org$|xmlns\.com$|example\.(?:com|org|net)$)/i;
var SDKS = [
  [/^stripe$|^@stripe\//, "stripe"],
  [/^@sentry\/|^sentry[-_]sdk$/, "sentry"],
  [/^@aws-sdk\/|^aws-sdk$|^boto3$/, "aws"],
  [/^firebase(?:-admin)?(?:\/|$)|^firebase_admin$/, "firebase"],
  [/^openai$/, "openai"],
  [/^twilio$/, "twilio"],
  [/^@slack\/|^slack_sdk$/, "slack"],
  [/^@anthropic-ai\/sdk$|^anthropic$/, "anthropic"],
  [/^@sendgrid\//, "sendgrid"]
];
var sdkName = (pkg) => SDKS.find(([re]) => re.test(pkg))?.[1] ?? null;
function discoverServices(original, io) {
  const out = new Set;
  for (const f of io.walk(original, SKIP5)) {
    const isPkg = f === "package.json" || f.endsWith("/package.json");
    const py = PY.test(f);
    const plain = HOST_FILE.test(f) || ENV_FILE3.test(f.split("/").pop()) && !CODE4.test(f) && !py;
    if (IS_TEST.test(f) || !isPkg && !plain && !CODE4.test(f) && !py)
      continue;
    const raw = io.readFile(join15(original, f));
    if (raw === null)
      continue;
    if (isPkg) {
      const parsed = readJson(raw);
      const pkg = parsed.ok && isRec7(parsed.value) ? parsed.value : {};
      for (const key of ["dependencies", "devDependencies"]) {
        const deps = pkg[key];
        if (isRec7(deps))
          for (const name of Object.keys(deps)) {
            const c = sdkName(name);
            if (c !== null)
              out.add(c);
          }
      }
      continue;
    }
    if (plain) {
      for (const m of raw.matchAll(HOST_URL))
        if (!SKIP_HOST.test(m[1]))
          out.add(m[1].toLowerCase());
      continue;
    }
    const text = py ? raw.replace(/^[ \t]*#.*$/gm, "") : raw.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
    for (const m of text.matchAll(HOST_URL))
      if (!SKIP_HOST.test(m[1]))
        out.add(m[1].toLowerCase());
    const mods = py ? [...text.matchAll(/^[ \t]*(?:import|from)[ \t]+([\w]+)/gm)].map((m) => m[1]) : [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)(["'])([^"']+)\1/g)].map((m) => m[2]);
    for (const mod of mods) {
      const c = sdkName(mod);
      if (c !== null)
        out.add(c);
    }
  }
  return [...out].sort();
}
function pageSlug(path) {
  const slug = path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return slug === "" ? "home" : slug;
}
function serverToolDirs(list) {
  const out = [];
  for (const prefix of ["/opt/homebrew/opt", "/usr/local/opt"]) {
    for (const name of list(prefix)) {
      if (/^(?:postgresql|mysql|mariadb|redis|mongodb-community)(?:@.*)?$/.test(name))
        out.push(`${prefix}/${name}/bin`);
    }
  }
  const app = "/Applications/Postgres.app/Contents/Versions";
  for (const name of list(app))
    out.push(`${app}/${name}/bin`);
  return out;
}
function installedServers(map, original, io) {
  const need = new Set;
  for (const s of Array.isArray(map.stores) ? map.stores : []) {
    if (isRec7(s) && typeof s.engine === "string")
      need.add(s.engine.toLowerCase());
  }
  const DEPS = [
    [/^(?:pg|postgres|pg-promise|@neondatabase\/serverless|@vercel\/postgres|psycopg2?(?:-binary)?|asyncpg)$/, "postgres"],
    [/^(?:ioredis|redis|redis-py)$/, "redis"],
    [/^(?:mysql2?|mysqlclient|pymysql)$/, "mysql"],
    [/^(?:mongodb|mongoose|pymongo)$/, "mongodb"]
  ];
  for (const f of io.walk(original, SKIP5)) {
    const base = f.split("/").pop();
    const text = /^package\.json$|^requirements[\w.-]*\.txt$|^pyproject\.toml$/.test(base) ? io.readFile(join15(original, f)) : null;
    if (text === null)
      continue;
    let deps;
    if (base === "package.json") {
      const parsed = readJson(text);
      const pkg = parsed.ok && isRec7(parsed.value) ? parsed.value : {};
      deps = ["dependencies", "devDependencies"].flatMap((k) => isRec7(pkg[k]) ? Object.keys(pkg[k]) : []);
    } else {
      deps = [...text.matchAll(/(?:^|["'\s])([A-Za-z][\w.-]*)(?=\s*(?:[=<>~!\[;"',]|$))/gm)].map((m) => m[1].toLowerCase());
    }
    for (const d of deps)
      for (const [re, engine] of DEPS)
        if (re.test(d))
          need.add(engine);
  }
  const PROGRAMS = [
    ["postgres", ["postgres", "pg_ctl"]],
    ["redis", ["redis-server"]],
    ["mysql", ["mysqld"]],
    ["mongodb", ["mongod"]]
  ];
  const out = [];
  for (const [engine, programs] of PROGRAMS) {
    if (!need.has(engine) && !(engine === "mysql" && need.has("mariadb")))
      continue;
    const found = programs.find((p) => io.hasTool(p));
    if (found !== undefined)
      out.push(found);
  }
  return out;
}
var readJson = (text) => {
  if (text === null)
    return { ok: false, why: "not found" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, why: "not valid JSON" };
  }
};
var DEV_OVERLAY_NAME = /nextjs-portal|nextjs-dev-indicator/i;
function recordsDevOverlay(value, top = true) {
  if (typeof value === "string")
    return DEV_OVERLAY_NAME.test(value);
  if (Array.isArray(value))
    return value.some((v) => recordsDevOverlay(v, false));
  if (isRec7(value)) {
    if (top && "dev_overlay" in value) {
      const o = value.dev_overlay;
      if (Array.isArray(o) && o.length > 0 || typeof o === "string" && o !== "" || o === true || isRec7(o) && Object.keys(o).length > 0)
        return true;
    }
    return Object.entries(value).some(([k, v]) => DEV_OVERLAY_NAME.test(k) || recordsDevOverlay(v, false));
  }
  return false;
}
function devOverlayStates(mapDir, io) {
  const out = [];
  for (const rel of io.walk(join15(mapDir, "design"), [])) {
    const m = /^pages[/]([^/]+)[/]([^/]+)[.]json$/.exec(rel);
    if (m === null)
      continue;
    const parsed = readJson(io.readFile(join15(join15(mapDir, "design"), rel)));
    if (parsed.ok && recordsDevOverlay(parsed.value))
      out.push(`${m[1]}/${m[2]}`);
  }
  return out.sort();
}
function frameStates(mapDir, io) {
  const out = [];
  for (const rel of io.walk(join15(mapDir, "design"), [])) {
    const m = /^pages[/]([^/]+)[/]([^/]+)[.]json$/.exec(rel);
    if (m === null)
      continue;
    const parsed = readJson(io.readFile(join15(join15(mapDir, "design"), rel)));
    const frames = parsed.ok && typeof parsed.value === "object" && parsed.value !== null ? parsed.value.frames : undefined;
    if (Array.isArray(frames) && frames.length > 0 && frames.every((f) => typeof f === "string"))
      out.push(`${m[1]}/${m[2]}`);
  }
  return out.sort();
}
var designFramed = (framed) => (title) => {
  const m = /@design\s+(\/\S*)\s+([a-z_]+)/.exec(title);
  return m !== null && framed.has(`${pageSlug(normalizeRoute(m[1]))}/${m[2]}`);
};
async function checkMap(folder, io, args = []) {
  const flag = args.findIndex((a) => a === "--original-url" || a.startsWith("--original-url="));
  const originalUrl = flag < 0 ? "" : args[flag].startsWith("--original-url=") ? args[flag].slice(15) : args[flag + 1] ?? "";
  const dir = folder === "" ? io.cwd : folder;
  const original = originalOf(io.readFile(join15(dir, ".dkod/migration.json")));
  if (original === null) {
    io.print("dkod-migrate: no .dkod/migration.json with an original app in this folder. Do step 1 of the dkod-migrate skill first.");
    return 2;
  }
  const mapDir = join15(dir, ".dkod/map");
  const problems = [];
  const missing = [];
  const noShot = [];
  const counts = { routes: 0, pages: 0, stores: 0, tables: 0, services: 0, settings: 0, queries: 0, functions: 0, design: 0, found_routes: 0, screenshots: 0, assets: 0 };
  const parsed = readJson(io.readFile(join15(mapDir, "app-map.json")));
  const designFiles = new Set(io.walk(join15(mapDir, "design"), []));
  let map = null;
  if (!parsed.ok)
    problems.push(`app-map.json: ${parsed.why}`);
  else {
    problems.push(...validateMap(parsed.value));
    if (isRec7(parsed.value))
      map = parsed.value;
  }
  const list = (key) => map !== null && Array.isArray(map[key]) ? map[key].filter(isRec7) : [];
  const routes = list("routes");
  const pages = list("pages");
  for (const key of ["routes", "pages", "stores", "tables", "services", "settings", "queries", "functions"])
    counts[key] = map !== null && Array.isArray(map[key]) ? map[key].length : 0;
  const design = map !== null && isRec7(map.design) ? map.design : {};
  const designList = (k) => Array.isArray(design[k]) ? design[k].filter((s) => typeof s === "string") : [];
  counts.design = ["colors", "fonts", "buttons", "tooltips"].reduce((n, k) => n + designList(k).length, 0);
  const mapped = [];
  for (const r of routes)
    if (typeof r.path === "string")
      mapped.push({ method: typeof r.method === "string" ? toMethod(r.method) : "ANY", path: normalizeRoute(r.path) });
  for (const r of pages)
    if (typeof r.path === "string")
      mapped.push({ method: "GET", path: normalizeRoute(r.path) });
  const fits = (m, r) => m.method === "ANY" || r.method === "ANY" || m.method === r.method;
  const found = discoverRoutes(original, io);
  counts.found_routes = found.length;
  for (const r of found) {
    const covered = mapped.some((m) => fits(m, r) && (m.path === r.path || r.relative && m.path.endsWith(r.path)));
    if (!covered)
      missing.push(`${r.method} ${r.path}`);
  }
  if (found.length === 0 && mapped.length > 0)
    problems.push("original: no route found in its router files, check that `original` in .dkod/migration.json is the app's folder");
  const missingTables = [];
  const missingColumns = [];
  if (map !== null) {
    const mappedTables = new Map;
    for (const t of list("tables")) {
      if (typeof t.name !== "string")
        continue;
      const set = mappedTables.get(t.name.toLowerCase()) ?? new Set;
      for (const c of Array.isArray(t.columns) ? t.columns : [])
        if (typeof c === "string")
          set.add(c.toLowerCase());
      mappedTables.set(t.name.toLowerCase(), set);
    }
    for (const [name, cols] of discoverTables(original, io)) {
      const have = mappedTables.get(name.toLowerCase());
      if (have === undefined) {
        missingTables.push(name);
        continue;
      }
      for (const c of cols)
        if (!have.has(c.toLowerCase()))
          missingColumns.push(`${name}.${c}`);
    }
  }
  const mappedSettings = new Set(list("settings").flatMap((s) => typeof s.name === "string" ? [s.name] : []));
  const missingSettings = map === null ? [] : discoverSettings(original, io).filter((n) => !mappedSettings.has(n));
  const mappedColors = new Set(designList("colors").map((c) => c.toLowerCase()));
  const missingColors = map === null ? [] : discoverColors(original, io).filter((c) => !mappedColors.has(c));
  const mappedFunctions = new Set((map !== null && Array.isArray(map.functions) ? map.functions : []).flatMap((f) => typeof f === "string" ? [f, f.split(/[.:]/).pop()] : []));
  const missingFunctions = map === null ? [] : discoverFunctions(original, io).filter((n) => !mappedFunctions.has(n));
  const mappedQueries = new Set((map !== null && Array.isArray(map.queries) ? map.queries : []).flatMap((q) => typeof q === "string" ? [normalizeQuery(q), queryId(q), q.trim()] : []));
  const missingQueries = map === null ? [] : discoverQueries(original, io).filter((q) => !mappedQueries.has(q) && !mappedQueries.has(queryId(q))).map((q) => q.length <= TEXT_MAX2 ? q : queryId(q));
  const mappedFonts = new Set(designList("fonts").map((s) => s.toLowerCase()));
  const coveredFamilies = new Set;
  if (map !== null) {
    const mappedStacks = new Set([...mappedFonts].map(normalizeFontStack));
    for (const stack of discoverFontStacks(original, io)) {
      const families = stack.replace(/!important/gi, "").split(",").map((p) => p.trim().replace(/^["'`]+|["'`]+$/g, "").trim()).filter((n) => n !== "" && !GENERIC_FONT.test(n) && !/var\(|\$\{|[(){}]/.test(n));
      if (mappedStacks.has(normalizeFontStack(stack))) {
        for (const n of families)
          coveredFamilies.add(n.toLowerCase());
      }
    }
  }
  const missingFonts = map === null ? [] : discoverFonts(original, io).filter((s) => !mappedFonts.has(s.toLowerCase()) && !coveredFamilies.has(s.toLowerCase()));
  const mappedButtons = new Set(designList("buttons"));
  const mappedTooltips = new Set(designList("tooltips"));
  const ids = map === null ? { buttons: [], tooltips: [] } : discoverButtons(original, io);
  const missingButtons = [...ids.buttons, ...ids.tooltips].filter((id) => !mappedButtons.has(id) && !mappedTooltips.has(id));
  const mappedServices = list("services").flatMap((s) => typeof s.name === "string" ? [s.name.toLowerCase()] : []);
  const missingServices = map === null ? [] : discoverServices(original, io).filter((h) => !mappedServices.some((n) => n.includes(h)));
  const missingPagesRuntime = [];
  const cannotRun = map !== null && typeof map.original_cannot_run === "string" && map.original_cannot_run.trim() !== "";
  let runtime = "not checked";
  if (originalUrl === "" && flag >= 0)
    problems.push("runtime: --original-url needs a base URL like http://localhost:3000");
  else if (originalUrl !== "") {
    const getPaths = mapped.filter((m) => m.method === "GET" || m.method === "ANY").map((m) => m.path);
    const live = await discoverRuntime(originalUrl, getPaths, found.filter((r) => r.method === "GET" && !r.relative).map((r) => r.path), io);
    if (!live.answered)
      problems.push(`runtime: ${originalUrl} did not answer`);
    else {
      runtime = "checked";
      const have = (path) => mapped.some((m) => m.path === path);
      for (const p of live.pages)
        if (!have(p))
          missingPagesRuntime.push(`GET ${p}`);
      for (const p of live.routes)
        if (!have(p) && !live.pages.includes(p) && !missing.includes(`GET ${p}`))
          missing.push(`GET ${p}`);
      if (map !== null) {
        for (const c of live.colors)
          if (!mappedColors.has(c) && !missingColors.includes(c))
            missingColors.push(c);
        for (const s of live.fonts)
          if (!mappedFonts.has(s.toLowerCase()) && !coveredFamilies.has(s.toLowerCase()) && !missingFonts.some((x) => x.toLowerCase() === s.toLowerCase()))
            missingFonts.push(s);
        for (const id of [...live.buttons, ...live.tooltips])
          if (!mappedButtons.has(id) && !mappedTooltips.has(id) && !missingButtons.includes(id))
            missingButtons.push(id);
      }
    }
  }
  if (cannotRun && originalUrl === "" && map !== null) {
    const servers = installedServers(map, original, io);
    if (servers.length > 0)
      problems.push(`original_cannot_run: ${servers.join(", ")} ${servers.length === 1 ? "is" : "are"} installed on this computer; start ${servers.length === 1 ? "it" : "them"} and run the original, then pass --original-url`);
  }
  if (runtime === "not checked" && originalUrl === "" && flag < 0) {
    io.print("runtime: not checked");
    if (!cannotRun)
      problems.push("runtime: not checked. Run the original and pass --original-url http://localhost:<port>, or set original_cannot_run in the map to the reason it cannot run");
  }
  for (const page of pages) {
    if (typeof page.path !== "string")
      continue;
    const slug = pageSlug(page.path);
    const states = new Set(["default", ...Array.isArray(page.states) ? page.states.filter((s) => typeof s === "string") : []]);
    for (const state of states) {
      const base = `pages/${slug}/${state}`;
      if (designFiles.has(`${base}.png`))
        counts.screenshots = (counts.screenshots ?? 0) + 1;
      else if (state === "default")
        noShot.push(page.path);
      else
        problems.push(`design/${base}.png: missing, the page ${page.path} lists the state ${state}`);
      if (!designFiles.has(`${base}.json`))
        problems.push(`design/${base}.json: missing, computed styles of ${page.path} (${state})`);
    }
  }
  const devOverlayPages = devOverlayStates(mapDir, io);
  for (const s of devOverlayPages)
    problems.push(`design/pages/${s}.json: the capture shows a framework dev overlay (dev_overlay). Run the original's production build and start (Next.js: next build, then next start), never a dev server, and capture ${s} again`);
  const framed = new Set(frameStates(mapDir, io));
  for (const f of io.walk(join15(dir, "tests/parity"), ["node_modules"])) {
    if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f))
      continue;
    problems.push(...designProblems(testBlocks(io.readFile(join15(dir, `tests/parity/${f}`)) ?? ""), designFramed(framed)));
  }
  const byImage = new Map;
  for (const page of pages) {
    if (typeof page.path !== "string")
      continue;
    const rel = `pages/${pageSlug(page.path)}/default.png`;
    if (!designFiles.has(rel))
      continue;
    const sha = io.sha256([join15(join15(mapDir, "design"), rel)]);
    byImage.set(sha, [...byImage.get(sha) ?? [], page.path]);
  }
  const shotPages = [...byImage.values()].reduce((n, g) => n + g.length, 0);
  const placeholders = [...byImage.values()].filter((g) => g.length >= 3 || g.length === shotPages && shotPages >= 2).flat();
  const assets = readJson(io.readFile(join15(mapDir, "assets/assets.json")));
  if (!assets.ok)
    problems.push(`assets/assets.json: ${assets.why}`);
  else if (!Array.isArray(assets.value))
    problems.push("assets/assets.json: must be a list of {kind, path}");
  else {
    const originalFiles = new Set(io.walk(original, SKIP5));
    counts.assets = assets.value.length;
    assets.value.forEach((a, i) => {
      if (!isRec7(a))
        return problems.push(`assets[${i}]: must be an object {kind, path}`);
      if (typeof a.kind !== "string" || !ASSET_KINDS.includes(a.kind))
        problems.push(`assets[${i}].kind: must be one of ${ASSET_KINDS.join(", ")}`);
      if (typeof a.path !== "string" || !safeFile(a.path))
        problems.push(`assets[${i}].path: must be a path inside the original, with no '..'`);
      else if (!originalFiles.has(a.path))
        problems.push(`assets[${i}].path: ${a.path} is not a file in the original`);
    });
  }
  const lists = {
    route: missing,
    page: missingPagesRuntime,
    table: missingTables,
    column: missingColumns,
    setting: missingSettings,
    color: missingColors,
    function: missingFunctions,
    query: missingQueries,
    font: missingFonts,
    button: missingButtons,
    service: missingServices
  };
  const justified = Object.fromEntries(NOT_MAPPED_KINDS.map((k) => [k, 0]));
  const missingCount = {};
  const entries = map !== null && Array.isArray(map.not_mapped) ? map.not_mapped : [];
  const same = (kind, a, b) => kind === "query" ? a.trim() === b || normalizeQuery(a) === b || queryId(a) === b : kind === "color" || kind === "service" ? a.toLowerCase() === b.toLowerCase() : a.trim() === b;
  entries.forEach((e, i) => {
    if (!isRec7(e) || typeof e.kind !== "string" || typeof e.name !== "string" || typeof e.why !== "string" || e.why.trim() === "")
      return;
    const list = lists[e.kind];
    if (list === undefined)
      return;
    const kind = e.kind;
    const name = e.name;
    const at = list.findIndex((item) => same(kind, name, item));
    if (at < 0) {
      problems.push(`not_mapped[${i}]: ${kind} ${name.slice(0, 80)} is not something check-map found missing, remove the entry`);
      return;
    }
    list.splice(at, 1);
    justified[kind] = (justified[kind] ?? 0) + 1;
  });
  for (const k of NOT_MAPPED_KINDS)
    missingCount[k] = lists[k].length;
  missingCount.total = NOT_MAPPED_KINDS.reduce((n, k) => n + lists[k].length, 0);
  const report = {
    ok: problems.length === 0 && devOverlayPages.length === 0 && placeholders.length === 0 && runtime === (cannotRun && originalUrl === "" ? "not checked" : "checked") && missingPagesRuntime.length === 0 && missing.length === 0 && noShot.length === 0 && missingTables.length === 0 && missingColumns.length === 0 && missingSettings.length === 0 && missingColors.length === 0 && missingFunctions.length === 0 && missingQueries.length === 0 && missingFonts.length === 0 && missingButtons.length === 0 && missingServices.length === 0,
    counts,
    missing_routes: missing,
    missing_pages_runtime: missingPagesRuntime,
    runtime,
    missing_tables: missingTables,
    missing_columns: missingColumns,
    missing_settings: missingSettings,
    missing_colors: missingColors,
    missing_functions: missingFunctions,
    missing_queries: missingQueries,
    missing_fonts: missingFonts,
    missing_buttons: missingButtons,
    missing_services: missingServices,
    justified,
    missing_count: { total: missingCount.total, ...Object.fromEntries(NOT_MAPPED_KINDS.map((k) => [k, missingCount[k]])) },
    pages_without_screenshot: noShot,
    placeholder_screenshots: placeholders,
    dev_overlay_pages: devOverlayPages,
    problems
  };
  io.print(JSON.stringify(report));
  return report.ok ? 0 : 1;
}

function walk(dir, skip) {
  const out = [];
  const visit = (at, rel) => {
    let names;
    try {
      names = readdirSync(at);
    } catch {
      return;
    }
    for (const name of names) {
      if (skip.includes(name))
        continue;
      const full = join16(at, name);
      const next = rel === "" ? name : `${rel}/${name}`;
      let dirEntry;
      try {
        dirEntry = statSync(full).isDirectory();
      } catch {
        continue;
      }
      if (dirEntry)
        visit(full, next);
      else
        out.push(next);
    }
  };
  visit(dir, "");
  return out;
}
var io = {
  cwd: process.cwd(),
  readFile: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  },
  head: (path, bytes) => {
    try {
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(bytes);
        return buf.toString("latin1", 0, readSync(fd, buf, 0, bytes, 0));
      } finally {
        closeSync(fd);
      }
    } catch {
      return null;
    }
  },
  writeFile: (path, text) => {
    mkdirSync(dirname2(path), { recursive: true });
    writeFileSync(path, text, "utf8");
  },
  sha256: (paths) => {
    const hash = createHash6("sha256");
    for (const path of paths)
      hash.update(readFileSync(path));
    return hash.digest("hex");
  },
  walk,
  copyFile: (from, to) => {
    mkdirSync(dirname2(to), { recursive: true });
    copyFileSync(from, to);
  },
  rename: (from, to) => renameSync(from, to),
  size: (path) => {
    try {
      return statSync(path).size;
    } catch {
      return null;
    }
  },
  env: (name) => process.env[name],
  freeBytes: (dir) => {
    try {
      const s = statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return null;
    }
  },
  rm: (path, opts) => rmSync(path, { recursive: opts.recursive ?? false, force: opts.force ?? false }),
  mkdtemp: (prefix) => mkdtempSync(prefix),
  tmpdir,
  realpath: (path) => {
    try {
      return realpathSync(path);
    } catch {
      return null;
    }
  },
  hasTool: (program) => [
    ...(process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":"),
    ...serverToolDirs((dir) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    })
  ].some((dir) => dir !== "" && existsSync(join16(dir, program))),
  print: (line) => process.stdout.write(`${line}
`),
  run: (cmd, args, env, cwd) => new Promise((resolve) => {
    const child = spawn2(cmd, args, { env: { ...process.env, ...env }, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", () => resolve({ status: 127, stdout, stderr: `${stderr}Could not start ${cmd}.
` }));
    child.on("close", (code) => resolve({ status: code ?? 1, stdout, stderr }));
  })
};
process.exitCode = await runMigrateCli(process.argv.slice(2), io);
setTimeout(() => process.exit(), 5000).unref();
