# Toy-SkyDive

An experimental desktop agent runtime for macOS. A model proposes bounded JSON programs. A local interpreter observes a window, resolves controls, runs conditions, and checks final evidence. No model-generated JavaScript or shell program is evaluated. This is a development snapshot, with no redistribution license selected.

## First run without credentials

Use Node.js 22 or newer. No npm install, desktop permissions, native helper or network required for these commands.

```sh
node demo.mjs
node --test *.test.mjs
```

The offline demo runs a scripted counter in memory, handles a pause and verifies the result. It does not measure model ability.

## Live macOS setup

Requires a separately installed, compatible DeepSeek Harness macOS JSONL helper. This repository does not include its executable. Set DSH_CUA_HELPER to its absolute path or use the installed desktop profile. The OS must grant Accessibility permission to the relevant host and helper. Screenshots also require Screen Recording. Check with `node cli.mjs --doctor`. Building the optional native lab with `sh build.sh` requires Apple command-line developer tools.

Set OPENSKY_BASE_URL to an OpenAI-compatible API root including the version path, OPENSKY_MODEL to its model ID, and OPENSKY_API_KEY through your environment or a secret manager. Do not commit keys. For custom URLs use HTTPS or loopback HTTP. The client appends /chat/completions. Without a custom URL the client defaults to the Paratera endpoint and can read TSINGHUA_API_KEY or the corresponding local DSH credential. A custom URL never inherits those fallback credentials. OPENSKY_JSON=1 requests JSON output. With the default provider this also disables thinking. OPENSKY_MAX_TOKENS defaults to 2400.

```sh
node mac.mjs --list
node mac.mjs --allow com.apple.calculator --task 'Calculate 17 times 24' --goal 408 --controls
```

The second command requests a first plan only. Use --execute to operate the desktop. By default already open windows of running apps are protected. --current permits existing windows, including their content. Use an isolated test account. Ctrl+C interrupts future actions but cannot undo inputs.

- --allow takes comma-separated bundle IDs. The allowlist controls direct targets only. It is not a sandbox for indirect actions, app shortcuts or web pages.
- --goal checks visible text. Repeat --require to require more substrings in the same observation. --goal-app scopes the check. Verification is substring matching, not semantic correctness.
- --rounds sets the planning budget (1–30, default 8). Up to three additional model attempts may be used after stale observations. A run permits 48 dispatched operations and lasts at most approximately three minutes.
- --grounded checks long numeric identifiers in explicit HTTP(S) URL paths in model type and note steps against task text and observed noneditable labels. It does not verify sources or guard every navigation. Search query parameters are excluded.
- --transfer enables capture and write between allowed apps. No arbitrary code, file, or network tool is offered to the model.
- By default selected AX text and window titles are sent to the configured provider. --vision adds a screenshot per planning round when available. --local limits the observation to window and session metadata. --controls additionally exposes simple button labels. Tasks, notes, actions and error feedback are still sent to the provider. Use only nonsensitive data.
- Execution logs show action names and counts by default. --verbose and preview mode can include literal text and should stay private. Log summaries do not sanitize OS-level diagnostics.
- The driver does not inherit the full desktop host's authorization UI. Do not use this project for sensitive accounts, messaging, destructive tasks, transactions or secret material. Never leave live runs unattended.

## Source map

- engine.mjs validates plans and executes bounded loops, tests and waits.
- desktop.mjs and native.mjs manage app identity, focus, state and input.
- context.mjs ranks excerpts and resolves named controls. find searches a bounded local AX snapshot. note keeps up to ten short model-written facts for the session.
- monitor.mjs cancels plans on UI changes. recovery.mjs limits retries for unchanged states.
- model.mjs owns the inference connection. telemetry.mjs summarizes CLI events.
- Lab.swift, build.sh and run.command provide the optional native counter. smoke.mjs clicks the live counter and resets it. Only run it with the test lab open.

Before release review the third-party helper protocol, distribution terms, permission model and license. No external publication is performed by the project.

## DSH latency benchmark

With the helper installed and Accessibility enabled, run the following from the repository root. Only use a dedicated test session with no simultaneous controller.

```sh
./run.command --offline
node bench.mjs 5
```

The second command connects to the already open native counter and resets it between runs. Each iteration has seven additions, one resume and one finish. The script asserts the final UI label and reports actual helper calls, excluding reset and independent verification. It never calls a model. Compare medians from the same machine. This isolates local execution overhead, not end-to-end task latency.

The desktop driver uses the window inventory in DSH observations. A post-action snapshot may be reused for 35 ms if no other operation invalidates it. The interpreter always checks after planning. Indexed actions must still match the original row, process and window. Use --conservative on mac.mjs to retain a fixed 85 ms post-action wait with the same snapshot handling. Adaptive mode starts observing sooner on slow calls and rechecks if an early snapshot has not changed. readMs includes observations during model calls, so it overlaps inferenceMs.

Grounding also checks bare domain/path addresses and text sent from a bound slot. Query parameters remain outside scope.

A PARTIAL AX message means the underlying UI tree was truncated. Local find cannot recover elements absent from that tree. A ranked-excerpts message instead means the planner received only some of a larger resident snapshot. In grounded mode, the engine validates top-level type operations before running any action in that batch. Nested branches are checked as they run.

Successful wait, assert and done checks are returned to the planner as previousChecks (last six tests). They describe past observations, not guarantees about the current window.

## Optional note checkpoints

Add --notes-out session.jsonl to mac.mjs to create a new private file when a note is first recorded. Existing files are never overwritten. To start another run with the latest notes, pass --notes-in session.jsonl and a fresh task, goal and allowlist. Use a different output filename. This is a transfer of session notes only, not a snapshot of live applications, action history, coordinates, slots or a guarantee that previously observed information remains true. Reconfirm the destination. Do not put sensitive information in notes. Notes are sent to the inference provider on subsequent turns. The planner receives the number of planning rounds and actions remaining.

## Experimental overlap

Serial execution remains the default. Use --pipeline with mac.mjs or cli.mjs to request one-batch lookahead. In a focused, non-web, single native window, a batch of named clicks ending in a new wait or assert status can start a proposal before those clicks finish. The second request receives a projected checkpoint and button names, not a fresh screen. Only the foreground executor touches DSH. It checks window/process, layout, actual status and enabled target before use. Unconfirmed proposals are discarded and can cost tokens. A valid checkpoint does not prove that a proposed continuation is correct. The feature does not speculate across apps, dialogs, keyboard input, coordinates, web pages, vision, --local, --controls or preview. If a terminal check overlaps the requested goal, no extra request starts.

For an isolated experiment, open the counter first. These commands use billable model calls on lab data only. Do not run simultaneous controllers.

```sh
./run.command --offline
OPENSKY_JSON=1 node compare.mjs 8 split > split.jsonl
OPENSKY_JSON=1 node compare.mjs 4 default > natural.jsonl
node summarize.mjs split.jsonl natural.jsonl
OPENSKY_JSON=1 node stream-bench.mjs 8 > stream.jsonl
```

The paired benchmark alternates serial-first and pipeline-first. The split scenario requests a checkpoint at the pause. The default scenario uses the original lab task. Both keep the ordinary prompt identical across modes, omitting the optional CLI checkpoint hint. The last command is an independent lab-only experiment: one SSE request per run, numbered JSON lines, buffered vs incremental release. Only the three lab buttons are allowed. A malformed tail stops further inputs; previously dispatched actions are not rolled back. Never use the streaming benchmark as a general desktop safety layer.

## Streamed web reading (separate opt-in command)

Use an already-open public HTTPS page in a focused window. Provide the exact source and each permitted same-origin link. Run without --execute to inspect eligible anchors without an API call. With --execute, one request sends the task, title, up to 5,000 characters of static source text and up to 80 allowed link labels to the configured model. The normal desktop --pipeline flag is unchanged.

```sh
OPENSKY_JSON=1 node read.mjs --app com.apple.Safari \
  --source https://docs.python.org/3/tutorial/index.html \
  --allow-link https://docs.python.org/3/tutorial/interpreter.html \
  --allow-link https://docs.python.org/3/tutorial/appetite.html \
  --task 'Open the interpreter chapter and summarize the audience of the current page.' \
  --stream --execute
```

For multiple windows add --window ID. Remove --stream for buffered release. The first line is a single index, revalidated against the selected window's process, focus, source text, URL and permitted link. In stream mode the link can open before the remaining note is complete. The second line is inert text and must include a short exact quote from the original snapshot. This verifies a substring, not semantic accuracy. A malformed response cannot trigger a second click, and cannot roll back an earlier navigation. A destination check cannot prevent redirects or scripts on a site. Use trusted public documentation only. Avoid logged-in sessions and private URLs. No form input, automatic retry or cross-site link selection is supported by this reader.

## Adaptive scheduling

Use `node mac.mjs --auto` for one entry point. The permission envelope determines which mechanisms are eligible. Ordinary tasks take --allow, --task and --goal as above. Within an eligible desktop batch, a checkpoint can trigger one-batch preplanning. Unexpected or private windows, early completion and repeated failed forecasts stay on the sequential path.

To run a link-reading job, open the source in a dedicated browser window and supply its exact address. The actual link must be visible in the accessibility snapshot and on the allowlist.

```sh
OPENSKY_JSON=1 node mac.mjs --auto --allow com.apple.Safari \
  --source https://docs.python.org/3/tutorial/index.html \
  --allow-link https://docs.python.org/3/tutorial/classes.html \
  --allow-link https://docs.python.org/3/tutorial/datastructures.html \
  --task 'Open the chapter on data structures and summarize the tutorial introduction.'
```

The command previews links. Add --window ID if needed, then --execute to use the model and follow the chosen link. For a known destination add `--follow '5. Data Structures'` to authorize the unique exact label before the model replies. When a target is explicitly bound, navigation can start even if inference later fails. Never supply a link with side effects. Without --follow the model chooses among eligible links. Truncation or recent failures defer navigation until the complete response. The label is a hard constraint even on fallback.

In Node, create one `adaptiveSession()` from adaptive.mjs and call its run method sequentially to retain the two-turn strategy cooldown. An individual CLI invocation starts with no history. A single session rejects simultaneous executions. The ordinary browser reader is not a general form-filling agent.

With the default provider, set OPENSKY_THINKING to off or low to pin the profile. In adaptive mode the default is off. Two consecutive planning failures can request low on the next budgeted inference in the session; successful progress resets the counter. A change in the observed UI alone is not evidence of a reasoning failure. No new action is automatically submitted on a failed navigation. Custom provider settings are not overridden.

For a live comparison on public documentation use `OPENSKY_JSON=1 node browser-compare.mjs 3 --execute`. This creates a fresh Safari window and uses up to 30 model requests. Review the fixture URLs before use, never interact with the active window during the test, and keep the JSONL output local.
