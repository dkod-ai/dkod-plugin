#!/usr/bin/env node
// DKO-1020: pack an app folder into the ustar archive DKOD's worker reads, and upload it.
// For builders who do not use git. Node 18+ or Bun, no dependencies. dkod-pack.py, .ps1 and .sh do
// the same thing byte for byte (same files, same headers, same sha256); keep the four in step.
//
//   node dkod-pack.mjs pack [<folder>]                 -> {"file","sha256","bytes","files"[,"git"]}
//   node dkod-pack.mjs put <file> --ticket <ticket>     -> {"ok":true,"status":200}
//
// DKO-1382: the agent holds only the one-use upload_ticket from dkoder.source.target. `put` trades
// it at POST /api/v1/dkoder/source/put-args for put_args (single-quoted words, the URL first, then
// 'Name: value' headers), so the signed URL never reaches the agent's screen. No URL, --args or stdin.
//
// The archive holds regular files only, sorted by UTF-8 bytes, with mtime 0 and uid/gid 0, so the
// same folder always gives the same sha256. The upload URL is a signed credential: never printed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmdirSync, rmSync, statSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

// Cursor's sandbox reaches the network only through the proxy it puts in HTTPS_PROXY. Node's fetch
// uses that proxy only with NODE_USE_ENV_PROXY=1 (Node 22.21+, 24.5+), so `put` runs itself again with it.
if (process.argv[2] === "put" && (process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const again = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
  process.exit(again.status ?? 1);
}

const MAX_FILES = 20000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", "out", ".turbo", ".cache", "coverage", "venv", ".venv", "__pycache__", "test-results", "playwright-report", "graphify-out"]);
const WINDOWS = process.platform === "win32";

class Refusal extends Error {}
const fail = (message) => { throw new Refusal(message); };

const jsonString = (s) => JSON.stringify(s);

/**
 * False for the macOS stub git: the first git on PATH is /usr/bin/git and xcode-select names no
 * developer folder with a git in it. With no Apple developer tools, running the stub opens Apple's
 * install window. No xcode-select on PATH: not a Mac, and git is real.
 */
function realGit() {
  if (WINDOWS) return true;
  const dirs = (process.env.PATH ?? "").split(":").filter((d) => d !== "").map((d) => d.replace(/\/+$/, "") || "/");
  const which = (name) => dirs.find((d) => existsSync(`${d}/${name}`));
  if (which("git") !== "/usr/bin") return true;
  const select = which("xcode-select");
  if (select === undefined) return true;
  const r = spawnSync(`${select}/xcode-select`, ["-p"], { encoding: "utf8" });
  const developer = r.status === 0 ? (r.stdout ?? "").trim() : "";
  return developer !== "" && existsSync(`${developer}/usr/bin/git`);
}

/** Whether a git work tree holds this folder and a real git is installed. */
function inGitTree(root) {
  if (!realGit()) return false;
  const r = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() === "true";
}

/**
 * DKO-1095: what the Builder is about to send, for the preflight line: folder name, branch, short
 * commit, commit time, uncommitted count. Null outside git or before the first commit. Never a remote.
 */
function gitFacts(root) {
  if (!inGitTree(root)) return null;
  const run = (args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
    return r.status === 0 ? r.stdout : null;
  };
  const head = run(["rev-parse", "--short", "HEAD"]);
  const at = run(["log", "-1", "--format=%ct"]);
  const status = run(["status", "--porcelain", "--", "."]);
  if (head === null || at === null || status === null) return null;
  const branch = (run(["rev-parse", "--abbrev-ref", "HEAD"]) ?? "HEAD").trim();
  const headAt = Number.parseInt(at.trim(), 10);
  if (!/^[0-9a-f]{7,40}$/.test(head.trim()) || !Number.isInteger(headAt)) return null;
  const dirty = status.split("\n").filter((l) => l !== "").length;
  return `{"folder":${jsonString(basename(root))},"branch":${jsonString(branch)},"head":"${head.trim()}","head_at":${headAt},"dirty":${dirty}}`;
}

/**
 * DKO-1407: outside git, the root .gitignore: plain names, `dir/`, `/anchored`, `a/b`, `*` and `?`.
 * No negation, no `**`, no nested .gitignore. A name matches any segment; a `dir/` pattern only a
 * folder (a non-final segment); an anchored one a leading run of segments.
 */
function globRegex(s) {
  let re = "";
  for (const c of s) re += c === "*" ? "[^/]*" : c === "?" ? "[^/]" : c.replace(/[^A-Za-z0-9_\s]/, "\\$&");
  return new RegExp(`^${re}$`, "s");
}

function ignoreRules(root) {
  let text = "";
  try { text = readFileSync(join(root, ".gitignore"), "utf8"); } catch { return []; }
  const rules = [];
  for (const raw of text.split("\n")) {
    let line = raw.replace(/^[ \t\r]+|[ \t\r]+$/g, "");
    if (line === "" || line.startsWith("#") || line.startsWith("!")) continue;
    const dirOnly = line.endsWith("/");
    const anchored = line.replace(/\/+$/, "").includes("/");
    const parts = line.split("/").filter((s) => s !== "").map(globRegex);
    if (parts.length > 0) rules.push({ dirOnly, anchored, parts });
  }
  return rules;
}

function ignored(path, rules) {
  const segs = path.split("/");
  return rules.some((r) => {
    if (!r.anchored) return segs.some((s, i) => (!r.dirOnly || i < segs.length - 1) && r.parts[0].test(s));
    const k = r.parts.length;
    if (r.dirOnly ? k >= segs.length : k > segs.length) return false;
    return r.parts.every((re, i) => re.test(segs[i]));
  });
}

/** Candidate paths, relative to root with forward slashes, before the common filters. */
function candidates(root) {
  if (inGitTree(root)) {
    const r = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, maxBuffer: 1 << 30 });
    if (r.status !== 0) fail("git ls-files failed");
    return r.stdout.toString("utf8").split("\0").filter((p) => p !== "" && !p.endsWith("/"));
  }
  const out = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = lstatSync(full);
      const path = rel === "" ? name : `${rel}/${name}`;
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(full, path);
      } else if (st.isFile()) out.push(path);
    }
  };
  walk(root, "");
  const rules = ignoreRules(root);
  return rules.length === 0 ? out : out.filter((p) => !ignored(p, rules));
}

function checkPath(path) {
  const segments = path.split("/");
  if (path.startsWith("/") || path.includes("\\") || /[\x00-\x1f\x7f]/.test(path) || segments.some((s) => s === "" || s === "." || s === "..")) {
    fail(`path not allowed: ${path}`);
  }
}

/** ustar's name/prefix split at the leftmost `/` that leaves a name of at most 100 bytes. */
function splitPath(path) {
  const bytes = Buffer.from(path, "utf8");
  if (bytes.length > 255) fail(`path too long (over 255 bytes): ${path}`);
  if (bytes.length <= 100) return { name: bytes, prefix: Buffer.alloc(0) };
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] !== 0x2f) continue;
    if (bytes.length - i - 1 > 100) continue;
    if (i > 155) break;
    return { name: bytes.subarray(i + 1), prefix: bytes.subarray(0, i) };
  }
  fail(`path cannot be stored in ustar (prefix 155 / name 100 bytes): ${path}`);
}

const octal = (n, width) => n.toString(8).padStart(width, "0");

function header(name, prefix, mode, size) {
  const h = Buffer.alloc(512);
  name.copy(h, 0);
  h.write(`${mode}\0`, 100, "ascii");
  h.write("0000000\0", 108, "ascii");
  h.write("0000000\0", 116, "ascii");
  h.write(`${octal(size, 11)}\0`, 124, "ascii");
  h.write("00000000000\0", 136, "ascii");
  h.write("        ", 148, "ascii");
  h.write("0", 156, "ascii");
  h.write("ustar\0", 257, "ascii");
  h.write("00", 263, "ascii");
  prefix.copy(h, 345);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${octal(sum, 6)}\0 `, 148, "ascii");
  return h;
}

function pack(folder) {
  const root = resolve(folder);
  let isDir = false;
  try { isDir = statSync(root).isDirectory(); } catch { /* reported below */ }
  if (!isDir) fail(`not a folder: ${root}`);

  const files = [];
  for (const path of candidates(root)) {
    const segments = path.split("/");
    if (segments.some((s) => s.toLowerCase() === ".git")) continue;
    if (segments[segments.length - 1].startsWith(".env")) continue;
    let st;
    try { st = lstatSync(join(root, ...segments)); } catch { continue; }
    if (!st.isFile()) continue;
    checkPath(path);
    files.push({ path, key: Buffer.from(path, "utf8"), exec: !WINDOWS && (st.mode & 0o111) !== 0 });
  }
  files.sort((a, b) => Buffer.compare(a.key, b.key));
  if (files.length === 0) fail(`no files to pack in ${root}`);
  if (files.length > MAX_FILES) fail(`too many files: ${files.length} (the cap is ${MAX_FILES})`);

  const dir = mkdtempSync(join(tmpdir(), "dkod-src-"));
  const out = join(dir, "src.tar");
  const fd = openSync(out, "w");
  const hash = createHash("sha256");
  let bytes = 0;
  const emit = (buf) => { writeSync(fd, buf); hash.update(buf); bytes += buf.length; };
  try {
    let total = 0;
    for (const f of files) {
      const { name, prefix } = splitPath(f.path);
      const data = readFileSync(join(root, ...f.path.split("/")));
      if (data.length > MAX_FILE_BYTES) fail(`file too large: ${f.path} (the cap is 4 MiB per file)`);
      total += data.length;
      if (total > MAX_TOTAL_BYTES) fail("folder too large (the cap is 64 MiB of files in total)");
      emit(header(name, prefix, f.exec ? "0000755" : "0000644", data.length));
      emit(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad > 0) emit(Buffer.alloc(pad));
    }
    emit(Buffer.alloc(1024));
    closeSync(fd);
  } catch (err) {
    try { closeSync(fd); } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const git = gitFacts(root);
  return `{"file":${jsonString(out)},"sha256":"${hash.digest("hex")}","bytes":${bytes},"files":${files.length}${git === null ? "" : `,"git":${git}`}}`;
}

/** Only https, or plain http to this machine (tests). */
function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { fail("refused: the upload URL is not a valid URL"); }
  if (u.username !== "" || u.password !== "") fail("refused: the upload URL carries a user name");
  if (u.protocol === "https:") return;
  if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return;
  fail("refused: only https upload URLs are allowed");
}

const NO_PUT = "refused: use --ticket <upload_ticket> from dkoder.source.target; an upload URL, --args and stdin are not accepted";
const BAD_TICKET = "refused: the upload ticket is not valid; call dkoder.source.target again";
const EXPIRED = "upload failed: the upload ticket expired or was already used. Call dkoder.source.target again for a new one, then run put with the new --ticket.";
const RETRY = "The archive was not deleted. Call dkoder.source.target again, retry put with the same file and new --ticket, then use the new slot for dkoder.source.done.";
const BAD_ARGS = "refused: put_args must be single-quoted words, the URL first";

/** The words of a put_args string: each one in single quotes, split by spaces. Never echoes the input. */
function splitPutArgs(text) {
  const words = [];
  const s = text.trim();
  let i = 0;
  while (i < s.length) {
    if (s[i] !== "'") fail(BAD_ARGS);
    const end = s.indexOf("'", i + 1);
    if (end < 0) fail(BAD_ARGS);
    words.push(s.slice(i + 1, end));
    i = end + 1;
    while (i < s.length && /\s/.test(s[i])) i += 1;
  }
  if (words.length === 0) fail(BAD_ARGS);
  return words;
}

/** DKO-1382: trades the ticket ('<host>~<org>~<slot>~<secret>') for put_args. Never prints the ticket, the URL or the body. */
async function tradeTicket(ticket) {
  const parts = ticket.split("~");
  const host = parts[0];
  if (parts.length !== 4 || !/^[A-Za-z0-9.:\[\]-]+$/.test(host)) fail(BAD_TICKET);
  const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
  let res;
  try {
    res = await fetch(`${local ? "http" : "https"}://${host}/api/v1/dkoder/source/put-args`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket }), redirect: "manual" });
  } catch {
    fail("upload failed: could not connect");
  }
  if (res.status === 404 || res.status === 410) {
    const code = (await res.json().catch(() => null))?.error_code;
    if (res.status === 404 && code === "ticket_invalid") fail(`upload failed: ticket_invalid: invalid upload ticket. ${RETRY}`);
    if (res.status === 410 && code === "ticket_used") fail(`upload failed: ticket_used: upload ticket already exchanged. ${RETRY}`);
    if (res.status === 410 && code === "ticket_expired") fail(`upload failed: ticket_expired: upload ticket expired. ${RETRY}`);
    fail(EXPIRED);
  }
  if (res.status !== 200) fail(`upload failed: HTTP ${res.status}`);
  let text;
  try { text = await res.text(); } catch { fail("upload failed: could not connect"); }
  return splitPutArgs(text);
}

function sameArchive(a, b) {
  return b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
    a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

function openArchive(file, original) {
  if (!sameArchive(original, lstatSync(file, { bigint: true }))) fail("archive changed");
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!sameArchive(original, fstatSync(fd, { bigint: true }))) fail("archive changed");
    return fd;
  } catch (err) {
    closeSync(fd);
    throw err;
  }
}

// Best effort: Node has no atomic unlink-if-unchanged. Keep the final path check next to unlink.
function removeUploaded(file, original, body) {
  const fd = openArchive(file, original);
  try {
    const chunk = Buffer.alloc(65536);
    let offset = 0;
    while (offset <= body.length) {
      const n = readSync(fd, chunk, 0, Math.min(chunk.length, body.length + 1 - offset), offset);
      if (!n) break;
      if (!chunk.subarray(0, n).equals(body.subarray(offset, offset + n))) fail("archive changed");
      offset += n;
    }
    if (offset !== body.length) fail("archive changed");
  } finally { closeSync(fd); }
  if (!sameArchive(original, lstatSync(file, { bigint: true }))) fail("archive changed");
  unlinkSync(file);
}

async function put(file, original, body, url, headerArgs) {
  checkUrl(url);
  const headers = new Headers();
  for (const arg of headerArgs) {
    const at = arg.indexOf(":");
    const name = at > 0 ? arg.slice(0, at).trim() : "";
    if (name === "") fail('bad header argument (expected "Name: value")');
    if (name.toLowerCase() === "content-length") continue;
    try { headers.append(name, arg.slice(at + 1).trim()); } catch { fail("bad header name or value"); }
  }
  let res;
  try {
    res = await fetch(url, { method: "PUT", headers, body, redirect: "manual" });
    await res.body?.cancel().catch(() => {});
  } catch {
    fail("upload failed: could not connect");
  }
  if (res.status === 403) fail(`upload failed: storage rejected the upload (HTTP 403). ${RETRY}`);
  if (res.status < 200 || res.status > 299) fail(`upload failed: HTTP ${res.status}`);
  try { removeUploaded(file, original, body); } catch {
    process.stderr.write("Upload succeeded. The archive changed or could not be removed. Do not upload again.\n");
    return `{"ok":true,"status":${res.status}}`;
  }
  const dir = dirname(resolve(file));
  if (basename(dir).startsWith("dkod-src-")) {
    try { rmdirSync(dir); } catch { /* not empty: keep it */ }
  }
  return `{"ok":true,"status":${res.status}}`;
}

const USAGE = "usage: dkod-pack pack [<folder>] | put <file> --ticket <upload_ticket>";

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "pack" && rest.length <= 1) return pack(rest[0] ?? ".");
  if (cmd === "put" && rest.length >= 1) {
    if (rest.length !== 3 || rest[1] !== "--ticket") fail(NO_PUT);
    let original, body;
    try {
      original = lstatSync(rest[0], { bigint: true });
      const fd = openArchive(rest[0], original);
      try { body = readFileSync(fd); } finally { closeSync(fd); }
    } catch { fail(`cannot read ${rest[0]}`); }
    const words = await tradeTicket(rest[2]);
    return put(rest[0], original, body, words[0], words.slice(1));
  }
  fail(USAGE);
}

main(process.argv.slice(2)).then(
  (line) => { process.stdout.write(`${line}\n`); },
  (err) => {
    process.stderr.write(`${err instanceof Refusal ? err.message : `error: ${err && err.code ? err.code : "unexpected failure"}`}\n`);
    process.exitCode = 1;
  },
);
