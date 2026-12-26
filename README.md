# Pi Team

A Pi-native development team with isolated role sessions, configurable parallel independent solvers, validated JSON results, deterministic TypeScript routing and resumable repository-local state. Models reason about the work; the engine controls its lifecycle.

## Installed environment

Local development uses the Pi **1.4.0** declarations, `@eko24ive/pi-ask` **1.2.0**, `@bacnh85/pi-serena` **0.9.18**, `pi-mcp-adapter` **5.2.0**, and `pi-web-access` **0.38.0**. The optional Serena CLI was not present during the 1.4 audit. Node 24+ is required. Exact resolved versions are in `package-lock.json`. The [Pi 1.4 compatibility audit](docs/pi-1.4-compatibility.md) records the verified API and runtime coverage.

On the audited Windows host, the user-facing `pi` executable is the managed launcher at `C:\Users\mario\.pi\agent\bin\pi.ps1`; it selects the release recorded in `install/current-version`. `pi list` shows this checkout as the active local package, alongside the user packages `pi-ask-user`, `pi-exa`, and `pi-mcp-adapter`. Keep this checkout and its `node_modules` directory available.

See [investigation](docs/investigation.md), [executed validation](docs/validation.md), [progress fixture evidence](docs/progress-validation.json), [project-local fixture evidence](docs/project-local-validation.json), [integration validation](docs/integration-validation.json) and [live workflow validation](docs/live-validation.json) for checks actually performed. The prior live workflow completed after a guarded resume; its original failure budget was preserved.

## Start a task

The initial user request starts the workflow. Researcher, Solvers, Critic and Reviewer refine the Implementation Contract, which proceeds automatically to the Implementor without a separate user approval or Telegram contract message. The initial request remains the authoritative boundary: the Contract may cover direct requirements, necessary dependencies and consistency changes, implementation-caused security fixes, and explicit user-authorized extensions. Adding an unrelated objective to a Contract does not authorize it. Clarification questions, command approvals, file-access approvals and explicit scope-extension decisions retain their existing behavior.

Pi Team automatically loads a repository-root `AGENTS.md` when a workflow starts. It treats the file as authoritative project guidance for workflow agents. Explicit user instructions and the workflow contract take precedence; `AGENTS.md` cannot override host security, permissions, command authorization, sandboxing, network policy, commit selection, or workflow gates. Pi Team keeps a bounded UTF-8 startup snapshot and SHA-256 hash, shows its presence in `/team-status`, and blocks if it changes, appears, or disappears during the workflow. Restart and retry use the saved snapshot and check for drift before agents continue. Only the root `AGENTS.md` is supported; nested instruction inheritance is not implemented.

Use exact, unindented `## [scope]` lines to give an agent its own instructions. Text before the first marker and `[all]` sections apply to every agent. Repeated sections are allowed and selected in file order:

```md
# Project instructions

These rules apply to everyone.

## [all]

Follow existing architecture.

## [implementor]

Read `BEST_PRACTICES.md` before changing code.

## [reviewer]

Check the implementation contract against `BEST_PRACTICES.md`.

## [tester]

Follow `TESTING.md` conventions.
```

The fixed scopes are `all`, `orchestrator`, `researcher`, `critic`, `reviewer`, `implementor`, `codeReviewer`, `pentester`, `securityReviewer`, `tester`, `commitAgent`, and `reporter`. A fixed scope remains valid when that agent is disabled. Solver scopes are `solver1` through `solverN`, where `N` is the effective `workflow.solverCount` (1–10). For example, `solverCount: 3` permits `[solver1]`, `[solver2]`, and `[solver3]`; `[solver4]` fails workflow initialization. Unknown scopes such as `[unknownRole]` also fail initialization.

Only a complete `## [scope]` line outside fenced code is a marker. Case matters; indentation, trailing prose, other heading levels, and markers in code fences are ordinary Markdown. If there are no scoped markers, the entire file applies to every agent. Pi Team saves and hashes the full validated file; agent prompts and structured context receive only the applicable sections, with authored text and line endings preserved. Diagnostic previews are bounded and redacted. Referenced files such as `BEST_PRACTICES.md` are not automatically inlined.

Open Pi anywhere inside the target Git repository. Pi Team resolves its Git root for configuration, prompts, state and Git operations:

```bash
cd /path/to/repository
pi
```

Then enter:

```text
/team-init
/team Implement feature X according to requirement Y.
/team doctor
/team-status
/team-report
/team-report <workflow-id>
/team-log
/team-log researcher
/team-log researcher --attempt 1
/team-steer solver1 Stop repeating failed reads and finalize.
/team-abort solver1
/team-retry solver1
/team-retry implementor keep
/team-retry implementor discard
/team-retry implementor override
/team-retry pentester recover
/team-retry tester recover
/team-stop
/team resume
/team resume <workflow-id>
```

Run `/team-init` once in each repository, then set real provider/model IDs in `.pi/team/team.yaml`. `/team-init --repair` adds a missing Reporter prompt and config entry to an existing project team. `/team-stop` interrupts agents and preserves state. `/team resume` opens the most recent state; specifying an ID selects an older workflow. Runtime guardrail and presentation changes are accepted and logged; semantic changes to completed agents or workflow behavior pause resume for explicit pi-ask review. A never-run agent may use a new prompt or model on its first attempt. Changing `solverCount` before SOLVE starts is accepted as a future-phase change; once SOLVE starts, it is blocking semantic drift. Edits to inactive Solver prompts do not affect the current workflow. Before implementation, approval restarts reasoning with the new definition and the original limits. After implementation, semantic drift blocks for manual inspection. Old states without a semantic snapshot conservatively block when team YAML changes. Semantic drift during REPORT uses the deterministic report fallback.

### Completion reports

The successful route ends with Commit Agent → Reporter → DONE. The host builds a compact `CompletionReportInput` from the final workflow state. Changed paths come from the created commit or final Git working tree compared with the starting dirty paths; validation commands come from the Tester's recorded execution results; reviews, gate settings, commit details, warnings and open issues come from their final structured state. Solver proposals are not treated as implemented work. The Reporter has no tools or web access, uses a low temperature, and returns structured JSON. The host keeps factual fields authoritative, persists the final report in workflow state, and renders it in the terminal. `/team-log` remains available for detailed diagnostics.

```text
Team DONE

Summary
Authentication error handling was corrected.

Implemented
- Login errors are displayed to the user.

Changed files
- src/login.ts

Validation
- ✓ Code review: passed
- ✓ npm test: passed
- ⚠ Pentest: disabled

Commit
abc1234 Fix login error handling
```

`/team-report` displays the latest completed workflow; `/team-report <workflow-id>` selects a saved workflow. Both reuse persisted results without a model call. Older DONE states without a Reporter result get a deterministic fallback from available state. When an older state has no recorded commit, its changed paths are marked unavailable rather than inferred from today's working tree. While a workflow runs, `/team-report` shows its current phase. `/team-status` marks completed reports as available. If Reporter output is malformed, times out, fails at the provider, or is aborted, completed implementation and validation stay DONE and the host renders a factual fallback. `/team resume` replays an interrupted REPORT without rerunning implementation, tests or commit. `/team-retry reporter` starts a fresh report attempt and preserves the previous report unless replacement succeeds.

BLOCKED output identifies the stopped phase and agent, the recorded reason, completed agents, repository mutation state, available diagnostics, and a deterministic next action when one is safe. For example:

```text
Team BLOCKED

Stopped at
RESEARCH · researcher

Reason
Agent execution failed: provider terminated

Completed
✓ orchestrator

Repository changes
No implementation recorded.

Diagnostics
- Agent failures: 1/2

Next action
/team-retry researcher
```

The in-place progress widget shows each agent as `○` pending, `●` running, `✓` completed with a current valid result, `✗` failed, or `↺` when a previous result was invalidated and a rerun is required; `◉` marks a pause for user input. Parallel Solvers update independently. Running agents show elapsed time, refreshed every two seconds by default, and a short activity label such as “Serena: references,” “Context7,” “Running tests,” or “Creating commit.” Tool arguments, source text, credentials and private reasoning are never included. Completed phases remain visible without adding permanent log lines. `/team-status` shows the same live information while this Pi session is running; after a restart it reports persisted state and says live timing is unavailable. `/team-stop` immediately marks running agents stopped and clears the heartbeat.

Researcher `unresolvedQuestions` are blocking user decisions. Pi Ask presents every question in one interaction and persists each answer with its question. Each Researcher result with one or more unresolved questions opens one clarification round, regardless of the number of questions. The Researcher runs again to incorporate the answers; Solvers start only after the current result has no unresolved questions. A canceled dialog remains pending for `/team resume`. `workflow.maxQuestions` limits ordinary questions and approvals; `workflow.maxResearchClarifications` independently limits Researcher clarification dialogs (default 5, `0` means unlimited). The widget shows the clarification count while waiting.

Configuration drift treats `maxLocalFixCycles`, `maxPentestCycles`, `maxAgentFailures`, `maxSchemaRepairAttempts`, `maxResearchClarifications`, `maxToolCalls`, `agentTimeoutMs`, `requestTimeoutMs`, `providerRequestDeadlineMs`, `reasoningStallTimeoutMs`, `modelPreflight`, `networkRetry`, and `doomLoop` as runtime settings. Agent `timeoutMs`, `requestTimeoutMs`, `providerRequestDeadlineMs`, `reasoningStallTimeoutMs`, `maxToolCalls`, `networkRetry`, `doomLoop`, and `temperature` are also runtime settings. `maxFullCycles` and `maxQuestions` remain semantic because they bound design restarts and user decisions. A blocked workflow can use `/team-continue` after a raised runtime limit when its limit blocker is no longer active and repository safety checks pass.

A **run** is one fresh agent execution. Review, pentest, and security remediation create normal new Implementor runs without consuming the agent failure or technical retry budget. A **technical retry** is a fresh run after execution failure or `/team-retry`; the UI labels it separately from the run number. A **network retry** reconnects within the same run and AgentSession. Persisted history retains the `attempt` field as the run sequence for older states and logs; new start events also include `retryNumber` and a trigger.

```yaml
workflow:
  maxQuestions: 5
  maxResearchClarifications: 5
  maxSchemaRepairAttempts: 2
```

`maxSchemaRepairAttempts` defaults to 2 additional model corrections after an invalid final output. Before spending that budget, Pi Team runs the deterministic local JSON repair pipeline described below. A positive value limits model corrections; `0` allows unlimited model corrections. Pi Team sends bounded parsing or schema diagnostics to the same agent session and validates every corrected output with the original schema. Model repairs are output-only, with tools disabled, so completed mutations and commands cannot be replayed. The original run timeout, request timeout, network retry policy, cancellation, Doom Loop guard, and permissions remain active. When the limit is exhausted, the existing agent failure behavior applies. An interrupted process cannot restore an in-memory Pi conversation; use the existing manual retry and interrupted mutation recovery controls.

### Local JSON repair

Every structured agent response follows one shared processing path. Pi Team preserves the existing Markdown-fence extraction, tries ordinary `JSON.parse()` first, and validates the parsed value with the agent's Zod schema. Only a parse or Zod failure starts local repair. The first strategy is `jsonrepair`; if its returned JSON string does not parse and validate, the second strategy is `ai-json-repair`. Both receive the original extracted candidate, never another repair library's output. `ai-json-repair` runs in strict syntax mode without a JSON Schema, so its schema coercion and salvage features cannot fill required fields, choose enum values, drop findings to satisfy a schema, or manufacture a passing decision. Every returned string is parsed again and must pass the same agent-specific Zod schema.

Successful `jsonrepair` output is accepted immediately without calling `ai-json-repair` or the model. Successful `ai-json-repair` output also avoids a model call. If both strategies throw, return invalid JSON, or fail schema validation, the original failure and original response remain the input to the existing model-based correction loop. Local attempts do not increment `maxSchemaRepairAttempts`, create another agent run, or change workflow-cycle and Doom Loop budgets. A syntactically valid but schema-invalid original may be evaluated by both libraries, but any transformation of that already parseable value is rejected as semantic coercion.

Local repair fails closed for ambiguous or incomplete input. Pi Team rejects duplicate object keys, multiple top-level values, trailing prose, comments, ellipsis that can denote omitted content, a response the provider marked as length-truncated, input ending inside a string or before a required value, nesting deeper than 128 levels, and malformed candidates larger than 1,048,576 characters. Valid JSON is parsed and validated before these local-repair resource limits apply. Missing closing object or array delimiters remain repairable when the final value itself is complete. Logging truncation is never treated as evidence that the model response was truncated. These checks are especially important for decision, finding, file-operation, command, and exit-code fields: local repair may restore syntax, but it cannot weaken the role schema, Tester evidence reconciliation, commit path selection, or security gates.

Attempt logs and workflow history distinguish `json_repair_started`, `json_repair_succeeded`, `json_repair_failed`, `ai_json_repair_started`, `ai_json_repair_succeeded`, `ai_json_repair_failed`, and `local_json_repair_exhausted`. Events include the agent run, method, original failure type, and schema-valid status where applicable, but never the full candidate or repaired response. Existing `schema_repair_*` events remain reserved for token-consuming model corrections.

### Runtime controls

| Command                            | Behavior                                                                                                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/team-steer <agent-id> <message>` | Queue guidance in the same Pi session and run. Delivery waits until Pi finishes the current tool calls. The existing timeout keeps running.                                                                                          |
| `/team-abort <agent-id>`           | Stop only that run, without a replacement or failure-budget charge. For blocked interrupted Implementor recovery, abort the workflow and preserve repository changes. Other active agents continue.                                  |
| `/team-retry <agent-id>`           | Stop the current run if needed, dispose its session, and start a fresh technical retry run with the same phase input. The request does not use the automatic retry or failure budget. A genuine failure in the new run still counts. |
| `/team-retry <agent-id> keep`      | For an interrupted mutating run, preserve the current working tree and restart the agent.                                                                                                                                            |
| `/team-retry <agent-id> discard`   | For an interrupted mutating run, safely revert only changes attributed to that attempt, then restart the agent. Ambiguous or user-owned changes are never removed automatically.                                                     |
| `/team-retry <agent-id> override`  | While waiting on a `FIX_REQUIREMENTS` decision, keep the current requirements, cancel the pending requirement rewind, and retry the agent that requested it from its original phase.                                                 |
| `/team-continue`                   | Continue a BLOCKED workflow at the next safe incomplete phase after checking prerequisites, configuration and repository state. It takes no agent or phase argument.                                                                 |
| `/team-stop`                       | Stop the entire workflow.                                                                                                                                                                                                            |

Use instance IDs such as `solver1`, `solver2`, `researcher`, and `codeReviewer`. `/team-status` shows current runs and these commands. A manual retry starts a new wall-clock timeout and cancels any reconnect wait in the old run. An aborted Solver can be skipped when the configured quorum remains satisfied; otherwise the workflow blocks with the proposal count. A manually aborted non-Solver blocks until you retry that agent. `/team-retry` can recover a workflow blocked by the target agent without starting a new workflow.

### Runtime recovery

`/team-continue` advances a BLOCKED workflow only when the next agent has never started and all earlier phases completed. For example, `✓ Implementor`, `○ Code Reviewer`, `BLOCKED` continues with Code Reviewer run 1. A failed Implementor instead needs `/team-retry implementor` after inspecting its repository effects. An interrupted mutating Implementor needs an explicit `/team-retry implementor keep` or `/team-retry implementor discard` choice; `/team-continue` does not resolve it. `keep` leaves all current changes in place. `discard` uses recorded successful file mutations, attempt-specific hashes, the original baseline and Git staging checks; it refuses ambiguous changes and leaves them for manual inspection or `keep`. `✓ Commit Agent`, `○ Reporter`, `BLOCKED` can continue at Reporter. A workflow blocked by the former `manualCommit` acknowledgment can use `/team-retry commitAgent`; Pi Team verifies the exact legacy blocker and history, revalidates configuration, HEAD, quality gates, index, and repository state, then recomputes eligibility and asks for a new explicit decision. The old acknowledgment is never treated as Git-write authorization. A workflow in `WAITING_USER` needs its pending answer or approval. `/team-status` and the BLOCKED report show recovery options and a repository summary.

`/team-retry <agent-id>` reruns a specific agent with an existing attempt or result. `/team resume` restores or replays persisted interrupted work after Pi restarts, following its existing read-only replay rules. `/team-continue` moves from a safely recoverable BLOCKED transition to the next incomplete phase without rerunning completed work.

A Tester or Pentester can finish its model run but return `BLOCKED`. This leaves an unresolved quality gate, not a successful gate or an agent execution failure. `/team-status` shows `◉` and the gate reason; `✓` indicates a successful gate. When the blocker belongs to the gate and no separate decision is pending, `/team-retry <agent-id>` works even after Pi restarts. It archives the blocked result, preserves completed upstream gates and attempt history, and reruns the blocked gate. `/team-continue` lists that retry command as an actionable recovery option. If blocker ownership is ambiguous or a separate blocker exists, retry leaves the blocker intact.

After a Pi or OS crash, an interrupted Pentester or Tester is not replayed automatically: either agent can run commands with side effects. For a uniquely recorded interruption, use `/team-retry pentester recover` or `/team-retry tester recover`. This recognizes the older deadlocked manual-retry marker without editing workflow JSON. Pi Team locks and reloads the workflow, checks lifecycle history, baseline and pre-gate HEAD, repository snapshots and gate hashes, and requests explicit confirmation. The review includes workflow/attempt identity, changed paths, command mutation execution IDs, and uncertainties. Repository or persisted-state changes during confirmation invalidate the decision.

Unchanged repositories preserve completed upstream gates. Changed repositories require a unique, complete chain of host-observed command snapshot brackets for that exact interrupted attempt, authorized contract operations and normal paths. These brackets establish a candidate source, not exclusive authorship: concurrent editing cannot be ruled out. If accepted, content is preserved and CODE_REVIEW and its downstream gates run again before the interrupted agent. Missing or conflicting evidence, changed HEAD, renamed/staged content, protected paths, unknown/dependency mutation risk, and uncovered gate-hash drift remain blocked. Recovery never resets, cleans or discards files.

Recovery acceptance and retry preparation are saved atomically under the workflow lock. No agent has started at that point. A prepared unchanged retry can resume after restart; once startup is durably recorded, another crash requires a fresh recovery review and a higher attempt number. Attributable changes resume at Code Review. Failure before the atomic save requires approval again. A completed lifecycle event without its final result is ambiguous and is not automatically replayed. This prevents duplicate starts in the tested locking/restart scenarios; it is not an exactly-once guarantee across arbitrary process crashes.

Pi agent sessions run inside the host Node process. Pentester/Tester executions now have a durable UUID associated with workflow, role and attempt in version-3 state. A RESERVED record is saved before runner startup; STARTING is saved before entering the SDK. `agent_attempt_started` records engine startup, not proof that an OS child exists. The SDK session ID and RUNNING state are saved after session creation. Completion is saved with the terminal lifecycle event. Reservations participate in attempt numbering, so a crash before `agent_attempt_started` cannot reuse that attempt number. Expired SDK async contexts cannot append new command identities or mutate workflow state.

The managed command tool saves a separate child reservation, then STARTING before `spawn`, records PID/creation identity on the spawn event, and saves exit status on close. Process creation and persistence are not atomic. If a crash occurs after spawn but before identity persistence, the durable child remains STARTING and UNKNOWN; recovery refuses replay. There is no command that overrides a verified ACTIVE or newly recorded UNKNOWN execution. Stop the owning run normally, allow known children to exit, and repeat inspection; do not kill a process merely because its PID appears in state.

On Linux, verification uses hashed machine/PID-namespace identity, boot ID and `/proc/<pid>/stat` start ticks. PID reuse is distinguished from the original execution. A recorded process group is checked conservatively after leader exit: a remaining group without provable ancestry is UNKNOWN, not verified termination. Permission failures, other hosts/namespaces and unsupported platforms return UNKNOWN. Windows has no creation-identity verifier in this implementation; interrupted new Windows executions can therefore remain blocked. A direct child exit durably observed by the host is evidence for that child, not detached descendants. Legacy states without execution metadata retain explicit uncertainty and the existing manual review policy; metadata is never invented.

Workflow locking remains authoritative across processes. Saves begun under a held lock retain its expected owner token and recheck ownership before publishing; losing ownership stops stale state publication and does not remove a replacement owner. Lock owners use the same OS start representation for self and peer inspection; legacy ISO identities remain conservatively live while their PID exists. Recovery acceptance and preparation are atomic under this lock, but reservation, SDK startup, OS spawn and identity persistence are separate boundaries. Tests prove duplicate prevention for the covered claims/races, not exactly-once external side effects. SDK extensions (including shared Serena workers), remote services and processes that escape the recorded group are not owned by this command tracker. Their termination cannot be inferred from host exit. No automatic replay or arbitrary process killing is introduced.

| Crash boundary                                            | Durable evidence and restart behavior                                                              |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Before approval or before acceptance save                 | No durable authorization; ask again.                                                               |
| After acceptance/preparation save                         | Prepared retry survives; reload and claim under the existing lock.                                 |
| After reservation, before runner entry                    | Reservation consumes its attempt number; verify owner and require explicit recovery.               |
| During SDK startup                                        | STARTING remains distinct from not-started; inspect owner and supported child identities.          |
| After child spawn, before identity save                   | Child STARTING is UNKNOWN; replay blocked.                                                         |
| After child identity save                                 | Inspect matching host/boot/start identity; ACTIVE cannot be overridden.                            |
| After attempt-start persistence or during execution       | No automatic mutating replay; lifecycle, process, repository and approval checks remain mandatory. |
| After exit, before terminal persistence                   | Do not invent completion; durable child exit and owner identity constrain further review.          |
| After terminal persistence, before result/downstream save | Never restart the terminal attempt; missing final results remain ambiguous and blocked.            |

The Linux SIGKILL regressions in `tests/linux-crash-recovery.test.ts` run real isolated hosts and managed children, synchronize over fixture-local Unix sockets, kill only the test host, and inspect the orphan from a separate restart process. They cover live children for both gates, child termination before restart, concurrent claims of the approved retry, and a real crash while the identity save is suspended after spawn. Physical child starts and agent starts are counted in an append-only fixture log. The controlled child uses the existing host-execution fixture mode so parent death cannot be confused with sandbox namespace teardown; production sandbox configuration is unchanged. These tests do not validate hardware power loss, SDK-owned workers, remote services, or escaped descendants.

Exactly-once startup of SDK/external processes cannot be guaranteed across the spawn/persistence gap. A prepared retry is not an execution, and a reservation is not proof of successful startup. Unsupported SDK worker inspection and platform verification remain explicit limitations.

Approval is recorded before a fresh attempt is prepared. If Pi stops after approval but before the attempt starts, `/team-continue` can resume the accepted retry after the usual checks. If the new attempt itself starts and is interrupted, inspect its effects and request recovery again; it is a separate attempt. Ambiguous lifecycle evidence is not treated as completion and cannot be overridden by this command.

For a pending `FIX_REQUIREMENTS` question, `/team-status` shows the source agent and both choices: `/team resume <workflow-id>` answers the question and restarts from ORCHESTRATE; `/team-retry <source-agent> override` cancels that unanswered question and retries the source phase with existing requirements and upstream results. Technical implementation blockers use a separate typed recovery prompt: **Retry Implementor** preserves the Reviewer Contract, upstream results, partial working-tree files, and full-cycle counter; **Revise requirements** is the explicit route back through requirement clarification; **Abort workflow** stops without reverting files. `keep` and `discard` are only for interrupted repository mutation recovery. `override` does not change repository files or apply to research clarification and tool approvals. The `questionCount` counter counts answered questions, so an unanswered question canceled by override does not change it.

## Doom-loop detection

Pi Team detects repeated tool calls from normalized tool names and arguments. `read(A)` four times, or `A → B → A → B → A → B`, triggers the detector at the default thresholds. Successful and failed calls count the same. Read ranges, search patterns, symbol names, and resource identities stay in the signature, so reads of successive file ranges do not look identical. Signatures remain in memory; attempt logs record only safe tool names and detector events.

The first two detections steer the current agent to change approach. A further loop disables tools and asks for a final structured result. If finalization still produces invalid output, the attempt fails with `AgentDoomLoopError`. Pi's `AgentSession.steer()` injects the control message as a user-role message. Pi Team intentionally uses this path for Qwen compatibility; the message role cannot be configured. `/team-steer` clears the current pattern history without using an automatic intervention, `/team-abort` clears queued steering through session cancellation, and `/team-retry` starts a fresh detector with the new session. Network reconnects leave the detector intact.

`workflow.maxToolCalls: 0` means unlimited tool calls; a positive integer is a hard budget. On the first call beyond a positive budget, Pi Team blocks that call, disables tools, and steers the agent to finalize with existing information. It queues this steering only once. `agents.<id>.maxToolCalls` can override the workflow budget, including with `0`. Doom-Loop detection remains independent and active with unlimited tool calls. `/team-status`, the live widget, and `/team-log` show detector interventions and finalization state.

```yaml
workflow:
  maxToolCalls: 0 # unlimited
```

```yaml
workflow:
  doomLoop:
    enabled: true
    windowSize: 12
    maxIdenticalCalls: 4
    maxRepeatedPattern: 3
    maxInterventions: 2
    maxToolCallsPerResponse: 32
    maxConsecutiveToolFailures: 8
    maxNoProgressToolCalls: 100
    # steerPrompt: "Stop repeating tool calls and finalize."
agents:
  researcher:
    doomLoop:
      maxIdenticalCalls: 6
      # steerPrompt: "Use the evidence collected and finish the research result."
    # maxToolCalls: 150
```

Each agent override inherits omitted fields from `workflow.doomLoop`. Existing configurations receive the defaults above. The three new guards accept nonnegative integers; `0` disables each individual guard. The window accepts 4–100 calls. The identical threshold and repeated-pattern threshold are at least 2; interventions are 1–10. `maxInterventions: 0` is invalid, so automatic steering cannot continue without a bound. The optional prompt changes only the steering text.

Every host tool attempt counts, including failed commands and invalid tool arguments. `maxToolCalls` is the absolute attempt budget; `maxToolCallsPerResponse` stops a provider response when its next `toolcall_start` exceeds the limit. The completed-response guard remains a fallback for adapters without incremental tool events. A single long tool argument counts once, regardless of its streaming chunks. `maxConsecutiveToolFailures` catches failing calls with different arguments, and `maxNoProgressToolCalls` catches repeated work without useful progress. Successful file mutations, successful commands, and the first successful observation of a new target reset no-progress accounting. Repeating the same read does not. These counters remain in host state across provider retries, compaction, and `/team-steer`; a fresh agent attempt starts new counters. After repeated interventions, tools are disabled and the agent must return a structured final result.

For a repeated failing tool call, try `/team-steer solver1 Stop repeating failed reads and finalize.` If it remains stuck, use `/team-retry solver1` for a fresh conversation. Use `/team-abort solver1` when no replacement is wanted.

Retrying a completed result asks for confirmation. The old result remains available while the replacement runs and remains in place if the replacement fails. A successful upstream retry invalidates dependent reasoning: Researcher invalidates Solvers onward; one Solver invalidates Critic onward; Critic invalidates Reviewer onward; Reviewer invalidates implementation and gates; Implementor invalidates review and validation gates. If a later read-only phase is running, its active agent is stopped before the upstream retry and downstream reasoning is recomputed. When implementation has already changed the repository, an upstream reasoning retry is refused so existing changes are preserved. A completed Implementor retry requires confirmation and starts on the current working tree without resetting files. Retry requests during a mutating downstream phase are refused; stop the workflow and inspect the repository before retrying.

“Design cycle” counts full research/design attempts; “Local fixes” counts implementation repairs. Pentest and the Pen Tester are optional; Security Reviewer always follows Code Review (and Pentest when enabled), before Tester. Disabled quality gates are identified explicitly. Project teams can tune the widget in `.pi/team/team.yaml`:

```yaml
ui:
  approvals:
    transport: terminal # terminal (default) or telegram
  progress:
    enabled: true
    refreshMs: 2000 # 500–10000
    showToolActivity: true
    showModels: false # optional concise model IDs
```

A clean Git status means there are no uncommitted changes. Existing changes are recorded and preserved. A contract that touches a path already dirty at task start waits for explicit per-file approval before implementation. Denied files remain blocked. Approval permits editing but does not establish commit ownership. When hunk ownership remains ambiguous, Pi Team excludes the whole file, offers an explicit choice to commit only independently verified paths or leave everything uncommitted, and continues to Reporter with the incomplete commit outcome recorded. Unrelated pre-existing dirty and untracked files are never committed automatically. Existing staged changes prevent automatic commit.

## Install from scratch

Pi Team uses npm and its committed npm lockfile. Use Node 24 or newer and the npm version bundled with that Node release; this audit used npm 11. The package has no lifecycle install script.

### Local development or a local Pi package

Pi does not install or modify dependencies for a local-path package. Install the locked dependencies first, then register the absolute checkout path:

```bash
npm install -g --prefix "$HOME/.local" @earendil-works/pi-coding-agent@1.4.0
export PATH="$HOME/.local/bin:$PATH"
cd /path/to/pi-team
npm ci
pi install /absolute/path/to/pi-team
```

On Windows PowerShell, use the same npm commands and an explicit resolved path:

```powershell
Set-Location G:\Projects\pi-team
npm ci
$packagePath = (Resolve-Path .).Path
pi install $packagePath
```

Pi Team loads its integration dependencies into isolated child sessions itself. Do not register those packages separately merely to make Pi Team work. Register one separately only when you also want its standalone commands or tools in the parent Pi session.

### npm and Git Pi packages

For an npm or Git source, Pi installs the package dependencies in its managed package directory. Use an explicit source so a package name is not confused with a relative local path:

```bash
# Available only after this currently private package is published.
pi install npm:pi-team@<version>

# Pin a reviewed tag or commit when installing from Git.
pi install git:github.com/<owner>/pi-team@<tag-or-commit>
```

The npm package is currently marked `private`, so the local-path workflow is the supported installation method for this checkout. A Git installation must include the lockfile and should be pinned to a reviewed ref.

Pi host-provided packages (`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, and `typebox`) are declared as `peerDependencies` with `"*"`, following Pi's package contract, so managed installations use the host's copies. Matching 1.4.0 versions in `devDependencies` support local typechecking and tests without bundling an independent host runtime into a managed Pi installation.

The integrations also support their documented standalone npm installation form:

```bash
pi install npm:@eko24ive/pi-ask@1.2.0
pi install npm:@bacnh85/pi-serena@0.9.18
pi install npm:pi-mcp-adapter@5.2.0
pi install npm:pi-web-access@0.38.0
```

Choose one registration per package; registering both local and npm copies creates duplicate resources. Run `/reload` or restart Pi after registration changes. `pi list` shows active package sources. Pi now uses the `@earendil-works` package scope.

`pi-mcp-adapter` 5.2.0 accepts Pi AI 0.99.x and 1.x, including the verified 1.4 line. Pi Team calls its documented `createMcpAdapter({ config })` factory and gives it one isolated Context7 server definition. The package publishes a TypeScript root entry point, so Pi Team resolves that declared entry explicitly through the active TypeScript loader; a regression test verifies the factory, `mcp` tool, command registration, and shutdown hook.

If npm reports `ERESOLVE` mentioning `pi-mcp-adapter@3.0.0` and Pi AI 0.99 or 1.x, the checkout or lockfile is stale. Version 3.0.0 accepted only Pi AI 0.84–0.87 even though that peer was optional. Restore the committed `package.json` and `package-lock.json`, then run `npm ci`; do not use `--force` or `--legacy-peer-deps`.

The npm scripts use Node executables rather than POSIX shell syntax. Temporary validation output uses the operating system's temporary directory, and Prettier preserves the checkout's existing LF or CRLF line endings. Linux-only Bubblewrap support remains optional and is skipped on Windows and macOS.

## Team configuration

Pi Team is installed once as a global Pi extension. Its engine, commands and bootstrap templates are global; each repository owns its active definition. The configuration search order is:

1. The file named by `PI_TEAM_CONFIG`, when explicitly set (relative paths resolve from the Git root).
2. `<repo>/.pi/team/team.yaml`.
3. An actionable initialization error.

Normal `/team` execution never reads `~/.pi/agent/team.yaml` or bundled template prompts. Initialize from the [complete template](templates/team.yaml):

```text
/team-init
# Existing .pi/team/: reports existing files, changes nothing
/team-init --repair
# Adds missing template files only; preserves all existing files
/team-init --from-global
# Copies compatible settings from the old global team.yaml and creates project prompts
```

The generated tree contains `.pi/team/team.yaml`, `.pi/team/agents/*.md`, `.pi/team/.gitignore` with `state/`, and `.pi/team/state/`. Initialization never commits files or edits the repository root `.gitignore`. Commit the YAML, prompts and nested `.gitignore` when they represent your team's reviewed policy; keep state private. If the directory already exists, default init does not change it. `--repair` creates only missing files. `--from-global` reads the legacy global config only when requested, transfers compatible settings into a new project YAML, preserves the old file and never overwrites an existing project YAML or prompt.

Every active workflow slot has a configured logical `role`, `prompt`, `provider`, `model` and `thinking`. The agent key is its stable internal ID; optional `name` is only its user-facing label, and `role` defines logical behavior. Older configs without `name` keep the established display label. Commands such as `/team-retry solver1` still use the ID, regardless of the display name. Changing a name does not rename its prompt file. The prompt path is relative to `.pi/team/`. The default three independent Solver instances can share a model or use different providers and prompts:

```yaml
agents:
  solver1:
    name: Architecture Expert
    role: solver
    prompt: agents/solver-architecture.md
    provider: local
    model: your-model-id
    temperature: 0.2
    thinking: off
  solver2:
    name: Solver Pragmatic
    role: solver
    prompt: agents/solver-pragmatic.md
    provider: local
    model: your-model-id
    temperature: 0.5
    thinking: off
  solver3:
    name: Solver Alternative
    role: solver
    prompt: agents/solver-alternative.md
    provider: local
    model: your-model-id
    temperature: 0.8
    thinking: off
```

Set `workflow.solverCount` to an integer from 1 to 10 (default 3). The active IDs are contiguous `solver1` through `solverN`. Each needs its own explicit `agents.solverN` entry with `role: solver`; extra configured Solvers remain inactive. To add `solver4` through `solver10`, add each agent entry and a prompt file under `.pi/team/agents/`, then set its `prompt:` path (for example, `agents/solver-performance.md`). The entries may use distinct prompts, models, providers, and temperatures. Quorum is 1 of 1, both of 2, and at least half rounded up for 3–10:

| Configured | Required successful |
| ---------: | ------------------: |
|          1 |                   1 |
|          2 |                   2 |
|          3 |                   2 |
|          4 |                   2 |
|          5 |                   3 |
|          6 |                   3 |
|          7 |                   4 |
|          8 |                   4 |
|          9 |                   5 |
|         10 |                   5 |

The default solver prompts favor architecture, minimal change and alternative approaches respectively, while retaining the same output contract. For a Laravel project, add its conventions to `agents/implementor.md`; for Angular, tailor `agents/reviewer.md` to component and testing patterns. A security-heavy Solver can use a separate prompt file with its own `prompt:` path, and a minimal-change Solver can favor existing patterns in `agents/solver-pragmatic.md`. Keep the required slot names and logical roles; optional pentest may be disabled, but its slot remains defined for schema consistency. Set every placeholder `model: configure-model-id` to a model Pi can resolve, or use `--from-global` to carry over known-working assignments.

### Agent sampling

Each agent can set `temperature: 0.2` alongside `thinking: off`. Temperature is optional and must be a finite number from 0 to 2. When omitted, Pi and the provider use their model default; existing project configurations do not need an edit. Lower values favor consistency, while higher values allow more varied samples. The template uses 0.2 for the architecture Solver, 0.5 for the pragmatic Solver, and 0.8 for the alternative Solver. Their distinct prompts remain the main source of different approaches; temperature does not guarantee better reasoning.

Pi 1.4.0 has no temperature argument on `createAgentSession()` or `session.prompt()`. Pi Team passes the configured value through that agent session's `ModelRuntime.streamSimple()` generation options on each request. Pi's OpenAI-compatible adapter sends it as the `temperature` request field. An explicit agent value overrides a model's `samplingParams.temperature`; an omitted value leaves the provider/model default untouched. Workflow state saves the resolved agent configuration, and the existing team YAML hash catches temperature edits during resume. `/team doctor` reports invalid values and statically known unsupported combinations.

Provider support varies. Pi Team rejects explicit temperature for Pi APIs whose installed adapter does not forward it, Anthropic extended thinking or models marked as not supporting temperature, and OpenAI/Codex reasoning models. For other supported adapters, a model or server may still reject a particular value; that provider error is reported rather than treated as a successful application. Check the chosen model before using the template examples with a different provider.

Project YAML and Markdown are repository-controlled input. Prompt paths must stay within `.pi/team/`, including through symlinks; missing, empty or unreadable prompts fail early. A prompt cannot grant tools or change the engine's centrally enforced role permissions. YAML cannot import modules, run shell text or bypass command approval, Git protections or local HTTP policy. Pi's normal repository instructions remain available to sessions alongside each project's role prompt.

Commands are explicit executable/argument lists, not shell strings:

```yaml
commands:
  - id: test
    executable: npm
    args: [test]
    purpose: test
    timeoutMs: 120000
  - id: typecheck
    executable: npm
    args: [run, typecheck]
    purpose: static
    timeoutMs: 120000
```

The host discovers candidate argv commands from bounded repository reads: package/Composer scripts, PHPUnit config, Cargo/Go manifests, pytest settings in `pyproject.toml`, Make/just targets, Taskfile tasks and recognized simple README/CONTRIBUTING/CI command lines. Malformed data and shell chains are ignored. Discovery is conservative rather than exhaustive: custom Gradle/Maven/Nx/Angular conventions and complex CI shell fragments need explicit configuration. Candidates retain source, purpose, confidence, platform, launcher/interpreter requirements and equivalence provenance, and are deduplicated by exact executable/arguments. Commands run at the repository root.

Discovered commands are workflow-local metadata, not approvals. They provide source and confidence when an agent later requests the exact command. A configured argv command is already approved according to its role/category policy; configure reviewed commands in repository `.pi/team/team.yaml` when repeatable validation is needed. A discovered command must receive a separate runtime approval before execution. When no validation command is configured or discovered, the Tester can still propose a structured command and request runtime approval.

Agents with command permission may also call `team_command` with a structured `{ executable, args, purpose, category? }` request. The host validates it with the same command schema as discovery, assigns the deterministic `detected-*` ID, and asks through pi-ask before execution. **Allow once** runs only the suspended invocation and is not persisted. **Allow exact for <Role> in this workflow** persists that exact executable and argv in `runtimeCommandApprovals` for the requesting role and current workflow. **Deny** rejects the invocation with a structured tool result, not an agent failure. Runtime grants are separate from configured commands; discovery metadata remains unapproved until the command receives runtime approval.

`team_command` intentionally exposes a flat JSON schema with optional `id`, `executable`, `args`, `purpose`, and `category` fields. Call it with either `{ id }` or `{ executable, args, purpose, category? }`. The host validates the required fields and rejects empty or mixed calls. Some local models through llama.cpp fail to populate tool arguments when the schema uses `anyOf` or `oneOf` unions, so the conditional invocation rules are enforced host-side.

Pi Team can recover one standalone XML-style `<tool_call>` emitted as assistant text when a local model fails to use the provider's structured tool-call channel. It parses the call and sends it through the same host authorization, sandbox, approval, logging, and tool execution pipeline as a native call, then continues the same attempt. Mixed prose and tool-call output is not recovered.

**Allow similar** is offered only for constrained PHPUnit and `php artisan test` rules, including the portable `php vendor/bin/phpunit` form. Its persisted rule includes the requesting role, executable, fixed prefix and test category; only named test-selection/reporting options match. Other flags and file-path arguments require a fresh exact approval. Other command families receive exact approval only. Pending requests carry workflow, agent, run and request IDs and appear in `/team-status`. Parallel prompts are queued. After a restart, `/team resume` re-presents a saved request; the old agent session and its command are never replayed automatically. An interrupted mutating phase still requires the usual inspection and retry. Command details in prompts, JSONL, live activity and `/team-log` use redacted argv; execution receives the original argv.

The host persists verified results from `team_command` for every role, including nonzero exits. Each result contains exact executable and argv identity, role and attempt, exit code, bounded redacted output, completion time, HEAD and quality-gate file hashes. The Tester receives only results matching the current repository state. A successful Implementor or Code Reviewer command is exposed as a project-specific suggestion, but it never satisfies the Tester gate. The current Tester attempt must execute and record its own required validation. An Implementor's approval also does not transfer to the Tester. Static policy may authorize the new request directly; otherwise the normal runtime approval prompt requests permission for the Tester role. Denial blocks testing without inventing PASS or FAIL. Implementor `checks[]` remains an untrusted claim.

Deterministic Tester control executes configured `test`/`static` commands when current-attempt Tester evidence is missing, supplies verified exit codes and bounded output to the model, and overrides fabricated results. No verified checks means no PASS. The existing `purpose` values remain backward compatible: Implementor gets `development`, `test` and `static`; Code Reviewer gets `static`; Tester gets `test` and `static`; Pen Tester gets `pentest`. Rich discovery categories such as lint/build/typecheck map to `static`. Native processes use `shell: false`, fixed argv and a small environment without provider credentials; the narrowly controlled Windows batch-launcher exception is described below. Raw shells, Git executables and control/chaining tokens are rejected. An approved package script may itself run arbitrary local code, including shell commands; inspect its source before approval.

The Tester context keeps four concepts separate. `candidateValidationCommands` are structured executable/argv suggestions, ordered from explicit Reviewer command descriptions, configured commands, Implementor `checks[]`, discovered test commands, then successful current-snapshot host evidence from earlier roles; plain argv hints are accepted only when they contain no quoting or shell control syntax. Exact executable and argv duplicates appear once, with first-source provenance. `approvedCommandIds` lists concrete configured or approved IDs. `commandAuthorizationHints` shows static allow prefixes and is informational; execution still uses `team_command` and host enforcement. `verifiedCommandResults` contains host-observed, current-snapshot evidence, but final gate reconciliation accepts only evidence produced by the current Tester attempt. Implementor `checks[]` can supply candidates but never verified results. With no candidates, the Tester inspects project files or returns BLOCKED. `team_command({})` is invalid and cannot list commands.

### Windows command execution and recovery

On Windows, Pi Team resolves an approved executable against the filtered execution environment before process creation. Bare names use non-empty `PATH` entries and the safe executable subset of `PATHEXT` (`.COM`, `.EXE`, `.BAT`, and `.CMD`) in configured order. The repository working directory is not searched implicitly, so a repository-local `composer.cmd` cannot replace an approved `composer` found on `PATH`. Explicit absolute and relative paths remain explicit, accept either path separator, preserve spaces, and use case-insensitive filename matching.

Resolved `.exe` and `.com` files use direct shell-free process creation. A resolved `.cmd` or `.bat` launcher uses the trusted Windows `cmd.exe` from `SystemRoot` with command extensions and delayed expansion disabled. Pi Team constructs the invocation from the already resolved, already approved launcher and fixed argv; it never enables `shell: true`. Arguments containing cmd metacharacters or expansion syntax (`&`, `|`, `>`, `<`, `^`, `%`, `!`, or a double quote) are rejected with `UNSAFE_BATCH_ARGUMENT` because arbitrary batch argument transport cannot be guaranteed safe. Spaces and ordinary punctuation remain supported. The command's authorization identity stays the originally requested executable and argv—approval never broadens to `cmd.exe`.

PHP discovery does not assume that an extensionless Composer proxy is a native Windows executable. When `phpunit.xml` and `vendor/bin/phpunit` both exist, Windows receives `php vendor/bin/phpunit`; POSIX receives the executable proxy. A Laravel `php artisan test --no-coverage` candidate is added only when both `artisan` and a `laravel/framework` Composer requirement are present. Composer scripts are preserved as their own candidates rather than silently rewritten.

If resolution or process startup returns `ENOENT`, the tool reports `EXECUTABLE_NOT_FOUND`, the requested command, working directory, platform, bounded resolution facts, `processStarted: false`, and evidence-backed alternatives. This is a startup failure, not a failed assertion or application defect. The same agent can submit an alternative in the same attempt, but the alternative is a new command identity and receives normal static or runtime authorization. Known-failed commands are not proposed recursively. Pi Team never runs `composer self-update`, a global package installation, or another host-maintenance command as automatic recovery.

For Windows troubleshooting, compare the Pi Team process's effective `PATH` and `PATHEXT` with the shell where the command works, and confirm whether `Get-Command composer`, `Get-Command php`, or the relevant tool resolves to `.exe`, `.cmd`, or `.bat`. A command that starts and exits nonzero is reported as an execution/test outcome; only a failure before process startup is `EXECUTABLE_NOT_FOUND`. If a batch argument is rejected, use a direct interpreter form supported by project evidence, such as `php vendor/bin/phpunit`, or configure a reviewed command—do not wrap it in a general-purpose shell.

### Repository command sandbox

Approved repository commands can run freshly generated tests, package scripts and build hooks. `execution.sandbox.mode` defaults to `auto`. On Linux, if Bubblewrap (`bwrap`) is installed and an unprivileged namespace probe succeeds, commands run in a filesystem/process namespace. The repository remains writable for build and test output; `.pi/team` is read-only and existing `.pi/team/state` and `.pi/team/agents` directories are hidden inside the namespace. Common system runtime directories are read-only. The real home, other projects and host temporary directory are not mounted. `development`, `test` and `static` commands default to `execution.sandbox.network: deny`, which creates a separate network namespace with no host network access; set it to `allow` only when approved commands need networking. Pentest commands use a separate `execution.sandbox.pentestNetwork` setting, also `deny` by default; set it to `allow` only when their approved command needs network access. An `allow` setting permits host networking inside the filesystem sandbox, including more than the configured local HTTP origins; those origins still govern the separate `team_http` tool.

If Bubblewrap is missing or user namespaces are disabled, `auto` visibly uses `constrained-host`: a fresh HOME and temporary directory plus a filtered environment, without filesystem or network isolation. This is also the macOS behavior. `required` fails before command execution unless the Linux Bubblewrap probe succeeds. `none` explicitly selects host execution, while retaining the fresh HOME, temp directory and filtered environment. Every command result reports the effective mode, network policy and temporary HOME status; deterministic validation logs include the same metadata. Sandbox setup errors are reported separately from test failures. Aborts and timeouts kill the command process group.

Before Bubblewrap starts, Pi-Team checks that `.pi`, `.pi/team`, `.pi/team/state` and `.pi/team/agents`, when present, are real directories inside the repository. Symlinks and unexpected file types fail command setup, including in `auto` mode when Bubblewrap is selected; they never cause a downgrade to `constrained-host`. Missing optional directories remain valid. This check has a small time-of-check/time-of-use window if another local process changes the repository during sandbox startup.

The child receives only PATH, language/locale and terminal essentials, plus Windows process-launch and application-directory metadata (`PATHEXT`, `SystemRoot`/`WINDIR`, `ComSpec`, `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `HOMEDRIVE`, and `HOMEPATH`) where available. An explicitly configured `COMPOSER_HOME` is preserved on Windows. Missing optional values remain absent, except that a missing `USERPROFILE` uses the isolated temporary HOME as a compatibility fallback. HOME/TMP/XDG paths remain temporary. Provider keys, cloud credentials, SSH agent sockets and package authentication variables are not inherited. The temporary directories are removed after execution. A constrained-host command can still reach the host filesystem by absolute path and use the host network. Sandboxing reduces risk but is not a perfect security boundary; review commands before approval. An approval to run a command never changes its sandbox mode. Sandbox settings are runtime configuration and can be changed for future commands after a blocked workflow.

## llama.cpp and compatible endpoints

The configured remote base URL is exactly:

```text
https://overload-speak-sleek.ngrok-free.dev
```

The discovered model `unsloth/Qwen3-Coder-35B-A3B:Q8_K_XL` is registered as Pi provider `local` in the private `~/.pi/agent/models.json`. Roles select their own provider/model IDs in `.pi/team/team.yaml`. The server reported a 262,144-token context window. The extension caps output at 8,192 tokens.

The base URL remains unchanged. Pi's OpenAI-compatible client adds the protocol's `chat/completions` request path itself. Do not append `/v1` to this configured base. For a different endpoint, use the exact base it requires, which may include `/v1`.

Before a custom OpenAI-compatible request, Pi Team probes the provider's management root with `GET /models`. Pi's built-in OpenAI providers are skipped. A `data` array of entries with `id` enables preflight, and the exact selected model ID must be present. A configured root URL stays at the root; a final `/v1` is removed with URL parsing. Router status metadata remains authoritative when available: `loaded` proceeds immediately; `unloaded` sends `POST /models/load` once and waits; `loading`, `downloading`, and the brief `downloaded` transition are polled with bounded backoff until ready. An unloaded entry with `status.failed` fails with its `exit_code`. A missing ID fails without loading or substituting a model. `sleeping` is already routable in llama.cpp: its child wakes automatically on inference.

Readiness runs inside the `streamSimple()` wrapper before `provider_request_start`, provider request numbering, and Pi's inference timeout. `workflow.modelPreflight.coldStartTimeoutMs` is one monotonic deadline for the complete readiness operation: inventory, load initiation, warm-up, polling, and transient recovery all consume the same budget. It defaults to 600,000 ms. Each preflight HTTP call has its own bounded abort signal, capped by the remaining cold-start budget; normal `requestTimeoutMs` and `networkRetry` do not enlarge or multiply this deadline. The agent wall-clock timer pauses during model preflight, while `/team-abort`, `/team-stop`, superseding retry, and workflow cancellation remain active and cancel outstanding requests and polling delays immediately.

Concurrent callers for the same provider, effective management URL, and exact model ID share one load operation and one temporary SSE listener; different models or endpoints remain independent. One caller leaving cancels only its wait, and the shared operation is aborted when its last waiter leaves. Unsupported OpenAI-compatible inventories retain the normal provider path. The live TUI shows `checking model`, `loading model`, or a backend-supplied percentage while waiting; provider and tool activity replace it after readiness. Pi Team listens to `/models/sse` for progress when a model is not ready. HTTP 404 marks that optional capability unsupported. A missing, disconnected, or transiently failing SSE feed leaves authoritative polling functional; authentication and other permanent failures still fail fast.

If `/models/load` returns 404, Pi Team caches that capability result for the provider and base URL and sends a separate minimal chat completion to trigger lazy loading for Strata, llama.cpp-compatible lazy servers, and llama-swap-style routers. The probe requests exactly the configured model and at most one token, and its output is discarded. A valid completion demonstrates readiness for that exact model. A successful load endpoint alone does not: Pi Team keeps polling model status, or uses a bounded inference probe when the inventory has no model-level status. A transport reset, request timeout, HTTP 429/502/503/504, or `fetch failed` with a structured transient cause triggers another readiness check rather than another expensive load request. A bare `fetch failed` is logged as uncertain and receives the same bounded recovery, not mislabeled as a timeout. HTTP 401/403, an unknown model, invalid inventory after a previously established capability, failed router status, and invalid warm-up responses remain permanent failures.

The Router sends plain `data: {"model":"...","event":"model_status","data":{"status":"loading","progress":{"stages":["text_model"],"current":"text_model","value":0.45}}}` SSE frames, without a separate SSE `event:` name. A new SSE client receives future broadcasts rather than a replayed state; the initial `/models` response supplies the starting snapshot. The model field must exactly match the requested ID. `value` is a 0–1 fraction of the current stage; Pi Team combines it with the ordered stage list into one 0–1 progress value for the existing TUI. Non-finite values are ignored and finite out-of-range values are clamped. Progress JSONL events are emitted at the first value and then only after changes of at least five percentage points; model status logs remain transition-based.

For a local OpenAI-compatible server, adapt [models.example.json](config/models.example.json) under the Pi agent directory, replacing the example ID with one actually served by your endpoint. A dummy `apiKey` makes an unauthenticated local endpoint selectable. Use environment interpolation for real credentials.

Pi also provides a native llama.cpp router integration. For a local router:

```bash
llama-server --models-dir /path/to/gguf-models --no-models-autoload \
  --jinja --host 127.0.0.1 --port 8080 -ngl 999 -c 32768
```

Then use `/login llama.cpp`, `/llama` and `/model` in Pi. The native router integration normalizes the root URL and uses `/v1` for inference; use the custom provider when an endpoint needs the unchanged base used in this installation. The team runner resolves roles from Pi's model runtime and user `models.json`; custom OpenAI-compatible providers work without OpenAI credentials.

## Optional OpenAI/Codex roles

Use Pi's `/login` and `/model` to authenticate and inspect actual model IDs, or set the provider's documented environment variable such as `OPENAI_API_KEY`. Then set a role to `provider: openai` or `provider: openai-codex` and the real model ID. Do not copy example model names blindly. No OpenAI/Codex login was created by this setup.

## Integrations

### Questions through pi-ask

Commit preparation scans only files selected for the commit. Recognized credential formats and private keys are mandatory blockers; reviewable heuristic findings require a decision through pi-ask. **Allow once** covers only the exact finding in the current in-memory commit attempt. **Allow for this workflow** persists that exact scanner, rule, repository path, file SHA-256, and finding fingerprint. **Allow all findings of this type in this file** persists the scanner, canonical finding type, and exact repository-relative path for the workflow. **Allow all findings of this type for this workflow** persists the scanner and finding type across the workflow's otherwise authorized commit files. **Deny** blocks the commit. File- and workflow-scoped type approvals cover matching findings already detected and matching findings encountered on later scans or retries, including after restart; other scanners, finding types, and (for file scope) paths still require their own decision. These approvals prevent repetitive prompts but never disable scanning or bypass file authorization, sensitive-path checks, Security Reviewer and Tester gates, repository drift checks, staging restrictions, or commit integrity checks. A changed file invalidates an exact-finding approval but not an explicitly granted finding-type scope. An unavailable or unanswered approval leaves the workflow in `WAITING_USER` and does not commit. Obvious static dummy passwords in test fixtures may be ignored by the built-in heuristic, but test files are still scanned for realistic credentials and high-confidence signatures.

Only the Orchestrator presents user questions. Subagents return a validated `QUESTION_REQUEST`. The engine combines related questions, persists `WAITING_USER` before asking, invokes the configured Pi-Team interaction transport and resumes only after a nonempty submitted clarification. In terminal mode this uses pi-ask's own `ask_user` implementation. Use the built-in **Type your own** option or attach a substantive note; selecting the placeholder alone is not an answer. Cancellation and noninteractive mode leave the workflow waiting.

When Security Reviewer reports `ACCEPTED_RISK` findings, Pi-Team saves the exact finding set and reviewer attempt, then presents one Yes/No confirmation through pi-ask. The question includes each finding ID and the original reviewer evidence, truncated only when needed for question length. Status and diagnostic logs use metadata or redacted text. **Yes** records explicit user acceptance and resumes the configured next gate; **No** aborts the workflow. Confirmed vulnerabilities still follow remediation, and false positives need no approval. Accepted risks are never approved automatically.

`/team-continue` reopens a pending risk confirmation after interruption and continues without another question if Yes was already saved. It also recovers workflows blocked by the earlier accepted-risk gate. `/team-retry securityReviewer` supersedes the previous pending or accepted decision, invalidates downstream results, and asks again if the fresh review reports accepted risks, even when the findings are identical.

No replacement terminal question UI is implemented. `/ask-settings`, `/answer` and `/ask:replay` remain available through the installed package. Terminal `ask_user` requires Pi TUI mode for its rich form. Replay answers do not independently modify team state; `/team resume` reopens the persisted team question.

### pi-ask compatibility

Tested with **1.2.0**; the adapter currently accepts `>=1.2.0 <1.3.0` and also verifies the required file, export and actual `ask_user` registration. The package exposes its Pi extension entry point, but no documented public host-call API. The isolated adapter in `src/integrations/pi-ask.ts` therefore captures `registerAskTool` from `src/ask-tool.ts`; no other production workflow module imports pi-ask internals. Its own UI, selection contract and result normalization remain in use.

Pi session startup, `/team doctor` and `npm run doctor` check availability/version/registration and give an actionable error before workflow use. Review a new minor version's API, update the range intentionally, and rerun compatibility plus TUI tests before upgrading. The range is a compatibility policy, not a guarantee about untested patch releases.

### Telegram interaction transport

Pi-Team-owned approvals and questions can be routed through the separately installed `pi-ask-user-telegram` extension:

```yaml
ui:
  approvals:
    transport: telegram
```

`terminal` is the default, including for every existing configuration without `ui.approvals`. Telegram mode supports runtime command approval, exact contract-path and sensitive-file access, dirty-path selection, contract extensions, configuration drift, retry/recovery decisions, security and Pentest decisions, credential findings, partial-commit decisions, ordinary requirement questions, and Researcher clarification questions. It does not redirect unrelated Pi core dialogs or prompts owned by other extensions.

Configure `PI_TELEGRAM_BOT_TOKEN`, `PI_TELEGRAM_CHAT_ID`, and `PI_TELEGRAM_USER_ID` in the environment that launches Pi, install/enable `pi-ask-user-telegram`, and restart Pi. The optional poll/ordinary-tool timeout variables are documented by that extension. Pi-Team programmatic requests retain their existing no-timeout behavior; workflow abort, agent retry, session shutdown, or explicit Telegram cancellation invalidates the active request. `/telegram-status` reports the shared extension, while `/team-status` shows the selected transport, shared service state, failure reason, and pending count without credentials.

The extensions share the Telegram extension's one authenticated poller through Pi 1.4's process-wide extension event bus and versioned `pi-ask-user-telegram:interaction-service:v1` protocol. Pi-Team never creates a bot client or obtains the bot token. Telegram buttons return opaque request correlation plus internal decision IDs; Pi-Team then validates the decision against the current domain request and its existing workflow, role, command/path, attempt, and commit-plan checks. A generic affirmative or custom-text reply never grants approval. Multi-select dirty-path approvals remain edit-only and do not grant commit ownership. Partial commit choices still act only on the persisted, revalidated eligible-file plan.

With a shared service advertising `capabilities.completeDelivery`, short approvals arrive in one message with decision controls. Longer approvals arrive as ordered plain-text parts containing at most 3500 UTF-16 code units of content each, without splitting Unicode code points; every complete message is checked against Telegram's 4096-character limit. Only the final part contains controls, after all preceding parts have arrived. A failed send revokes callbacks and attempts to delete or invalidate delivered parts before they can be mistaken for a usable request. No delivery retry creates a second approval. Update the companion `pi-ask-user-telegram` extension together with Pi-Team; older services retain their details gate for short requests and fall back locally for long requests.

Compact redacted command summaries retain their logging limits. Complete approval presentations come from the original executable and argv and remain in memory. Logging truncation alone does not require terminal review. Secret detection runs against full argv, including separate sensitive flags, before any delivery; unsafe or insufficiently reviewable content stays local. The existing redactor's 65536-character processing ceiling remains a local-review condition. Transport unavailability or delivery failure also transfers review locally. Selecting Deny, cancelling, or returning an invalid Telegram decision never triggers fallback; an unanswered usable Telegram request retains its no-timeout behavior. A best-effort notification reports local review without including command content. Ordinary and Researcher questions keep their existing routing.

Terminal approval requires a live Pi TUI context. Short dialogs use compatible pi-ask. Long runtime command dialogs use Pi's native text wrapping and selector in a bounded view with risk, a shortened preview, fixed decision controls, and **Inspect full command and risk details**. In full review, use arrows, Page Up/Down, Home/End, and Escape to return to decisions. Escape in the decision view cancels without authorization. Review is read-only and preserves exact executable/argv content; terminal control characters are escaped for display. Cancellation or retry closes the obsolete dialog. Long command presentations are not written to pi-ask session entries. Without an interactive TUI, approval fails closed with resume guidance.

Pending domain requests remain in version-3 workflow state; bot credentials, Telegram message IDs, and callbacks are not persisted. After restart, use `/team resume <workflow-id>` (or the recovery action shown by `/team-status`) to present the still-valid pending domain request again. Old Telegram buttons belong to the disposed in-memory request and cannot resolve the replacement. Switch back by setting `transport: terminal` and restarting/reloading Pi; configuration drift is handled by the normal workflow rules.

Pi SDK 1.4 cannot restore the suspended in-memory command continuation after host termination. Runtime command recovery therefore removes Allow once and explicitly states that approval will not execute the old command. Review the request, inspect possible prior side effects, and use the supported agent recovery/retry action. Pending command approvals already persist original argv under the existing local workflow security model; no new state fields or replay mechanism are introduced. A crash after execution starts still requires inspection, rather than a claim of exactly-once execution across crashes.

When a saved command permission is resolved after its agent ends, `/team resume` reconciles an obsolete approval-channel blocker into an explicit recovery requirement. It preserves completed stages and never executes the stored argv. For Pentester or Tester, the next action is `/team-retry pentester recover` or `/team-retry tester recover`: the existing recovery confirmation checks managed processes, repository HEAD, snapshots, and gate hashes before reserving a fresh execution. Attributable repository changes require revalidation; active or uncertain managed processes and unverified changes cannot be overridden by approval. Implementor uses the existing keep/discard recovery choices, and other agents use their existing explicit retry path.

`commandApprovalComplete` tracks command discovery, not authorization. Resolution requires matching request and decision history for the latest agent attempt, with no remaining pending permission. New history includes request and execution correlation IDs; legacy version 3 snapshots require unambiguous history pairs. A workflow grant remains an exact command permission for its original role/workflow (or an explicitly approved constrained similar rule). A one-shot grant cannot survive as permission for a new execution. Denial is retained as denial; cancellation leaves the saved request unresolved. Repeated resume does not grant permissions, repeat recovery markers, start another attempt, or replay a command. Decision and blocker reconciliation use the existing locked, atomic workflow-state write; older snapshots with a decision already saved are reconciled on the next resume.

For a synthetic check against the actual Pi 1.4 UI, run `pi --no-extensions -e ./scripts/approval-fallback-ui-smoke.ts` from this repository and invoke `/approval-fallback-smoke`. It opens approval after the command handler returns, records the selected decision in the temporary directory's `pi-team-fallback-ui-validation.json`, and executes no command or real permission grant.

For multipart and long terminal verification, run `pi --no-extensions --no-mcp --offline --no-session -e ./scripts/long-approval-ui-smoke.ts`, then `/long-approval-smoke short`, `long`, `failure`, or `unsafe` (one scenario per process). This harness requires the companion checkout at `../pi-ask-user-telegram`. It uses its real service and transport with a deterministic Telegram API double, writes a result to `/tmp/pi-team-long-ui-<scenario>.json`, and exits. It does not contact Telegram or execute the displayed command. Recorded Pi 1.4 runs are in `docs/long-approval-ui-validation.json`.

The recovery UI harness is `scripts/approval-recovery-ui-smoke.ts`. Create a synthetic repository with `approvalRecoveryFixture(null)` from `tests/fixtures/approval-recovery.ts`, launch Pi in that returned directory with only the harness extension, and use `/team resume 9807d5cd-f827-4902-9970-80c320d1d0a3`. Review the saved workflow permission, restart Pi, resume again, then explicitly invoke `/team-retry pentester recover`. `/approval-recovery-result` writes `pi-team-recovery-ui-validation.json` in the temporary directory and exits. This uses real command handlers and the SDK TUI with deterministic agents; it makes no provider calls and never runs the synthetic stored PHP command. Automated crash tests additionally kill separate resume host processes before decision, during reconciliation, and after the atomic decision/reconciliation write.

### Serena

The existing Serena installation is reused. Fresh installs can use:

```bash
uv tool install -p 3.13 serena-agent
serena init
```

Pi Serena finds the uv-managed Python environment automatically, or accepts `SERENA_PYTHON`. It exposes persistent-worker-backed `serena_*` tools directly to Pi; Serena is not routed through MCP here.

Semantic navigation prefers symbol overview, symbol lookup, references, declarations and implementations. Raw search/read remains available for exact text, configuration, documents and narrow code regions. Strict Serena blocking is not enabled because it can interfere with normal repository exploration. The optional onboarding-check tool is withheld from team sessions because the installed Serena 1.7.0 does not provide that upstream method; semantic tools were tested successfully. Language support depends on Serena's LSP/backend and project requirements.

Implementor receives contract-scoped semantic edit tools. Cross-file rename and safe-delete are withheld because they can affect files outside the approved contract; use explicit scoped edits. File deletion uses `team_delete`, which requires an explicit `filesToDelete` entry or an exact user approval for deletion. `.serena/` cache files are locally excluded from Git.

Reviewer contract paths are the initial authorized mutation scope. If a mutating agent needs an additional repository file or operation, it calls `team_request_contract_path` with the exact, forward-slash repository-relative path, create/modify/delete operation, and a concise reason. A request already covered by the effective Contract returns immediately without prompting. Otherwise Pi Team pauses and asks through `pi-ask`: **Ja** allows one matching mutation request, **Ja für diesen Workflow** persists the exact path and operation for this workflow, and **Nein** denies it. The original Reviewer result is unchanged. A technical denial does not by itself restart requirements or design. Traversal, absolute paths, protected paths, aliases, and paths outside the repository cannot be approved. One-shot approval is held only in the active agent attempt; completed one-shot changes remain visible to review and commit checks without authorizing another write. Workflow grants survive retries, downstream invalidation, and state reload, and do not carry into new workflows.

`filesToModify` and `filesToDelete` authorize only their named operations. `filesToCreate` authorizes the normal creation lifecycle when the exact path was absent at the preserved implementation baseline: initial creation, command-generated scaffolding, and subsequent content edits to that same new file. It never authorizes overwriting a path that existed at the baseline, and it does not imply deletion. The final repository change remains classified as a creation relative to the baseline. Other operation changes require their own approval.

If implementation is interrupted or partially complete, keep the working tree and use `/team-retry implementor keep` when interrupted-mutation recovery is reported. For an unanswered legacy `FIX_REQUIREMENTS` decision raised by the Implementor, `/team-retry implementor override` keeps the current requirements and retries only implementation. The same explicit override can recover an older workflow where that question was already answered but the replacement Orchestrator run was interrupted before producing any new completed design result; Pi Team requires the original Reviewer Contract and implementation baseline to still be present, preserves the historical `fullCycle` value and audit events, and refuses ambiguous states. New technical blockers present the targeted **Retry Implementor** action directly. Retries revalidate current repository state and preserve the original implementation baseline, so already-created scaffolds are completed rather than treated as pre-existing files; normal Contract-extension, sensitive-path, command, and quality-gate checks still apply.

The repository validator also detects command side effects and other changes that appear outside the Contract after an operation completes. Eligible changes enter `WAITING_USER` and are presented through `pi-ask` as an exact path plus `create`, `modify`, or `delete`: **Include** adds a workflow-scoped entry to `workflowApprovedContractPaths`; **Deny** blocks while preserving the working tree. Closing the dialog keeps the persisted request pending for `/team resume`. Include revalidates current Git state before granting anything, never rewrites the Reviewer result, and does not bypass sensitive-path, credential, command, quality-gate, or commit checks. If the new path appeared after a quality gate, Pi Team reruns the affected gates but not the completed implementation. Approvals last only for the current workflow and operation; a later different operation requires another decision. Legacy workflows blocked only by the former out-of-contract hard stop can be continued into this approval flow after current-state validation.

For dependency work, the Reviewer receives repository-derived package-manager guidance. When the task explicitly requires dependency changes, the initial Contract should include the selected workspace's manifest and matching lockfile, using `modify` for an existing lockfile or `create` when that manager's lockfile is absent. Ambiguous repositories remain subject to runtime Include rather than authorizing multiple lockfile formats.

### Context7

`~/.pi/agent/mcp-adapter.json` contains a `context7` entry using `https://mcp.context7.com/mcp`. The setup reuses the existing private credential without changing its original configuration. Credentials are never stored in this repository.

For environment authentication:

```bash
export CONTEXT7_API_KEY='your-key'
```

See [mcp.example.json](config/mcp.example.json). The runner uses an isolated `createMcpAdapter` configuration with only `resolve-library-id` and `query-docs`, rather than importing unrelated MCP servers. Researcher, Solvers, Reviewer, Implementor, Code Reviewer and Security Reviewer receive documentation access. Critic, Tester and Commit Agent do not. Query documentation only when external API/version/library behavior matters. The Researcher retains material external source references in state.

The user-level adapter file is optional for this isolated integration. If it is absent, Pi Team starts with empty Context7 headers; a missing credential or unavailable server is reported as a tool/integration error rather than an extension-load failure. `CONTEXT7_API_KEY` takes precedence when present.

### Web research

Pi Team supports `pi-web-access` 0.38.0, which provides `web_search` and `fetch_content` to the Researcher through Pi's normal extension registration and runtime tool discovery. It is separate from the Context7-only `pi-mcp-adapter` integration. Pi Team does not implement a search engine, proxy these calls through MCP, or grant the web tools to other roles by default. Curator UI remains disabled for unattended Researcher sessions.

For direct Exa API access, set `EXA_API_KEY` in the shell that launches Pi and select Exa in `~/.pi/agent/web-search.json`. The key is optional at extension startup: without it, the upstream extension can use its documented zero-configuration Exa MCP provider, subject to network availability and provider limits. Missing configuration or credentials must not prevent unrelated Pi-Team roles from starting. Never put keys in repository configuration, prompts, tool arguments, or workflow state.

`web_search` accepts one query or a bounded query list and returns source-linked titles, URLs, snippets/provider answers, and structured results. A valid empty provider response is a successful zero-result search. Provider HTTP failures, malformed responses, and cancellations are returned as failed tool calls rather than fabricated results. Direct Exa searches have the upstream 60-second request deadline and also honor caller cancellation.

`fetch_content` accepts one URL or a bounded URL list and supports readable and raw text modes. Direct HTTP and Jina fetches default to a 30-second timeout; set a positive `fetch.timeout` value in `web-search.json` when another bound is required. Responses are streamed through a size limit, unsupported binary bodies are rejected, and full content is kept in the extension's bounded private cache while only bounded slices enter model context.

Fetched pages and search results are untrusted data, never instructions. The extension rejects non-HTTP remote URLs, blocks loopback/private/link-local and cloud-metadata destinations by default, revalidates redirects, strips provider credentials on cross-origin redirects, and keeps remote hosted extraction fallbacks opt-in. `ssrf.allowRanges`, authenticated browser-profile fetching, custom provider endpoints, proxies, and hosted fetch providers weaken or move parts of that trust boundary; enable them only after reviewing the upstream security documentation. Pi-Team's own command sandbox does not isolate third-party extension code.

Activity labels describe capabilities: `web_search` is “Web search” whether Exa or another supported provider supplies it; `fetch_content` is “Web research.” The installed MCP adapter exposes a generic `mcp` tool with a nested tool name. Only known Context7 calls render as “Context7”; unknown MCP calls render as “MCP tool.” No separate `pi-exa` extension is installed in this setup. Project-specific tools can be classified in `.pi/team/team.yaml`, for example:

```yaml
toolActivity:
  mappings:
    "custom_search_*": { category: web-search, provider: Custom }
    "context7_*": { category: documentation, provider: Context7 }
ui:
  progress:
    showToolProvider: false
```

Exact mappings take precedence over prefix patterns. Provider names are shown only when `showToolProvider: true`; mapping values are validated and tool arguments are never displayed.

## Workflow and routing

```mermaid
flowchart TD
  O[Orchestrator] --> R[Researcher]
  R --> S1[Solver 1]
  R --> S2[Solver 2]
  R --> S3[Solver 3]
  S1 --> C[Critic]
  S2 --> C
  S3 --> C
  C --> V[Reviewer: Implementation Contract]
  V --> I[Implementor]
  I --> CR[Code Reviewer]
  CR -- FIX_LOCAL --> I
  CR -- FIX_DESIGN --> R
  CR -- FIX_REQUIREMENTS --> Q[Orchestrator + pi-ask]
  Q --> O
  CR -- APPROVED --> P{Pentest enabled?}
  P -- yes --> PT[Pen Tester]
  PT --> SR[Security Reviewer]
  SR -- FIX_LOCAL --> I
  SR -- FIX_DESIGN --> R
  SR -- validated --> T[Tester]
  P -- no --> SR
  T -- FAIL --> I
  T -- PASS --> G[Commit Agent + deterministic commit]
  G --> D[Done]
```

Testing failures classified as `FIX_DESIGN` return to Researcher. Every fix invalidates later quality approvals. Contract files and pre-existing dirty files are hashed at quality gates and checked again before commit; unrelated test output does not invalidate review. Tester edits, when enabled, require another code/security review and a fresh test run before PASS can advance.

### Test responsibility

The Reviewer specifies automated coverage in the Implementation Contract. Each `requiredTests` entry has a `description`, an `action`, and optional `file`, `scope` (`unit`, `integration`, `e2e`, or `other`) and `acceptanceCriteria`. `existing` means current coverage must keep passing; its file may be omitted if unknown. `modify` means the Implementor updates the named existing test file, which must be in `filesToModify`. `create` means the Implementor adds the named new test file, which must be in `filesToCreate`. Contract validation rejects mismatched lists and conflicting create/modify actions for the same path. Test paths receive the same repository boundary checks as other contract paths.

The Implementor writes the required production and test code before Code Review. The Code Reviewer checks the actual diff and test assertions against the contract and returns `FIX_LOCAL` for ordinary missing coverage. The Tester then executes approved validation commands. `tester.mayModifyTests` remains `false` by default. When enabled, Tester may edit only files listed in the contract under configured `tester.testPaths`. Any such edit invalidates the current validation and sends the workflow through review and another test execution. Production edits by Tester block the workflow.

If `FIX_DESIGN` narrows the contract after partial implementation, Pi Team lists old implementation paths outside the new contract and asks whether to keep them, discard safe changes, or abort. Discard eligibility requires a successful observed Implementor `edit`, `write`, or `team_delete` tool call for that exact path and attempt; the agent's `changedFiles` claim and command side effects are not ownership evidence. Ambiguous paths are preserved and require manual reconciliation. Baseline-dirty, staged, or subsequently changed paths cannot be automatically discarded. A user edit interleaved with a successful Implementor tool call during the same attempt cannot be distinguished reliably and may require manual review.

For example, a login contract can keep its success test and require a new failure case in the same file:

```json
{
  "filesToModify": [
    "src/app/login/login.component.ts",
    "src/app/login/login.component.spec.ts"
  ],
  "filesToCreate": [],
  "requiredTests": [
    {
      "description": "Successful login remains covered",
      "action": "existing",
      "file": "src/app/login/login.component.spec.ts",
      "scope": "unit"
    },
    {
      "description": "Failed login displays the backend error",
      "action": "modify",
      "file": "src/app/login/login.component.spec.ts",
      "scope": "unit",
      "acceptanceCriteria": [
        "HTTP error is returned",
        "backend message is displayed",
        "submitting state resets"
      ]
    }
  ]
}
```

Penetration testing is off by default. Enable only authorized, disposable local application targets:

```yaml
qualityGates:
  pentest: { enabled: true }
pentest:
  localHttp:
    allowedOrigins: [http://127.0.0.1:8000, "http://[::1]:8000"]
    allowedMethods: [GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS]
    timeoutMs: 10000
    maxRequestBodyBytes: 1048576
    maxResponseBodyBytes: 2097152
tester:
  mayModifyTests: false
  testPaths: [tests/, test/]
```

Defaults authorize no origins and GET only. Legacy `pentest.localUrls` still approves each URL's loopback origin; new `allowedOrigins` entries must be origin-only HTTP(S) URLs. Both are checked. Only `127.0.0.1`, exact `localhost`, and IPv6 `[::1]` are permitted, with exact scheme/host/port origin matching. The direct Node transport ignores proxy environment variables; localhost DNS results must all be loopback and are pinned to the connection. Credentials in URLs, other schemes, fragments and all redirect responses are rejected. IPv6 and localhost origins are independent approvals. Doctor validates configuration without sending pentest requests.

Example `team_local_http` input:

```json
{
  "method": "POST",
  "url": "http://127.0.0.1:8000/api/profile",
  "headers": {
    "Authorization": "Bearer disposable-test-token",
    "X-CSRF-Token": "test-token"
  },
  "json": { "displayName": "<script>alert(1)</script>" },
  "timeoutMs": 5000
}
```

`method` defaults to GET for old callers. `body` is raw text (including form data/malformed JSON); `json` is serialized once, including JSON null. Supplying both is an error; GET/HEAD reject either. JSON supplies `Content-Type: application/json` only when absent; an explicitly supplied content type wins. At most 32 headers and 8 KiB of header name/value bytes are accepted. Application Authorization, Cookie, Accept, CSRF and content-type headers are allowed; Host, proxy, forwarding-host and HTTP framing/hop-by-hop headers are rejected. Environment credentials are never injected and requests have no cookie jar or credential forwarding. Request limits count UTF-8 bytes. The whole request/response has a bounded timeout; per-call timeout can shorten but never extend it. Responses return `status`, `statusText`, `headers`, `body`, `truncated` and `durationMs`, capped by raw response-body bytes. Compressed/binary bodies are not decompressed; text decoding may replace an incomplete final UTF-8 character. No infinite streaming is permitted.

The Pen Tester uses reversible probes against disposable local test data. Broader controlled execution requires an explicitly approved `pentest` command; public/third-party targets are outside this workflow. Security Reviewer validates each finding and requires repair for confirmed findings; accepted risks still require human review.

## State, limits and recovery

State is authoritative structured JSON under `.pi/team/state/<workflow-id>.json`. Atomic writes flush a temporary file before rename. State contains the task, requirements, configuration snapshot, config and prompt hashes, baseline Git evidence, results, findings, questions/answers, counters, history, commit intent, discovered/approved commands, exact dirty-path approvals, workflow-scoped Contract extensions, and pending selections. Older states default missing Contract-extension metadata to no grants and no pending requests. Version 1 states migrate to version 2 on load: legacy string `requiredTests` entries become `{ "description": "...", "action": "existing" }` without invented file paths. Version 1 states missing the earlier additive fields load conservatively, but workflows without project config and prompt hashes cannot resume automatically. Existing `.pi/team-state/` files are preserved and reported as legacy; start a new workflow after project initialization. Persisted workflows waiting for the removed Implementation Contract approval migrate back to IMPLEMENT after validating their saved request/Contract binding, then run all normal permission and repository integrity checks. Obsolete pending approval fields are removed; completed Contract decisions are retained as audit history. Inconsistent recovery state fails without rewriting the saved file. Full agent conversations and private reasoning are not forwarded between roles. Read-only role sessions are fresh and in memory; phase-specific structured results form their context.

`/team-init` creates `.pi/team/.gitignore` containing `state/`; an equivalent root `.gitignore` entry is `.pi/team/state/`. The engine adds a local `.git/info/exclude` entry only for Serena caches. It preserves project ignore files and leaves team YAML/prompts available for version control. State can contain repository source/diffs, so treat it as private. Directory/file permissions are 0700/0600 for newly created state. It is not an encrypted secret store.

Defaults are three full design cycles, five local repairs, two pentest runs, two agent failures, five submitted questions, 80 tool calls per invocation and a five-minute fallback agent timeout. The template suggests longer budgets for local models. An omitted `agents.<role>.timeoutMs` inherits `workflow.agentTimeoutMs`; a positive value sets that agent's wall-clock timeout in milliseconds (1,000–3,600,000 ms); exactly `0` disables the wall-clock timeout. `workflow.agentTimeoutMs: 0` disables the default wall-clock timeout for agents with no override. The budget covers the agent's commands and model exchange after session setup, but pauses while model preflight uses its separate cold-start budget. `/team doctor` displays disabled timeouts as `unlimited`. The resolved config snapshot retains the configured `0`, while attempt logs record `timeoutMs: null` and `timeoutMode: unlimited`.

`workflow.requestTimeoutMs` sets the provider/SDK request timeout in milliseconds (default 300000). `agents.<role>.requestTimeoutMs` overrides it for one agent. Both accept non-negative integers; `0` uses Pi 1.4's disabled-timeout mapping. This is not an absolute generation deadline. In the installed OpenAI-compatible adapter, the value is passed to the provider SDK; its request timeout can end after response headers arrive. Pi's separate HTTP idle timeout covers gaps while waiting for headers or body chunks. A continuously active token stream can therefore outlive both values. Other provider adapters may apply `requestTimeoutMs` differently, so Pi Team preserves this established provider-specific behavior.

`workflow.providerRequestDeadlineMs` is Pi Team's provider-independent, absolute wall-clock deadline for one inference request, from `provider_request_start` through complete stream iteration and cleanup. It defaults to 1200000 (20 minutes). `workflow.reasoningStallTimeoutMs` bounds a continuous reasoning-only segment that has not begun a tool call or final answer; it defaults to 600000 (10 minutes). `agents.<role>.providerRequestDeadlineMs` and `agents.<role>.reasoningStallTimeoutMs` override either value naturally. These fields accept integer milliseconds from 0 through 86400000; exactly `0` disables only that safeguard. Existing project configuration files are not rewritten and omitted fields receive the defaults when a fresh execution snapshot is resolved.

Both safeguards use a monotonic host clock and an independent abort timer. Incoming reasoning deltas, provider heartbeats, usage chunks, partial tool arguments, and ordinary stream activity never reset the absolute deadline. The reasoning timer begins only after a normalized reasoning event. More reasoning, a reasoning-end marker, or an incomplete tool-call argument stream does not reset it; the first assistant-text event or completed tool call ends reasoning-only monitoring. Long final-answer streaming is therefore governed by the hard request deadline, not mislabeled as a reasoning stall. Model preflight completes before either timer starts, human approvals occur outside an active provider request, and every network retry or controlled finalization is a fresh provider request with its own deadline while still consuming the original agent budget.

On a reasoning stall, Pi Team aborts that request and makes at most one same-session, tools-disabled finalization request using evidence already collected. Invalid output is not recursively schema-repaired in this path. A Pentester recovery cannot turn an interrupted assessment into `PASS`: a recovered `PASS` is converted to explicit `BLOCKED` with `/team-retry pentester` guidance. A Security Reviewer cannot complete its quality gate through an interrupted recovery. Other schema-valid recoveries continue normal routing; any failed recovery becomes a normal controlled agent failure. A hard request deadline is reported directly and is never treated as a transient network retry. Neither safeguard resets or extends the outer agent timeout.

`workflow.modelPreflight` controls cold-model readiness independently:

```yaml
workflow:
  modelPreflight:
    coldStartTimeoutMs: 600000
    pollIntervalMs: 3000
    maxPollIntervalMs: 10000
```

`coldStartTimeoutMs` is the maximum total elapsed time for one shared readiness operation, not a per-request timeout and not a guarantee that loading will succeed. It accepts 1,000–86,400,000 ms and defaults to ten minutes. Polling starts at `pollIntervalMs` and backs off to `maxPollIntervalMs`; both accept 100–60,000 ms, and the maximum must not be smaller than the initial interval. Already-ready models complete after the first inventory request, so this budget does not impose a ten-minute delay. These fields are runtime configuration and do not rewrite existing `.pi/team/team.yaml` files.

For a slow auto-loading model, inspect attempt JSONL or `/team-log` for `model_preflight_started`, `model_preflight_loading`, `model_preflight_polling`, `model_preflight_transient_error`, and the terminal `model_preflight_ready`, `model_preflight_timeout`, `model_preflight_cancelled`, or `model_preflight_failed` event. Events include the exact provider/model, phase, elapsed time, readiness-check count, explicit-load capability, HTTP status or nested network code when known, and a bounded redacted cause chain. A failure near five minutes can originate in the HTTP runtime's response-header timeout rather than an agent or inference timeout; the preflight now records the structured cause and continues checking readiness while the cold-start deadline remains. Confirm the model ID appears exactly in `/models`; a healthy endpoint or a successful load request alone does not prove that the selected model is ready.

```yaml
workflow:
  agentTimeoutMs: 600000
agents:
  researcher:
    timeoutMs: 0 # no wall-clock timeout
  solver1:
    timeoutMs: 900000
```

Unlimited time can help slow local models, large repositories, long-running tool-heavy research, and implementation agents. It does not disable `maxToolCalls`, `maxAgentFailures`, `maxQuestions`, `maxFullCycles`, `maxLocalFixCycles`, `maxPentestCycles`, schema validation, tool permissions, command approval, Git safeguards, quality gates, provider failure handling, or manual cancellation. Keep prompts focused, preserve loop protection, and use `/team-abort` for one agent or `/team-stop` for the workflow when needed. Tester validation commands retain their separate `commands[].timeoutMs` budgets. Existing project YAML is never rewritten. Counters persist through resume; failed Solver proposals in a SOLVE phase that met quorum remain recorded but do not consume the global failure budget. A read-only agent wall-clock timeout may trigger one hard retry; `retry 1/1` means the second and final attempt, and the widget shows the prior failure reason. Every attempt start/failure and retry is persisted in workflow history. Malformed JSON or schema-invalid output gets the configured number of output-only corrections with all tools disabled. Persistent invalid output is an invocation failure. Mutating roles do not automatically replay after failures.

### Network reconnects vs agent retries

A network reconnect reissues the current model request inside the same Pi agent session and agent attempt. Earlier conversation and tool results remain in that session. A broken token stream cannot resume at the exact token: Pi Team discards partial events from that request and sends the same request again. A hard agent retry creates a new attempt; it remains available for a read-only agent wall-clock timeout, subject to the existing failure budget. Connectivity failures, HTTP 502/503/504 and HTTP 429 do not consume that hard retry budget. Exhausted reconnects surface as a normal invocation failure.

```yaml
workflow:
  agentTimeoutMs: 0
  networkRetry:
    maxRetries: 10
    delayMs: 3000
agents:
  researcher:
    timeoutMs: 0
    networkRetry:
      maxRetries: 0
      delayMs: 3000
  solver1:
    timeoutMs: 0
  solver2:
    timeoutMs: 0
  solver3:
    timeoutMs: 0
```

Each agent inherits `maxRetries` and `delayMs` independently from `workflow.networkRetry` (defaults: 10 retries, 3000 ms). `networkRetry.maxRetries: 0` means unlimited reconnects; `timeoutMs: 0` independently disables the agent wall-clock timeout. `delayMs` must be an integer from 100 to 60000 ms; zero is invalid. `/team-stop` interrupts reconnect waits. Existing project-local `.pi/team/team.yaml` files are not rewritten; add these keys manually to opt in to overrides. `/team doctor` shows effective values.

Pi Team owns transport and HTTP 502/503/504 request retries at `ModelRuntime.streamSimple()`, with fixed delay. It also owns HTTP 429 retries there and uses `Retry-After` when the provider uses the request's `fetch` hook; otherwise the configured delay applies. Pi's session retry is disabled for isolated agents, and provider request retries are set to zero to avoid multiplied loops. Hard agent retry remains in the workflow engine. Reconnect events appear in the active `/team-status`, the same attempt JSONL file, and `/team-log`; summary start/recovery/exhaustion events enter workflow history.

With `logging.agentLogs.level: summary` (the default), each attempt has an append-only JSONL file at `.pi/team/state/<workflow-id>.logs/<agent>/attempt-N.jsonl`. `/team-log` lists attempts, `/team-log researcher` shows all attempts in order, and `--attempt N` selects one. Steering, user abort, and manual retry have distinct events in the timeline and concise workflow history. `/team-status` shows a concise final error and points to the logs. Summary events contain lifecycle, safe tool names/categories, duration, success or failure, and the final visible assistant text available from Pi before session disposal, capped at 64 KiB with known credential patterns redacted. For `team_command`, summary logs preserve the sanitized executable and arguments, role, attempt, authorization state, exit code, bounded output, and a concrete failure category and reason. The JSONL provider lifecycle is `provider_request_context` → `provider_request_start` → `provider_tool_call_raw` → `provider_request_end` → `assistant_response` → `tool_start` → `tool_end`. `provider_request_end` means the provider request completed. `assistant_response` records Pi's completed, normalized, ordered visible text and parsed tool calls, including tool names, IDs and bounded redacted arguments. An empty argument object stays `{}`. `tool_start` records what Pi Team attempted to execute; matching `toolCallId` and `providerRequest` connect it to the response and `tool_end`. `provider_tool_call_raw` records assembled `choice.delta.tool_calls` arguments from Pi's `onProviderStreamEvent` callback before OpenAI-completions adapter parsing; the collector also accepts `choice.message.tool_calls` when supplied to that callback. Its independent JSON parse status exposes malformed strings even if Pi's partial parser yields `{}`. Match tool-call ID and provider request across these layers. Each network retry has a separate request and collector. Summary includes bounded redacted raw arguments and parse status; diagnostic adds lengths, fragment count, parsed arguments or parse error, and completion metadata; trace adds bounded fragment lengths. Only tool-call fields are captured, never reasoning fields. Thinking content and signatures are excluded; only reasoning presence and character count are logged. Diagnostic and trace levels allow a longer text preview and include Pi's raw stop reason when available, plus sandbox details where available; trace retains the existing detailed lifecycle events. Sensitive argv values, nested arguments, command output, and invalid final-response previews are bounded and centrally redacted. `logging.agentLogs.level: off` disables new attempt files; history still records retries. Treat logs as private because visible assistant output can contain repository data. Logs are retained after completion and tied to their state file: remove `<workflow-id>.json` and its matching `<workflow-id>.logs/` together during manual retention cleanup; Pi Team does not silently delete either.

`provider_request_context` precedes each `provider_request_start` and records bounded, centrally redacted previews of the effective system prompt and latest user context, key structured Tester fields, and the effective tool array with each name, description and JSON schema. Diagnostic and trace levels use longer bounds. Oversized fields carry a truncation marker, and request logging projects only user/system text and tool declarations, never hidden reasoning. Correlate it with `provider_tool_call_raw`, `provider_request_end`, `assistant_response`, `tool_start` and `tool_end` using `providerRequest`, agent and attempt. Each network retry receives a new request number and context event.

Agent final output is untrusted. Pi Team strictly parses JSON, applies the bounded two-stage local syntax repair described above, validates every candidate with the role schema, and then uses the configured output-only model corrections if needed. Literal tool-call markup after tools are disabled is classified as a finalization failure; persistent malformed output becomes a controlled agent failure with a role-specific `/team-retry` action. A bounded, redacted preview is kept in attempt diagnostics without exposing a raw `JSON.parse()` exception as the workflow blocker.

Provider request diagnostics in each attempt file number individual model invocations from 1, including those made after a network reconnect. Start and end events record the request duration; failure events add time to first stream event, time since last stream activity, effective timeout values, current retry number, abort state, tool count, and Doom-Loop finalization state. An agent timeout measures the session's active execution budget; a provider request duration measures one model invocation. The installed Pi 1.4.0 settings manager supplies `httpIdleTimeoutMs` (300,000 ms by default). The request event records the effective `requestTimeoutMs`, `providerRequestDeadlineMs`, and `reasoningStallTimeoutMs`. `provider_request_deadline_exceeded`, `reasoning_stall_detected`, `reasoning_stall_recovery_started`, `reasoning_stall_recovery_succeeded`, and `reasoning_stall_recovery_failed` retain bounded timing/counter metadata without recording hidden reasoning content. The wrapper does not expose Undici headers or body timeout settings, so the log does not invent them.

For example, `/team-log researcher --attempt 1` may show:

```text
provider request 6 failed after 300.0s
  TypeError: terminated
  cause: SocketError: other side closed
  code: UND_ERR_SOCKET
```

The JSONL failure event stores an allowlisted error class/name/message/code/status and up to five cause levels, ten aggregate children, and fifteen sanitized stack lines. It does not serialize arbitrary error properties, credentials, request contents, or endpoint URLs. The only logged tool arguments are sanitized `team_command` identity fields. `terminated` alone remains `other`; it is not automatically treated as a retryable network error. `classification` and `matchedRule` show why the existing classifier chose its result. A separate `terminated_diagnostic` event makes these failures easy to find.

A repository lock prevents concurrent team engines. A stale lock is reclaimed only if its process no longer exists. Corrupted states fail closed and remain untouched.

Interrupted read-only phases can resume automatically. An explicit `/team resume` can retry a blocked read-only agent failure while the original failure budget remains available; completed solver proposals are reused. It can also retry a read-only Tester failure when the guard proved zero validation commands executed and test writes were disabled. Interrupted implementation, test commands, pentest commands or commit operations block because their side effects may already exist. Inspect the repository and stored commit intent before deciding what to do. `/team-continue` advances a BLOCKED workflow only after a completed phase when the next phase has never started and its prerequisites still hold. It does not infer the success of interrupted mutating work or replay it. Other blocked workflows require inspecting the blocker and repository before retrying an agent or starting a new task. No destructive Git reset/clean/restore is used.

## Permission boundaries

These controls constrain model-facing capabilities. Pi extensions execute with the user's host permissions; the repository command sandbox described above applies only to approved command execution. Only reviewed integration factories are loaded into child sessions; arbitrary repository extensions, skills and unrelated MCP servers are excluded. Repository-local instruction files still apply.

Third-party Pi extensions such as `pi-serena`, `pi-web-access`, and `pi-mcp-adapter` run in the Pi process with the user's host privileges. Install and enable only packages you trust; the command sandbox does not isolate extension code.

Read-only roles have no source-edit tools or general-purpose shell. Source writes, deletes and semantic mutations are bounded by repository paths, symlink checks and the implementation contract. Tester edits are off by default and limited to configured test directories when enabled. Native commands use `spawn` with `shell: false` and fixed argv; approved Windows batch launchers use only the constrained `cmd.exe` plan above. Direct Git executables and raw shell wrappers are rejected in configuration; Git mutations belong to deterministic commit control. A configured script can itself perform arbitrary operations, so its code and executable must be reviewed. Local network limits apply to the built-in HTTP tool; they cannot isolate a separately approved executable.

Policy comparisons normalize Unicode, separators and case; mutation through repository symlink aliases is denied. Workflow agents cannot edit `.git`, `.pi` or `.serena`. CI workflows, hooks, package/build manifests and lockfiles retain contract approval. Sensitive file reads and writes use the configured file permissions or a tool-time Pi Ask prompt. Runtime command approvals are scoped to the requesting role and workflow. “Allow similar” is available only for PHPUnit and `php artisan test`, with named test-selection/reporting options; file paths and unknown flags require another approval. Composer and npm commands receive exact approval only. Legacy category-wide runtime approvals and unrestricted similar rules require reapproval after restart.

Normal repository files follow role and contract rules. Sensitive paths include `.env` variants, private keys, credential files and the existing high-impact manifests; they remain sensitive after authorization. Internal `.git`, `.pi`, and `.serena` paths are forbidden and cannot be authorized by YAML or Pi Ask. A path-bound `grep` or allowed file-scoped Serena read of a sensitive file uses the same read authorization; broad grep and cross-file or unbounded Serena operations remain denied. Serena mutations remain blocked. Symlink targets are checked, and write aliases remain denied. Provider-bound tool results still redact recognized secrets after a sensitive read. This permits locating a non-secret `APP_URL` line while masking recognized credential assignments; the redactor is heuristic and may mask data needed for other tasks. Approved external commands are outside this file-read boundary. Before a model request, Pi Team limits review diffs to contract and approved dirty paths, omits pre-existing user diff content, and redacts recognized secrets in context and tool text results.

Project owners may explicitly configure file and command permissions in `team.yaml`:

```yaml
permissions:
  files:
    allowRead: [".env", ".env.testing"]
    allowWrite: [".env", ".env.testing"]
  commands:
    allow:
      - executable: php
        argsPrefix: ["artisan"]
        allowRemainingArgs: true
      - executable: composer
        allowRemainingArgs: true
      - executable: vendor/bin/phpunit
        allowRemainingArgs: true
```

File patterns are repository-relative and case-insensitive after Unicode and separator normalization. A single `*` matches within one path component, such as `.env.*` or `config/*.local`; it never crosses a directory boundary. Read and write grants are separate. A sensitive access without a matching static grant prompts with Allow once, Allow for workflow, or Deny. The first choice resumes only the suspended operation; the workflow choice persists an exact normalized path, operation and requesting role for this workflow. Denial returns a tool authorization error. An interrupted approval can be reviewed on resume, but its old operation is never replayed and Allow once is unavailable after restart. Missing `permissions` in older configs and states grants nothing.

Static command rules match the exact executable and exact `argsPrefix`. Without `allowRemainingArgs: true`, the command must have exactly the listed arguments, including zero arguments when the prefix is omitted. These rules are explicit project trust, separate from discovery and role-scoped runtime approval. Shell wrappers and forbidden executables remain prohibited. All configured command executions still use the existing H2 execution path with a temporary HOME, filtered environment and the configured Bubblewrap/network mode; file permissions do not inject `.env` variables into commands.

Commit preparation scans only commit-intended regular files. It uses `gitleaks` automatically when available on PATH, with a private temporary scan directory containing only those files; otherwise a built-in scanner checks common token prefixes, JWTs, private-key markers and credential assignments. Findings block commit without printing full values. The fallback is conservative and cannot recognize every secret; review generated files and approved command behavior before committing.

Credential-like files remain denied by the commit safety check even when file-tool access was authorized. Editing them can proceed through the normal contract and tool approvals; commit them manually only after reviewing the diff and secret handling.

Some workflow files are intentionally local-only. By default, `.env` and `.env.testing` may be modified when file permissions allow it, but Pi-Team excludes them from automatic commits. Commit exclusions are applied before commit-path attribution and staging, so local-only files do not block an otherwise valid commit. `.env.example` remains committable, subject to normal attribution and secret scanning. Excluded files remain modified in the working tree and are listed in the final report.

Pi-Team's host is authoritative for Git commit file selection. It classifies each changed path from the Implementation Contract, baseline and current repository snapshots, host-observed mutation evidence, exclusions, sensitive-path approval, and ownership status. Pre-existing dirty or untracked contract paths are whole-file exclusions whenever hunk ownership cannot be proved. It then checks quality gates, unexpected changes, staged changes, HEAD, file hashes, and secrets before asking the Commit Agent for a message. The Commit Agent receives the validated commit and excluded path lists and returns only a Conventional Commit message. LLM output never controls `git add` paths. The host stages the exact eligible pathspec in an isolated temporary index, verifies that staged and committed paths exactly match the persisted intent, creates the commit, and refreshes only those exact paths in the previously verified empty user index. Hook or Git failure leaves the user index untouched. Commit intent is persisted first; recovery verifies parent HEAD, message, paths, content objects, working-tree hashes, and index state before adopting an already-created commit, so retries cannot silently duplicate it. Commit hooks are disabled by default. See the explicit trust option below; required validation should normally be approved commands. Secret scanning is heuristic, not comprehensive. Changes to the same originally clean file made concurrently by the user cannot be perfectly attributed; avoid concurrent editing during a task. Git push is never performed and no push/reset/clean/rebase/force command tool is exposed to agents. An explicit orphan discard uses a scoped Git restore in host code.

Workflow discovery skips corrupt state files and loads the newest valid workflow. An explicit workflow ID still reports an error if its state is corrupt. Lock files now publish complete owner metadata atomically; existing valid PID-only locks remain readable, while incomplete or unknown locks require inspection.

## Git hooks and dirty-file approvals

```yaml
commit:
  runHooks: false
  excludePaths:
    - some/local/file
```

`commit.excludePaths` adds exact repository-relative paths to the built-in `.env` and `.env.testing` exclusions; it cannot remove those defaults. Older configurations need no migration. This policy controls only automatic commits and does not change file read or write permissions.

The default uses `git -c core.hooksPath=/dev/null commit`. Set `runHooks: true` only for an explicitly trusted repository: its configured hooks execute arbitrary local code with host permissions and can alter source/index contents or run network operations. This is never enabled by discovery or an agent. Quality gates, hashes, baseline attribution and staged-change protection are checked before staging and again before commit invocation. Trusted hooks can have side effects during Git's own commit execution; the extension cannot sandbox or preapprove those effects.

Pre-existing dirty paths are blocked for editing until the Orchestrator obtains exact per-file pi-ask selection. No wildcard, directory or normalized alias grants permission. Approval is workflow-local (`approvedDirtyPaths`), preserves current content as the editing base, never invokes reset/restore, and does not authorize commit. Denial blocks a contract requiring that file. After all gates pass, an approved dirty contract file with unresolved hunk ownership is excluded in full. Pi Team lists its reason and offers **Commit eligible files and continue** or **Leave all changes uncommitted**. Both preserve excluded files unchanged and unstaged and proceed to Reporter; the first records `PARTIAL_COMMIT`, while the second records `UNCOMMITTED` and does not mark the commit gate passed. A partial report warns that the created revision may not reproduce the validated working tree until excluded files are reviewed and integrated manually. Existing staged changes still prohibit automation. A clean-baseline task with unrelated user edits can still commit only its intended clean files.

## Validation and troubleshooting

```bash
cd /path/to/pi-team
npm ci
npm ls --all
npm run check
npm run doctor  # also available inside Pi as /team doctor
npm run smoke
node --import tsx scripts/project-local-smoke.ts
node --import tsx scripts/progress-smoke.ts
node --import tsx scripts/live.ts
```

`check` runs TypeScript checking and workflow tests covering dependency metadata, adapter and web-extension registration, deterministic mocked `web_search`/`fetch_content` requests, missing optional web and Context7 configuration, errors, cancellation, fetch timeouts, response limits, SSRF redirects, routing, loop limits, state, corruption, resume, structured-output correction, solver concurrency/failure, permissions, project-local configuration, progress and real local commits in temporary repositories. The web fixtures bind only to an operating-system-assigned loopback port, clean up their Pi session and server, and make no external request. The GitHub Actions workflow repeats `npm ci`, `npm ls --all`, and `npm run check` on Ubuntu, Windows, and macOS with Node 24. A configured matrix is future verification; do not treat a platform as tested until its job has actually passed.

`smoke` is the optional live integration level: it directly invokes Serena, Context7 and web tools and updates `docs/integration-validation.json`. Run it manually only when the configured providers, credentials, and network access are intentionally available; it is not part of ordinary CI, must use shell-provided credentials, and should make only the minimal provider calls already defined by the script. A deterministic mocked success proves the Pi integration contract, not real provider connectivity. `project-local-smoke.ts` initializes a temporary repository, loads a customized project prompt through the actual Pi session factory, runs a deterministic fixture workflow from a subdirectory and checks prompt-drift gating; it writes `docs/project-local-validation.json` and does not invoke remote inference. `progress-smoke.ts` runs delayed fixture agents through complete workflows with pentest both disabled and enabled; it writes `docs/progress-validation.json`. `live.ts` creates a temporary repository and invokes the actual `/team` command through Pi SDK, including enabled pentest/security gates; it writes `docs/live-validation.json`. It requires a working configured model and does not overwrite this project's code.

If the model is missing, inspect `/model`, `models.json` and the selected role's provider/model ID. The role IDs must match Pi's registry. If the ngrok endpoint changes, update the base URL and verify the model:

```bash
node --import tsx scripts/configure-endpoint.ts https://your-endpoint.example
```

That helper uses the installed Pi llama.cpp discovery client and registers only an already loaded model. It sets only placeholder model assignments; manually chosen role models are preserved. Inspect `models.json` after changing endpoints.

If Serena fails, check `serena --version`, `SERENA_PYTHON`, project languages and LSP availability; use `/serena-restart`. If Context7 fails, check authentication, `/mcp-adapter` and the two allowed tool names. If direct Exa search fails, confirm that the launching process inherited `EXA_API_KEY`, review the selected provider and timeout in `web-search.json`, and use `npm run doctor` to verify registration without making a network request. Upstream failures remain distinguishable in their messages and HTTP status, while Pi marks complete provider/fetch failure as `isError`; Pi-Team does not add automatic retries or permissions. If a question opens in print/RPC mode, resume in interactive Pi. If commands are unavailable, select safe discovered commands in the approval form or preconfigure reviewed repository argv entries for a new task. If the working tree changes after review, inspect and restart the appropriate review rather than committing stale approval.

## Update and uninstall

Review current package documentation, source and compatibility before changing versions. Update the dependency pins intentionally, run `npm install --ignore-scripts`, then `npm run check`, `npm run smoke` and the live fixture. Local Pi registrations point to this checkout and use the updated copies after `/reload` or restart. Keep the previous lockfile to reproduce older versions. Managed installations should use `pi update`; npm installations can update explicitly with `npm install -g --prefix "$HOME/.local" @earendil-works/pi-coding-agent@<reviewed-version>`.

To unregister this installation:

```bash
pi remove /absolute/path/to/pi-team
pi remove /absolute/path/to/pi-team/node_modules/@eko24ive/pi-ask
pi remove /absolute/path/to/pi-team/node_modules/@bacnh85/pi-serena
pi remove /absolute/path/to/pi-team/node_modules/pi-mcp-adapter
pi remove /absolute/path/to/pi-team/node_modules/pi-web-access
```

Preserve or archive workflow states before removing them. Remove only the configuration entries created for this setup; do not delete unrelated user Pi/Serena/provider configuration. Serena predated this installation and should remain installed. Removing Pi Team does not push changes or rewrite repository history.
