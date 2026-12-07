# Investigation and implementation choices

## False explicit build obligation (2026-12-07)

Workflow `4b51915a-b90e-4931-a432-ee0290400572` exposed an earlier branch
that the runtime-consumer and setup-script fixes below did not address.
`contractBuildRequirement()` matched `build`, `compile`, or `bundle`, including
`building`, anywhere in a required Contract field. `requiredChanges[0]` said
“before building the response”, so `requiredField` alone established an explicit
build gate. The evidence then replaced that text with the invented statement
“Explicitly requires build verification.” `buildApplicability()` returned this
higher-priority decision before considering the correctly computed `UNRELATED`
task relevance. Discovery and Composer setup references were not the source of
this false explicit requirement.

Contract evidence now requires an instruction targeting the exact command or a
build validation, or a required build result. Generic implementation/test field
membership supplies no validation intent. The evidence records a bounded excerpt
of the matching clause and its actual Contract reference. Negation is evaluated
per clause; negating a task-specific build does not waive an authoritative CI or
configured gate. The parser recognizes explicit English validation instructions;
it is not a general natural-language interpreter.

The shared applicability decision is recomputed by required-command execution,
Tester gate aggregation, and recovery planning. Its precedence is:

1. Explicit workflow quality-gate configuration.
2. A supported explicit Contract build instruction/result requirement.
3. An exact checked-in CI invocation, then verified test/CI script invocation.
4. Existing authoritative native framework/compiler rules.
5. Task scope affecting build inputs/configuration or a detected runtime consumer.
6. An unaffected runtime consumer gives `NOT_APPLICABLE`; its mere presence is
   not a gate. Setup/development/build-script references do not establish gates.
7. Unresolved deployment/script/runtime dependencies remain `AMBIGUOUS` and
   block. Otherwise an unrelated backend task with a recognized asset build is
   `NOT_APPLICABLE`; insufficient scope or an unidentified build stays ambiguous.

Relevant source/configuration paths use the existing task-relevance assessment
once, including when no runtime consumer is detected. The redundant Laravel-only
frontend fallback was removed. Source directories such as `src/` and `projects/`
alone no longer identify frontend inputs (for example `src/api/address.py`).
Existing compiler/framework gates are retained. The existing bounded path/asset
analysis remains conservative; this is not a new general dependency graph.

`tests/fixtures/backend-response-build-contract.json` preserves the reported
Contract and false historical assessment. Regression tests exercise discovery,
selection, host Tester aggregation, missing-tool classification, real state
save/load, and recovery planning. Historical outcomes are readable and unchanged;
new assessments do not rewrite history or report a failed build as passing.
Command identity, authorization, sandbox execution, repository/configuration
freshness, cancellation, and Tester correction routing are unchanged.

## Explainable validation applicability follow-up (2026-10-28)

The remaining Laravel/Vite regression was in
`buildApplicability()` in `src/workflow/validation-applicability.ts`. After
Contract and CI checks, it recursively scanned every PHP or Blade file under
`resources/views`. The first `@vite`, `Vite::asset`, `mix`, or generated-asset
reference immediately returned `REQUIRED`; the scan did not establish that the
view was reachable or used. An incidental Laravel scaffold view could therefore
turn a backend-only localization workflow into a mandatory Vite gate. The
discovered `package.json scripts.build` command made the command available for
classification, but `composer.json scripts.setup`, the localized email Blade
templates, and `vite.config.js` did not themselves cause the decision.

Applicability now follows explicit precedence: workflow configuration,
positive Contract requirements, checked-in CI, verified test/CI script
invocation, native framework/compiler gates, verified runtime consumers, and
verified task scope. Setup, development, and build-script references are
bounded supporting evidence rather than quality-gate declarations. Deployment,
unknown script intent, and unresolved non-scaffold view usage remain
`AMBIGUOUS`. An unreferenced default Laravel welcome view is recorded as
incidental scaffold evidence. Server-rendered email localization has no asset
build implication.

Each host decision now carries a stable reason code, an English explanation,
and bounded `{ source, reference, detail }` evidence. Tester outcomes and
history persist this provenance; `/team-status` renders a concise build
decision. The new fields are optional at persistence boundaries, so historical
states remain readable and are not rewritten. Authorization, execution
identity, evidence freshness, required-gate aggregation, repository drift, and
Commit Agent protections remain independent and unchanged.

## Context-aware validation and diagnostic evidence (2026-10-28)

The incident was caused by four independent boundary errors in the validation
pipeline. First, discovered commands were correctly stored separately, but an
approved discovered command was added to `effectiveConfig().commands` and the
Tester treated every command in that merged list as required. Execution
authorization therefore became an accidental quality-gate requirement. The
Tester also aggregated every command executed in its current attempt as an
authoritative gate result, without a host-side applicability or requirement
decision. A failing optional or irrelevant probe could consequently block the
gate even when every required validation had passed.

Second, package-script identity resolution recognized test runners and a small
set of static analyzers only. `npm run build` resolving to `vite build` had no
effective validator identity. Its nonzero exit and localized Windows
command-not-found text therefore reached the generic `INDETERMINATE` branch.
The execution record did preserve argv, output, repository hashes, and time,
but did not preserve enough process metadata or a build-tool identity to
distinguish tool unavailability from compilation failure safely.

Third, effective validation identity did not model diagnostic invocations.
`php artisan tinker --execute` and `php -r` inherited their declared Tester
purpose and were evaluated as tests. A parse error in the throwaway expression
could not be separated from a real PHPUnit failure or a PHP source-lint error.

Finally, evidence supersession was intentionally limited to an invalid focused
Angular/Vitest include followed by a current full-suite run. Runtime commands
had no structured verification objective, so two corrected diagnostic argv
forms could not establish narrow equivalence. The earlier malformed command
therefore remained unresolved. Exact reruns already retained history while the
latest current result won, and repository freshness already used Git HEAD,
gate hashes, and package/composer hashes; the new design must extend those
mechanisms rather than create a parallel freshness system.

The implementation below separates discovery, applicability, requirement, and
execution authorization. Configured commands remain required. Discovered
builds require reproducible Contract, CI, changed-file, ecosystem, or runtime
asset-consumption evidence; demonstrably unused Laravel scaffold builds are
not applicable, while ambiguous builds remain blocking. Command results retain
their raw execution outcome, and only required current evidence controls the
gate. Diagnostic supersession requires an explicit stable verification ID, a
matching diagnostic family, a later successful result, and the same repository
snapshot.

## Agent execution timeout and human-input waits (2026-10-20)

Before this change, `PiRunner.run()` owned one agent execution timer. It stored
the configured role timeout (falling back to `workflow.agentTimeoutMs`), the
remaining milliseconds, and the wall-clock start of the current active slice.
`timeoutMs: 0` resolved to `undefined` and installed no timer. Model preflight
called runner-local `pauseAgentTimeout()` / `resumeAgentTimeout()`, but runtime
command, sensitive-file, and contract-path approvals awaited the approval
coordinator without touching that timer. A sufficiently late answer could
therefore return to an attempt whose wall-clock timer had already aborted it.
The accounting also used `Date.now()`, so clock corrections could distort the
remaining budget, and the single running/paused state could not represent
overlapping pause owners safely.

The live-agent human waits are the approval coordinator's runtime command,
sensitive-file, and contract-path decision queues. Their policy checks,
request construction, state persistence, command execution, and ordinary tool
work remain active execution. Requirement questions, security-risk review,
credential review, and persisted contract-extension review enter
`WAITING_USER` only after the producing agent has returned; there is no live
agent timer to pause in those flows. On process restart, Pi Team terminates the
old in-flight attempt and recovers persisted pending approvals through its
existing recovery rules rather than resuming an in-memory agent session, so no
timeout budget is persisted or resurrected.

`AgentTimeoutBudget` now remains the runner's sole execution-time authority.
It uses the monotonic performance clock, preserves the exact remaining active
budget, and issues idempotent pause tokens so model preflight and human waits
cannot resume each other prematurely. The runner supplies one scoped
`waitForHumanInput` operation to all three approval callbacks. The coordinator
uses it only after approval is known to be required and while the serialized
decision turn is pending, with `try/finally` release. Abort continues to race
the UI decision, removes its listener, stops the budget, and invalidates late
answers through the existing workflow/attempt/request identity checks.
Independent model-request, preflight cold-start, command, HTTP, retry,
doom-loop, tool-call, authorization, and quality-gate limits are unchanged.
Structured `agent_timeout_paused` and `agent_timeout_resumed` attempt-log events
report the reason, active time, waiting time, and remaining budget without
including request contents.

## Pi 0.99 provider streaming and live progress (2026-10-01)

Inspected the installed `@earendil-works/pi-ai@0.99.0` declarations in
`node_modules/@earendil-works/pi-ai/dist/types.d.ts` and the implementation in
`dist/api/openai-completions.js`, plus Pi Team's `configureNetworkRetry` wrapper.
The `AssistantMessageEvent` union emits `start`, `text_start`, `text_delta`,
`text_end`, `thinking_start`, `thinking_delta`, `thinking_end`,
`toolcall_start`, `toolcall_delta`, `toolcall_end`, `done`, and `error`.
Each nonterminal event has a shared mutable `partial: AssistantMessage`;
`done.message` and `error.error` are the settled messages. There is no
normalized per-token usage event or output-token delta. `Usage.output` and
optional `Usage.reasoning` are provider-reported values on the message, but
the initial partial has zero usage and a provider may supply exact counts only
near completion. Pi Team therefore shows no live token count or tokens per
second and does not infer them from text or chunk sizes.

`StreamOptions.onProviderStreamEvent(data, model)` observes parsed raw provider
events only for adapters that explicitly support it. The local
`openai-completions` adapter invokes it for every parsed chunk, including
usage-only chunks. It maps `choice.delta.content` to `text_delta`,
`choice.delta.tool_calls` to `toolcall_delta`, and the first nonempty of
`reasoning_content`, `reasoning`, or `reasoning_text` to `thinking_delta`.
For llama.cpp, separate `reasoning_content` therefore supports a safe
`reasoning` activity indicator. Literal `<think>` tags inside ordinary
`content` remain normal text and are not interpreted here. No raw reasoning
text is copied into progress events or JSONL logs.

Pi Team already wraps `ModelRuntime.streamSimple` to own network retries and
observe each `AssistantMessageEvent`. It recorded request start, first
normalized nonterminal event, last normalized activity, duration, provider,
model, and retry number, but emitted no intermediate event. The wrapper also
buffers the assistant stream until the attempt ends, so the session's normal
assistant output and tool callbacks cannot reveal liveness during a long
request. Live telemetry now updates a small per-request snapshot from Pi
events and supported raw-chunk callbacks. The existing two-second UI heartbeat
renders it without redrawing for each delta. One five-second timer per open
request emits `provider_progress` JSONL snapshots after the first interval;
short requests emit none. The event carries request identity, `elapsedMs`,
optional `lastActivityMs`, state, and normalized `streamEventCount`. It never
contains text or inferred token metrics. `provider_request_end` retains the
authoritative duration and time-to-first-event values. The existing timeout
and retry behavior is unchanged.

Progress is live only and scoped by workflow runtime, agent role, attempt, and
provider request number. It clears when the request ends, when a new attempt
starts, and when the agent stops. Existing tool activity takes display priority
over provider progress. The TUI marks a still-open request idle after 60 seconds
without a provider event; that status does not abort the request.

Inspected before changes on 2026-09-27:

- macOS Darwin 24.4.0 on arm64; zsh; Node 24.16.0; npm 11.13.0.
- Empty Git repository with no initial commit or pre-existing project files.
- Pi absent from PATH; no `~/.pi` directory, packages, settings or credentials to preserve.
- Serena 1.7.0 installed through uv, with existing `~/.serena` configuration. CLI help/version worked. Global configuration remains untouched.
- llama.cpp binary installed under `/Applications/llama`; standard local endpoints were initially unavailable.
- Existing Context7 remote configuration and private credential found under OpenCode configuration. Existing Exa environment credential found without printing its value. Original configuration was preserved.
- The user supplied the remote llama.cpp URL during implementation. Exact root URL returned the llama.cpp web interface; Pi's installed discovery client found the already loaded model. No server model state changed.

## Reviewed sources

All selected packages were downloaded with `npm pack --ignore-scripts` and their manifests, README and relevant source inspected before installation. The initial `@mariozechner/pi-coding-agent` lookup returned 0.73.1, while current packages require the renamed scope. The compatible current release is `@earendil-works/pi-coding-agent` 0.87.1.

- [Pi source and SDK](https://github.com/earendil-works/pi/tree/main/packages/coding-agent): installed SDK/resource-loader/session/extension/model-runtime declarations and examples were used as authoritative API contracts. The installed llama provider/client source was checked for exact URL and discovery behavior.
- [pi-ask](https://github.com/eko24ive/pi-ask): 1.2.0; own `registerAskTool` implementation, input/output contract, noninteractive behavior and remote-events contract inspected. Team invokes the existing implementation, with no custom UI. The internal helper is pinned and must be rechecked on updates.
- [Pi Serena](https://github.com/bacnh85/pi-extensions/tree/main/pi-serena): 0.9.18; persistent worker, Python discovery, read/edit tool surface and optional strict behavior inspected. Direct integration selected; no Serena MCP configuration added.
- [pi-mcp-adapter](https://github.com/nicobailon/pi-mcp-adapter): 3.0.0; programmatic isolated factory config, headers/environment support, lazy tool proxy, filtering and lifecycle reviewed. Child adapters only expose Context7 documentation tools.
- [pi-web-access](https://github.com/nicobailon/pi-web-access): 0.32.0; Exa support, environment credentials, researcher tool surface and curator configuration reviewed. Existing package selected for search and fetching.
- [pi-subagents](https://github.com/nicobailon/pi-subagents): 0.73.0; fresh-context delegation event contract, parallel support, structured-output and capability-ceiling APIs inspected. Not installed: Pi's established SDK provides the isolated sessions, model selection and tool control required here, and avoids adding another workflow controller.

## Plan implemented

Build only the unique team control layer: state schemas, deterministic router, hard limits, atomic persistence, phase-specific context, role registry, Pi SDK runner, narrow tool permissions, existing integrations, progress display and guarded commit plan execution. Validate routing with deterministic test agents and real repository checks/commits, then validate each integration and the actual `/team` command against the supplied model.

Third-party extensions run inside the trusted host. Source inspection does not establish that dependencies are free of vulnerabilities. The runtime boundaries and their practical limitations are documented in README.
