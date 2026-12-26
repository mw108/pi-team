# Strict workflow scope and managed security findings

## Root causes

Security routing previously treated every `CONFIRMED` finding as mandatory remediation, regardless of its relationship to the authorized implementation. Severity, validity and routing were conflated. Previous security output was also supplied to later research and implementation without distinguishing authorized corrections from unrelated discoveries.

The Security Reviewer finding-set check ran in the router, after the runner's output-repair opportunity. Mixing five historical findings into a one-finding current review therefore blocked the workflow rather than repairing the output in the existing session.

## Original task authorization

`newState` preserves `originalTask` and its hash. `validateState` verifies that boundary when state is written or rehydrated. Legacy state without those fields derives its boundary from its saved original task; historical outcomes are not rewritten.

The initial request initiates the workflow. Researcher, Solvers, Critic and Reviewer refine the Implementation Contract, and the accepted Contract proceeds automatically to Implementor. There is no Contract approval transition, prompt, Telegram request, retry or direct-invocation gate. Genuine clarification, command authorization, sensitive/file-access approval and explicit scope-extension mechanisms remain active.

The Contract is a plan within the initial request, not independent authorization for new objectives. Agent context and Reviewer/Implementor/Code Reviewer instructions limit work to direct requirements, technically necessary dependencies and consistency changes, implementation-caused security fixes, and explicit user-authorized additions. Host path/operation validation, sensitive-path checks, original-request integrity, attribution evidence, scope-extension grants and repository drift checks remain deterministic. Semantic necessity and causality still require agent review.

State migration validates obsolete pending Contract approval bindings and resumes only a consistent WAITING_USER → IMPLEMENT record. The normal engine then checks permissions and repository integrity before mutation. The obsolete approval kind and pending/ledger fields are removed from the active schema. Completed user decisions are checked and archived once in history. Inconsistent records fail to load without rewriting the persisted file; migration does not replay a suspended mutating agent or resolve any other pending permission.

## Attribution, history and routing

Pentest and Security Review schemas support `INTRODUCED`, `REGRESSION`, `MATERIALLY_WORSENED`, `PRE_EXISTING_UNRELATED` and `UNDETERMINED`. Security validity and severity remain separate fields.

`validateSecurityAttribution` verifies the baseline revision, byte-exact baseline and current file hashes, and the presence of a changed authorized execution path for attributable remediation. Dirty baseline paths cannot be used to claim an established comparison. An unchanged vulnerable byte region can establish unrelatedness within a changed module, with verified bounds and matching region hashes. Causal interpretation and execution-path completeness remain review judgments; adjacency and reachability alone are insufficient evidence.

Confirmed attributable defects require remediation. Local fixes remain local; design fixes require a reason a local correction is insufficient. Unrelated confirmed findings are documented independently of severity. Missing attribution becomes explicitly `UNDETERMINED`; the Security Review pauses with gate provenance and can be retried through the existing guarded quality-gate recovery path. It never silently waives an uncertain vulnerability.

Finding history is durable and separate from the current array. Identical reviewed evidence cannot reopen a resolved in-scope finding directly into implementation: conflicting confirmation requires attribution review. Explicit user risk acceptance is retained by stable identity and exact evidence fingerprint across retries and rehydration; the fingerprint also binds severity and impact. Changed evidence requires a new decision. Reviewer historical updates cannot create user risk acceptance. Historical material is not copied into implementation requirements.

The reviewer must classify exactly the current Pentest IDs once each. Independent discoveries use `additionalFindings` with complete finding details and distinct IDs. Unknown new findings cannot be hidden in `historicalUpdates`. Both schema and current-ID errors enter the existing bounded, tool-disabled correction loop. The correction loop remembers newly confirmed discoveries and rejects a corrected response that silently drops them. Host routing repeats validation independently.

## FINDINGS.md lifecycle

`persistManagedFindings` is a host operation under the existing `StateStore` workflow/repository lock. It validates finding attribution, sanitizes additions using the existing secret redactor, preserves existing bytes, and deduplicates managed observations using stable vulnerability identity and evidence. Explicit `stableId` values survive title and retry-ID changes; older findings fall back to normalized component/category/title identity.

Records contain stable identity, discovery date, workflow, title, severity, component, evidence, reproducibility, attribution, scope explanation, recommendation, status and source review. Known historical status changes are appended separately without replacing history. The file is created only when there is something to record. Invalid UTF-8 input is rejected rather than being rewritten lossily, and the input hash is checked against the exact bytes read. Pentester and Security Reviewer remain read-only, and automatic agent writes to this exact reserved path are denied even if a Contract or one-shot grant lists it.

Before writing, the host saves a durable intent containing exact before-state, intended bytes and content hash. It writes and syncs a temporary file in the existing internal workflow area, rechecks lock and repository state, then atomically renames it to `FINDINGS.md`. On POSIX it also syncs the repository directory. Recovery accepts only the recorded before-state or exact intended after-content. Existing dead-owner lock recovery handles process interruption.

## Repository integrity and commits

The report participates in ordinary Git status, gate hashes and repository snapshots. No ignore rule or global write allowlist was added. Its presence in the authorized file set depends on managed provenance.

Every managed transition preserves its before/after snapshots. The host checks snapshot identities, verifies that only the exact report path changed, validates source hashes and records an audit event. It advances the current repository state through that transition; historical gate evidence is retained. External edits fail provenance/integrity verification. Ignored reports and ambiguous concurrent mutations fail safely.

Commit selection verifies the report's current hash and host transition/audit provenance. The report is mandatory in a commit containing managed additions. The existing isolated-index commit path stages exact authorized paths, verifies the created commit's paths and contents, and keeps unrelated dirty files unstaged.

For an already-dirty report, the host separately derives the intended committed report from its committed baseline plus validated host additions. The isolated index receives that exact blob. Pre-existing user draft bytes remain in the working file and are not committed. Commit recovery verifies both the working-tree intent and the committed report blob. Pre-existing staged changes still prevent automatic commit under the existing index-integrity policy.

Final report input and narrative notes include the documented finding identifiers, attribution, severity and report reference.

## Changed production files and functions

| File                                                             | Principal changes                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/workflow/state.ts`                                          | Schemas, `newState`, `validateState`: immutable original boundary, obsolete Contract approval migration, finding history, acceptance ledger, durable report intent/transitions and intended commit content.         |
| `src/workflow/security-scope.ts`                                 | finding-set checks, combined current findings, stable identity/evidence fingerprints, history/acceptance helpers, `validateSecurityAttribution`.                                                                    |
| `src/workflow/managed-findings.ts`                               | `persistManagedFindings`, `verifyManagedFindings`: controlled merge, redaction, deduplication, atomic persistence, recovery and provenance.                                                                         |
| `src/workflow/engine.ts`                                         | Automatic Contract progression, finding reconciliation before downstream gates, recovery before ordinary drift handling, risk acceptance recording and downstream-question invalidation on explicit upstream retry. |
| `src/workflow/router.ts`                                         | Current-ID enforcement, scope-aware security routing and attributable uncertainty blockers.                                                                                                                         |
| `src/workflow/recovery.ts`                                       | Existing completed quality-gate recovery supports Security Reviewer attribution blockers with attempt and repository verification.                                                                                  |
| `src/workflow/git.ts`                                            | `baselineFileContent`, `baselineFileHash`, managed-path checks, commit selection/preparation, isolated report staging, commit/recovery content verification.                                                        |
| `src/agents/permissions.ts`                                      | Host-only report mutation and provenance-bound snapshot/commit scope.                                                                                                                                               |
| `src/agents/schemas.ts`                                          | Attribution evidence, unchanged regions, stable IDs, current-ID uniqueness, independent discoveries and historical status updates.                                                                                  |
| `src/agents/runner.ts`                                           | Current/additional/history finding-set validation in bounded output repair.                                                                                                                                         |
| `src/agents/context.ts`                                          | Original task boundary, current IDs, history, attribution guidance and filtered authorized remediation.                                                                                                             |
| `src/workflow/security-risk-review.ts`                           | Unrelated findings bypass risk-acceptance gates; applicable recorded acceptance is restored.                                                                                                                        |
| `src/workflow/report.ts`                                         | Scope-aware gate reporting and managed finding records.                                                                                                                                                             |
| `templates/agents/{pentester,security-reviewer,commit-agent}.md` | Attribution, current/history separation, independent discoveries and managed commit instructions.                                                                                                                   |

`tests/engine.ts` directly re-exports the production engine; it no longer auto-approves fixture Contracts or overrides invocation. Existing command, file-access and scope-extension orchestration tests now exercise that engine without a hidden Contract decision. Historical security fixtures supply concrete comparison evidence.

## Regression coverage

`tests/security-scope.test.ts`, `tests/security-scope-integration.test.ts` and `tests/fixtures/finding-crash-worker.ts` cover the required matrix through real orchestration, persistence, snapshots, recovery, command execution and Git commits:

| Required case | Coverage                                                                                                                                                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1             | Self-contained replay of the supplied `8a62a5f4` Address Contract: PHP model/request/controller/resource/migration fixtures and extended executable validation; unrelated verification remains unchanged and is committed to the report. |
| 2             | Untouched high-severity verification vulnerability completes without remediation.                                                                                                                                                        |
| 3–5           | Executed authorization bypass, removed protection and demonstrably increased anonymous access; attributable findings require remediation.                                                                                                |
| 6             | Resolved/accepted history remains separate; applicable acceptance survives retries; identical resolved evidence cannot restart remediation.                                                                                              |
| 7–8           | One current finding plus five historical IDs; real PiRunner corrects mixed output in one session with tools disabled.                                                                                                                    |
| 9             | Unrelated findings survive a genuine design cycle without becoming new Contract requirements.                                                                                                                                            |
| 10–12         | Report creation, tracked update, snapshot entry/hash checks, preserved user content and deduplication across changed retry IDs.                                                                                                          |
| 13            | Competing lock owner is rejected; serialized same/different finding updates preserve records.                                                                                                                                            |
| 14            | External report replacement before commit blocks without adopting its contents.                                                                                                                                                          |
| 15            | Separate processes exit before write and after rename/before completion persistence; normal recovery produces one exact report.                                                                                                          |
| 16–18         | Newly untracked report and dirty tracked/untracked reports enter exact authorized commits; unrelated drafts stay unstaged; committed bytes equal intended content.                                                                       |
| 19            | No findings creates no report and commits only authorized implementation.                                                                                                                                                                |
| 20–21         | Genuine local and design remediation remain distinct, without disabling security gates.                                                                                                                                                  |
| 22            | Process/state rehydration preserves original request and attribution; rewritten boundaries are rejected.                                                                                                                                 |
| 23            | In-scope revised Contracts proceed automatically; unrelated findings remain documentation only.                                                                                                                                          |

`tests/automatic-contract-progression.test.ts` additionally covers automatic progression through the real Telegram router with no remote or replacement local prompt, restart before implementation, obsolete pending approval recovery, retained sensitive-path approval, HEAD drift, inconsistent recovery records and archival of prior user decisions. Existing tests retain uncertainty retry, independent Reviewer discoveries, historical status persistence and unchanged vulnerable regions adjacent to authorized changes.

The Address replay tests Pi-Team orchestration against a self-contained Laravel source fixture. It does not execute HAPAK or a complete Laravel installation. No HAPAK source or historical workflow outcomes were modified.

## Contract approval removal regression matrix

| Requirement | Orchestration and routing coverage                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2         | `security-scope.test.ts`: normal automatic progression; `automatic-contract-progression.test.ts`: production engine and UserInteractionService through the Telegram router with no remote or replacement local request.                                                                      |
| 3           | `research-clarification.test.ts`: questions pause Researcher, survive restart, and rerun research with mapped answers before Solvers.                                                                                                                                                        |
| 4           | `runtime-command-approval.test.ts`, `approval-recovery.test.ts`, `approval-recovery-crash.test.ts`: exact command decisions, cancellation, persisted permissions, terminated continuations and explicit recovery.                                                                            |
| 5           | `file-permissions.test.ts`, `implementation-contract.test.ts`: file access and sensitive-path decisions remain required and exact.                                                                                                                                                           |
| 6           | `runtime-contract-path-approval.test.ts`, `contract-extension-approval.test.ts`: user-approved additional paths/operations persist; denied and stale decisions never authorize writes.                                                                                                       |
| 7–8         | `security-scope-integration.test.ts`: unrelated findings are documented without remediation, introduced/regressed/materially worsened defects require local or design remediation, and undetermined attribution blocks for review.                                                           |
| 9           | `security-scope.test.ts`, `security-scope-integration.test.ts`: managed snapshots, integrity checks, exact final commits, preserved user content and process-interruption recovery.                                                                                                          |
| 10          | `security-scope-integration.test.ts`: current finding IDs stay separate from five historical findings through output repair and routing.                                                                                                                                                     |
| 11–12       | `automatic-contract-progression.test.ts`: persisted IMPLEMENT and obsolete WAITING_USER records resume without approval, repeated restart does not duplicate implementation, drift still blocks, sensitive-path approval remains required, and inconsistent records preserve the saved file. |

## Contract approval removal verification

- Focused orchestration and security regressions: `npx tsx --test --test-concurrency=4 tests/automatic-contract-progression.test.ts tests/security-scope.test.ts tests/security-scope-integration.test.ts` — **48 passed, 0 failed, 0 skipped**.
- Full verification: `npm run check` — **passed**: TypeScript checking, repository formatting checks, and **1,063 tests passed, 0 failed, 3 skipped** (1,066 total; test duration 178.277 seconds).
- The three environment skips are optional Linux Bubblewrap coverage and two native Windows launcher tests.
- Explicit Prettier verification of this document and `git diff --check` passed.
- Changes are confined to Pi-Team. Existing uncommitted approval UI and recovery work was preserved. No HAPAK files were changed and no source-checkout commit was created. Integration tests created and verified commits only in their isolated fixture repositories.

## Prior scope-enforcement verification (before Contract approval removal)

- Focused security verification: `npx tsx --test tests/security-risk-review.test.ts tests/security-scope.test.ts tests/security-scope-integration.test.ts` — **73 passed, 0 failed** (40 scope regressions and 33 accepted-risk compatibility tests).
- Normal verification: `npm run check` — **passed**: TypeScript checking, repository formatting checks, and **1,055 tests passed, 0 failed, 3 skipped** (1,058 total).
- The three skips are the optional Linux Bubblewrap integration and the two native Windows launcher tests.
- `git diff --check` and an explicit Prettier check of this report passed.
- Existing checkout changes were preserved. No commit of this checkout was created; regression tests created and verified implementation/report commits in isolated fixture repositories.

## Security, compatibility and remaining limits

- Approval, sandbox, read-only review restrictions, repository locking, command validation, secret scanning and mandatory gates remain active. Invalid attribution and integrity failures fail closed.
- Security Reviewer output correction remains bounded to two attempts when the legacy zero/unlimited repair setting is used. Other roles retain their existing configuration behavior.
- Existing saved state remains readable through migration and optional/defaulted fields. Implementation does not require Contract approval. Missing historical attribution must be established before new remediation or waiver; old outcomes are not retroactively changed.
- Attribution validates supplied repository evidence; it does not prove semantic causality or execution-path completeness mathematically. Those still require competent review.
- Without an explicit stable ID, renamed legacy findings can need manual identity reconciliation. Evidence fingerprints are deliberately conservative: changing reviewed evidence can require renewed acceptance.
- Acceptance is workflow-scoped. The report preserves repository history; it does not grant blanket risk acceptance to unrelated future workflows.
- Existing staged user changes, ignored report paths, conflicting external edits or explicit commit-policy exclusions can require manual reconciliation. These remain integrity/policy failures rather than automatic security-remediation cycles.
- Crash tests cover process termination on Linux. Two Windows launcher tests and the optional Linux Bubblewrap test remain environment-skipped on this host.
