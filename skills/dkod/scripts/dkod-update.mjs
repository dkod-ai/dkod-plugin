#!/usr/bin/env node
// dkod-update.mjs: update the dkod plugin for Cursor in place, with no git.
//
//   node dkod-update.mjs <plugin folder> <bundle url>
//
// <plugin folder> is the folder Cursor loads the plugin from (~/.cursor/plugins/local/dkod).
// <bundle url> is the org's own DKOD: https://<dashboard>/api/v1/dkoder/bundle/cursor.json. It
// answers { name: "dkod", version, files: [{ path, mode, base64 }] }.
//
// The new plugin is written next to the folder first, then the two folders are swapped, so Cursor
// never loads half a plugin. The folder is replaced only when it holds the dkod plugin already
// (.cursor-plugin/plugin.json named dkod): the script never deletes anything else.
// On Windows a folder that Cursor holds open cannot be renamed. Then the new files are written over
// the old ones in place, plugin.json last, with a copy of the old folder to put back on a failure.
// Prints one JSON line with the result and versions of known Cursor copies.
import { chmodSync, closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";

// Cursor's sandbox reaches the network only through the proxy it puts in HTTPS_PROXY. Node's fetch
// uses that proxy only with NODE_USE_ENV_PROXY=1 (Node 22.21+, 24.5+), so the script runs itself again with it.
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const again = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
  process.exit(again.status ?? 1);
}

const done = (out, code = 0) => { process.stdout.write(`${JSON.stringify(out)}\n`); process.exit(code); };
const fail = (error) => done({ ok: false, error }, 1);
// Said when Cursor's sandbox stops the download or the write, so the agent can tell the user the fix.
const SANDBOX_HINT = "Cursor's sandbox stopped it. In Cursor Settings, Agents, set Run Mode to \"Allowlist\" (not \"with Sandbox\"), then run this again";
// Said when the plugin files are held open (Windows locks a folder a running program uses).
const LOCKED_HINT = "The plugin files are in use. Quit Cursor fully (also from the system tray), run `dk upgrade` in PowerShell or a terminal, then open Cursor again. Do not go on with the old plugin";
const locked = (err) => /EPERM|EBUSY|EACCES|ENOTEMPTY/.test(String(err?.code ?? "") + String(err?.message ?? ""));
const sandboxed = (err) => process.env.CURSOR_SANDBOX && /EPERM|EACCES|ENOTFOUND|fetch failed/.test(String(err?.code ?? "") + String(err?.message ?? "") + String(err?.cause?.code ?? ""));

const [folderArg, url] = process.argv.slice(2);
if (!folderArg || !url) fail("usage: node dkod-update.mjs <plugin folder> <bundle url>");
if (!/^https:\/\/[^/\s]+\/api\/v1\/dkoder\/bundle\/cursor\.json$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1\/dkoder\/bundle\/cursor\.json$/.test(url)) {
  fail("the bundle url must be https://<your DKOD>/api/v1/dkoder/bundle/cursor.json");
}
const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
const folder = resolve(folderArg.startsWith("~") ? join(home, folderArg.slice(1)) : folderArg);

// Check parents first: lstat on a child still follows a linked directory (including a junction).
function checkedStat(path) {
  const parent = dirname(path);
  if (parent !== path && !checkedStat(parent)) return undefined;
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) throw new Error(`refusing linked plugin path: ${path}`);
  return st;
}

function plugin(dir) {
  const path = join(dir, ".cursor-plugin", "plugin.json");
  try {
    if (checkedStat(path)?.isFile()) return JSON.parse(readFileSync(path, "utf8"));
  } catch { /* unreadable or linked manifest */ }
  return null;
}

const location = process.platform === "win32" ? folder.toLowerCase() : folder;
if ((location + sep).includes(sep + join(".cursor", "plugins", "cache") + sep)) fail("Cursor's plugin cache is read-only");
const installed = plugin(folder);
const before = installed?.version ?? null;
try {
  if (checkedStat(folder) && installed?.name !== "dkod") fail(`${folder} is not the dkod plugin; nothing was changed`);
} catch (err) { fail(err.message); }

// Keep every numeric component within the exact integer range in both runtimes.
const validVersion = (value) => typeof value === "string" && /^\d{1,15}\.\d{1,15}\.\d{1,15}$/.test(value);

function copies() {
  if (!location.endsWith(sep + join(".cursor", "plugins", "local", "dkod"))) return [];
  const result = [{ folder, version: bundle.version, stale: false }];
  const cache = join(dirname(dirname(folder)), "cache");
  const want = bundle.version.split(".").map(Number);
  try {
    if (!checkedStat(cache)?.isDirectory()) return result;
    for (const team of readdirSync(cache).sort()) {
      const dir = join(cache, team, "dkod");
      const copy = plugin(dir);
      if (copy?.name !== "dkod" || !validVersion(copy.version)) continue;
      const have = copy.version.split(".").map(Number);
      const cmp = have[0] - want[0] || have[1] - want[1] || have[2] - want[2];
      result.push({ folder: dir, version: copy.version, stale: cmp < 0 });
    }
  } catch { /* the marketplace cache is optional */ }
  return result;
}

let bundle;
try {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "dkod-update" } });
  if (!res.ok) fail(`DKOD answered ${res.status}. Run \`dk upgrade\` in a terminal instead`);
  bundle = await res.json();
} catch (err) {
  fail(`could not download the plugin: ${err instanceof Error ? err.message : String(err)}${sandboxed(err) ? `. ${SANDBOX_HINT}` : ""}`);
}
if (bundle?.name !== "dkod" || !validVersion(bundle.version) || !Array.isArray(bundle.files) || bundle.files.length === 0) fail("the answer is not the dkod plugin");

const stage = `${folder}.new-${process.pid}`;
const old = `${folder}.old-${process.pid}`;
// Every path is checked before anything is written.
const planned = bundle.files.map((f) => {
  const path = String(f.path ?? "");
  const target = join(stage, ...path.split("/"));
  if (path === "" || isAbsolute(path) || path.split(/[\\/]/).some((p) => p === ".." || p === "") || !target.startsWith(stage + sep)) fail(`unsafe path in the bundle: ${path}`);
  return { target, dest: join(folder, path), bytes: Buffer.from(String(f.base64 ?? ""), "base64"), mode: f.mode === 0o755 ? 0o755 : 0o644 };
});
if (!bundle.files.some((f) => f.path === ".cursor-plugin/plugin.json")) fail("the downloaded plugin has no .cursor-plugin/plugin.json");
const same = before === bundle.version;
const success = (status, fields) => done({ ok: true, status, folder, copies: copies(), ...fields });
const why = (err) => `${err instanceof Error ? err.message : String(err)}${sandboxed(err) ? `. ${SANDBOX_HINT}` : locked(err) ? `. ${LOCKED_HINT}` : ""}`;
try {
  let matches = same;
  for (const f of planned) {
    const st = checkedStat(f.dest);
    if (matches && (!st?.isFile() || (process.platform !== "win32" && (st.mode & 0o7777) !== f.mode) || !readFileSync(f.dest).equals(f.bytes))) matches = false;
  }
  if (matches) success("up_to_date", { version: bundle.version });
  if (checkedStat(stage) || checkedStat(old)) fail("temporary plugin folder already exists");
} catch (err) { fail(`could not check the plugin: ${why(err)}`); }
try {
  for (const f of planned) {
    mkdirSync(dirname(f.target), { recursive: true });
    writeFileSync(f.target, f.bytes);
    if (process.platform !== "win32") chmodSync(f.target, f.mode);
  }
  const staged = plugin(stage);
  if (staged?.name !== "dkod") throw new Error("the downloaded plugin is not named dkod");
  if (staged.version !== bundle.version) throw new Error("the downloaded plugin version does not match the bundle");
  mkdirSync(dirname(folder), { recursive: true });
} catch (err) {
  rmSync(stage, { recursive: true, force: true });
  fail(`could not write the plugin: ${why(err)}`);
}
let inPlace = false;
try {
  if (existsSync(folder)) renameSync(folder, old);
  renameSync(stage, folder);
} catch (err) {
  if (!existsSync(folder) && existsSync(old)) renameSync(old, folder);
  if (sandboxed(err) || !locked(err) || !existsSync(folder)) {
    rmSync(stage, { recursive: true, force: true });
    fail(`could not write the plugin: ${why(err)}`);
  }
  // The folder is held open: write each file over the old one. plugin.json goes last, so the version
  // only moves when every other file is new. A failure puts the copy of the old folder back.
  const added = [], attempted = [];
  const ensureDir = (dir) => {
    if (checkedStat(dir)) return;
    ensureDir(dirname(dir));
    mkdirSync(dir);
    added.push([dir, rmdirSync]);
  };
  const checkFile = (path) => {
    const st = checkedStat(path);
    if (st && (!st.isFile() || st.nlink > 1)) throw new Error(`refusing unsafe plugin file: ${path}`);
    return st;
  };
  try {
    // The backup includes files not present in the bundle.
    const checkTree = (dir) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const st = checkedStat(path);
        if (st.isDirectory()) checkTree(path);
        else if (st.nlink > 1) throw new Error(`refusing linked plugin file: ${path}`);
      }
    };
    checkTree(folder);
    cpSync(folder, old, { recursive: true });
    const manifest = join(stage, ".cursor-plugin", "plugin.json");
    const order = [...planned.filter((f) => f.target !== manifest), ...planned.filter((f) => f.target === manifest)];
    for (const f of order) {
      const target = f.dest;
      const backup = join(old, target.slice(folder.length + 1));
      ensureDir(dirname(target));
      checkFile(target);
      if (checkFile(backup)) {
        attempted.push([target, backup]);
        writeFileSync(target, f.bytes);
      } else {
        const fd = openSync(target, "wx");
        added.push([target, unlinkSync]);
        try { writeFileSync(fd, f.bytes); } finally { closeSync(fd); }
      }
      if (process.platform !== "win32") chmodSync(target, f.mode);
    }
    inPlace = true;
  } catch (err2) {
    let incomplete = false;
    for (const [path, remove] of added.reverse()) {
      try { if (checkedStat(path)) remove(path); } catch { incomplete = true; }
    }
    for (const [target, backup] of attempted.reverse()) {
      try {
        checkFile(target);
        const st = checkFile(backup);
        copyFileSync(backup, target);
        if (process.platform !== "win32") chmodSync(target, st.mode & 0o7777);
      } catch { incomplete = true; }
    }
    try { rmSync(stage, { recursive: true, force: true }); } catch { /* staging files only */ }
    if (!incomplete) {
      try { rmSync(old, { recursive: true, force: true }); } catch { /* backup files only */ }
    }
    fail(`could not write the plugin: ${why(err2)}${incomplete ? `. Rollback incomplete; backup retained at ${old}` : ""}`);
  }
}
// What is left next to the folder is cleaned when it can be; a file still held open stays.
for (const dir of [stage, old]) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* left for the next run */ } }
const extra = inPlace ? { in_place: true } : {};
if (same) success("repaired", { version: bundle.version, ...extra });
success("updated", { from: before, to: bundle.version, files: bundle.files.length, ...extra });
