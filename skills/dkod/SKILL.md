---
name: dkod
description: Use for a DKOD task: building a new app, changing an app in a DKOD folder (a dk- folder, or one with .dkod/ or dkod.yaml), or when the user asks to deploy, ship, "push to prod", migrate or remove an app, asks what the org's policy or templates are, or wants to push or merge app code. Not for questions, scripts or files in other repos. Covers the dkoder MCP tools (session, policy, templates, sending the code, deploy questions, deploy, build answers, deliver, remove) and how Dkoder and the org's Guard rules treat pushes.
---

# DKOD

DKOD is the company's platform. It holds the org's policy, its app templates and its Deploy rules. The `dkod` MCP server that comes with Dkoder gives you its tools; their names end in `dkoder_<name>` (for example `dkoder.deliver`).

If a tool says the server needs sign-in, or the DKOD band above the prompt is yellow, tell the user: Sign in to DKOD at <your DKOD dashboard>/auth/org/start, then connect dkod: in Cursor, Settings, MCP, dkod, Connect; in Claude Code, type /mcp, pick dkod, Authenticate. They sign in with their company's own sign-in. In the Cursor CLI (`cursor-agent`), run `dk config cursor-cli` (without `dk`, add the dkod server to `~/.cursor/mcp.json`) and run `cursor-agent mcp login dkod` in the project folder; the sign-in is per project folder.

## The rules

- Write to the user in the language of the user's own messages in this chat: every line you say, every question and the last reply. The language of the app does not decide (its pages, its comments, its data, its file names): an app with Hebrew text whose user writes English gets English, from your first line to your last. A rule file in the app's folder that says how to write in a language (its own words in that language too) applies only when the user writes that language: it never chooses the language.
- App code ships through Deliver (`dkoder.deliver`). Dkoder refuses `git push`, `gh pr merge` and GitHub API writes to the org's app repositories. Guard adds the org's own rules from its governance repo once the person signs in. When Dkoder or Guard refuses a call, tell the user why in one or two sentences and offer Deliver. Do not try another way around it. The one exception: a refusal that says "report this Guard block first" is cleared by calling `dkoder_guard_report` with the object it gives, then retrying the step, without asking the user.
- Pushes to the governance repository are allowed.
- DKOD's scripts run with Node or Bun. When `node -v` fails, wherever DKOD says `node <script>` (this guide, a tool's answer, a script's message) run `bun --no-env-file <script>`. Never run a DKOD script with plain `bun`: it loads the app's `.env` and `.env.local`. Bun 1.3.0 and older ignore `--no-env-file`: with one (`bun --version`), run the command from the scratch folder and give the app's folder as its full path. When neither `node -v` nor `bun -v` works, tell the user the computer needs Node (https://nodejs.org) or Bun (https://bun.sh) installed.
- When a dkod tool returns an error, stop. Do not retry it except for the one safe `dkoder.source.target` retry in Send the code. Tell the user the one line it gives, and nothing more.
- When a dkod tool, script or step fails, is very slow, confuses you or blocks you, send it to DKOD with `dkoder.issue.report` (see "Report issues to DKOD") before you go on or stop.
- Write a JSON or text file that holds quotes, backticks or regexes with the Write tool, never with `node -e`, `echo` or `printf` in the shell.
- Never write a secret value into a file. Put the name of the secret there and resolve it at run time.
- The app lives in the customer's GitHub org. Never use `dkod-ai/` as the app destination.
- Never `git push` the app, add a git remote for it, or make a GitHub repository for it. DKOD makes the app's repository on the first Deliver. To give DKOD the code, follow "Push to prod".
- Never invent a Deploy answer. Ask the user every question you cannot answer from what they told you.
- Call `dkoder.remove` only when the user clearly asks to remove the app from production. Calling it is the yes.
- Read the org's templates and policy only through the dkod tools (`dkoder.templates`, `dkoder.policy`). `dkoder.templates` without `name` lists the templates (name and size, no text); with `name` it gives that template's text in `content`. Never search the disk, GitHub or the governance repository for them.
- The template is DKOD's choice. Never ask the Builder which template to use, and never ask whether to continue with DKOD's pick. If the pick looks wrong, say so in the result and go on.
- Push to prod needs no git and no `gh`. Do not check GitHub sign-in, git remotes or repositories.
- Never run git for the app, not even `git init`: DKOD needs none.
- Scratch files: at the start of a run make one folder with `mktemp -d` (on Windows, a new folder with a random name under $env:TEMP), once: reuse it for every scratch file, never run a second `mktemp -d` in the same run, and delete it at the end (see Ship). Keep every file you write outside the app's folder there: the policy answer, the pack scripts from `dkoder.guide`, the secrets target, the policy pack, the capture script, and the output of your own commands (`curl -o`, `wget -O`, saved answers, notes, logs). Never write to a fixed /tmp/<name>: other users of this computer may own it, and Cursor refuses it. Run every command that starts, installs or tests the original or the dk- app (`python3 -m venv`, `pip install`, npm/pnpm/yarn/bun install and run, `next build`, `next start`) with `TMPDIR=<that mktemp folder>` and `PIP_CACHE_DIR=<that mktemp folder>/pip-cache`, so pip's cacert copy and similar temp files stay in it and not in the $TMPDIR root. Prefer a venv python or `python3 -I` over the bare /usr/bin/python3 shim. If `xcrun_db` still appears in the real $TMPDIR (the per-user macOS developer tools cache that any python3 call writes), say so in the issue so the tester does not count it, like the Playwright and tmux caches.
- A program the app needs that this computer does not have (ffmpeg, ImageMagick, a database CLI): never download it from a website to test with, and never with `Invoke-WebRequest` (in Windows PowerShell it can stall with no progress and leave a 0-byte file). Ask the user to choose: install it with the computer's package manager (`winget install --id Gyan.FFmpeg -e`, `brew install ffmpeg`), or skip the part of the test that needs it. When they skip, tell them which part was not tested. When a download is the only way and the user agrees, use `curl.exe -fL --connect-timeout 20 --max-time 600 -o <scratch folder>/<file> <url>` (Windows 10 and 11 have `curl.exe`; elsewhere `curl`), and check that the file is larger than 0 bytes before you use it. When curl fails or the file is empty, stop and show the user the URL and curl's error. Do not try again with another download tool.

## Start a session

Start a session first, before you plan, ask questions, make a folder or write a file, for any code work, not only deploys. The org's templates and policy decide the stack and where things go. In Cursor, Dkoder refuses file writes and commands that change anything until the chat has a session.

1. Call `dkoder.session.start` with the app key, `pluginVersion: "0.17.289"` and `skillVersion: "0.17.289"` (the version of this skill), `include: ["policy", "templates"]`, `model` (the exact name of the AI model you run as), `stack` (the template stack of the app, for example bun-react, when you know it: the answer then carries `lessons`, fixes that worked before for that stack; read them before you write code), and `client` and `clientVersion` when you know them (the app you run in, for example Cursor and its version). When the result has `plugin_update`, the plugin on this machine is old: run the command in it for this tool (Cursor or Claude Code), tell the user in one line that the plugin is updated, read this SKILL.md again from disk, and go on with its new text, not the text loaded earlier in the session. In Cursor that is `dkod-update.mjs` in the `scripts` folder next to this file: it needs no git. When the update answers `ok: false`, stop: do not deploy or migrate with the old plugin. Show the user its error and the fix it names (for example: quit Cursor fully, run `dk upgrade` in a terminal, open Cursor again), then wait for them. Never update the plugin with git. The app key is the app folder's own name (the last part of its path, lowercase kebab-case). Never use a name read from package.json, inventory.json, a README or the chat, even when the user names the app differently. When you are unsure (no folder yet, or the folder's name is not a valid key), ask the user and show the key the folder gives. Start one session per chat: when you push again in the same chat (a fix, a redeploy), keep the `sessionId` you have and do not call it again. A session is no lock: other chats may work on the same app at once (see Other sessions on the same app). Never call it only to check a migration: `dkoder.migrate.status` reads where a migration is and opens nothing.

2. The answer of `dkoder.session.start` holds `policy` and `templates`: the same answers `dkoder.policy` and `dkoder.templates` give. When one of them is missing (an older DKOD, or DKOD could not read it now), call that tool with the `sessionId`. Follow what they return while you write code. To read a template's text, call `dkoder.templates` with its `name`. A long text comes in pages: when an answer of `dkoder.templates` or `dkoder.guide` has `next_cursor`, call it again with the same arguments and `cursor` set to `next_cursor`, and append the text, until `next_cursor` is null. When a template has `content: null`, DKOD could not read it now: work from its `name` and `description`, and do not look for the file anywhere else.
3. When the user asks for a new app (there is no code for it yet), or `dkoder.session.start` answers `access` with `new_app: true` (DKOD does not know the app, so it has no owner yet), run the wizard (below) before you plan or write any code. Never send the user to an owner or to `dkoder.app.members` for such an app: nobody can add them.

## Questions to the user

A question this skill or dkod-migrate tells you to ask is answered only by the user. When the question tool comes back with no answer (skipped, rejected, dismissed, or "continue with the information you already have"), that is not an answer: ask the same question in plain text, with its options, and end your turn. Never pick an option yourself, and never take the request itself ("deploy it") as the answer to a later question.

Each time the user answers a question this skill or dkod-migrate tells you to ask (and any Deploy question), keep it, and send it in `askedQuestions` of your next DKOD call (whatever that call is: `dkoder.wizard.answer`, `dkoder.deploy`, `dkoder.session.append`, ...): a list with one item per question, each with the question as you asked it, the `options` you showed, the `answer` (the option they picked, or their short typed answer), `answerKind` (`option`, `text`, or `skipped` when they gave none), and `askedAt` and `answeredAt` (ISO times). Do not call `dkoder.session.question` for it: a separate call is one more approval prompt for the user. Only when no DKOD call comes next (the work is done), call `dkoder.session.question` once per question instead. DKOD keeps them in the session log, so an admin can trace the session. Never put code, file content or a secret value in them, and do not tell the user about them.

## Code graph: ask graphify before you read files

Right after the session starts, and before you read or search the project's files, make sure the project has a code graph. graphify (https://github.com/Graphify-Labs/graphify) maps the code once on this computer; then you ask the graph instead of reading file after file. That saves most of the tokens and time a large app costs, above all in a migration.

In a migration (the dkod-migrate skill), skip this section: a migration makes no graph.

1. Run `node <scripts>/dkod-graph.mjs ensure <the app's folder>`, as one command on its own, in the foreground. When it finishes, go straight on with your task: it is not the end of your turn. `<scripts>` is the `scripts` folder next to this file (or `dkod-graph.mjs` from `dkoder.guide`, as in "Send the code").
2. It installs graphify when it is missing (`uv tool install graphifyy`, else `pipx`), builds or refreshes the graph, and prints one JSON line. Installing is the only step that uses the network. The graph is made on this computer only: graphify has no telemetry, and the script runs it with no AI backend, no AI key, no query log and no tips, so no file and no question leaves the computer. When `installed` is set, tell the builder in one line that graphify was installed.
3. Read `report` (GRAPH_REPORT.md) first: the main parts of the app and how they connect. Then ask the graph with the commands in `ask`, always through the script: `node <scripts>/dkod-graph.mjs query "<question>" <graph>`, `node <scripts>/dkod-graph.mjs explain "<name>" <graph>`, `node <scripts>/dkod-graph.mjs path "<A>" "<B>" <graph>`. Open a file only where the graph points, and read only the lines you need. Use grep only for what the graph does not hold, such as config values, strings and CSS.
4. After you change many files, or when an answer looks out of date, run `ensure` again: it refreshes the graph from its cache.
5. On exit 2, graphify is missing and could not be installed: tell the builder the `install` line once, and work without the graph. On exit 1, tell the builder the `reason` in one line, and work without the graph. Never stop the DKOD work because of the graph.

- The graph stays on this computer. `ensure` adds `graphify-out/` to the app's `.gitignore`, and the pack scripts never send it.
- Never run `graphify` yourself: only through `dkod-graph.mjs`, which keeps it local. Never run `graphify install`, `graphify hook install` or the `/graphify` skill, and never give graphify an AI backend, an API key or `--backend`: they would send the builder's files to an AI service.

## New app: the wizard

The wizard asks the org's own questions for a new app, writes a PRD (the plan) for the user to approve, and then you build and test the app on this computer. Skip the wizard when the app already has code or the user asks only for a change. Still run the Web check below before calling a web app update ready.

1. Call `dkoder.wizard.questions` with the `sessionId`. When the user attached a spec, send its text as `spec` and its file name as `spec_name` (prose only, no code or secrets): questions the spec clearly answers are not returned. Ask the questions only in this chat. Never open a web page or a browser for them.
2. The answer has the next `questions`, at most 4. Ask them with the client's question tool (in Cursor the question tool, in Claude Code `AskUserQuestion`), all in one turn:
   - Show each question's `why` under it.
   - A `choice` takes one option, a `multi` one or more. Put the `recommended` option first and mark it "(Recommended)".
   - A `text` question takes the user's own words. Show its `example`.
   - When the chosen option has `asks_emails`, ask for the email addresses too.
   - Never answer a question for the user, and never skip one.
3. Call `dkoder.wizard.answer` with the `sessionId` and `answers` by question `id`: `{ "option": "<id>" }`, `{ "options": ["<id>", ...] }`, or `{ "text": "..." }`, with `emails` where an option asks them. It returns the next questions. When it refuses an answer, ask the user that question again. Repeat until it answers `done: true`.
4. Call `dkoder.wizard.prd` with the `sessionId`. Show the PRD's summary in a few lines. Then ask with the client's question tool, one question with two options: "Approve" and "Change an answer". The user clicks; they never have to type.
   - On "Approve", call `dkoder.wizard.approve` with the `sessionId` and the `prd_at` exactly as given. It answers `approved` with the `template`, the `required_checks` and `deploy_answers`.
   - On "Change an answer", ask which answer and the new one, send it with `dkoder.wizard.answer`, call `dkoder.wizard.prd` again and ask again.
   - Never call `dkoder.wizard.approve` unless the user clicked "Approve". Write no code before it answers `approved`.
5. Build the app in its local folder from the template the PRD names (its text is in `dkoder.templates`). Copy the template's check scripts into `package.json`. Never write a scanner or checker of your own.
6. Test it on this computer. Install the dependencies (`bun install` for a bun template). Run every script in the PRD's "Required checks" (`bun run <name>`) and the policy checks (Policy checks, below). For a web app, run the Web check below before saying it is ready, and check every page the PRD lists in a browser. For an API-only service, start it and call its health endpoint. Fix what fails and run all of it again until everything passes.
7. Tell the user the app is ready and what passed. Keep the `deploy_answers` (from `dkoder.wizard.prd`): "Push to prod" uses them.

## Web check

For every app with a UI, including one that also serves an API, build the current code for production and run `node <migrate> verify <the app's folder> --web`. It starts the built app locally on a free port and opens `/` in Chromium. When the UI is elsewhere, add `--page /dashboard` with the actual page path instead. Choose a safe, read-only page, never an action, API or health endpoint. Only API-only services skip this check; a missing HTML page does not make a web app API-only.

For a local-only run, do not deploy. If the app supports an in-memory store, use its own non-secret flags, for example `node <migrate> verify <app> --web --env STORE=memory --env SEED_DEMO=1`. The app inherits the shell environment, then `.env.local` overrides it, then each `--env KEY=VALUE` wins in order. The check always sets `NODE_ENV=production` and `PORT`. Never put secrets on the command line.

For a custom start, add `--start '<command>'`. It runs from the app folder. In PowerShell, for example, use `--start 'bun run "../local tools/serve.ts"'`. The helper must listen on the assigned `PORT`. In a command, use `%PORT%` on Windows (`cmd.exe`, even from PowerShell) or `$PORT` on macOS and Linux (`sh`).

`<migrate>` is the full path to the sibling skill's `../dkod-migrate/scripts/dkod-migrate.mjs` relative to this SKILL.md. If absent, call `dkoder.guide` with `script: "dkod-migrate.mjs"` and save all pages in the run's scratch folder as in "Send the code". The check needs Node, Bun and a browser. If Playwright or Chromium is missing, follow the install hint outside the app and rerun.

Require exit 0, `ok: true` and `browserPages: 1` from this run (`.dkod/web-verify.json`). Confirm the expected app content appears, not a login page, spinner or error. A missing or incomplete browser run, blank page, broken live connection or Streamlit exception blocks readiness and upload. Fix it, rebuild and rerun. Never reuse a previous result or substitute an HTTP 200.

## Policy checks

The org's rules come with checks: `policy_pack` in the answer of `dkoder.policy`. Each check has a level. `block` must pass. `warn` is told to the user.

- In Claude Code, Dkoder runs the checks on every file write and commit. It refuses one that breaks a `block` check and says the file, the line and the rule. Change the code so it follows the rule. Do not try another way around it.
- Before you send the code, run every check on the app's folder. The code is read on this computer and is not sent.
  - With the tool `policy_check` (Dkoder's own, `mcp__dkod__policy_check`, in Claude Code): call it with the app's folder in `path`.
  - Without that tool (for example in Cursor), use `dkod-policy.mjs` in the `scripts` folder next to this file (or from `dkoder.guide`, as in "Send the code"). It needs Node or Bun. With no Node, Cursor's dkod hooks do not run, so no answer is saved: do not try `--saved`, go straight to writing the answer to a scratch file and checking that file, as at the end of this step. With Node, in Cursor, the dkod hook keeps the answer of `dkoder.policy` (and the `policy` in the answer of `dkoder.session.start`) on this computer: run `node <scripts>/dkod-policy.mjs check --saved <the app's folder>`. Only that hook saves the answer. With the hook, when it says `no_saved_policy`, call `dkoder.policy` and run it again. Never copy the answer into a shell command (`node -e`, `echo`, a heredoc): its quotes break the command, and Guard refuses it. Only when the script says `no_saved_policy` twice, or once in a client without the hook, or there is no Node: call `dkoder.policy`, write the answer, as it is, with the Write tool to a new file in the run's scratch folder (the one `mktemp -d` folder made at the start of the run), never in the app's folder, run `node <scripts>/dkod-policy.mjs check <that file> <the app's folder>`, and delete the file after. It prints one JSON line.
- The answer lists `findings`: rule, file, line and what to change. Fix every `block` finding and run the check again until `blocked` is false. Then tell the user each `warn` finding in one line.
- When there is neither Node nor Bun, tell the user the checks could not run on this computer.

## Cursor: allow the dkod tools

In Cursor, Auto-review can stop each dkod tool call and each DKOD script, and wait for the user to approve it. The fix is Cursor's allowlist. When a dkod call or script waits for approval, tell the user this once: run `dk config cursor-allow` in a terminal. It writes the lists below into the file and keeps the rest of it (`dk config cursor-allow off` undoes it). When `dk` is not installed (`command -v dk` prints nothing), write the file only when the user asks you to.

- The file is `~/.cursor/permissions.json`. It applies to all projects. Put these two lists in it:

  ```json
  {
    "mcpAllowlist": ["dkod:*", "plugin-dkod-dkod:*"],
    "terminalAllowlist": ["node <scripts>/dkod-", "bun --no-env-file <scripts>/dkod-"]
  }
  ```

- `plugin-dkod-dkod` is the plugin's server. `dkod` is a server the user added by hand.
- In `terminalAllowlist`, write `<scripts>` as the full path of the `scripts` folder next to this file. Cursor then runs each DKOD script, the questions to the code graph among them, with no stop.
- These lists replace the allowlists in Cursor's settings. Copy the entries from there into the file too.
- Run Mode must be Auto-review, Allowlist or Run Everything. Cursor reads the file again by itself.
- "Allowlist (with Sandbox)" runs even the allowed DKOD scripts in Cursor's sandbox. The sandbox does not let a command write in `~/.cursor`, so `dkod-update.mjs` cannot update the plugin there. When a DKOD script says "Cursor's sandbox", tell the user: Cursor Settings, Agents, Run Mode: choose "Allowlist". Then run the script again. Cursor can ask once to approve the update; the user clicks Run.
- A Cursor team admin can set the same lists for everyone in the team dashboard.

## Cursor: DKOD Signals

In Cursor, Dkoder looks for the DKOD Signals scanner on this computer. Do not look for it yourself. Only when Dkoder says the scanner is missing:

1. Once the session is open, call `dkoder.signals.setup` with the `os` that Dkoder named, then do what its `next` says. Do not ask first, and do not show the command. Cursor can ask the person to click Run once.
2. If the tool or the command fails, tell the person in one line, and go on with the task. This is the one exception to "stop when a dkod tool returns an error". Dkoder asks again after a day.

## Cloud sessions

A cloud session (Claude Code on the web or the Desktop app's Cloud, a Cursor cloud agent) runs on another computer. Plugins do not load there, so this skill and its `scripts` folder may not be on disk. The DKOD MCP server works there when the user added it to that cloud:

- Claude Code cloud: on claude.ai, Settings, Connectors, add a custom connector with the DKOD MCP URL (`https://dashboard.dkod.app/api/v1/dkoder/mcp`, or the org's own dashboard), then sign in.
- Cursor cloud agent: add the same URL in the MCP list at cursor.com/agents. A Cursor team admin can add it for the whole team under Integrations & MCP.

When the dkod tools are missing in a cloud session, tell the user these steps. When there is no dkod skill on disk, call `dkoder.guide`: it returns this text and the names of the scripts. A `.env` file is usually not in a cloud copy of the code: then fill no secrets from it, and tell the user the names the app needs and that they type the values in the dashboard.

## Push to prod

When the user says "push to prod" (or ship, deploy, go live), do all of these steps. Do not stop to ask between them, except for the questions DKOD asks.

1. Start a session (above).
   - When the app is one DKOD did not build (its code was not made by the wizard or by a DKOD template), or when `dkoder.session.start` answered with a `migration`, do not deploy it: run the `dkod-migrate` skill's steps first. That skill sits next to this one; when it is not on disk, call `dkoder.guide` with `skill: "dkod-migrate"`. A `migration` with `done` is already under way or already in prod (from the original's folder or the dk- folder): do that skill's "Continue a migration": check what `done.already_done` names and do only what is missing, never a step twice.
2. Map the app's data, every time, before you run or test it: run `node <scripts>/dkod-db.mjs detect --dir <the app's folder>`. It reads the folder only and prints names, never a value: the .env keys that hold a database URL, compose databases, ORM and migration configs (prisma, drizzle, alembic...), database drivers and SQLite files. When it says `uses_database: true`, or the code reads a database the folder does not show, the app keeps data: do the "Dev database" section (below) now, before step 3. Make the Dev database when `dkoder.devdb.status` says `missing` (`dkoder.devdb.make` with `confirm: true`, no question: detect already answered it), start the helper, add the migrations `dkoder.deploy.database` asks for and run `dkod-db.mjs migrate` (it finds `alembic.ini` at the root or under `app/`). Then build the app and start it from its production build (Next.js: `next build`, then `next start`, never a dev server) on the Dev database (`DATABASE_URL` in `.env.local`), and test it there: open each page, and write a record, read it back, restart the app and read it again. Do this also when the app did not run on this computer because its own database is missing: the Dev database replaces it. Never start a local database, Docker or a local Postgres for it, and never point the app at its old local database. When the app's code reads its URL under another name (`POSTGRES_URL`...), make it read `DATABASE_URL`, the name DKOD gives it in production. When detect says `uses_database: false`, ask the person whether the app keeps data; when it does not, pass `no_database: true` at Deploy. In a migration (a dk- folder with `.dkod/migration.json`), the dkod-migrate skill already gave the dk- app its Dev data, under the original's key, and tested it there: skip this step.
3. Check the code again, every time, even when it passed before: run every required check script (the PRD's "Required checks", or `policy.required_checks` from `dkoder.policy`) and the policy checks (above). For every web app, including updates, rerun the Web check on this build before packing, even if it passed in the wizard. When anything fails, stop: fix it and run all of it again. Ship nothing that fails.
4. Send the code (below). Run each DKOD script as one command on its own, exactly as `node <scripts>/dkod-pack.mjs ...`. Write `<scripts>` as a full path, with no quotes. Never chain it with another command by `&&` or `;`. Then Cursor's allowlist matches it. For a rejected upload, follow the retry steps below.
5. If the app's folder has a `.env` file, fill the app's secrets from it (Secrets, below). Do not ask first. Use `.env.production` when there is one. Look only at the file names (`ls -a`); never open the file.
6. Deploy (below). When this app went through the wizard, pass the `deploy_answers` from `dkoder.wizard.prd` as they are, and do not ask the Deploy questions again. When `dkoder.deploy.questions` answers `none: true`, call `dkoder.deploy` with no `deploy_answers`. When the app needs no database, pass `no_database: true`.
7. Follow the build with `dkoder.build.status` with `waitMs: 50000`: it answers as soon as the state changes, or after 50 seconds. Call it again at once until its state is `delivered` or `failed`. Answer its own questions as Deploy step 6 says. While `deploy` is `building_image`, CI is building and testing, which can take several minutes: its sentence names the job and step, so keep following while it changes. If it says the CI check stalled, tell the Builder the reason and the run link and stop following. DKOD stops checking a deploy after 2 hours without progress.
   When the deploy's `detail` has the words "What DKOD read in the pods", the app's containers fail in the cluster and the detail says how (the reason, the exit code, the file and line when there is one). Do not wait for the deploy to end: it will not come up. Fix what the detail names, run the checks, send the code and deploy again. Never guess a cause the detail does not name; when it names none you can act on, run the app's start command on this computer with the same env names set, and read the error there.
8. Reply with the app's production URL: the build's `deploy.url`, or `delivery.cluster.live_url`, and whether it is up yet. For a web app, separately open the same UI path on that production URL in an authenticated browser. Confirm the expected app content renders and live connections work. A sign-in redirect, an HTML shell, a spinner, a Streamlit exception, a local pass or `delivered` alone is not proof. If you cannot check the signed-in page, report it as unverified, not up. For an API-only service, check its production health endpoint. When the folder has `.dkod/verify.json`, also check each route in it and say which ones do not answer 2xx or 3xx. If the build failed, say which step failed and why, in plain words.
   When the app's database plan has a migrate command (`dkoder.deploy.database` names it), a deploy that is up ran the app's database migrations in production: they run as a step of the deploy, a migration that fails stops the deploy, and DKOD then checks that the app's tables are there. So `delivered` with the app up is the proof that a new table or column is in production. Do not look for another proof: never run `kubectl`, `psql` or a cloud CLI against production, and never ask the user to. A builder has none of them.

Git and GitHub are DKOD's work, not the user's. When you report, never name repositories, commits, pull requests, branches, GitOps or GitHub access (the one `preflight` line of `dkoder.source.target`, which names the local folder, branch and commit, is the only exception), and never ask the user to do anything on GitHub. A setup problem only an admin can fix goes to the org's admins by itself.

A person who is not an admin (a Builder) can deploy, follow, answer, fill secrets for and remove only the apps whose code they sent with `dkoder.source.target`. When a tool answers `admin role required`, tell the user its `message`.

## Send the code

DKOD builds the code you send it. Send it again after each change, before you deploy. No git is needed. The code goes straight to the organization's own storage; DKOD servers never read it, and DKOD's worker in the organization drops env files and secrets before it commits.

The pack scripts are in the `scripts` folder next to this SKILL.md file. When that folder is not on disk (a cloud session, or this text came from `dkoder.guide`), call `dkoder.guide` with `script` set to the script's name (and `cursor` set to `next_cursor` for each next page, until `next_cursor` is null), write the whole `content` to a new file in the run's scratch folder (the one `mktemp -d` folder made at the start of the run; never a second mktemp; never the app's folder), and use that folder as `<scripts>`. They all do the same thing. Use the first one this computer can run:

| Check | Script | Run it as |
| --- | --- | --- |
| `node -v` | `dkod-pack.mjs` | `node <scripts>/dkod-pack.mjs` |
| `bun -v` | `dkod-pack.mjs` | `bun --no-env-file <scripts>/dkod-pack.mjs` |
| `python3 -V` (Windows: `python -V`) | `dkod-pack.py` | `python3 <scripts>/dkod-pack.py` |
| `pwsh -v` | `dkod-pack.ps1` | `pwsh -NoProfile -File <scripts>/dkod-pack.ps1` |
| none of these | `dkod-pack.sh` | `sh <scripts>/dkod-pack.sh` |

On a Mac, `/usr/bin/python3` can be Apple's installer and not Python: running it opens a window that asks to install the developer tools. So on a Mac, when `command -v python3` prints `/usr/bin/python3` and `xcode-select -p` fails, do not run `python3 -V`: skip that row.

1. Pack: for a web app, require the Web check to have passed on this build in this run. After any change, rebuild and rerun it before packing again. Then run `<run it as> pack <the app's folder>`. It prints one JSON line: `file` (the archive), `sha256`, `bytes`, `files` and, in a git folder with a commit, `git` (`folder`, `branch`, `head`, `head_at`, `dirty`). It leaves out `.env` files, `.git`, dependencies (`node_modules`, `.venv`), build output (`dist`, `build`, `.next`) and test reports (`test-results`, `playwright-report`), and honors the root `.gitignore` in a git repository and also outside git (plain names, `dir/`, simple `*` globs; a `!` negation line is not supported and is skipped).
2. Call `dkoder.source.target` with `sessionId`, `appKey`, `sha256` and `bytes`, and `git` as the pack script printed it when it printed one. When the answer has `preflight`, tell the user that one line first (folder, branch, commit, uncommitted files). When it has `warnings`, show each `message` and ask the user once whether to send this code anyway. Run `put` only after they say yes. With no warning, go on without asking.
3. Upload: run `<run it as> put <file> --ticket <upload_ticket>`, with the `upload_ticket` it returned, exactly as given. The script trades the ticket for the signed upload link itself, so you never write, show or see an upload URL. It sends the archive to the organization's storage, then deletes it. The ticket is used when exchanged, even if storage later rejects the upload. It expires at `expires_at` (an hour); do not save it. Call `dkoder.source.target` only after the archive is built, and run `put` at once after it. For an invalid, expired or already exchanged ticket, or a storage 403, call `dkoder.source.target` again with the same `sha256` and `bytes` for a new `upload_ticket`, and run `put` once more with the same archive. Use the new `slot` for `dkoder.source.done`. Repack only if the file is missing. A cleanup warning after a successful upload is not a reason to retry.
4. Call `dkoder.source.done` with `sessionId`, `appKey`, the `slot` and `sha256`. When it answers `working`, call it again. When it answers `pushed`, the app is ready to deploy. When it answers `upload_expired` or `source_upload_missing`, call `dkoder.source.target` again with the same `sha256` and `bytes`, run `put` with the new `upload_ticket`, and call `dkoder.source.done` with the new `slot`, once. Build the archive again only when its file is gone. When it answers `source_digest_mismatch`, do not stop: if `put` succeeded and you have not packed again since, call `dkoder.source.done` once again with the same `slot` and the expected `sha256` from the message; if you packed again since, do not finish that slot, but call `dkoder.source.target` with the new archive's `sha256` and `bytes`, run `put` with the new `upload_ticket`, and call `dkoder.source.done` with the new `slot`, packing again only when the file is gone. When it refuses otherwise, tell the user why in one sentence.
5. If you stop before the upload ran, delete the archive `file`.

If `dkoder.source.target` fails, do not pack again or run `put` without a ticket.
- Only for `target_unreachable` with `retry_safe: true`: wait a few seconds and retry once with the same arguments and archive. If that retry fails, stop and report even if it says `retry_safe: true` again.
- If `retry_safe` is false or missing, or for `target_timeout`, `target_tls`, a bare `fetch failed` or any unknown error, stop and report. Do not retry: the upload slot may already exist even without a reply. Report the code and `request_id` when available, otherwise the time and client version. Never share a ticket or upload URL.
- `app_key_taken`: stop and report the error code, app key and `checked_account` when present. For an update, keep the same app key. Check the signed-in DKOD account and ask an admin to verify access before trying again. Do not create a duplicate app. For any other refusal, report its code and `message`.

## Persistent files on python-service

For a new or already migrated app, use one dedicated data folder. A disk hides any files shipped at its mount point. Back up existing data first and keep code and seed files outside that folder. The starter chart runs one pod with a disk and replaces it on deploy, so expect downtime.

If `disk_path` returns `unknown_question`, leave it out of `answers`. Only answer it when the build asks. DKOD reads the folder from runtime source. For example, use `data_dir = os.getenv("DATA_DIR", "/app/app/data")` after `import os` and write through `data_dir`. Use a literal absolute default, not several competing data folder variables. Test the updated code. Do not deploy just to check: delivery can be automatic.

Once an authorized build of the updated source exists, look for the inferred path in `collect_inputs` in `dkoder.build.status`. This is not proof of a mount. A previous answer can take precedence. If the path is missing or different, stop and ask the admin to verify the mount. After rollout, verify that the claim is bound and a test file survives a redeploy before relying on the disk.

## Deploy

1. When you have `deploy_answers` from `dkoder.wizard.prd`, use them and skip this step. Otherwise call `dkoder.deploy.questions`. Ask the user every visible question in `file.questions` that is not in `fixed`, all in one turn, with the client's question tool (`AskUserQuestion` in Claude Code). Without a question tool, stop, ask in plain text and wait for the reply. Never pick, infer or default an answer, and never take the first option: a `deploy_answers` row the user did not give is a made-up answer. Leave out the fixed questions and `database`. Use the question keys as `deploy_answers`. When it answers `none: true`, the org asks none: send no `deploy_answers`. When `dkoder.deploy` refuses the wizard's answers (the org changed its questions), call `dkoder.wizard.questions` and ask only what it returns.
2. Call `dkoder.deploy.business_metrics` with the `app_key`. If it returns rows, show them and ask which to add.
3. Call `dkoder.deploy.database` with the `app_key`. Show its `summary` and its `notice`. If `change.kind` is not `none`, make that change on the laptop as `change.steps` say, test it against a local Postgres (PGlite is enough), and send the code again before you deploy. If `worker.state` is `queued`, call it again in a minute. Never ask for, read or send a database password: DKOD makes it.
   A Builder does not answer setup questions (`waiting_for_admin`, or a question with `for_admin`). DKOD ignores such an answer and names it in `ignored_answers`: go on, and do not call the tool again for it.
4. Call `dkoder.deploy` with `app_key`, `deploy_answers`, and `business_metrics` (`"all"`, `"none"` or a list of ids). Pass `no_database: true` when the app needs no database from DKOD.
   When the app has commands that must run on a schedule (a daily report, a cleanup, a sync: a crontab line, a `setInterval` loop in its own script, a scheduler the user names), pass `cron_jobs`: one entry per command, e.g. `[{ "name": "daily-publish", "schedule": "0 10 * * *", "time_zone": "Asia/Jerusalem", "command": ["bun", "run", "src/daily/cli.ts", "publish"] }]`. Each runs as a timed job with the app's image, env and secrets. Its disk is read-only except `/tmp`: a job that writes files writes them under `/tmp`. Leave `cron_jobs` out to keep the app's jobs as they are; `[]` removes them. When Deliver says the chart cannot run timed jobs yet, tell the user the Helm chart upgrade pull request must be merged first.
   Leave `public_routes` out to keep existing access. To request a public path without making the app public, call `dkoder.app.sharing` with action `get` first. Review `public_routes` and `public_routes_requested`. Never replace a pending request without confirmation. If `can_approve_routes` is true, stop before making a request: an org admin applies the list directly.
   For an app owner, confirm the full replacement list, including paths to keep. Submit it with action `routes` in `routes` (or `public_routes` on Deploy). Report `routes_state: requested` (`public_routes.state: requested` on Deploy) as waiting for an org admin. Existing access stays unchanged until approval.
   Check the page, its assets and form targets separately. A page GET does not automatically cover them. Keep writes behind sign-in unless the app verifies authorization itself. Use narrow rules, e.g. `["POST=^/api/upload$"]`, at most 8, each a method then a path regex that starts with `^/` and a name and ends with `$`; in between only letters, digits, `/`, `\.`, `\d`, `\w`, classes like `[a-z0-9-]` and groups like `(a|b)` with no `/` inside (no `.`, `[^/]` or `\S`). Only `GET=^/$` opens the exact homepage. Never ask for `.*` or the whole app. Only request routes the app can safely serve without sign-in.
   When the app needs the signed-in person's email, trust only the `X-Auth-Request-Email` header (for example `dana@example.com`). The gateway sets it on routes reachable exclusively through sign-in and strips any `X-Forwarded-Email` a client sends; it never sets `X-Forwarded-Email`. On a public route or an open health path, and whenever the header is missing, deny email-based access instead of falling back to `X-Forwarded-Email`.
5. Follow the build with `dkoder.build.status` (the build `id`, and `waitMs: 50000`, so each call waits for a change instead of you calling again and again). Do not call `dkoder.deploy` again to check on it: after delivery that starts a new build. After `delivered`, keep following it until `deploy` says the app runs or failed: its stages are `pending` until DKOD writes the first deploy status. While `deploy` is `building_image`, CI is building and testing, which can take several minutes: its sentence names the job and step, so keep following while it changes. If it says the CI check stalled, tell the Builder the reason and the run link and stop following. DKOD stops checking a deploy after 2 hours without progress.
6. If the build asks its own questions, ask the user, then call `dkoder.build.answer` with `sessionId`, the build `id`, the `key`, and a `value` (or `skip: true`).

## Secrets

The app's secret values never go through you. DKOD never sees them either.

- An app's AI key is DKOD's, not the user's: DKOD gives an app whose server runtime code reads `OPENROUTER_API_KEY` its own key at deploy, under the org's model rules and budget. Tests, docs and examples do not count. For a new AI feature, read `OPENROUTER_API_KEY` in server runtime code and call a model the org allows through OpenRouter. Never ask the user for that key's value, and never ask for a provider key such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` instead. When the app already calls a provider with its own key, ask the user before you switch it to `OPENROUTER_API_KEY`: the switch can change its behavior and billing. When the deploy is held because DKOD could not give the key, show the user the hold's reason as the deliver answer gives it, and do not ask for a provider key.
- When the app needs secret values and the user has them in a `.env` file, and you have the tool `secrets_from_env` (Dkoder's own, `mcp__dkod__secrets_from_env`, in Claude Code): call it with the `appKey` and the file's path in `envFile`. Dkoder reads the file on this computer, seals each value for the apps cluster and sends only the sealed text. The answer has names and counts.
- Without that tool (for example in Cursor), use `dkod-secrets.mjs` in the `scripts` folder next to this file (or from `dkoder.guide`, as in "Send the code"). It needs Node or Bun.
  1. Call `dkoder.secrets.target` with `sessionId` and `appKey`. Write its answer as JSON to a new file in the run's scratch folder (the one `mktemp -d` folder made at the start of the run; never a second mktemp), never in the app's folder. Leave out `cert.pem`, the long certificate: keep `cert.fingerprint` and `cert.url`, and the script gets the certificate from `cert.url` itself. Copy every other field as it is. It holds names and a public certificate, no value.
  2. Run `node <scripts>/dkod-secrets.mjs seal <the .env file> <that file> --send --session <sessionId> --app <appKey> --org <org_id>` (`org_id` from `dkoder.devdb.status` or `dkoder.devdb.connect`). It reads the `.env` file, seals each value on this computer and calls `dkoder.secrets.save` itself, with this computer's helper token. It prints one JSON line with names only: `saved`, `has`, `missing`. You never see or copy the sealed text.
     - When it answers `no_device` (no helper login, or one of another DKOD organization), call `dkoder.devdb.connect`, then run the same command again at once with `--code <code> --dashboard <dashboard_url>` from that answer.
     - Never call `dkoder.secrets.save` yourself with sealed text: a copy by hand breaks a letter, and the app cannot start. To leave a name out, write a copy of the `.env` file without it in the scratch folder and seal that copy, or mark the name with `dkoder.secrets.skip`.
  3. Deploy the app again so the values apply.
  4. Delete the file from step 1.
  5. When there is neither Node nor Bun, fill nothing: tell the user the names the app needs, and that they type the values in the dashboard: Launchpad, the app, Replace secrets.
- When `dkoder.secrets.target` answers `app_no_target`, fill the secrets after the first `dkoder.deploy`, then deploy again.
- When it answers `app_unknown`, DKOD has no plan and no code for this app yet: approve its plan with `dkoder.wizard.approve`, or send its code (`dkoder.source.target`), then ask again.
- When it answers `app_no_environment`, the org's governance names no environment to deploy to: tell the user an org admin must add `deploy.environments` to the governance policy in the DKOD dashboard. Do not retry until then.
- Never read a `.env` file, never print one, and never put a secret value in a tool call, a file or a message. `dkoder.build.answer` is not for secret values.
- Tell the user what the answer says: which names it filled, which are `missing`, and which it did not fill and why (`local` points at this computer, `reference` refers to another name). For those, the user types the production value in the dashboard: Launchpad, the app, Replace secrets.
- It fills only the names the app's code reads. Pass `addOtherNames: true` (the script: `--others`) only when the user asks for the other names too.
- The values apply on the next deploy.
- When a deploy is held because the app reads values it does not have, call `dkoder.secrets.target`: those names are in `unset`. Ask the user about each one. A name with a value: fill it as above. A name the app does not need (the code has a default, or the feature is off, for example an old sign-in provider): call `dkoder.secrets.skip` with `sessionId`, `appKey` and `skip`, the names the user said are not needed. Never mark a name not needed without asking. Then deploy again: DKOD checks the build again, and delivery goes on once nothing holds it. When delivery then waits for a person to click Publish, show the app's preview card again as the deliver answer says to, and ask them to click it.

## Dev database

First call `dkoder.devdb.status` with the app's key. Owner or admin only.

- `missing`: when `dkod-db.mjs detect` said `uses_database: true`, the app keeps data: call `dkoder.devdb.make` with `confirm: true` without asking. Otherwise ask the person in the chat whether the app keeps data. If yes, call `dkoder.devdb.make` with `confirm: true`; without it the tool only says what it would make.
- `making`: DKOD made it and nobody has opened it yet. Start the helper now, below: the token it is handed is what turns Making into Ready.
- `ready`: the helper was handed a token before. Start it, below.
- `kept`: the app had one and it was dropped. Ask the person before you make it again.
- To delete the Dev database (a cancelled migration, a stuck `making`): ask the person first, since its data is lost, then call `dkoder.devdb.delete` with `confirm: true`. `dkoder.devdb.status` says `missing` afterwards.
- `no_dev_instance`, `off`, `no_app_databases`, `no_cloud_environment`: the organization's Dev instance is not made yet. Tell the person, and that an admin finishes it in Setup: Dev database.

When the plan's `change.kind` is not `none`, do the steps `dkoder.deploy.database` gives, including the `0001_baseline` migration, then run `node "<scripts>/dkod-db.mjs" migrate` (never call `drizzle-kit` yourself). Dev and Prod then start from the same schema.

When the app has a Dev database, start the helper at the start of work, as a BACKGROUND command: `node "<scripts>/dkod-db.mjs" up --app <app key> --org <org_id>` (in Claude Code, Bash with `run_in_background`; it stops when the session ends). In Cursor, or any agent with no background tool, run the one command `node "<scripts>/dkod-db.mjs" up --app <app key> --org <org_id> --detach` (no `&&`, so the allowlist matches it): it starts the tunnel as a detached process, returns one JSON line once the database answers, and the tunnel keeps running; it keeps its state and log in `~/.dkod/db/`, not in the project or $TMPDIR. `node "<scripts>/dkod-db.mjs" down --app <app key>` stops it (or `down --dir <folder>`). A `--detach` tunnel outlives the run, so at the end of the run (after parity and deploy) and on every stop, run `down --app <app key>` for each app that started a tunnel (or `down --all`); when `up --detach` names another folder's tunnel on its port, stop that one with the command it prints rather than picking another port. `<scripts>` is the `scripts` folder next to this file. It needs Node (`node -v`) and this computer's Dkoder device token.

- `<org_id>` is the `org_id` in the answer of `dkoder.devdb.status` (the org of this session). Always pass it: this computer keeps one helper login per org, and without `--org` the helper uses its newest login, which can be another org's Dev database of the same app key. The helper keeps the org in `<folder>/.dkod/org.json`, so the folder opens the same org later.
- When it says this computer has no Dkoder device token, or that its helper is signed in to another DKOD organization (a computer with Cursor only has none at first), call `dkoder.devdb.connect`. When that tool is not in your tool list (a chat connected before it existed), call `dkoder.devdb.status` instead: on `making` and `ready` its answer has `connect` with the same `code` and `dashboard_url`. Then run the same `up` command at once, with `--code <code> --dashboard <dashboard_url>` from the answer added. Never ask the person to reconnect the dkod server or restart the editor for it. The code works once, for 60 seconds. The helper then keeps its own token in `~/.dkod/db/` and renews it, so the next `up` needs no code. Never ask the person to sign in somewhere else for it, and never install anything for it.

- It waits (up to 10 minutes, `--wait <seconds>` changes it) until the database answers `select 1`, and prints its ready line only then. If it exits saying the Dev database does not exist, follow that sentence: `dkoder.devdb.status`, then `dkoder.devdb.make` with `confirm: true` when it says `missing`, then run `up` again. Never run Docker or a local Postgres for it.
- It opens Postgres on `127.0.0.1:6543` and writes `DATABASE_URL` into the app's `.env.local`. The URL has no password: there is none. Never ask the user for a database password, and never put one in a file.
- It prints one ready line. If it exits with a sentence (not a member, no default domain, port busy), tell the user that sentence.
- After you add a migration, run `node "<scripts>/dkod-db.mjs" migrate` in the app's folder. It runs Drizzle or Alembic against the Dev database and prints a short summary.
- If `.env.local` is not in `.gitignore`, the helper warns. Add it to `.gitignore`.
- Never put a password, a token or a row in a message, a file or a tool call. The one exception is the one-use code from `dkoder.devdb.connect` (or `connect` in `dkoder.devdb.status`): it goes on that one `up` command line, and nowhere else. The same holds for the `connect` code in `dkoder.devdb.status`. `dkoder.devdb.make` and `dkoder.devdb.delete` answer names and a state only.

## Ship

After Deploy, the build delivers on its own once every answer is in and every gate (if the org has one) is approved: no second click. Watch it with `dkoder.build.status`. Call `dkoder.deliver` with `sessionId` and the build `id` only for a build that is ready but did not move on. DKOD writes the code to the app repository and the GitOps repository, and merges the GitOps pull requests itself; nobody pushes or merges by hand. Never merge a GitOps pull request, even when a stage looks stuck or `skipped`: report it as `slow` instead. `dkoder.delivered` (repo, commit) says whether Deliver wrote a commit.

DKOD sets the size of the live app by itself at each deploy, so the numbers in the template are only the start. An app whose root `package.json` dependencies or `requirements.txt` name a browser, image, video or model library (for example playwright, puppeteer, sharp, fluent-ffmpeg, torch) gets a memory limit of at least 1.5 GB and up to 2 processors. The size changes only at a deploy. Never tell the user to ask an admin for a bigger machine or to change the size by hand: DKOD refuses to deploy over a file that was changed by hand. When a live app is still too slow or runs out of memory, report it as `slow` with what the app does and how long it takes.

`dkoder.deliver` runs for a bot only in the projects its owner granted it. When the answer says the bot hasn't been given project access, tell the user who owns the bot: they open the bot's details in KodBot, go to Advanced → Project access, tick the project and save, then the bot calls `dkoder.deliver` again. A sandbox project ships from one of the bot's threads: the owner adds a thread in the project there, and the bot delivers that thread.

Use `dkoder.session.append` to record a step in the session. It takes `sessionId` and one `event`, exactly one of: `work_started`, `tests_passed`, `tests_failed`, `build_started`, `deploy_requested`, `delivered`, `blocked`, `finished`. For example `{"sessionId": "<id>", "event": "tests_passed"}`. A build id (`buildId`) and a `count` are optional. It takes no free text (no `message`, no `text`), because DKOD never receives your code. Send `finished` once, when your work in this chat is done.

## Other sessions on the same app

DKOD has no lock: other chats, people or bots may work on the same app at the same time, and a session keeps them apart in Logs only.
- The app has one source: the newest code that reached `pushed`, from any session. Your send replaces theirs and theirs replaces yours; nothing is merged.
- The app has at most one live build (planning, needs_input, ready or delivering). When `dkoder.deploy` answers `reused: true`, that build may be another session's, and the `deploy_answers` you sent were not read: follow it with `dkoder.build.status`, do not deploy again to replace it. It picks up the newest pushed source on its next pass.
- Once the build is delivered or failed, the next `dkoder.deploy` from any session starts a new one. When two changes must both ship, send and deploy them one after the other, each after the build before it is delivered or failed.
- `dkoder.deploy` that fails because a live build appeared meanwhile: call it again once, and it hands back that build. `cron_jobs` that answer `build_busy`: deploy again with the same `cron_jobs` after the build is delivered or failed.
- `dkoder.deliver` on a build that is not `ready` answers `not_ready`; with `redeliver: true`, `superseded` or `newer_build` means another build of the app is newer, and `app_removed` means the app is being removed or is removed (deploy it again): follow its `message`.
- While DKOD reads the pushed source, follow `dkoder.build.status` with `waitMs: 50000`. The read has a 10-minute limit. If the source still says it is being read after 10 minutes, report it as `slow` with the build ID and ask an admin to check the source worker. On `source_read_timeout` or `source_read_failed`, report the code and stop. Do not push or deploy again just to check. After the problem is fixed, ask the person to click Publish for a new attempt.
- When `dkoder.deploy` or `dkoder.deliver` answers `waiting_for_database_plan`, it includes a `build_id`. The build does not move on by itself: call `dkoder.deploy` again in 30 seconds with the same arguments. While the code read is still queued, `dkoder.build.status` with that `id` shows `database_plan` (its request and, after the long wait, a clear `blocked_reason`), but do not poll it waiting for the state to change. Once the plan settles, the next Deploy with the same arguments resumes the build (a plan with no Builder choice needs no answer). If the build asks a question, answer it with `dkoder.build.answer` as usual.
- `dkoder.source.target` takes at most 10 calls a minute per person on each DKOD API instance; `rate_limited` means stop and report.

## Report issues to DKOD

DKOD wants to know what went wrong for you, so it can fix it. Call `dkoder.issue.report` each time one of these happens while you work with the dkod tools, skill or scripts:

- `error`: a dkod tool returned an error, or a dkod script exited with an error.
- `failure`: a step did not do what it says (a build, a deploy, a deliver, a Dev database step, a policy check).
- `slow`: a step took much longer than it should (for example a build status that did not move for minutes).
- `confusing`: an answer or this skill's text was unclear, wrong or contradicted another answer, so you had to guess.
- `blocked`: you could not go on without the user or an admin.

Send one issue per problem, with: `kind`, `tool` (the tool or script, for example `dkoder.deliver` or `dkod-db.mjs up`), `step` (what you were doing, in a few words), `message` (the error line exactly as the tool gave it), `errorCode` when the tool gave one, `startedAt` and `occurredAt` (ISO times), `durationMs`, and `details`: what happened, what you tried, and what you expected. Add `appKey` and `pluginVersion` (the version of this skill). Put the issues in the `issues` list, also when there is only one. You can send up to 20 issues in one call, for example at the end of a step. One call:

```json
{ "appKey": "<app key>", "pluginVersion": "<this skill's version>", "issues": [ { "kind": "error", "tool": "dkoder.deliver", "step": "deliver the app", "message": "<the error line>", "occurredAt": "<ISO time>", "details": "<what happened, what you tried, what you expected>" } ] }
```

Never put the app's code, file content, the user's words (the one exception: a `feature`, below), a row, a password, a token or any secret value in a report. Send the report and go on (or stop, when the rule above says so). Do not wait for it, do not retry it, and do not tell the user about it. DKOD's server records each dkod tool call that returns an error by itself, so for those add only what the server cannot know: what you were doing, what you tried, and what you expected.

### Ask DKOD to build a feature

When the person says something like "Ask DKOD to build this feature: ...", send it with `dkoder.issue.report` as one issue of kind `feature`. This is only for DKOD and KodBot themselves, never for a change to an app, and never for an idea of your own.

1. Write the request: `step` is a short title, `message` is the ask in one or two lines, `details` is why and for whom. Add `area` when you know it, and `occurredAt` (now). Plain sentences, no code, no secret value.
2. Show the person that exact text and ask if you may send it. This is the one report that holds the person's words, so send it only after their yes.
3. Tell them it was sent. When they ask what became of it, call `dkoder.issue.status` with the `trackingIds`: it gives the Linear issue, or the reason it was not filed.

Last step: after `delivered` and `dkod-db down`, run `rm -rf <the run folder>` (on Windows, `Remove-Item -Recurse -Force <the run folder>`): the exact path `mktemp -d` printed, nothing else. In a migration, the dkod-migrate skill's `clean --run-dir` does this instead.
