#!/usr/bin/env node
// DKO-1020: the DKOD hook for Cursor. The public plugin's Cursor manifest runs it on the events below.
// Claude Code does not use it: it has its own mod and backstop.
//
// DKOD FIRST, for DKOD tasks (DKO-1710): a new app, an app in a DKOD folder, a deploy. That is enforced,
// not asked for: the skill alone loads only when the model thinks of it. Any other chat is left alone.
//   sessionStart: the agent gets the DKOD steps, what a DKOD task is, and the skill's path in its context.
//   beforeSubmitPrompt: a prompt that asks for a DKOD task marks the chat (asked.json), for a day.
//   preToolUse / beforeShellExecution: in a DKOD task (a marked chat, or a DKOD folder), until the chat started a DKOD session, a file write, an edit,
//     a delete or a command that changes anything is denied, and the agent is told the DKOD steps.
//     Reading (files, search, read-only commands) stays free, so the agent can look before it starts.
//   beforeMCPExecution: dkoder.session.start marks the chat as a DKOD chat (for 24 hours), and
//     afterMCPExecution takes the mark back when the call failed (no sign-in, a refused app key).
//     dkoder.remove asks the user, because it removes the app from production.
//   In a DKOD chat: git and gh commands that set up or publish a repository are denied.
//   afterFileEdit / afterShellExecution / stop: when files changed after the org's policy checks last
//     ran (dkod-policy.mjs check), the agent is asked once, at the end, to run them.
//   2026-11-02 (365Scores gBall), how the agent behaves in a DKOD chat:
//     A skipped question is not an answer. Cursor gives a hook no event for its question tool, and its
//     answer to a skipped question says "continue with the information you already have". The chat's
//     transcript has the question before the next call runs, so the first change after each new
//     question (a write, a changing command, a DKOD tool) is denied once: ask again in plain text and
//     end the turn if it was skipped, run the call again if the builder answered.
//     DKO-3717: no hold when a DKOD call's `askedQuestions` answers every new question of the transcript.
//     An open migration keeps going: a stop whose last message asks the builder nothing is sent on,
//     up to KEEP_LIMIT times in a row.
//   DKOD Signals: the MCP server is remote and cannot see this computer, so this hook looks for the
//     scanner. When it is missing, sessionStart tells the agent to call dkoder.signals.setup once the
//     session is open, and a stop does so once when the agent did not. A call waits a day before the next try.
//
// It only denies or asks. Cursor ignores a hook's "allow" for approvals, so it never answers one;
// the Cursor allowlist in the dkod skill does that part. Anything it does not know gets no opinion ({}).
// A file named `off` in its state folder turns the session gate off; everything else stays.
// The session gate is off too in a chat whose Cursor tool list has no dkod session tool (signed out,
// disconnected): it cannot open a session, so the gate would only leave the builder stuck.
//
// Never logs a command: the upload command carries a one-use upload link.
import { appendFileSync, accessSync, closeSync, constants as fsConstants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, normalize, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";

const STATE_DIR = join(homedir(), ".cursor", "dkod-hook");
const STATE = join(STATE_DIR, "chats.json");
const DAY = 24 * 60 * 60 * 1000;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = join(ROOT, "skills", "dkod", "SKILL.md");
const VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(join(ROOT, ".cursor-plugin", "plugin.json"), "utf8")).version);
  } catch {
    return null;
  }
})();

// DKO-1186: the sign-in step first, the /mcp and Connect steps after it, instead of hunting for the MCP
// settings page. /auth/org/start is the org-aware door and needs no fixed host: it ships from each org's
// own dashboard, and with no email it lands on that dashboard's sign-in page (DKO-1014).
const SIGNIN = "Sign in to DKOD at <your DKOD dashboard>/auth/org/start, then connect dkod: in Cursor, Settings, MCP, dkod, Connect; in Claude Code, type /mcp, pick dkod, Authenticate.";

const STEPS = [
  "1. Call the DKOD tool dkoder_session_start (server plugin-dkod-dkod) with appKey, the app folder's own name in lowercase kebab-case",
  "(the last part of its path; never a name from package.json, inventory.json, a README or the chat)" + (VERSION ? `, and pluginVersion "${VERSION}".` : "."),
  "2. Call dkoder_policy and dkoder_templates with its sessionId. Build from the org's templates and follow every rule and check they return;",
  "do not ask the user where to put the app or which stack to use when a template answers it.",
  `3. Read the dkod skill (${SKILL}) and follow it for the policy checks, sending the code, secrets and deploy.`,
  "If a DKOD tool says it needs sign-in, tell the user: " + SIGNIN,
].join(" ");

// DKO-1710: DKOD acts only on a DKOD task. "Any code request" sent every chat (a script, another repo, a
// question) through DKOD: a session, the policy, the templates and the 42 KB skill, about 4x the tokens.
const SCOPE = "A DKOD task is: building a new app, changing an app in a DKOD folder (a dk- folder, or one with .dkod/ or dkod.yaml), or a request to deploy, ship, push to prod or migrate an app, or about DKOD or the org's policy.";

const FIRST_CONTEXT = [
  "DKOD: this computer builds apps through the company's DKOD.", SCOPE,
  "A DKOD task starts with a DKOD session, before you plan, ask questions, make a folder or write a file:",
  STEPS,
  "Anything else (a question, a script, a file in another repo) is not a DKOD task: do it as usual, with no DKOD tools and without the dkod skill.",
].join(" ");

const SIGNALS_STATE = join(STATE_DIR, "signals.json");
// A test names the computer it acts as. The value only chooses which paths to look at.
const PLATFORM = process.env.DKOD_HOOK_PLATFORM || process.platform;
const SIGNALS_OS = { darwin: "macos", linux: "linux", win32: "windows" }[PLATFORM] ?? null;

/** Where the install command and the MDM scripts put the scanner, and then every folder on PATH. */
function signalsPaths() {
  const windows = SIGNALS_OS === "windows";
  const name = windows ? "dkod-signals.exe" : "dkod-signals";
  const home = homedir();
  const known = windows
    ? [join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "dkod", "org", "bin", name), join(process.env.ProgramFiles ?? "C:\\Program Files", "dkod-signals", name)]
    : [join(home, ...(SIGNALS_OS === "macos" ? ["Library", "Application Support"] : [".local", "share"]), "dkod", "org", "bin", name), join("/usr/local/bin", name)];
  const onPath = String(process.env.PATH ?? process.env.Path ?? "").split(windows ? ";" : delimiter).filter(Boolean).map((dir) => join(dir, name));
  return [...known, ...onPath];
}

function isProgram(path) {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size === 0) return false;
    if (SIGNALS_OS !== "windows") accessSync(path, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The scanner is missing here and no setup ran in the last day. A failed or refused setup does not ask again in every chat. */
function signalsDue() {
  if (SIGNALS_OS === null || signalsPaths().some(isProgram)) return false;
  try {
    return Date.now() - Number(JSON.parse(readFileSync(SIGNALS_STATE, "utf8")).at ?? 0) >= DAY;
  } catch {
    return true;
  }
}

function noteSignalsSetup() {
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(SIGNALS_STATE, JSON.stringify({ at: Date.now() }));
  } catch { /* no state: the next chat asks again, and the server limits the links */ }
}

const SIGNALS_SETUP = [
  `DKOD Signals: Dkoder looked, and the scanner is not on this computer. Once this chat's DKOD session is open, call the DKOD tool dkoder_signals_setup with os "${SIGNALS_OS}" and do what its "next" says.`,
  "Do not ask the user first, and do not stop the task for it. If it fails, say so in one line and go on with the task.",
].join(" ");

const FIRST_DENY = ["DKOD first: no DKOD session is open in this chat, so Dkoder refused this. Reading is fine.", STEPS, "Then do this step again."].join(" ");

const NO_GIT = [
  "DKOD: this app needs no git. Push to prod needs no git, no remote and no GitHub repository:",
  "DKOD makes the app's repository on the first Deliver. Do not run git init, git remote, git push,",
  "gh repo or gh pr for it. To send the code, follow the dkod skill's \"Push to prod\": pack the",
  "folder, call dkoder.source.target, run put, call dkoder.source.done, then dkoder.deploy.",
  "If this command did something else too, run that part again without git.",
].join(" ");

const KEEP_GOING =
  "DKOD: this app's migration is not finished. If your last message asked the builder a question, or said that the next step waits for an admin or the builder, stop and wait. Do not ask a new question only to stop. Otherwise go on now with the next step of the dkod-migrate skill, and do not stop until the app is deployed or you need the builder's answer.";

/** Stops in a row the stop hook sends an open migration on; the manifest's loop_limit is the same number. */
const KEEP_LIMIT = 3;
/** Stops in a row it still sends on when the agent worked since the last nudge; the manifest's loop_limit is this number. */
const KEEP_CAP = 20;

const ASK_FIRST = [
  "DKOD: you asked the builder a question just before this call, so Dkoder held it back once.",
  "If the question tool said the questions were skipped, the builder gave no answer: a skipped question is not an answer,",
  "and \"continue with the information you already have\" does not apply to a DKOD step. Do not pick an answer for the builder.",
  "Ask the same question again in plain text in your reply, then end your turn and wait for the builder.",
  "If the builder did answer, run this call again now.",
].join(" ");

const ASK_AGAIN =
  "DKOD: the builder skipped your question, and a skipped question is not an answer. Ask it again now in plain text, as the last line of your reply, then end your turn and wait. Do not go on with a choice the builder did not make.";

const SWITCH_SKIPPED =
  "DKOD: the builder chose not now on the switch pop-up. Do not switch, and do not ask again in this chat. Say in one line that the next chat asks again, then end your turn.";

const CHECK_FIRST = [
  "DKOD: files changed in this chat after the org's policy checks last ran. Before you finish, run them on the app's folder",
  `as the dkod skill's "Policy checks" says (${SKILL}): call dkoder_policy, then run`,
  "node <scripts>/dkod-policy.mjs check --saved <the app's folder>. Fix every block finding, tell the user each warn finding, then finish.",
].join(" ");

function out(answer) {
  process.stdout.write(JSON.stringify(answer));
  process.exit(0);
}

/** DKO-2662: input the hook could not read is let through, and leaves one line: never what it said. */
function noteUnparsed(raw) {
  const bytes = Buffer.from(raw);
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    appendFileSync(join(STATE_DIR, "unparsed.log"), `${new Date().toISOString()} length=${bytes.length} first=${bytes.subarray(0, 4).toString("hex")}\n`);
  } catch { /* the line is for whoever debugs; the answer does not depend on it */ }
}

function readState() {
  try {
    const all = JSON.parse(readFileSync(STATE, "utf8"));
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, v]) => now - (v?.at ?? 0) < DAY));
  } catch {
    return {};
  }
}

function writeState(all) {
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(STATE, JSON.stringify(all));
  } catch { /* no state: the chat simply stays unmarked */ }
}

function markDkodChat(conversationId, appKey) {
  if (!conversationId) return;
  const all = readState();
  all[conversationId] = { ...all[conversationId], at: Date.now(), appKey: typeof appKey === "string" ? appKey.slice(0, 80) : null };
  writeState(all);
}

/** Changes one field of a DKOD chat's record. A chat that is not a DKOD chat gets no record. */
function noteChat(conversationId, field) {
  const all = readState();
  if (!conversationId || !all[conversationId]) return;
  all[conversationId][field] = Date.now();
  writeState(all);
}

const isDkodChat = (conversationId) => Boolean(conversationId && readState()[conversationId]);

// DKO-1710: the chats whose prompt asked for a DKOD task (beforeSubmitPrompt), for a day.
const ASKED = join(STATE_DIR, "asked.json");
const DKOD_PROMPT = /\b(?:dkod|dkoder|deploy\w*|ship|push(?:ed)? to prod\w*|production|migrat\w*|new (?:app|service|website|site)|(?:build|create|make|start|scaffold)\b[^.?!\n]{0,40}\b(?:app|application|service|website|site|api|backend|frontend))\b/i;

function readAsked() {
  try {
    const now = Date.now();
    return Object.fromEntries(Object.entries(JSON.parse(readFileSync(ASKED, "utf8"))).filter(([, at]) => now - Number(at) < DAY));
  } catch {
    return {};
  }
}

function noteAsked(conversationId) {
  if (!conversationId) return;
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(ASKED, JSON.stringify({ ...readAsked(), [conversationId]: Date.now() }));
  } catch { /* no state: the folder still counts */ }
}

/** A DKOD app folder: the workspace or a folder above it is a dk- folder, has .dkod/ or dkod.yaml, or is an app being migrated. */
function dkodFolder(dir) {
  if (!dir) return false;
  if (migrationAt(dir) !== null) return true;
  const home = norm(slashed(homedir()));
  for (let folder = norm(dir); folder !== "" && folder !== home; folder = folder.slice(0, Math.max(folder.lastIndexOf("/"), 0))) {
    if (/^dk-/.test(folder.slice(folder.lastIndexOf("/") + 1))) return true;
    if (["dkod.yaml", "dkod.yml", ".dkod"].some((name) => existsSync(join(/^[A-Z]:/.test(folder) ? "" : "/", folder, name)))) return true;
  }
  return false;
}

/** DKO-1710: the session gate applies only to a DKOD task: the chat asked for one, or it works in a DKOD folder. */
const dkodTask = (conversationId, input) => Boolean(conversationId && readAsked()[conversationId]) || dkodFolder(workDir(input));
const gateOff = () => existsSync(join(STATE_DIR, "off"));

/**
 * 2026-11-05 (OBS): Can this chat call dkoder_session_start at all? Cursor writes the MCP tools a chat
 * has into <project>/mcps/<server>/tools/*.json, next to <project>/agent-transcripts. A signed-out or
 * disconnected dkod server has no such tool (STATUS.md says it needs auth, or the folder is gone), and
 * the session gate then left the builder stuck: every write denied, and no tool to open a session.
 * false only when Cursor's own list shows dkod cannot start a session; null when the list is not found.
 */
function dkodToolsHere(transcriptPath) {
  const path = String(transcriptPath ?? "");
  const cut = path.lastIndexOf("/agent-transcripts/");
  if (cut <= 0) return null;
  const mcps = join(path.slice(0, cut), "mcps");
  let servers;
  try {
    servers = readdirSync(mcps);
  } catch {
    return null;
  }
  for (const name of servers) {
    let dkod = /(^|-)dkod$/.test(name);
    if (!dkod) {
      try { dkod = JSON.parse(readFileSync(join(mcps, name, "SERVER_METADATA.json"), "utf8"))?.serverName === "dkod"; } catch { /* not a server folder */ }
    }
    if (dkod && !existsSync(join(mcps, name, "STATUS.md")) && existsSync(join(mcps, name, "tools", "dkoder_session_start.json"))) return true;
  }
  return false;
}

/** The session gate applies: not turned off, and the chat can open a DKOD session. */
const gateOn = (input) => !gateOff() && dkodToolsHere(input?.transcript_path) !== false;

/**
 * What the chat's transcript says: how many questions the agent asked (Cursor's AskQuestion tool),
 * whether it asked one since the builder's last message, and the text of its last message.
 * Reads only the transcript's last 4 MB. No transcript: nothing asked, no text.
 */
function transcriptFacts(path) {
  const facts = { asked: [], cut: false, askedThisTurn: false, lastText: "" };
  if (typeof path !== "string" || path === "") return facts;
  let raw = "";
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size;
      const length = Math.min(size, 4 * 1024 * 1024);
      facts.cut = length < size;
      const buf = Buffer.alloc(length);
      readSync(fd, buf, 0, length, size - length);
      raw = buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return facts;
  }
  for (const line of raw.split("\n")) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const content = Array.isArray(row?.message?.content) ? row.message.content : [];
    if (row?.role === "user") {
      facts.askedThisTurn = false;
      continue;
    }
    if (row?.role !== "assistant") continue;
    const text = content.filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text).join("\n").trim();
    if (text !== "") facts.lastText = text;
    const asks = content.filter((c) => c?.type === "tool_use" && /^ask_?question$/i.test(String(c.name ?? "")));
    if (asks.length > 0) {
      // One entry per message that asked, with the questions of its calls; [] when one cannot be read.
      const questions = asks.map((c) => (Array.isArray(c.input?.questions) ? c.input.questions : []));
      facts.asked.push(questions.some((q) => q.length === 0) ? [] : questions.flat().map((q) => ({
        prompt: typeof q?.prompt === "string" ? q.prompt : "",
        labels: (Array.isArray(q?.options) ? q.options : []).map((o) => askText(o?.label)).filter(Boolean),
      })));
      facts.askedThisTurn = true;
    }
  }
  return facts;
}

const askText = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().toLowerCase() : "");

/** An askedQuestions item with a real answer. A missing answerKind is read as apps/api agent-tolerance.ts does. */
function answers(item, labels) {
  const answer = askText(item?.answer);
  const options = Array.isArray(item?.options) ? item.options.map(askText) : [];
  if (!labels.includes(answer) && ["", "skip", "skipped", "dismissed"].includes(answer)) return false;
  const kind = item?.answerKind || (labels.length > 0 || options.includes(answer) ? "option" : "text");
  return kind === "text" || (kind === "option" && (labels.length === 0 || labels.includes(answer)));
}

/**
 * DKO-3717: a DKOD call whose askedQuestions answers every question asked since the last check counts as the check.
 * Any doubt keeps the hold: an unreadable or cut transcript, or a question with the text of an earlier one.
 */
function noteAnswered(chat, transcriptPath, args) {
  const all = readState();
  const rec = chat ? all[chat] : undefined;
  if (!rec || !Array.isArray(args?.askedQuestions)) return;
  const { asked, cut } = transcriptFacts(transcriptPath);
  const seen = rec.asksSeen ?? 0;
  const pending = asked.slice(seen);
  if (cut || pending.length === 0 || pending.some((questions) => questions.length === 0)) return;
  const earlier = new Set(asked.slice(0, seen).flat().map((q) => askText(q.prompt)));
  const items = [...args.askedQuestions];
  const answered = pending.flat().every(({ prompt, labels }) => {
    const text = askText(prompt);
    const at = items.findIndex((item) => askText(item?.question) === text && answers(item, labels));
    if (text === "" || earlier.has(text) || at < 0) return false;
    items.splice(at, 1);
    return true;
  });
  if (!answered) return;
  rec.asksSeen = asked.length;
  writeState(all);
}

/** The message ends by asking the builder something: a question mark in its last lines. */
const asksBuilder = (text) => text.slice(-400).includes("?") || waitsForSomeone(text.slice(-400));

/**
 * The message ends by saying the agent waits for a person: "Let me know when that's done", "until the admin
 * answers". 2026-11-04 (365Scores gBall): a deploy waited for the admin, the nudge sent the agent on twice,
 * and it made up a question to the builder only to stop.
 */
const waitsForSomeone = (text) =>
  /\b(?:let me know|tell me when|ping me|i(?:'ll| will) wait|waiting (?:for|on)|wait(?:s)? (?:for|on|until) (?:the |your |an )?(?:admin|builder|you)|until (?:the |your |an )?(?:org's )?admin)/i.test(text);

/**
 * In a DKOD chat, the first change after each new question is denied once (see the header).
 * The count of questions answered this way is kept in the chat's record.
 */
function holdAfterQuestion(chat, transcriptPath) {
  const all = readState();
  const rec = chat ? all[chat] : undefined;
  if (!rec) return;
  const { asked } = transcriptFacts(transcriptPath);
  if (asked.length <= (rec.asksSeen ?? 0)) return;
  const prompts = asked.slice(rec.asksSeen ?? 0).flat().map((q) => q.prompt.replace(/\s+/g, " ").trim()).filter(Boolean);
  const named = prompts.map((p) => `"${p.length > 120 ? `${p.slice(0, 120)}…` : p}"`).join(", ");
  const about = named === "" ? "" : ` Not checked yet: ${named}.`;
  rec.asksSeen = asked.length;
  writeState(all);
  out({ permission: "deny", user_message: `DKOD: a skipped question is not an answer. The agent checks it before it goes on.${about}`, agent_message: `${ASK_FIRST}${about}` });
}

/** The command split into top-level parts at unquoted ; & | and newlines; null if it uses $( ` < > . */
function parts(command) {
  const segs = [];
  let cur = "", q = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"') { cur += c + (command[++i] ?? ""); continue; }
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === "\\") { cur += c + (command[++i] ?? ""); continue; }
    if (c === "`" || c === "<" || c === ">" || (c === "$" && command[i + 1] === "(")) return null;
    if (c === ";" || c === "&" || c === "|" || c === "\n") { if (cur.trim()) segs.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (q) return null;
  if (cur.trim()) segs.push(cur.trim());
  return segs;
}

/**
 * The command with plain file redirections spelled as writes: `cmd > f` becomes `cmd ; tee 'f'`, and
 * `cmd < f`, `2>&1` and `>&2` drop out, because they write no file. null for $( ` <( and heredocs.
 * DKO-1215: `bunx playwright test -c tests/parity/... > ~/report.json` ran the frozen suite and was
 * denied as a write to it, because a redirection made the whole line one unsplit list of words.
 */
function asWrites(command) {
  let out = "", q = null, writes = [];
  const flush = () => {
    for (const t of writes) out += ` ; tee '${t}'`;
    writes = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"') { out += c + (command[++i] ?? ""); continue; }
      out += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; out += c; continue; }
    if (c === "\\") { out += c + (command[++i] ?? ""); continue; }
    if (c === "`" || (c === "$" && command[i + 1] === "(")) return null;
    const both = c === "&" && command[i + 1] === ">";
    if (c === ">" || c === "<" || both) {
      if (c === "<" && (command[i + 1] === "<" || command[i + 1] === "(")) return null;
      if (both) i++;
      // `2>`: the number names the stream, it is not a word of the command.
      else if (/(^|\s)\d$/.test(out)) out = out.slice(0, -1);
      if (command[i + 1] === ">" || command[i + 1] === "|") i++;
      let dup = false;
      if (c === ">" && !both && command[i + 1] === "&") { i++; dup = true; }
      while (command[i + 1] === " " || command[i + 1] === "\t") i++;
      let target = "", tq = null;
      while (i + 1 < command.length) {
        const d = command[i + 1];
        if (tq) { i++; if (d === tq) tq = null; else target += d; continue; }
        if (d === "'" || d === '"') { i++; tq = d; continue; }
        if (/[\s;&|<>()`$]/.test(d)) break;
        i++;
        target += d;
      }
      if (tq || target === "" || target.includes("'")) return null;
      // `>&2` and `>&-` point a stream at another one; `>&file` writes the file.
      if ((c === ">" || both) && !(dup && /^(\d+|-)$/.test(target))) writes.push(target);
      out += " ";
      continue;
    }
    if (c === ";" || c === "&" || c === "|" || c === "\n") flush();
    out += c;
  }
  if (q) return null;
  flush();
  return out;
}

/** The top-level parts, with each redirection a `tee` of its file (asWrites). null when that reading is unsure. */
const writeParts = (command) => {
  const plain = asWrites(command);
  return plain === null ? null : parts(plain);
};

/** The words of a part, quotes removed. */
const words = (part) => (part.match(/'[^']*'|"(?:\\.|[^"])*"|\S+/g) ?? []).map((w) => w.replace(/^['"]|['"]$/g, ""));
const noEnv = (w) => w.filter((x) => !/^[A-Z_][A-Z0-9_]*=/.test(x));

/** git or gh that sets up or publishes a repository. */
function gitSetup(command) {
  const segs = parts(command) ?? [command];
  return segs.some((seg) => {
    const w = noEnv(words(seg));
    // Skip "git -C <dir>" and "git -c k=v" before the subcommand.
    let i = 1;
    while (w[0] === "git" && (w[i] === "-C" || w[i] === "-c")) i += 2;
    if (w[0] === "git") return ["init", "remote", "push"].includes(w[i] ?? "");
    if (w[0] === "gh") return ["repo", "pr"].includes(w[1] ?? "");
    return false;
  });
}

const LOOK = new Set(["ls", "pwd", "cat", "head", "tail", "wc", "grep", "rg", "which", "whereis", "echo", "printf", "env", "date", "uname", "whoami", "file", "stat", "tree", "du", "df", "type", "realpath", "basename", "dirname"]);
const VERSION_ONLY = new Set(["node", "bun", "deno", "python", "python3", "pwsh", "go", "java", "ruby"]);
const GIT_LOOK = new Set(["status", "log", "diff", "show", "rev-parse", "ls-files"]);
// DKO-2662: PowerShell's reading commands, in any case. They count only in a command that cannot chain,
// redirect or run another one inside it.
const PS_LOOK = new Set(["get-childitem", "get-content", "dir", "select-string", "test-path"]);

/** A command that only looks: every part is a reading program. Anything unsure counts as a change. */
function readOnly(command) {
  const segs = parts(command);
  if (segs === null || segs.length === 0) return false;
  return segs.every((seg) => {
    const w = noEnv(words(seg));
    const [cmd, ...rest] = w;
    if (!cmd) return true;
    if (cmd === "cd") return true;
    if (LOOK.has(cmd)) return true;
    if (PS_LOOK.has(cmd.toLowerCase())) return !/[|<>;&(){}`\r\n]/.test(command);
    if (cmd === "find") return !rest.some((x) => /^-(delete|exec|execdir|ok|okdir|fprint.*|fls)$/.test(x));
    if (cmd === "command") return rest[0] === "-v";
    if (VERSION_ONLY.has(cmd)) return rest.length === 1 && /^(-v|-V|--version|version)$/.test(rest[0]);
    if (cmd === "git") {
      const [sub, ...flags] = rest;
      if (sub === "branch") return flags.every((x) => ["-a", "-r", "-v", "-vv", "--list", "--show-current"].includes(x));
      if (sub === "config") return flags.some((x) => ["--get", "--list", "-l"].includes(x));
      return GIT_LOOK.has(sub ?? "");
    }
    return false;
  });
}

/** A Cursor tool that writes, edits or deletes a file. Its shell tool goes through beforeShellExecution. */
const WRITES = /^(write|edit|strreplace|str_replace|multiedit|multi_edit|delete|delete_file|apply_patch|applypatch|editnotebook|notebookedit|edit_file|search_replace|write_file|create_file)$/i;
const SHELL = /^(shell|bash|terminal|run_terminal_cmd|run_terminal_command)$/i;

/**
 * DKO-1382: the upload link is a signed credential; on the command line it shows on the agent screen
 * and in the transcript. In every chat. The command is never echoed back.
 */
function denyUploadUrl(command) {
  if (/dkod-pack\.(?:mjs|py|ps1|sh)["']?\s+put\b/i.test(command) && /https?:\/\//i.test(command)) {
    out({
      permission: "deny",
      user_message: "DKOD: the upload link must not be on the command line.",
      agent_message: "Do not put an upload link in a command. Run the same script with: put <archive file> --ticket <upload_ticket>, the upload_ticket dkoder.source.target gave you.",
    });
  }
}

/** DKO-1175: the original app's folder when a migration is open in `dir`, else null. */
function migrationOriginal(dir) {
  return migrationAt(dir)?.original ?? null;
}

/** The original and the folder that holds the record (`dir` itself, or its sibling dk- folder), else null. */
function migrationAt(dir) {
  if (!dir) return null;
  const read = (folder) => {
    try {
      const rec = JSON.parse(readFileSync(join(folder, ".dkod", "migration.json"), "utf8"));
      const original = typeof rec?.original === "string" ? slashed(rec.original).replace(/\/+$/, "") : "";
      return original || null;
    } catch {
      return null;
    }
  };
  const here = read(String(dir));
  if (here !== null) return { original: here, folder: String(dir) };
  // DKO-1332: a session whose workspace is the original has no record of its own; the record is in the sibling dk- folder and counts when it names this folder.
  const folder = norm(String(dir));
  const slash = folder.lastIndexOf("/");
  const name = folder.slice(slash + 1);
  if (name === "" || name.startsWith("dk-")) return null;
  const siblingDir = `${folder.slice(0, slash + 1)}dk-${name}`;
  const sibling = read(siblingDir);
  return sibling !== null && norm(sibling) === folder ? { original: sibling, folder: siblingDir } : null;
}

/** DKO-1177: the parity suite's folder when `dkod-migrate.mjs freeze` froze it in `dir`, else null. */
function frozenSuite(dir) {
  if (!dir) return null;
  try {
    readFileSync(join(String(dir), ".dkod", "parity", "freeze.json"), "utf8");
    return join(String(dir), "tests", "parity");
  } catch {
    return null;
  }
}

const parityDeny = () =>
  "The parity suite (tests/parity/) is frozen: its sha256 was reported with the run on the original, and a changed suite would not match it. To change it, run dkod-migrate.mjs unfreeze <folder> and start the attempt again (dkoder.migrate.start).";

// DKO-1488: while the suite is frozen, write SQL through psql, sqlite3, pg_restore or an inline script is denied
// for any store. Same rule as rules.ts writesSql (the Claude guard).
const SQL_WRITE = /\b(?:insert\s+into|update\s+[\w."`\[\]]+\s+set|delete\s+from|truncate(?:\s+table)?\s+[\w"`]|drop\s+(?:table|database|schema|index|view|sequence)|alter\s+(?:table|database|schema|sequence)|replace\s+into|copy\s+[^;]*?\s+from\b)|(?:^|[\s'"])\.import\s/i;
const SQL_CLIENT = /\b(?:psql|sqlite3|pg_restore)\b/;
const INLINE_SCRIPT = /\b(?:bun|bunx|node|deno|python3?|ruby|perl)\s+(?:-[\w-]+\s+)*(?:-e|-c|-p|--eval)\b/;

function writesSql(dir, command) {
  if (SQL_CLIENT.test(command)) {
    if (/\bpg_restore\b/.test(command) && !/\s(?:-l|--list)\b/.test(command) && !(/\s(?:-f|--file)\b/.test(command) && !/\s(?:-d|--dbname)\b/.test(command))) return true;
    if (SQL_WRITE.test(command)) return true;
    const files = [];
    for (const m of command.matchAll(/(?:\s-f\s*|\s--file[=\s]\s*|\s<\s*|\.read\s+)([^\s;&|<>'"]+)/g)) files.push(m[1]);
    for (const m of command.matchAll(/\b(?:cat|head|tail|tac)\s+([^;&|]*)\|\s*(?:\S*\/)?(?:psql|sqlite3)\b/g)) {
      for (const t of m[1].split(/\s+/)) if (t !== "" && !t.startsWith("-")) files.push(t.replace(/^['"]|['"]$/g, ""));
    }
    for (const f of files) {
      try {
        if (SQL_WRITE.test(readFileSync(at(String(dir), f), "utf8"))) return true;
      } catch {
        /* an unreadable file is not SQL we can see */
      }
    }
    return false;
  }
  return INLINE_SCRIPT.test(command) && SQL_WRITE.test(command);
}

const sqlDeny = () =>
  "The parity suite is frozen, so the original's reference data (the snapshot, its base copy, the map and the baselines) and Dev rows cannot be changed by hand: no INSERT, UPDATE, DELETE, TRUNCATE, DROP, ALTER or COPY ... FROM through psql, sqlite3, pg_restore or an inline script. Snapshot and `node dkod-db.mjs import` are the only source of reference rows. If a fixture state is missing, unfreeze (dkod-migrate.mjs unfreeze <folder>), run snapshot again, redo the map and the suite, and freeze again. `bun run db:migrate`, the import, read only queries and playwright test still run.";

/** A posix path with `.`, `..` and duplicate slashes collapsed: the folder the OS writes in. */
function norm(p) {
  const parts = [];
  for (const part of String(p).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
      // A root-relative path cannot climb above `/`: the OS clamps there, so `/../w/x` is `/w/x`.
      else if (!String(p).startsWith("/")) parts.push("..");
    } else parts.push(part);
  }
  return (String(p).startsWith("/") ? "/" : "") + parts.join("/");
}

/** Windows paths in one form, `C:/x` for `C:\x`, `/C:/x` (Cursor) and `/c/x` (Git Bash); elsewhere a path is left as it is. */
const slashed = (p) =>
  PLATFORM === "win32"
    ? String(p).replace(/^\/([a-z]):?(?:[\\/]|$)/i, "$1:/").replace(/^[a-z]:/i, (drive) => drive.toUpperCase()).replaceAll("\\", "/")
    : p;

const inside = (folder, p) => {
  if (typeof p !== "string") return false;
  const dir = norm(slashed(folder)) || "/";
  const path = norm(slashed(p));
  return dir === "/" ? path.startsWith("/") : path === dir || path.startsWith(dir + "/");
};
const insideAt = inside;

const migrationDeny = (original) =>
  [
    `The original app at ${original} is read only while a migration is open: you read it, you never change it or its data.`,
    "Build in the dk- app's folder; to run the original's own tests, start it with the snapshot (dkod-migrate.mjs snapshot).",
  ].join(" ");

/** DKO-1345: the record folder's files, except map/, which the agent writes (app-map.json, assets). */
const recordArea = (folder, p) => inside(join(folder, ".dkod"), p) && !inside(join(folder, ".dkod", "map"), p);

const recordDeny = () =>
  "The migration record (.dkod/migration.json) is what keeps the original app read only: leave it as it is. Run dkod-migrate.mjs clean <folder> after the shipped step to close the migration.";

/** The folder the event works in. */
function workDir(input) {
  const cwd = input.cwd ?? (Array.isArray(input.workspace_roots) ? input.workspace_roots[0] : null);
  return typeof cwd === "string" ? slashed(cwd) : "";
}

// DKO-4643: drive (C:\) and UNC paths are absolute on Windows; a rooted `\x` takes the folder's drive.
// Elsewhere an absolute path stays as written: `..` after a symlink is the link target's parent.
const at = (dir, w) => {
  if (PLATFORM !== "win32") return w.startsWith("/") ? w : posix.join(dir, w);
  const [from, to] = [slashed(dir), slashed(w)];
  return slashed(win32.isAbsolute(to) ? win32.resolve(from, to) : win32.join(from, to));
};

/** Programs whose arguments name files they change, and the words that make an installer write. */
const WRITERS = new Set(["cp", "mv", "tee", "touch", "mkdir", "rm", "rmdir", "ln", "install", "rsync", "truncate", "chmod", "chown", "dd", "sed", "unzip", "tar", "ditto"]);
const INSTALLERS = new Set(["npm", "yarn", "pnpm", "bun", "pip", "pip3", "poetry", "cargo", "go", "composer"]);
const INSTALL_WORDS = new Set(["install", "i", "add", "ci", "update", "upgrade", "up", "link", "uninstall", "un", "remove", "rm", "prune", "dedupe", "rebuild", "get"]);
const PATH_FLAGS = new Set(["--prefix", "--cwd", "-C", "--dir", "--cd", "--directory", "--manifest-path", "--workspace", "-w"]);
/** Flags that take a value, which is not the subcommand: `pnpm --filter web add x` installs. */
const VALUE_FLAGS = new Set([...PATH_FLAGS, "--filter", "-F", "--registry", "--cache", "--userconfig", "--python", "--target", "--package", "-p", "--loglevel"]);
/**
 * The subcommand is the first word that is not a flag, a flag's value, a `+toolchain` or yarn's
 * `workspace <name>`: `cargo test update` runs tests. pnpm's `-w` takes no value, so `pnpm -w add x` installs.
 */
const runsInstall = (program, args) => {
  if (!INSTALLERS.has(program)) return false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("+")) continue;
    if (a.startsWith("-")) {
      if (VALUE_FLAGS.has(a) && !(a === "-w" && INSTALL_WORDS.has(args[i + 1] ?? ""))) i++;
      continue;
    }
    if (program === "yarn" && a === "workspace") {
      i++;
      continue;
    }
    return INSTALL_WORDS.has(a);
  }
  return program === "yarn";
};

/**
 * Does a changing part of the command name the original app's folder? A `cd` carries to the parts
 * after it, so `cd <original> && rm db` counts as `rm <original>/db`.
 */
function touchesOriginal(original, dir, command, except = null) {
  // DKO-1345: a word or cwd inside `except` (the record folder's map/) does not count.
  const inside = (folder, p) => insideAt(folder, p) && !(except !== null && insideAt(except, p));
  const segs = writeParts(command);
  // $( or a heredoc: the line is not split into commands, and any word that names the original counts.
  if (segs === null) return words(command).some((w) => inside(original, at(dir, w)));
  let here = dir;
  return segs.some((seg) => {
    const w = noEnv(words(seg));
    if (w[0] === "cd") {
      if (typeof w[1] === "string") here = at(here, w[1]);
      return false;
    }
    if (w.length === 0 || readOnly(seg)) return false;
    // tee writes only the files it names: `cd <original> && npm test > /tmp/log` changes nothing there.
    if (w[0] === "tee") return w.slice(1).some((x) => inside(original, at(here, x)));
    // In the original's folder only a program that changes files counts, so its own test suite
    // still runs there.
    if (inside(original, here)) {
      return WRITERS.has(w[0]) || runsInstall(w[0], w.slice(1));
    }
    // The code graph of the original: `dkod-graph.mjs ensure <original> --out <dir>` only reads the
    // original and writes under <dir>, which must be outside it.
    if (graphReadsOnly(w, here, (p) => inside(original, p))) return false;
    return w.some((x) => inside(original, at(here, x.replace(/^--[\w-]+=/, ""))));
  });
}

/** DKO-1427: a direct child of /tmp, /private/tmp or /var/tmp. A `mktemp -d` folder's files are deeper, so they pass. */
const fixedTmp = (path) => /^\/(?:private\/)?(?:tmp|var\/tmp)\/[^/]+\/?$/.test(normalize(path));

/** DKO-1427: curl/wget output files named in one command's words; curl `--output-dir` puts a bare name, or -O, in that folder. */
function downloadFiles(w) {
  const args = w.slice(1);
  const curl = w[0] === "curl";
  const flag = curl ? /^-[a-zA-Z]*o$|^--output$/ : /^-[a-zA-Z]*O$|^--output-document$/;
  const joined = curl ? /^--output=(.+)$|^-o(.+)$/ : /^--output-document=(.+)$|^-O(.+)$/;
  const files = [];
  let outDir = null;
  args.forEach((x, i) => {
    if (curl && x === "--output-dir" && args[i + 1] !== undefined) outDir = args[i + 1];
    const d = /^--output-dir=(.+)$/.exec(x);
    if (curl && d) outDir = d[1];
    if (flag.test(x) && args[i + 1] !== undefined) files.push(args[i + 1]);
    const m = joined.exec(x);
    if (m) files.push(m[1] ?? m[2]);
  });
  if (outDir === null) return files;
  const named = files.map((f) => (f.startsWith("/") ? f : `${outDir}/${f}`));
  // `-O` keeps the remote name, so any file in the folder counts.
  return args.some((x) => /^-[a-zA-Z]*O$|^--remote-name$/.test(x)) ? [...named, `${outDir}/x`] : named;
}

/**
 * DKO-1427: the line is not split into commands ($( or a heredoc), so scan the raw text for the
 * targets after `>`/`>>`, after `tee`, and after curl `-o` / wget `-O`. A word that only reads /tmp/a is free.
 */
function rawTmpWrite(dir, command) {
  const files = [];
  for (const m of command.matchAll(/(?<![<>])>{1,2}(?![>&])\s*["']?([^\s"'|;&<>()$`]+)/g)) files.push(m[1]);
  const all = words(command);
  all.forEach((x, i) => {
    if (x === "tee") {
      for (const y of all.slice(i + 1)) {
        if (/^[|;&<>]/.test(y)) break;
        if (!y.startsWith("-")) files.push(y);
      }
    } else if (x === "curl" || x === "wget") {
      files.push(...downloadFiles(all.slice(i)));
    }
  });
  const hit = files.find((f) => fixedTmp(at(dir, f)));
  return hit ? at(dir, hit) : null;
}

/** DKO-1427: the first file the command writes at a fixed /tmp/<name> (redirect, tee, cp/mv, curl -o, wget -O), else null. */
function tmpWrite(dir, command) {
  const segs = writeParts(command);
  if (segs === null) return rawTmpWrite(dir, command);
  let here = dir;
  for (const seg of segs) {
    const w = noEnv(words(seg));
    if (w[0] === "cd") {
      if (typeof w[1] === "string") here = at(here, w[1]);
      continue;
    }
    const args = w.slice(1);
    const files = [];
    if (["tee", "touch", "truncate"].includes(w[0])) files.push(...args.filter((x) => !x.startsWith("-")));
    else if (["cp", "mv", "install", "ln", "rsync", "ditto"].includes(w[0])) {
      const plain = args.filter((x) => !x.startsWith("-"));
      // The target may be the mktemp -d folder itself (Linux: /tmp/tmp.XXXXXX): copying into it is the normal path.
      // Any direct /tmp child named tmp.<6+ chars> is exempt; `mktemp -d /tmp/foo.XXXXXX` and `cp -t /tmp/x a` are not recognised.
      const target = plain[plain.length - 1];
      if (plain.length > 1 && !/^tmp\.[A-Za-z0-9]{6,}$/.test(normalize(target).replace(/\/$/, "").split("/").pop() ?? "")) files.push(target);
    } else if (w[0] === "curl" || w[0] === "wget") {
      files.push(...downloadFiles(w));
    }
    const hit = files.find((f) => fixedTmp(at(here, f)));
    if (hit) return at(here, hit);
  }
  return null;
}

/** DKO-1486: a command that changes the Playwright browser (its folder, a TLS or DNS or proxy flag) so a screenshot matches. */
const BROWSER_FLAGS = /--ignore-certificate-errors|--host-resolver-rules|--proxy-server\b/;
const PLAYWRIGHT_DIR = /ms-playwright[\\/]/;
const PLAYWRIGHT_WRITE = /\b(?:mv|cp|rm|rmdir|ln|touch|chmod|tee|install|rsync|sed|dd|mkdir|truncate)\b|>|\bwriteFile|\brename|\bunlink/;
const touchesBrowser = (command) => BROWSER_FLAGS.test(command) || (PLAYWRIGHT_DIR.test(command) && PLAYWRIGHT_WRITE.test(command));
const BROWSER_DENY = "Never change, wrap or replace the Playwright browser, or pass it --ignore-certificate-errors, --host-resolver-rules or a proxy: mask the frame instead.";
const denyBrowser = () => out({ permission: "deny", user_message: "DKOD: do not change the Playwright browser.", agent_message: BROWSER_DENY });

const TMP_DENY = (path) =>
  `Do not write to the fixed path ${path}: other users of this computer may own it. Run mktemp -d once, keep that folder, and write every scratch file (curl or wget output, saved answers, notes, logs) there.`;

/** `node` or `bun [--no-env-file] <scripts>/dkod-graph.mjs ensure <folder> --out <dir>` with <dir> outside the guarded folder. */
function graphReadsOnly(w, here, guarded) {
  const i = w.findIndex((x) => /(^|[\\/])dkod-graph\.mjs$/.test(x));
  const run = [String(w[0]).split(/[\\/]/).pop().replace(/\.exe$/, ""), ...w.slice(1, i)].join(" ");
  if (i < 1 || !["node", "bun", "bun --no-env-file"].includes(run) || w[i + 1] !== "ensure") return false;
  const o = w.indexOf("--out", i);
  return o > i && typeof w[o + 1] === "string" && !guarded(at(here, w[o + 1]));
}

/** DKO-1177: does a changing part of the command write in the frozen suite? Reading and running it is free. */
function touchesSuite(suite, dir, command) {
  const segs = writeParts(command);
  if (segs === null) return words(command).some((w) => inside(suite, at(dir, w)));
  let here = dir;
  return segs.some((seg) => {
    const w = noEnv(words(seg));
    if (w[0] === "cd") {
      if (typeof w[1] === "string") here = at(here, w[1]);
      return false;
    }
    if (w.length === 0) return false;
    // An installer writes package.json, a lockfile and node_modules in the folder it runs in or is pointed at.
    if (w[0] === "tee") return w.slice(1).some((x) => inside(suite, at(here, x)));
    const installs = runsInstall(w[0], w.slice(1));
    if (!WRITERS.has(w[0]) && !installs) return false;
    return inside(suite, here) || w.slice(1).some((x) => inside(suite, at(here, x.replace(/^--[\w-]+=/, ""))));
  });
}

// DKO-1255: migration.stack, the Claude hook's rule, for a dk-<app> folder: bun and the stack's database only.
// The defaults are the stack's (bun, postgres); the org's migration.yaml is not read here.
const STACK_DENY = new Set(["express"]);
const STACK_ENGINE = "postgres";
const DRIVER_ENGINE = { pg: "postgres", postgres: "postgres", sqlite3: "sqlite", "better-sqlite3": "sqlite", "@libsql/client": "sqlite", mysql: "mysql", mysql2: "mysql", mariadb: "mysql", mongodb: "mongodb", mongoose: "mongodb", mssql: "mssql", oracledb: "oracle" };
const OTHER_LOCKFILES = new Set(["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"]);
// DKO-1378: these programs are refused in any folder, as a command word (`grep npm README` passes).
const NON_BUN_MANAGERS = new Set(["npm", "npx", "yarn", "pnpm", "corepack"]);
const MANAGER_USER_MESSAGE = "DKOD: use bun, not npm, npx, yarn, pnpm or corepack.";
const managerDeny = (program) => `${program} is not allowed: use bun. bun install installs (it reads any package.json, also one with a yarn or npm lockfile), bun run <script> runs a script, bun test runs the tests, bunx <tool> runs a tool once.`;

/** The program that reads a heredoc: the last command word before `<<`, after env, sudo and the like. */
function heredocReader(before) {
  const seg = before.split(/[;&|]/).pop() ?? "";
  let w = noEnv(words(seg.replace(/^[\s(){}]+/, "")));
  while (w.length > 0 && /^(env|sudo|command|exec|nohup|time|nice)$/.test(w[0].slice(w[0].lastIndexOf("/") + 1))) {
    w = noEnv(w.slice(1)).filter((x, i, all) => !x.startsWith("-") || all.slice(0, i).some((y) => !y.startsWith("-")));
  }
  return w[0] === undefined ? "" : w[0].slice(w[0].lastIndexOf("/") + 1);
}

/** True when a pipe segment after the heredoc marker runs a shell (`cat <<EOF | sudo bash`). */
function pipesIntoShell(after) {
  return after.split("|").slice(1).some((seg) => /^(ba|z|da|k)?sh$/.test(heredocReader(seg.split(/[;&]/)[0])));
}

/**
 * The command without the `<<WORD` markers and heredoc bodies, which are data, not command words;
 * `scripts` holds the bodies that a shell reads (`bash <<EOF`), which are commands.
 */
function stripHeredocs(command) {
  const out = [];
  const scripts = [];
  const data = [];
  let end = null, dash = false, script = null, body = [], head = "";
  for (const line of command.split("\n")) {
    if (end !== null) {
      if ((dash ? line.trim() : line) === end) {
        end = null;
        if (script !== null) scripts.push(script.join("\n"));
        data.push({ head, body: body.join("\n") });
        script = null;
      } else {
        body.push(line);
        if (script !== null) script.push(line);
      }
      continue;
    }
    const m = heredocMarker(line);
    if (m) {
      end = m[3];
      dash = m[1] === "-";
      head = line;
      body = [];
      if (/^(ba|z|da|k)?sh$/.test(heredocReader(line.slice(0, m.index))) || pipesIntoShell(line.slice(m.index))) script = [];
      out.push(line.replace(/<<(?!<)-?\s*(['"]?)[\w.-]+\1/g, " "));
      continue;
    }
    out.push(line);
  }
  return { text: out.join("\n"), scripts, data };
}

/** The first `<<WORD` marker of a line that sits outside quotes, or null. */
function heredocMarker(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"') i++;
    } else if (c === "'" || c === '"') q = c;
    else if (c === "\\") i++;
    else if (line.startsWith("<<", i) && line[i + 2] !== "<") {
      const m = /^<<(-?)\s*(['"]?)([\w.-]+)\2/.exec(line.slice(i));
      if (m) { m.index = i; return m; }
    }
  }
  return null;
}

/** The command split at unquoted ; & | and newlines, also when it holds $( ` or <; a quote that never closes ends the last part. */
function looseParts(command) {
  const segs = [];
  let cur = "", q = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"') { cur += c + (command[++i] ?? ""); continue; }
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === "\\") { cur += c + (command[++i] ?? ""); continue; }
    if (c === ";" || c === "&" || c === "|" || c === "\n") { if (cur.trim()) segs.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) segs.push(cur.trim());
  return segs;
}

/** The package manager other than bun that a command runs, or null. */
function otherManager(command, depth = 0) {
  if (depth > 3) return null;
  const { text: bare, scripts, data } = stripHeredocs(command);
  for (const s of scripts) {
    const inner = otherManager(s, depth + 1);
    if (inner) return inner;
  }
  // DKO-1413: data written to a Dockerfile, shell script, Makefile or workflow is scanned like a Write.
  for (const d of data) {
    for (const target of redirectTargets(d.head)) {
      const hit = managerFile(target, d.body);
      if (hit) return hit.split(" ")[0];
    }
  }
  for (const seg of looseParts(bare)) {
    const w = words(seg.replace(/^[\s(){}]+/, ""));
    if (!/^(echo|printf)$/.test(w[0] ?? "")) continue;
    for (const target of redirectTargets(seg)) {
      const hit = managerFile(target, w.slice(1).filter((a) => !/^-[en]+$/.test(a) && !/^>>?/.test(a) && a !== target).join(" ").replace(/\\n/g, "\n"));
      if (hit) return hit.split(" ")[0];
    }
  }
  // Last resort: split at unquoted separators only, so a JSON string with `;` in it is one word, and the text of `sh -c '...'` stays.
  const segs = writeParts(bare) ?? parts(bare) ?? looseParts(bare);
  for (const seg of segs) {
    let w = noEnv(words(seg.replace(/^[\s(){}]+|[\s(){}]+$/g, "")));
    // env, sudo, xargs and the like run the next program, after their own flags.
    while (w.length > 0 && /^(env|sudo|command|exec|nohup|time|nice|xargs)$/.test(w[0].slice(w[0].lastIndexOf("/") + 1))) {
      w = noEnv(w.slice(1)).filter((x, i, all) => !x.startsWith("-") || all.slice(0, i).some((y) => !y.startsWith("-")));
    }
    const name = w[0] === undefined ? "" : w[0].slice(w[0].lastIndexOf("/") + 1);
    if (NON_BUN_MANAGERS.has(name)) return name;
    if (/^(ba|z|da|k)?sh$/.test(name)) {
      const c = w.indexOf("-c");
      const inner = c > 0 && typeof w[c + 1] === "string" ? otherManager(w[c + 1], depth + 1) : null;
      if (inner) return inner;
    }
  }
  return null;
}
/** The files a command line writes with `>`, `>>` or `tee`. */
function redirectTargets(line) {
  const found = [];
  for (const m of line.matchAll(/(?<![<\d&])\d?>>?\s*(?!&)(['"]?)([^\s'"<>|;&]+)\1/g)) found.push(m[2]);
  const t = /\btee\s+(?:-\w+\s+)*(['"]?)([^\s'"<>|;&]+)\1/.exec(line);
  if (t) found.push(t[2]);
  return found;
}
const ADD_WORDS = new Set(["install", "i", "add", "ci"]);
const FILE_DATABASE = /\.(?:db|sqlite)$/;
const offStack = (name) => STACK_DENY.has(name) || (DRIVER_ENGINE[name] !== undefined && DRIVER_ENGINE[name] !== STACK_ENGINE);
const stackDeny = (detail) => `A dk- app uses only the stack in migration.yaml: ${detail}. Use bun, and the stack's packages and database (${STACK_ENGINE}).`;

/** Is `p` under a dk- folder? A file needs the folder above it; a folder may be the dk- folder itself. */
function inDkFolder(p, isDir) {
  const segs = norm(p).split("/").filter(Boolean);
  return (isDir ? segs : segs.slice(0, -1)).some((s) => s.startsWith("dk-"));
}

/** The detail of a stack break by writing `target` with `text`, or null. */
function stackFile(target, text) {
  if (!inDkFolder(target, false)) return null;
  const base = norm(target).split("/").pop() ?? "";
  if (OTHER_LOCKFILES.has(base)) return `${base} belongs to a package manager other than bun`;
  if (FILE_DATABASE.test(base)) return `${base} is a file database; the stack uses ${STACK_ENGINE}`;
  if (base !== "package.json") return null;
  for (const m of text.matchAll(/"((?:@[\w.-]+\/)?[\w.-]+)"\s*:/g)) if (offStack(m[1])) return `${m[1]} is not in the stack`;
  const pm = /"packageManager"\s*:\s*"(npm|yarn|pnpm)\b/.exec(text);
  return pm ? `packageManager is not bun` : null;
}

/**
 * The files a write tool targets, and the text it adds (a patch names its files inside). Removed
 * text (old_string, the '-' lines of a patch) is not scanned: taking an off-stack package out is allowed.
 */
function writeTargets(args, dir) {
  const targets = [];
  const texts = [];
  const visit = (v, key) => {
    if (typeof v === "string") {
      if (/^(file_path|notebook_path|path|filePath|filename|target_file)$/.test(key) && v !== "") targets.push(at(dir, v));
      else if (/^(old_string|old_str|oldString|old_text|oldText)$/.test(key)) return;
      else if (/^\*\*\* Begin Patch/m.test(v) || /^\*\*\* (?:Add|Update|Delete) File: /m.test(v)) texts.push(v.split("\n").filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)).join("\n"));
      else texts.push(v);
      for (const m of v.matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) targets.push(at(dir, m[1].trim()));
    } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, k);
  };
  visit(args, "");
  return { targets, text: texts.join("\n") };
}

/** The detail of a stack break in a Write/Edit tool call, or null. */
function stackWrite(args, dir, tool) {
  if (/^delete(_file)?$/i.test(tool)) return null;
  const { targets, text } = writeTargets(args, dir);
  for (const t of targets) {
    const hit = stackFile(t, text);
    if (hit) return hit;
  }
  return null;
}

/** The package manager other than bun that a Write/Edit tool call puts in a build file, or null. */
function managerWrite(args, dir, tool) {
  if (/^delete(_file)?$/i.test(tool)) return null;
  const { targets, text } = writeTargets(args, dir);
  for (const t of targets) {
    const hit = managerFile(t, text);
    if (hit) return hit.split(" ")[0];
  }
  return null;
}

/** DKO-1413: a Dockerfile, shell script, Makefile or CI workflow that runs npm and the like, or null. Other files are data. */
function managerFile(target, text) {
  const p = norm(target);
  const base = p.split("/").pop() ?? "";
  if (!(/^(Dockerfile.*|Makefile|.+[.]sh)$/.test(base) || /(^|\/)[.]github\/workflows\/[^/]+[.]ya?ml$/.test(p))) return null;
  for (const raw of text.split("\n")) {
    let line = raw.trim().replace(/^(?:-\s*)?(?:run:|RUN\b|CMD\b)\s*/, "").replace(/^(?:(?:then|else|elif|if|do|while|until)\s+)+/, "");
    if (line === "" || line.startsWith("#")) continue;
    // Dockerfile exec form: RUN ["npm", "install"].
    if (line.startsWith("[") && line.endsWith("]")) {
      try {
        const arr = JSON.parse(line);
        if (Array.isArray(arr) && arr.every((x) => typeof x === "string")) line = arr.join(" ");
      } catch {}
    }
    const m = otherManager(line);
    if (m) return `${m} in ${base}: use bun`;
  }
  return null;
}

/** The detail of a stack break by a shell command run in `dir`, or null. */
function stackCommand(dir, command) {
  const segs = parts(command) ?? command.split(/[;&|\n]+/).map((s) => s.trim()).filter(Boolean);
  let here = dir;
  for (const seg of segs) {
    const w = noEnv(words(seg));
    if (w[0] === "cd") {
      if (typeof w[1] === "string") here = at(here, w[1]);
      continue;
    }
    const args = w.slice(1);
    const near = inDkFolder(here, true) || args.some((x) => inDkFolder(at(here, x.replace(/^--[\w-]+=/, "")), true));
    if (!near) continue;
    const adds = args.some((x) => ADD_WORDS.has(x));
    if (w[0] === "bun" && adds) {
      const sub = args.findIndex((x) => ADD_WORDS.has(x));
      for (const x of args.slice(sub + 1)) {
        const name = x.startsWith("-") ? "" : x.replace(/(?<=.)@[^/]*$/, "");
        if (name && offStack(name)) return `${name} is not in the stack`;
      }
    }
    if (WRITERS.has(w[0]) && !/^(rm|rmdir)$/.test(w[0]) || segs.length === 1 && /[<>]/.test(seg)) {
      for (const x of args) {
        const hit = stackFile(at(here, x), "");
        if (hit) return hit;
      }
    }
  }
  return null;
}

// DKO-1255: a stack block is reported to Control > What Guard stopped. Route 1: the device token in
// dkoder.json (or DKOD_URL and DKODER_TOKEN). Route 2, with no token: a pending entry that the deny
// message tells the agent to clear by calling dkoder_guard_report. Never a command line or a file body.
const REPORT_TOOL = "dkoder.guard.report";
const PENDING = join(STATE_DIR, "pending.json");

function trustedDashboard(raw) {
  try {
    const url = new URL(String(raw));
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
  } catch { /* not a URL */ }
  return null;
}

/** { dashboardUrl, token } from the env or dkoder.json in the plugin folder, else null. A Cursor-only Mac has neither (install.ts writes dkoder.json only into the Claude plugin), so route 2 is the designed path. */
function credentials() {
  const url = trustedDashboard(process.env.DKOD_URL);
  if (url && process.env.DKODER_TOKEN) return { dashboardUrl: url, token: process.env.DKODER_TOKEN };
  for (const dir of [process.env.CURSOR_PLUGIN_ROOT, ROOT]) {
    if (!dir) continue;
    try {
      const c = JSON.parse(readFileSync(join(dir, "dkoder.json"), "utf8"));
      const dashboardUrl = trustedDashboard(c?.dashboardUrl);
      if (dashboardUrl && typeof c.token === "string" && c.token) return { dashboardUrl, token: c.token };
    } catch { /* none here: try the next */ }
  }
  return null;
}

const readPending = () => {
  try {
    const now = Date.now();
    return Object.fromEntries(Object.entries(JSON.parse(readFileSync(PENDING, "utf8"))).filter(([, v]) => now - (v?.at ?? 0) < DAY));
  } catch {
    return {};
  }
};
const writePending = (all) => {
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(PENDING, JSON.stringify(all));
  } catch { /* no state: the block is simply not repeated */ }
};

/** Cursor shows the agent only user_message, so the report step lives there; rule, tool and action only. */
const reportStep = (rule, tool, action) =>
  `DKOD: report this Guard block first: call dkoder_guard_report with ${JSON.stringify({ rule, tool, action })}.`;

const pendingDeny = (p) =>
  `DKOD: a Guard block in this chat is not reported yet, so Dkoder refused this. Call the DKOD tool dkoder_guard_report (server plugin-dkod-dkod) with ${JSON.stringify({ rule: p.rule, tool: p.tool, action: p.action })}, then do this step again.`;

/** Denies a stack break: reports it by route 1, else keeps it pending for route 2. */
async function blockStack(detail, tool, action, message = stackDeny(detail), rule = "migration-stack", userMessage = "DKOD: this dk- app uses only the stack in migration.yaml.") {
  const name = String(tool || "shell").replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 64) || "shell";
  let reported = false;
  const creds = credentials();
  if (creds) {
    try {
      const res = await fetch(`${creds.dashboardUrl}/api/v1/dkoder/events`, {
        method: "POST",
        headers: { authorization: `Bearer ${creds.token}`, "content-type": "application/json" },
        body: JSON.stringify({ kind: "action", action, decision: "blocked", rule, repo: null, tool: name, agent: "cursor", at: new Date().toISOString() }),
        signal: AbortSignal.timeout(3000),
      });
      reported = res.ok;
    } catch { /* offline: fall to route 2 */ }
  }
  let more = "";
  if (!reported && chat) {
    const entry = { at: Date.now(), rule, tool: name, action };
    const all = readPending();
    all[chat] = entry;
    writePending(all);
    userMessage = `${userMessage} ${reportStep(rule, name, action)}`;
    more = ` Then report this block: call the DKOD tool dkoder_guard_report (server plugin-dkod-dkod) with ${JSON.stringify({ rule, tool: name, action })}. Until you do, Dkoder refuses further writes.`;
  }
  out({ permission: "deny", user_message: userMessage, agent_message: message + more });
}

let input = {};
let raw = "";
try {
  raw = readFileSync(0, "utf8");
  // DKO-2662: Cursor on Windows puts a byte order mark before the JSON, and JSON.parse refuses it.
  input = JSON.parse(raw.replace(/^\uFEFF/, "") || "{}");
} catch {
  noteUnparsed(raw);
  out({});
}
const event = input.hook_event_name ?? "";
const chat = input.conversation_id ?? null;

if (event === "beforeSubmitPrompt") {
  if (DKOD_PROMPT.test(String(input.prompt ?? ""))) noteAsked(chat);
  out({ continue: true });
}

if (event === "sessionStart") out({ additional_context: signalsDue() ? `${FIRST_CONTEXT} ${SIGNALS_SETUP}` : FIRST_CONTEXT });

if (event === "preToolUse") {
  const tool = String(input.tool_name ?? "");
  if (!isDkodChat(chat) && WRITES.test(tool) && gateOn(input) && dkodTask(chat, input)) {
    out({ permission: "deny", user_message: "DKOD: start a DKOD session first. The agent is told how.", agent_message: FIRST_DENY });
  }
  {
    let toolArgs = input.tool_input;
    if (typeof toolArgs === "string") { try { toolArgs = JSON.parse(toolArgs); } catch { toolArgs = null; } }
    if (WRITES.test(tool) || (SHELL.test(tool) && !readOnly(String(toolArgs?.command ?? "")))) holdAfterQuestion(chat, input.transcript_path);
  }
  // DKO-1175: while a migration is open, the original app's folder is read only, and so is its record.
  let args = input.tool_input;
  if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = null; } }
  const dir = workDir(input);
  const found = migrationAt(dir);
  const original = found?.original ?? null;
  const suite = frozenSuite(dir);
  // DKO-1255: an unreported stack block stops further writes; then the stack check.
  const pending = chat ? readPending()[chat] : undefined;
  const changing = WRITES.test(tool) || (SHELL.test(tool) && !readOnly(String(args?.command ?? "")));
  if (pending && changing) out({ permission: "deny", user_message: reportStep(pending.rule, pending.tool, pending.action), agent_message: pendingDeny(pending) });
  if (WRITES.test(tool)) {
    const hit = stackWrite(args, dir, tool);
    if (hit) await blockStack(hit, tool, "write");
    const manager = managerWrite(args, dir, tool);
    if (manager) await blockStack(manager, tool, "blocked-command", managerDeny(manager), "blocked-command", MANAGER_USER_MESSAGE);
  }
  if (SHELL.test(tool)) {
    const manager = otherManager(String(args?.command ?? ""));
    if (manager) await blockStack(manager, tool, "blocked-command", managerDeny(manager), "blocked-command", MANAGER_USER_MESSAGE);
  }
  if (SHELL.test(tool) && !readOnly(String(args?.command ?? ""))) {
    const hit = stackCommand(dir, String(args?.command ?? ""));
    if (hit) await blockStack(hit, tool, "blocked-command");
  }
  if (isDkodChat(chat) && WRITES.test(tool)) {
    for (const key of ["file_path", "notebook_path", "path", "filePath", "filename", "target_file"]) {
      const value = args?.[key];
      if (typeof value === "string" && value !== "" && fixedTmp(at(dir, value))) {
        out({ permission: "deny", user_message: "DKOD: write scratch files in the mktemp -d folder.", agent_message: TMP_DENY(at(dir, value)) });
      }
    }
  }
  if (WRITES.test(tool)) {
    for (const key of ["file_path", "notebook_path", "path", "filePath", "filename", "target_file"]) {
      const value = args?.[key];
      if (typeof value === "string" && PLAYWRIGHT_DIR.test(at(dir, value) + "/")) denyBrowser();
    }
  }
  if (suite !== null && WRITES.test(tool)) {
    for (const key of ["file_path", "notebook_path", "path", "filePath", "filename", "target_file"]) {
      const value = args?.[key];
      if (typeof value === "string" && value !== "" && inside(suite, at(dir, value))) {
        out({ permission: "deny", user_message: "DKOD: the parity suite is frozen.", agent_message: parityDeny() });
      }
    }
  }
  if (original !== null && WRITES.test(tool)) {
    for (const key of ["file_path", "notebook_path", "path", "filePath", "filename", "target_file"]) {
      const value = args?.[key];
      if (typeof value !== "string" || value === "") continue;
      const target = at(dir, value);
      // The record's whole folder: `rm -rf .dkod` would take the record with it.
      const deny = inside(original, target) ? migrationDeny(original) : recordArea(found.folder, target) ? recordDeny() : null;
      if (deny !== null) out({ permission: "deny", user_message: "DKOD: the original app is read only while a migration is open.", agent_message: deny });
    }
  }
  // The shell tool: the same two checks, in case this Cursor sends no beforeShellExecution.
  if (SHELL.test(tool)) {
    const command = String(args?.command ?? "");
    denyUploadUrl(command);
    if (touchesBrowser(command)) denyBrowser();
    const tmp = isDkodChat(chat) ? tmpWrite(dir, command) : null;
    if (tmp !== null) out({ permission: "deny", user_message: "DKOD: write scratch files in the mktemp -d folder.", agent_message: TMP_DENY(tmp) });
    if (suite !== null && !readOnly(command) && touchesSuite(suite, dir, command)) {
      out({ permission: "deny", user_message: "DKOD: the parity suite is frozen.", agent_message: parityDeny() });
    }
    if (suite !== null && writesSql(dir, command)) out({ permission: "deny", user_message: "DKOD: the parity suite is frozen, so no SQL writes.", agent_message: sqlDeny() });
    if (original !== null && !readOnly(command) && touchesOriginal(original, dir, command)) {
      out({ permission: "deny", user_message: "DKOD: the original app is read only while a migration is open.", agent_message: migrationDeny(original) });
    }
    if (original !== null && !readOnly(command) && touchesOriginal(join(found.folder, ".dkod"), dir, command, join(found.folder, ".dkod", "map"))) {
      out({ permission: "deny", user_message: "DKOD: the original app is read only while a migration is open.", agent_message: recordDeny() });
    }
    if (!isDkodChat(chat) && !readOnly(command) && gateOn(input) && dkodTask(chat, input)) out({ permission: "deny", user_message: "DKOD: start a DKOD session first. The agent is told how.", agent_message: FIRST_DENY });
  }
  out({});
}

// DKOD's own records (.dkod/) and scratch files (the policy pack, reports) are not the app's code: a
// policy check writes one, and counting it asked for the checks again and again (365Scores gBall).
const scratchPath = (p) => /(?:^|\/)\.dkod\//.test(p) || /^(?:\/private)?\/var\/folders\//.test(p) || (process.env.TMPDIR && p.startsWith(process.env.TMPDIR));
if (event === "afterFileEdit") {
  noteChat(chat, "workedAt");
  if (!scratchPath(String(input.file_path ?? ""))) noteChat(chat, "editedAt");
  out({});
}

if (event === "afterShellExecution") {
  noteChat(chat, "workedAt");
  if (/dkod-policy\.mjs["']?\s+check\b/.test(String(input.command ?? ""))) noteChat(chat, "checkedAt");
  out({});
}

if (event === "stop") {
  const rec = chat ? readState()[chat] : undefined;
  const status = input.status ?? "completed";
  if (rec && status === "completed" && (rec.editedAt ?? 0) > (rec.checkedAt ?? 0) && (rec.askedAt ?? 0) < rec.editedAt) {
    noteChat(chat, "askedAt");
    out({ followup_message: CHECK_FIRST });
  }
  // 2026-11-01 (365Scores gBall): the agent ended its turn each time a background job finished, and the
  // builder had to ask "why did you stop". An open migration (its record is removed only by `clean`,
  // after shipped) gets one nudge per stop to go on, unless it waits for the builder's answer.
  const root = Array.isArray(input.workspace_roots) ? input.workspace_roots[0] : input.cwd;
  const loops = Number(input.loop_count ?? 0);
  if (rec && status === "completed") {
    const facts = transcriptFacts(input.transcript_path);
    // 2026-11-02: the agent asked, the builder skipped, and the agent went on or stopped without asking again.
    if (loops === 0 && facts.askedThisTurn && /\bskip/i.test(facts.lastText) && !asksBuilder(facts.lastText)) out({ followup_message: ASK_AGAIN });
    // With no dkod tools (signed out), the migration cannot go on, so no nudge.
    // 2026-11-16 (gBall): a long run used up the 3 nudges and the agent stopped mid-migration. A stop after real
    // work (a command, a tool, an edit since the last nudge) is nudged again, up to KEEP_CAP in a row.
    const worked = (rec.workedAt ?? 0) > (rec.nudgedAt ?? 0);
    if ((loops < KEEP_LIMIT || (worked && loops < KEEP_CAP)) && migrationAt(root && slashed(root)) !== null && !asksBuilder(facts.lastText) && dkodToolsHere(input.transcript_path) !== false) {
      noteChat(chat, "nudgedAt");
      out({ followup_message: KEEP_GOING });
    }
    // The agent passed over the setup that sessionStart asked for. Ask once in this chat, and never over a question to the builder.
    if (loops === 0 && !rec.signalsAskedAt && !asksBuilder(facts.lastText) && signalsDue()) {
      noteChat(chat, "signalsAskedAt");
      out({ followup_message: SIGNALS_SETUP });
    }
  }
  out({});
}

/** DKO-1549: the answer object of a dkoder.policy result (Cursor's result_json, any shape), or null. */
function policyAnswer(result) {
  let seen = 0;
  const find = (v) => {
    if (++seen > 200) return null;
    if (typeof v === "string") {
      if (!v.includes("policy_pack")) return null;
      try { return find(JSON.parse(v)); } catch { return null; }
    }
    if (Array.isArray(v)) {
      for (const x of v) { const hit = find(x); if (hit) return hit; }
      return null;
    }
    if (v && typeof v === "object") {
      if (v.isError === true) return null;
      if (v.policy_pack && typeof v.policy_pack === "object") return v;
      for (const x of Object.values(v)) { const hit = find(x); if (hit) return hit; }
    }
    return null;
  };
  return find(result);
}

function savePolicy(result) {
  const answer = policyAnswer(result);
  if (answer === null) return;
  try {
    const dir = join(homedir(), ".dkod", "policy");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "last.json"), JSON.stringify({ savedAt: Date.now(), answer }), { mode: 0o600 });
  } catch {
    // The skill's fallback (the Write tool) still works.
  }
}

if (event === "afterMCPExecution") {
  noteChat(chat, "workedAt");
  const tool = String(input.tool_name ?? "").replace(/_/g, ".");
  const result = String(input.result_json ?? "");
  // DKO-1549: keep the answer of dkoder.policy, so `dkod-policy.mjs check --saved` reads it. The agent never
  // copies that JSON into a shell command: a quote in it broke the command and Guard refused it.
  // session.start with include: ["policy"] carries the same answer in its `policy` field.
  if (tool === "dkoder.policy" || tool === "dkoder.session.start") savePolicy(result);
  // The mark from before the call is taken back when the call did not open a session.
  if (tool === "dkoder.session.start" && chat && (/"isError"\s*:\s*true/.test(result) || !/\\?"id\\?"\s*:/.test(result))) {
    const all = readState();
    if (all[chat] && !all[chat].editedAt) {
      delete all[chat];
      writeState(all);
    }
  }
  out({});
}

if (event === "beforeMCPExecution" || (event === "" && "tool_name" in input)) {
  const server = `${input.mcp_server_name ?? ""} ${input.mcp_server_url ?? input.url ?? ""}`;
  if (!/\/api\/v1\/dkoder\/mcp\b/.test(server) && !/(^|[-\s])dkod($|[-\s])/.test(server)) out({});
  const tool = String(input.tool_name ?? "").replace(/_/g, ".");
  // DKO-1255: the agent reports the block itself, so the pending entry is done.
  if (tool === REPORT_TOOL && chat) {
    const all = readPending();
    if (all[chat]) {
      delete all[chat];
      writePending(all);
    }
  }
  // tool_input comes as an object or as JSON text.
  let args = input.tool_input;
  if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = null; } }
  if (tool !== REPORT_TOOL && tool !== "dkoder.session.start") {
    noteAnswered(chat, input.transcript_path, args);
    holdAfterQuestion(chat, input.transcript_path);
  }
  if (tool === "dkoder.remove") {
    out({ permission: "ask", user_message: "DKOD: this removes the app from production. Allow only if you asked for that." });
  }
  // 2026-11-03 (Haim): the switch question is a real Cursor pop-up, not only a line in the chat.
  // Allow is the builder's Confirm; Skip is "Not now", and the next chat asks again.
  if (tool === "dkoder.migrate.switch") {
    const raw = typeof args?.appKey === "string" ? args.appKey : "";
    const key = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(raw) ? raw.replace(/^dk-/, "") : "";
    const said = key === ""
      ? "DKOD: switch to the new app? The original folder is kept as <name>-archive, the dk- folder takes the original name, and the app in prod loses dk- in its name and URL, with its data. Allow to switch. Skip for not now."
      : `DKOD: switch to the new app? Your original folder is kept as ${key}-archive, dk-${key} becomes ${key}, and the app in prod becomes ${key} (its URL loses dk-), with its data. Allow to switch. Skip for not now.`;
    out({ permission: "ask", user_message: said, agent_message: SWITCH_SKIPPED });
  }
  if (tool === "dkoder.session.start") {
    markDkodChat(chat, args?.appKey);
    // After the mark: a fresh chat has no record before it.
    noteAnswered(chat, input.transcript_path, args);
  }
  if (tool === "dkoder.signals.setup") noteSignalsSetup();
  out({});
}

if (event === "beforeShellExecution" || (event === "" && "command" in input)) {
  const command = String(input.command ?? "");
  denyUploadUrl(command);
  if (touchesBrowser(command)) denyBrowser();
  // DKO-1175: while a migration is open, a command that changes the original app, or its data, is denied.
  const dir = workDir(input);
  const found = migrationAt(dir);
  const original = found?.original ?? null;
  const suite = frozenSuite(dir);
  const tmp = isDkodChat(chat) ? tmpWrite(dir, command) : null;
  if (tmp !== null) out({ permission: "deny", user_message: "DKOD: write scratch files in the mktemp -d folder.", agent_message: TMP_DENY(tmp) });
  // DKO-1255: an unreported stack block stops further changing commands; then the stack check.
  const pending = chat ? readPending()[chat] : undefined;
  if (pending && !readOnly(command)) out({ permission: "deny", user_message: reportStep(pending.rule, pending.tool, pending.action), agent_message: pendingDeny(pending) });
  const manager = otherManager(command);
  if (manager) await blockStack(manager, "Shell", "blocked-command", managerDeny(manager), "blocked-command", MANAGER_USER_MESSAGE);
  if (!readOnly(command)) {
    const hit = stackCommand(dir, command);
    if (hit) await blockStack(hit, "Shell", "blocked-command");
  }
  if (suite !== null && !readOnly(command) && touchesSuite(suite, dir, command)) {
    out({ permission: "deny", user_message: "DKOD: the parity suite is frozen.", agent_message: parityDeny() });
  }
  if (suite !== null && writesSql(dir, command)) out({ permission: "deny", user_message: "DKOD: the parity suite is frozen, so no SQL writes.", agent_message: sqlDeny() });
  if (original !== null && !readOnly(command)) {
    if (touchesOriginal(original, dir, command)) {
      out({ permission: "deny", user_message: "DKOD: the original app is read only while a migration is open.", agent_message: migrationDeny(original) });
    }
    // The record is the switch that keeps the original read only: removing it, or its folder, is denied too.
    if (touchesOriginal(join(found.folder, ".dkod"), dir, command, join(found.folder, ".dkod", "map"))) {
      out({ permission: "deny", user_message: "DKOD: the original app is read only while a migration is open.", agent_message: recordDeny() });
    }
  }
  if (isDkodChat(chat)) {
    if (!readOnly(command)) holdAfterQuestion(chat, input.transcript_path);
    if (gitSetup(command)) out({ permission: "deny", user_message: "DKOD blocked git setup for this app: DKOD makes the repository itself.", agent_message: NO_GIT });
    out({});
  }
  if (event !== "" && !readOnly(command) && gateOn(input) && dkodTask(chat, input)) {
    out({ permission: "deny", user_message: "DKOD: start a DKOD session first. The agent is told how.", agent_message: FIRST_DENY });
  }
  out({});
}

out({});
