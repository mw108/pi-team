import {
  securityFindings,
  acceptedSecurityFinding,
  recordSecurityHistory,
  recordHistoricalStatusUpdates,
  rememberAcceptedSecurityRisks,
  scopeApproved,
  digest,
  validateSecurityAttribution,
  securityDisposition,
} from "./security-scope.ts";
import { persistManagedFindings } from "./managed-findings.ts";
import {
  runWithExecutionContext,
  captureProcessIdentity,
  inspectExecution,
  type ExecutionContext,
} from "./execution-identity.ts";
import {
  resolvedCommandApproval,
  commandApprovalRecoveryBlocker,
  commandApprovalRecoveryEvent,
  savedCommandApprovalMismatch,
} from "./command-approval-recovery.ts";
import {
  assessInterruptedGate,
  formatInterruptedGateAssessment,
} from "./interrupted-gate-assessment.ts";
import {
  RuntimeCommandApprovalCoordinator,
  type AttemptControl,
} from "./approval-coordinator.ts";
import { appendFile, readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { resolve } from "node:path";
import { projectRootSync } from "../config/project.ts";
import {
  loadProjectInstructions,
  projectInstructionsDrift,
  validateProjectInstructions,
} from "./project-instructions.ts";
import {
  loadConfig,
  snapshotDefinition,
  type TeamDefinition,
} from "../config/loader.ts";
import type { AgentRunner } from "../agents/runner.ts";
import { normalizedResponseForLog } from "../agents/normalized-response.ts";
import {
  MutationStatePersistenceError,
  type ObservedFileMutation,
} from "../agents/mutation-attribution.ts";
import { resolveRequestTimeout } from "../agents/request-timeout.ts";
import {
  parseResult,
  contractSchema,
  pentestSchema,
  type Role,
  type Question,
} from "../agents/schemas.ts";
import {
  assertRelative,
  contractIdentity,
  effectiveContractIdentity,
  effectiveContractAuthorization,
  contractPaths,
  workflowScopePaths,
  validateContractPaths,
  validateContractPathRequest,
} from "../agents/permissions.ts";
import {
  classifyPath,
  policyPath,
  normalizedRepositoryPath,
  isWithinPath,
  permissionPatternMatches,
} from "../agents/path-policy.ts";
import {
  discoverCommands,
  commandKey,
  effectiveConfig,
} from "../agents/discovery.ts";
import type { TeamConfig, Command } from "../config/schema.ts";
import { isNonCommittablePath } from "./commit-paths.ts";
import {
  normalizedRuntimeCommand,
  proposeSimilarRule,
  type RuntimeCommandRequest,
} from "../agents/runtime-commands.ts";
import { getAgentDisplayName } from "../ui/agent-name.ts";
import {
  StatePersistenceError,
  StateStore,
  statePersistenceError,
} from "./persistence.ts";
import { scanCommitSecrets } from "../security/secret-scan.ts";
import {
  CredentialApprovalRequired,
  credentialFindingPrompt,
  credentialIdentity,
  sameCredentialApproval,
  sameCredentialFinding,
} from "./credential-findings.ts";
import {
  baseline,
  git,
  head,
  hashes,
  dirtyPaths,
  gateSnapshot,
  unexpectedWorkflowPaths,
  unexpectedWorkflowChanges,
  assertContractExtensionEligible,
  ContractExtensionApprovalRequired,
  type UnexpectedWorkflowChange,
  classifyOrphanedImplementation,
  classifyAttributedImplementation,
  discardAttributedImplementation,
  prepareCommit,
  determineAuthoritativeCommitSelection,
  createCommit,
  recoverCommitFromIntent,
  repositorySnapshot,
  compareRepositorySnapshots,
  formatRepositoryDrift,
} from "./git.ts";
import {
  record,
  block,
  newState,
  validateState,
  type WorkflowState,
  type Phase,
  type ApprovalRequest,
  type CredentialFindingApproval,
  type CredentialFindingIdentity,
} from "./state.ts";
import { fix, phaseRoles, getPhaseRoles, transition } from "./router.ts";
import {
  pentestUnavailabilityRequest,
  pentestUnavailableResultHash,
} from "./pentest-unavailability.ts";
import {
  restoreAcceptedSecurityRiskReview,
  currentSecurityRiskReview,
  isLegacySecurityRiskBlock,
  matchingSecurityRiskReview,
  requestSecurityRiskReview,
  securityRiskQuestion,
} from "./security-risk-review.ts";
import {
  classifyVerifiedCommand,
  recordVerifiedCommandResult,
} from "./verified-commands.ts";
import { recordCommandPurposeMismatch } from "./command-purpose-mismatch.ts";
import {
  getActiveSolverIds,
  getRequiredSuccessfulSolverCount,
  getFailureBudgetUsed,
  inactiveSolverError,
} from "../config/solvers.ts";
import { solverIds } from "../agents/schemas.ts";
import {
  getWorkflowRecoveryPlan,
  classifyManualRetry,
  interruptedQualityGate,
  interruptedMutationRecovery,
  pendingFixRequirements,
  recoverableAnsweredImplementorRewind,
  classifyQualityGateBlocker,
  clearQualityGateBlocker,
  isLegacyManualCommitBlock,
} from "./recovery.ts";
import {
  analyzeConfigDrift,
  acceptConfigDrift,
  driftSummary,
} from "../config/drift.ts";
import { getErrorMessage } from "../agents/error-message.ts";
import { toolCallSummary } from "../agents/tool-summary.ts";
import {
  commandSummary,
  sanitizeCommandForLog,
  commandOutcomeForLog,
  formatCommandLine,
} from "../agents/command-observability.ts";
import {
  approvedCommandsForRole,
  type HostCommandApprovalContext,
} from "../agents/commands.ts";
import type { AgentEvent } from "../ui/runtime.ts";
import {
  AgentAbortedByUserError,
  AgentSupersededForRetryError,
  AgentDoomLoopError,
  AgentOutputError,
  AgentTimeoutError,
  ProviderRequestDeadlineError,
  ReasoningStallError,
  classifyFailure,
  explainFailure,
  getAgentTimeoutMs,
  safeFailureLabel,
} from "../agents/errors.ts";
import { resolveProviderRequestLimits } from "../agents/provider-request-limits.ts";
import { ActiveSessionRegistry } from "../agents/active-sessions.ts";
import {
  AgentLogStore,
  AttemptLogger,
  redactVisibleText,
} from "./agent-logs.ts";
import { classifyToolActivity } from "../ui/activity.ts";
import {
  containsTerminated,
  firstErrorCode,
  serializeErrorDiagnostics,
} from "../agents/error-diagnostics.ts";
import type { ProviderRequestEvent } from "../agents/network-retry.ts";
import type { AgentHumanInputWait } from "../agents/agent-timeout.ts";
import {
  buildCompletionReportInput,
  finalizeReport,
  fallbackReport,
  type CompletionReportInput,
} from "./report.ts";
const mutatingRoles: Role[] = [
  "implementor",
  "tester",
  "pentester",
  "commitAgent",
];
export interface EngineUI {
  progress(state: WorkflowState): void;
  ask(question: Question, signal?: AbortSignal): Promise<string | undefined>;
  askResearchQuestions?(
    questions: string[],
    signal?: AbortSignal,
  ): Promise<{ question: string; answer: string }[] | undefined>;
  approve?(
    request: ApprovalRequest,
    signal?: AbortSignal,
  ): Promise<string[] | undefined>;
  agentEvent?(event: AgentEvent): void;
}
export class WorkflowEngine {
  readonly store: StateStore;
  readonly logs: AgentLogStore;
  readonly sessions = new ActiveSessionRegistry();
  private readonly activeAttempts = new Map<Role, AttemptControl>();
  private readonly retryRequests = new Set<Role>();
  private readonly manualReruns = new Set<Role>();
  private pendingRewind?: { workflowId: string; role: Role; phase: Phase };
  private running = false;
  private runningWorkflowId?: string;
  private ownedState?: WorkflowState;
  private continuingPhase?: Phase;
  private historyWrite = Promise.resolve();
  private persistenceFailure?: StatePersistenceError;
  private credentialOneShot: CredentialFindingIdentity[] = [];
  private stopForPersistenceFailure(failure: StatePersistenceError) {
    this.persistenceFailure ??= failure;
    for (const attempt of this.activeAttempts.values())
      attempt.controller.abort();
    return this.persistenceFailure;
  }
  private contractExtensionPrompt(
    change: UnexpectedWorkflowChange,
  ): ApprovalRequest {
    const operation =
      change.operation[0].toUpperCase() + change.operation.slice(1);
    return {
      kind: "contractExtension",
      title: "File outside Implementation Contract",
      prompt: `Repository contains a change outside the Implementation Contract:\n\n${change.path}\n\nOperation: ${operation}\n\nWhat do you want to do?`,
      options: [
        {
          value: "include",
          label: "Include",
          description:
            "Include this exact path and operation for this workflow",
        },
        {
          value: "deny",
          label: "Deny",
          description: "Keep the path outside the authorized scope and block",
        },
      ],
    };
  }
  private async queueContractExtensionApproval(
    s: WorkflowState,
    changes?: UnexpectedWorkflowChange[],
  ): Promise<boolean> {
    let unexpected: UnexpectedWorkflowChange[];
    try {
      unexpected = changes ?? (await unexpectedWorkflowChanges(s));
      if (!unexpected.length) return true;
      for (const change of unexpected)
        await assertContractExtensionEligible(s, change);
    } catch (error) {
      record(
        s,
        "contract_extension_rejected_by_security",
        getErrorMessage(error),
      );
      block(
        s,
        `Contract extension rejected by repository security: ${getErrorMessage(error)}`,
      );
      await this.store.save(s);
      return false;
    }
    const resume = s.phase === "WAITING_USER" ? s.resumePhase : s.phase;
    if (s.phase !== "WAITING_USER") s.resumePhase = s.phase;
    const pendingByIdentity = new Map(
      s.pendingContractExtensions.map((item) => [
        `${item.operation}:${policyPath(item.path)}`,
        item,
      ]),
    );
    s.pendingContractExtensions = unexpected.map((change) => {
      const identity = `${change.operation}:${policyPath(change.path)}`;
      const existing = pendingByIdentity.get(identity);
      if (existing) return existing;
      const detectedPhase = (
        [
          "CODE_REVIEW",
          "PENTEST",
          "SECURITY_REVIEW",
          "TEST",
          "COMMIT",
        ] as Phase[]
      ).includes(resume as Phase)
        ? (resume as
            "CODE_REVIEW" | "PENTEST" | "SECURITY_REVIEW" | "TEST" | "COMMIT")
        : "CODE_REVIEW";
      const pending = {
        workflowId: s.id,
        requestId: randomUUID(),
        path: change.path,
        operation: change.operation,
        detectedPhase,
      };
      record(
        s,
        "contract_extension_approval_requested",
        JSON.stringify({
          workflowId: s.id,
          phase: pending.detectedPhase,
          path: pending.path,
          operation: pending.operation,
        }),
      );
      return pending;
    });
    s.phase = "WAITING_USER";
    delete s.blocker;
    await this.store.save(s);
    this.ui.progress(s);
    return false;
  }
  private async ensureSensitivePathApproval(s: WorkflowState) {
    const contract = s.results.reviewer
      ? contractSchema.parse(s.results.reviewer)
      : undefined;
    if (!contract) return true;
    const identity = effectiveContractIdentity(
      contract,
      s.workflowApprovedContractPaths,
    );
    if (s.sensitiveApprovalContractHash !== identity) {
      const currentScope = new Set(workflowScopePaths(s).map(policyPath));
      s.approvedSensitivePaths = s.approvedSensitivePaths.filter(
        (path) =>
          currentScope.has(policyPath(path)) &&
          classifyPath(path) === "requires_user_approval",
      );
      s.sensitiveApprovalContractHash = identity;
    }
    const sensitive = [
      ...new Set(
        workflowScopePaths(s).filter(
          (path) =>
            classifyPath(path) === "requires_user_approval" &&
            !s.config.permissions.files.allowWrite.some((pattern) =>
              permissionPatternMatches(pattern, path),
            ) &&
            !s.runtimeFileApprovals.some(
              (grant) =>
                grant.operation === "write" && grant.path === policyPath(path),
            ) &&
            !s.approvedSensitivePaths.includes(policyPath(path)),
        ),
      ),
    ];
    if (!sensitive.length) return true;
    await this.requestApproval(s, {
      kind: "sensitivePaths",
      title: "Allow sensitive file changes?",
      prompt: `Sensitive files requested for modification:\n\n${sensitive.map((path) => `- ${path}`).join("\n")}\n\nReason:\n${contract.goal}\n\nApproval applies to these exact paths in this workflow and this effective contract scope only.`,
      options: [
        {
          value: "allow",
          label: "Allow for this workflow",
          description: "Approve the displayed exact paths for this workflow",
        },
        {
          value: "deny",
          label: "Deny",
          description: "Block the workflow",
        },
      ],
    });
    return false;
  }
  private async requestCredentialFindingApproval(
    s: WorkflowState,
    error: CredentialApprovalRequired,
  ) {
    s.pendingCredentialFinding = {
      ...error.identity,
      ...(error.line ? { line: error.line } : {}),
      ...(error.excerpt ? { excerpt: error.excerpt } : {}),
    };
    record(
      s,
      "credential_finding_approval_requested",
      JSON.stringify({
        scanner: error.identity.scanner,
        findingType: error.identity.ruleId,
        path: error.identity.path,
        line: error.line,
        fingerprint: error.identity.findingFingerprint,
        availableScopes: [
          "one_shot_exact_finding",
          "workflow_exact_finding",
          "workflow_file_finding_type",
          "workflow_finding_type",
        ],
      }),
    );
    await this.requestApproval(
      s,
      credentialFindingPrompt(s.pendingCredentialFinding),
    );
  }
  private readonly commandApprovals = new RuntimeCommandApprovalCoordinator({
    activeAttempt: (role) => this.activeAttempts.get(role),
    emitAgentEvent: (event) => this.emitAgentEvent(event),
    persistAttempt: (state, event, detail, meta) =>
      this.persistAttempt(state, event, detail, meta),
    progress: (state) => this.ui.progress(state),
    approve: (request, signal) =>
      this.ui.approve?.(request, signal) ?? Promise.resolve(undefined),
    save: (state) => this.store.save(state),
  });
  private runtimeApprovalPrompt(
    s: WorkflowState,
    role: Role,
    command: Command,
    purpose: string,
    context?: HostCommandApprovalContext,
  ) {
    return this.commandApprovals.runtimeApprovalPrompt(
      s,
      role,
      command,
      purpose,
      context,
    );
  }
  private saveRuntimeApproval(
    s: WorkflowState,
    role: Role,
    command: Command,
    choice: string,
  ) {
    this.commandApprovals.saveRuntimeApproval(s, role, command, choice);
  }
  private runtimeCommandApproval(
    s: WorkflowState,
    agentState: WorkflowState,
    role: Role,
    control: AttemptControl,
    command: Command,
    request: RuntimeCommandRequest,
    signal: AbortSignal | undefined,
    log: (event: { type: string; [key: string]: unknown }) => void,
    waitForHumanInput?: AgentHumanInputWait,
    context?: HostCommandApprovalContext,
  ) {
    return this.commandApprovals.approve(
      s,
      agentState,
      role,
      control,
      command,
      request,
      signal,
      log,
      waitForHumanInput,
      context,
    );
  }
  private async persistAttempt(
    state: WorkflowState,
    event: string,
    detail: string,
    meta: NonNullable<WorkflowState["history"][number]["meta"]>,
  ) {
    if (this.persistenceFailure) throw this.persistenceFailure;
    try {
      const execution = state.executions.find(
        (e) => e.agent === meta.agent && e.attempt === meta.attempt,
      );
      if (execution && event === "agent_attempt_completed")
        execution.status = "COMPLETED";
      if (execution && event === "agent_attempt_failed")
        execution.status = "INTERRUPTED";
      record(state, event, detail, meta);
      // Snapshot when the serialized write enters StateStore, not before older
      // writes drain: identity callbacks must not overwrite newer state.
      const pending = this.historyWrite.then(() => this.store.save(state));
      this.historyWrite = pending.catch(() => {});
      await pending;
    } catch (error) {
      const failure =
        statePersistenceError(error) ??
        new StatePersistenceError(state.id, error);
      throw this.stopForPersistenceFailure(failure);
    }
  }
  private emitAgentEvent(event: AgentEvent) {
    try {
      this.ui.agentEvent?.(event);
    } catch {
      // Progress is observational; it must not change routing or permissions.
    }
  }
  constructor(
    readonly cwd: string,
    readonly runner: AgentRunner,
    readonly ui: EngineUI,
  ) {
    this.cwd = projectRootSync(cwd);
    this.store = new StateStore(this.cwd);
    this.logs = new AgentLogStore(this.cwd);
  }
  activeAttempt(role: Role) {
    return this.activeAttempts.get(role);
  }
  async steer(state: WorkflowState, role: Role, message: string) {
    this.assertActiveAgent(state, role);
    if (!message.trim()) throw new Error("Steering message is required.");
    const attempt = this.activeAttempts.get(role);
    if (
      !attempt ||
      attempt.workflowId !== state.id ||
      attempt.intention ||
      attempt.settled
    )
      throw new Error(
        `Agent "${getAgentDisplayName(state.config, role)}" (${role}) is not currently running.`,
      );
    const logger = new AttemptLogger(
      this.logs.path(state.id, role, attempt.attempt),
    );
    logger.append({
      type: "agent_steer_requested",
      agent: role,
      attempt: attempt.attempt,
    });
    await logger.flush();
    const entry = await this.sessions.steer(state.id, role, message);
    entry.resetDoomLoop?.();
    logger.append({
      type: "agent_steer",
      agent: role,
      attempt: attempt.attempt,
      message: redactVisibleText(message),
    });
    await logger.flush();
    await this.persistAttempt(
      state,
      "agent_steered",
      `${role} steering message queued`,
      { agent: role, attempt: attempt.attempt },
    );
    this.emitAgentEvent({ type: "steer", role });
    const clearWhenConsumed = () => {
      if (
        this.sessions.get(state.id, role) !== entry ||
        entry.session.getSteeringMessages().length === 0
      ) {
        this.emitAgentEvent({ type: "steerClear", role });
        return;
      }
      setTimeout(clearWhenConsumed, 250).unref?.();
    };
    setTimeout(clearWhenConsumed, 250).unref?.();
  }
  async abortAgent(state: WorkflowState, role: Role) {
    this.assertActiveAgent(state, role);
    const control = this.activeAttempts.get(role);
    if (
      !control ||
      control.workflowId !== state.id ||
      control.intention ||
      control.settled
    )
      throw new Error(
        `Agent "${getAgentDisplayName(state.config, role)}" (${role}) is not currently running.`,
      );
    control.intention = "abort";
    const session = this.sessions.get(state.id, role);
    if (session) session.state = "aborting";
    this.emitAgentEvent({ type: "aborting", role });
    control.controller.abort();
  }
  async abortInterruptedRecovery(state: WorkflowState, role: Role) {
    const unlock = await this.store.lock();
    try {
      const latest = await this.store.latest();
      if (!latest || latest.id !== state.id)
        throw new Error("Workflow mismatch for interrupted recovery.");
      for (const key of Object.keys(state))
        delete (state as Record<string, unknown>)[key];
      Object.assign(state, latest);
      const recovery = interruptedMutationRecovery(state);
      if (!recovery || recovery.agent !== role)
        throw new Error(`Agent ${role} has no interrupted recovery to abort.`);
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length
      )
        throw new Error(`Agent ${role} is currently active.`);
      if (state.manualRetry && state.manualRetry.agent !== role)
        throw new Error(
          `Cannot clear unrelated manual retry for ${state.manualRetry.agent}.`,
        );
      delete state.manualRetry;
      delete state.inFlight;
      delete state.interruptedMutationRecovery;
      state.blocker =
        "Workflow aborted after interrupted Implementor run; repository changes preserved";
      record(
        state,
        "interrupted_mutation_recovery_aborted",
        `implementor attempt ${recovery.attempt}`,
        {
          agent: role,
          attempt: recovery.attempt,
        },
      );
      await this.store.save(state);
    } finally {
      await unlock();
    }
  }
  async abortPersisted(state: WorkflowState, role?: Role) {
    const unlock = await this.store.lock();
    try {
      const latest = await this.store.latest();
      if (!latest || latest.id !== state.id)
        throw new Error("Workflow mismatch for abort.");
      if (latest.phase === "DONE" || latest.phase === "ABORTED")
        throw new Error("Workflow is already terminal.");
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length
      )
        throw new Error("Workflow is currently active.");
      if (role && latest.manualRetry && latest.manualRetry.agent !== role)
        throw new Error(
          `Pending retry belongs to ${latest.manualRetry.agent}; use /team-abort ${latest.manualRetry.agent} or /team-abort.`,
        );
      for (const key of Object.keys(state))
        delete (state as Record<string, unknown>)[key];
      Object.assign(state, latest);
      this.abortState(state, role ?? "workflow");
      await this.store.save(state);
    } finally {
      await unlock();
    }
  }
  private abortState(state: WorkflowState, reason: string) {
    delete state.manualRetry;
    delete state.inFlight;
    delete state.pendingApproval;
    delete state.pendingCredentialFinding;
    delete state.pendingQuestion;
    delete state.pendingResearchQuestions;
    delete state.driftCandidate;
    delete state.resumePhase;
    if (state.securityRiskReview?.status === "pending")
      delete state.securityRiskReview;
    state.phase = "ABORTED";
    record(state, "workflow_aborted", reason);
  }
  private applyRecordedPentestDecision(state: WorkflowState) {
    const review = state.pentestUnavailabilityReview;
    if (!review || review.status === "pending" || review.transitionedAt) return;
    const result = pentestSchema.parse(state.results.pentester);
    if (
      result.status !== "PENTEST_UNAVAILABLE" ||
      pentestUnavailableResultHash(result) !== review.resultHash
    )
      throw new Error(
        "Pentest evidence changed after the user decision; retry the Pen Tester",
      );
    const transitionedAt = new Date().toISOString();
    if (review.status === "ignored") {
      state.results.previous_pentester = result;
      state.phase = "PENTEST";
      record(
        state,
        "pentest_limitation_ignored",
        JSON.stringify({
          resultHash: review.resultHash,
          affectedTests: review.affectedTests.map((test) => test.id),
          resultingTransition: "PENTEST",
        }),
      );
    } else if (review.status === "skipped") {
      state.results.pentester = pentestSchema.parse({
        status: "PENTEST_SKIPPED_BY_USER",
        findings: result.findings,
        coverage: result.coverage,
        limitations: result.limitations,
        affectedTests: result.affectedTests,
        userDecision: {
          action: "SKIP_PENTEST_FOR_WORKFLOW",
          decidedAt: review.decidedAt,
          resultHash: review.resultHash,
        },
      });
      state.phase = "SECURITY_REVIEW";
      record(
        state,
        "pentest_skipped_by_user",
        JSON.stringify({
          resultHash: review.resultHash,
          affectedTests: review.affectedTests.map((test) => test.id),
          resultingTransition: "SECURITY_REVIEW",
        }),
      );
    } else {
      state.phase = "ABORTED";
      delete state.inFlight;
      delete state.manualRetry;
      record(
        state,
        "workflow_stopped_by_user",
        JSON.stringify({
          reason: "Pentest coverage limitation",
          resultHash: review.resultHash,
          affectedTests: review.affectedTests.map((test) => test.id),
          resultingTransition: "ABORTED",
        }),
      );
    }
    delete state.pendingApproval;
    delete state.resumePhase;
    delete state.blocker;
    review.transitionedAt = transitionedAt;
  }
  retryConfirmation(state: WorkflowState, role: Role) {
    if (
      role === "securityReviewer" &&
      (state.securityRiskReview?.status === "pending" ||
        isLegacySecurityRiskBlock(state))
    )
      return undefined;
    if (state.manualRetry?.agent === role) return undefined;
    if (pendingFixRequirements(state)) return undefined;
    if (role === "reporter" && state.reportFailure) return undefined;
    if (
      (role === "pentester" || role === "tester") &&
      classifyQualityGateBlocker(state)?.kind === "owned"
    )
      return undefined;
    const settled = this.activeAttempts.get(role);
    if (
      !state.results[role] &&
      !(settled?.workflowId === state.id && settled.settled)
    )
      return undefined;
    const downstream = this.dependentRoles(role).filter(
      (key) => state.results[key],
    );
    return `${getAgentDisplayName(state.config, role)} (${role}) already completed successfully. Retrying will replace its result${downstream.length ? ` and invalidate ${downstream.map((id) => getAgentDisplayName(state.config, id)).join(", ")}` : ""}. Continue?`;
  }
  async retryAgent(
    state: WorkflowState,
    role: Role,
    confirmed = false,
    mode?: "keep" | "discard" | "override" | "revalidate" | "recover",
  ) {
    if (
      mode !== undefined &&
      mode !== "keep" &&
      mode !== "discard" &&
      mode !== "override" &&
      mode !== "revalidate" &&
      mode !== "recover"
    )
      throw new Error(
        "Usage: /team-retry <agent-id> [keep|discard|override] or /team-retry <tester|pentester> revalidate",
      );
    // An active run already owns the workflow lock. Detached retries take it
    // here and refresh state so a second process cannot replay a stale retry.
    if (mode && this.running)
      throw new Error("Cannot recover while a workflow run is active.");
    if (this.running) return this.retryAgentLocked(state, role, confirmed);
    const unlock = await this.store.lock();
    try {
      if (
        mode === "override" ||
        mode === "recover" ||
        state !== this.ownedState
      ) {
        const latest = await this.store.latest();
        if (!latest || latest.id !== state.id)
          throw new Error(
            "Workflow mismatch for agent retry; reload the latest state.",
          );
        for (const key of Object.keys(state))
          delete (state as Record<string, unknown>)[key];
        Object.assign(state, latest);
      }
      return await this.retryAgentLocked(state, role, confirmed, mode);
    } finally {
      await unlock();
    }
  }
  private async retryAgentLocked(
    state: WorkflowState,
    role: Role,
    confirmed: boolean,
    mode?: "keep" | "discard" | "override" | "revalidate" | "recover",
  ) {
    this.assertActiveAgent(state, role);
    const instructionDrift = await projectInstructionsDrift(
      this.cwd,
      state.projectInstructions,
    );
    if (instructionDrift) throw new Error(instructionDrift);
    const label = getAgentDisplayName(state.config, role);
    if (!this.running && resolvedCommandApproval(state))
      await this.reconcileCommandApproval(state);
    if (
      !mode &&
      (role === "pentester" || role === "tester") &&
      resolvedCommandApproval(state)?.agent === role
    )
      throw new Error(
        `The previous command approval is resolved, but its command continuation ended. Inspect effects and use /team-retry ${role} recover; ordinary retry cannot bypass recovery.`,
      );
    if (mode === "recover") {
      if (role !== "pentester" && role !== "tester")
        throw new Error(
          "Crash recovery is available only for Pentester or Tester.",
        );
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length ||
        this.retryRequests.size
      )
        throw new Error("Workflow or agent is already active.");
      const plan = await getWorkflowRecoveryPlan(state, this.cwd);
      if (
        plan.kind !== "interrupted-quality-gate" ||
        plan.agentId !== role ||
        interruptedQualityGate(state, role) !== plan.attempt
      )
        throw new Error(
          `${plan.reason} Next safe action: ${plan.actions.map((a) => a.command).join(" · ")}`,
        );
      if (!state.gateRepositorySnapshot || !state.gateHashes)
        throw new Error(
          "Missing pre-attempt repository snapshot or gate hashes; inspect repository and abort.",
        );
      const assessment = await assessInterruptedGate(state, role, plan.attempt);
      if (!assessment.eligible)
        throw new Error(formatInterruptedGateAssessment(assessment));
      const reviewedState = JSON.stringify(await this.store.load(state.id));
      const verify = async () => {
        const next = await assessInterruptedGate(state, role, plan.attempt);
        if (
          !next.eligible ||
          next.fingerprint !== assessment.fingerprint ||
          JSON.stringify(await this.store.load(state.id)) !== reviewedState
        )
          throw new Error(
            `Repository changed or recovery conditions changed during review; request recovery again.\n${formatInterruptedGateAssessment(next)}`,
          );
      };
      const commands = state.commandMutationEvidence.filter(
        (e) => e.agent === role && e.attempt === plan.attempt,
      );
      const commandSummary = commands
        .slice(0, 10)
        .map(
          (e) =>
            `${formatCommandLine({ ...e, id: e.commandId })} (${e.risk}, ${e.attribution})`,
        )
        .join("\n");
      const selected = await this.ui.approve?.({
        kind: "manualRetry",
        title: `Recover ${label} attempt ${plan.attempt}?`,
        prompt: `${formatInterruptedGateAssessment(assessment)}\nProposed next action: ${assessment.status === "UNCHANGED" ? "Start a new attempt" : "Preserve changes and rerun CODE_REVIEW before retrying"}.\n${commands.length} recorded command mutation evidence item(s) exist for this attempt.${commandSummary ? `\n${commandSummary}` : ""}${commands.length > 10 ? "\nAdditional command evidence is in workflow history." : ""}\nThe interrupted agent may have affected databases, external services, ignored files, or files outside the repository; those effects cannot be excluded. Review them before retrying.`,
        options: [
          {
            value: "recover",
            label: "Recover",
            description: "Start a new attempt after reviewing effects",
          },
          {
            value: "cancel",
            label: "Cancel",
            description: "Leave the workflow blocked",
          },
        ],
      });
      if (selected?.length !== 1 || selected[0] !== "recover")
        throw new Error("Recovery cancelled; workflow remains blocked.");
      await verify();
      const reviewedPlan = await getWorkflowRecoveryPlan(state, this.cwd);
      if (
        reviewedPlan.kind !== "interrupted-quality-gate" ||
        reviewedPlan.agentId !== role ||
        reviewedPlan.attempt !== plan.attempt
      )
        throw new Error(
          "Recovery conditions changed during review; request recovery again.",
        );
      record(
        state,
        "interrupted_agent_recovery_accepted",
        `${role} interrupted attempt ${plan.attempt} reviewed`,
        { agent: role, attempt: plan.attempt },
      );
      const revalidate =
        assessment.status === "ATTRIBUTABLE_TO_INTERRUPTED_ATTEMPT";
      if (resolvedCommandApproval(state)) {
        if (state.results[role])
          (state.results as Record<string, unknown>)[`previous_${role}`] =
            state.results[role];
        delete state.results[role];
        this.invalidateDependents(state, role);
      }
      if (revalidate) {
        if (state.results.codeReviewer)
          state.results.previous_codeReviewer = state.results.codeReviewer;
        delete state.results.codeReviewer;
        this.invalidateDependents(state, "codeReviewer");
      }
      state.phase = revalidate
        ? "CODE_REVIEW"
        : role === "pentester"
          ? "PENTEST"
          : "TEST";
      delete state.blocker;
      delete state.inFlight;
      if (revalidate) delete state.manualRetry;
      else state.manualRetry = { agent: role, phase: state.phase };
      record(
        state,
        "interrupted_agent_recovery_assessment",
        JSON.stringify(assessment),
      );
      record(state, "agent_retry_requested_by_user", `${role} crash recovery`, {
        agent: role,
        attempt: plan.attempt,
      });
      await this.store.save(state);
      // The lock is released before the command launches run(); force that
      // handoff to reload in case another process consumed the decision.
      this.ownedState = undefined;
      return "prepared";
    }
    // An interrupted mutating attempt cannot be turned into an ordinary retry:
    // its missing terminal event makes that retry impossible to resume safely.
    // Leave the original evidence intact for explicit crash recovery.
    if (
      !this.running &&
      !mode &&
      (role === "tester" || role === "pentester") &&
      classifyManualRetry(state).kind !== "unconsumed"
    ) {
      const starts = state.history.filter(
        (event) =>
          event.event === "agent_attempt_started" && event.meta?.agent === role,
      );
      const latest = starts.at(-1);
      if (
        latest?.meta?.attempt &&
        !state.history.some(
          (event) =>
            (event.event === "agent_attempt_completed" ||
              event.event === "agent_attempt_failed") &&
            event.meta?.agent === role &&
            event.meta.attempt === latest.meta?.attempt,
        )
      )
        throw new Error(
          `Interrupted ${role} attempt has no terminal event; automatic retry is disabled. Inspect repository and external effects before recovery.`,
        );
    }
    if (this.runningWorkflowId && this.runningWorkflowId !== state.id)
      throw new Error("Workflow mismatch for agent retry.");
    const control = this.activeAttempts.get(role);
    if (control && control.workflowId !== state.id)
      throw new Error("Workflow mismatch for agent retry.");
    const pendingRequirement = pendingFixRequirements(state);
    const answeredLegacyRequirement =
      recoverableAnsweredImplementorRewind(state);
    const requirement = pendingRequirement ?? answeredLegacyRequirement;
    if (mode === "override") {
      if (!requirement)
        throw new Error(
          "No unanswered FIX_REQUIREMENTS decision or recoverable answered Implementor rewind with clear provenance is available.",
        );
      if (role !== requirement.sourceAgent)
        throw new Error(
          `Pending FIX_REQUIREMENTS was raised by ${getAgentDisplayName(state.config, requirement.sourceAgent)}. Use /team-retry ${requirement.sourceAgent} override or answer the pending question with /team resume ${state.id}.`,
        );
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length ||
        this.retryRequests.size
      )
        throw new Error(
          "Workflow or agent is already active; stop it before overriding the requirement decision.",
        );
      if (state.commit)
        throw new Error("Cannot retry an agent after a commit.");
      const drift = analyzeConfigDrift(state, await loadConfig(this.cwd));
      if (drift.blocking)
        throw new Error(
          `Configuration drift requires review.\n${driftSummary(drift)}`,
        );
      record(state, "fix_requirements_override_requested", "", {
        agent: role,
        attempt: requirement.attempt,
        sourcePhase: requirement.sourcePhase,
      });
      if (answeredLegacyRequirement)
        record(
          state,
          "answered_fix_requirements_recovered_locally",
          "Explicit Implementor override preserved the prior Contract and full-cycle history",
          {
            agent: role,
            attempt: requirement.attempt,
            sourcePhase: requirement.sourcePhase,
          },
        );
      record(
        state,
        "agent_retry_requested_by_user",
        `${role} requirements override retry`,
        {
          agent: role,
          attempt: requirement.attempt,
          sourcePhase: requirement.sourcePhase,
        },
      );
      delete state.pendingQuestion;
      delete state.resumePhase;
      delete state.results[role];
      this.invalidateDependents(state, role);
      delete state.reportInput;
      delete state.reportFailure;
      state.phase = requirement.sourcePhase;
      state.manualRetry = { agent: role, phase: requirement.sourcePhase };
      record(state, "fix_requirements_override_applied", "", {
        agent: role,
        attempt: requirement.attempt,
        sourcePhase: requirement.sourcePhase,
      });
      await this.store.save(state);
      return "prepared";
    }
    if (!mode && pendingRequirement && role === pendingRequirement.sourceAgent)
      throw new Error(
        `${label} is waiting on a FIX_REQUIREMENTS decision. Use /team-retry ${role} override to keep existing requirements and retry ${pendingRequirement.sourcePhase}, or /team resume ${state.id} to answer the requirement question.`,
      );
    if (
      !mode &&
      answeredLegacyRequirement &&
      role === answeredLegacyRequirement.sourceAgent
    )
      throw new Error(
        `${label} has a recoverable answered FIX_REQUIREMENTS rewind. Use /team-retry ${role} override to keep the existing Contract and retry ${answeredLegacyRequirement.sourcePhase}.`,
      );
    if (mode === "revalidate") {
      if (state.phase !== "BLOCKED")
        throw new Error(
          "Quality-gate drift recovery requires a blocked workflow.",
        );
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length ||
        this.retryRequests.size
      )
        throw new Error("Workflow or agent is already active.");
      if (
        state.pendingApproval ||
        state.pendingQuestion ||
        state.pendingRuntimeCommands.length ||
        state.pendingRuntimeFiles.length ||
        state.pendingContractPaths.length ||
        state.pendingContractExtensions.length ||
        state.driftCandidate
      )
        throw new Error(
          "A separate user decision or configuration review is pending.",
        );
      const plan = await getWorkflowRecoveryPlan(state, this.cwd);
      if (
        plan.kind !== "attributable-quality-gate-drift" ||
        plan.agentId !== role
      )
        throw new Error(
          `${plan.reason} Next safe action: ${plan.actions.map((action) => action.command).join(" · ")}`,
        );
      if (state.results.codeReviewer)
        state.results.previous_codeReviewer = state.results.codeReviewer;
      delete state.results.codeReviewer;
      this.invalidateDependents(state, "codeReviewer");
      delete state.gateRepositorySnapshot;
      delete state.gateHashes;
      delete state.blocker;
      delete state.blockerMeta;
      delete state.inFlight;
      delete state.manualRetry;
      state.phase = plan.earliestPhase;
      record(
        state,
        "quality_gate_drift_recovery_authorized",
        `Preserved repository changes and invalidated stale gates after ${plan.executionId}`,
        {
          agent: role,
          attempt: Math.max(1, this.nextAttempt(state, role) - 1),
          executionId: plan.executionId,
          sourcePhase: role === "tester" ? "TEST" : "PENTEST",
        },
      );
      await this.store.save(state);
      return "prepared";
    }
    const recovery = interruptedMutationRecovery(state);
    if (mode || (recovery && recovery.agent === role)) {
      if (!mode)
        throw new Error(
          `Interrupted ${label} changes require an explicit recovery choice. Use /team-retry ${role} keep or /team-retry ${role} discard.`,
        );
      if (!recovery || recovery.agent !== role)
        throw new Error(
          `No interrupted mutating attempt for ${role}; use /team-retry ${role} for an ordinary retry.`,
        );
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length ||
        this.retryRequests.has(role)
      )
        throw new Error(
          `Agent ${label} (${role}) is currently active; stop it before recovery.`,
        );
      if (
        state.pendingApproval ||
        state.pendingQuestion ||
        state.pendingRuntimeCommands.length ||
        state.pendingRuntimeFiles.length ||
        state.pendingContractPaths.length ||
        state.pendingContractExtensions.length ||
        state.driftCandidate
      )
        throw new Error(
          "A separate user decision or configuration review is pending.",
        );
      if (state.commit)
        throw new Error(
          "Cannot recover interrupted implementation after a commit.",
        );
      if (state.manualRetry && state.manualRetry.agent !== role)
        throw new Error(
          `Cannot clear unrelated manual retry for ${state.manualRetry.agent}.`,
        );
      const currentConfig = await loadConfig(this.cwd);
      const drift = analyzeConfigDrift(state, currentConfig);
      if (drift.blocking)
        throw new Error(
          `Configuration drift requires review.\n${driftSummary(drift)}`,
        );
      if (mode === "discard") {
        const classification = await classifyAttributedImplementation(
          state,
          recovery,
          "interrupted",
        );
        if (classification.ambiguous.length) {
          record(
            state,
            "manual_retry_recovery_blocked_ambiguous",
            `${classification.ambiguous.length} ambiguous path(s)`,
            {
              agent: role,
              attempt: recovery.attempt,
              count: classification.ambiguous.length,
            },
          );
          await this.store.save(state);
          throw new Error(
            `Cannot safely discard all interrupted changes. Inspect ambiguous paths: ${classification.ambiguous.join(", ")}. Then use /team-retry ${role} keep or reconcile them manually.`,
          );
        }
        await discardAttributedImplementation(
          state,
          classification.discardable,
          recovery,
        );
        record(
          state,
          "manual_retry_recovery_discard",
          `${classification.discardable.length} path(s) discarded`,
          {
            agent: role,
            attempt: recovery.attempt,
            count: classification.discardable.length,
          },
        );
      } else {
        record(
          state,
          "manual_retry_recovery_keep",
          `${role} attempt ${recovery.attempt}`,
          {
            agent: role,
            attempt: recovery.attempt,
          },
        );
      }
      delete state.manualRetry;
      delete state.inFlight;
      delete state.interruptedMutationRecovery;
      delete state.results[role];
      this.invalidateDependents(state, role);
      delete state.reportInput;
      delete state.reportFailure;
      state.phase = recovery.phase;
      delete state.blocker;
      state.manualRetry = { agent: role, phase: recovery.phase };
      this.manualReruns.add(role);
      record(
        state,
        "agent_retry_requested_by_user",
        `${role} interrupted mutation recovery`,
        {
          agent: role,
          attempt: recovery.attempt,
        },
      );
      await this.store.save(state);
      return "prepared";
    }
    if (control && control.workflowId === state.id && !control.settled) {
      if (control.manualRetry)
        throw new Error(`Agent ${label} (${role}) is already restarting.`);
      if (control.intention)
        throw new Error(
          `Agent ${label} (${role}) is already ${control.intention === "retry" ? "restarting" : "aborting"}.`,
        );
      control.intention = "retry";
      this.retryRequests.add(role);
      const session = this.sessions.get(state.id, role);
      if (session) session.state = "retrying";
      this.emitAgentEvent({
        type: "restarting",
        role,
        attempt: control.attempt + 1,
      });
      control.controller.abort();
      return "restarting";
    }
    if (this.retryRequests.has(role))
      throw new Error(`Agent ${label} (${role}) is already restarting.`);
    if (state.manualRetry?.agent === role) {
      if (
        this.running ||
        this.activeAttempts.size ||
        this.sessions.list(state.id).length
      )
        throw new Error(
          `Agent ${role} is already active; wait for it to settle.`,
        );
      const plan = await getWorkflowRecoveryPlan(state, this.cwd);
      if (
        plan.kind === "retry-agent" &&
        plan.agentId === role &&
        !mutatingRoles.includes(role)
      ) {
        delete state.manualRetry;
        delete state.inFlight;
        const targetPhase = (Object.keys(phaseRoles) as Phase[]).find((phase) =>
          getPhaseRoles(state, phase)?.includes(role),
        );
        if (!targetPhase) throw new Error(`Unknown agent ${role}`);
        state.phase = targetPhase;
        delete state.blocker;
        state.manualRetry = { agent: role, phase: targetPhase };
        this.manualReruns.add(role);
        record(
          state,
          "agent_retry_requested_by_user",
          `${role} interrupted retry restarted`,
          {
            agent: role,
            attempt: this.nextAttempt(state, role) - 1,
          },
        );
        await this.store.save(state);
        return "prepared";
      }
      if (plan.kind !== "unconsumed-manual-retry" || plan.agentId !== role)
        throw new Error(
          `A pending manual retry for ${role} cannot be resumed: ${plan.reason} Next safe action: ${plan.actions.map((a) => a.command).join(" · ")}`,
        );
      await this.resumePendingRetryLocked(state, role);
      return "prepared";
    }
    if (state.manualRetry)
      throw new Error(
        `A ${getAgentDisplayName(state.config, state.manualRetry.agent)} retry is pending. Use /team-retry ${state.manualRetry.agent} or /team-continue.`,
      );
    if (state.phase === "BLOCKED") {
      const gateOwnership = classifyQualityGateBlocker(state);
      const qualityGateRetryCandidate =
        (role === "tester" ||
          role === "pentester" ||
          role === "securityReviewer") &&
        ((role !== "securityReviewer" &&
          state.results[role]?.status === "BLOCKED") ||
          (gateOwnership?.kind === "owned" && gateOwnership.agent === role));
      if (qualityGateRetryCandidate && this.sessions.list(state.id).length)
        throw new Error(
          `Agent ${role} is already active; wait for it to settle.`,
        );
      const plan = await getWorkflowRecoveryPlan(state, this.cwd);
      if (role === "commitAgent" && isLegacyManualCommitBlock(state)) {
        if (plan.kind !== "retry-agent" || plan.agentId !== "commitAgent")
          throw new Error(
            `${plan.reason} Next safe action: ${plan.actions.map((action) => action.command).join(" · ")}`,
          );
        state.phase = "COMMIT";
        delete state.blocker;
        delete state.blockerMeta;
        delete state.pendingApproval;
        delete state.resumePhase;
        delete state.commitSelection;
        delete state.commitIntent;
        delete state.commitOutcome;
        delete state.results.commitAgent;
        delete state.results.reporter;
        delete state.reportInput;
        record(
          state,
          "legacy_manual_commit_recovery_requested",
          "Host commit eligibility will be recomputed; a new explicit decision is required",
          { agent: "commitAgent", attempt: 1 },
        );
        await this.store.save(state);
        return "prepared";
      }
      if (qualityGateRetryCandidate) {
        if (
          plan.kind !== "completed-quality-gate-blocked" ||
          plan.agentId !== role
        )
          throw new Error(
            `${plan.reason} Next safe action: ${plan.actions.map((a) => a.command).join(" · ")}`,
          );
        if (
          this.running ||
          this.activeAttempts.size ||
          this.sessions.list(state.id).length
        )
          throw new Error(
            `Agent ${role} is already active; wait for it to settle.`,
          );
        const currentConfig = await loadConfig(this.cwd);
        const drift = analyzeConfigDrift(state, currentConfig);
        if (drift.blocking)
          throw new Error(
            `Configuration drift requires review.\n${driftSummary(drift)}`,
          );
        if (drift.changed) acceptConfigDrift(state, currentConfig, drift);
        const ownership = clearQualityGateBlocker(state, role);
        (state.results as Record<string, unknown>)[`previous_${role}`] =
          state.results[role];
        delete state.results[role];
        this.invalidateDependents(state, role);
        delete state.inFlight;
        state.phase = ownership.phase;
        state.manualRetry = { agent: role, phase: ownership.phase };
        this.manualReruns.add(role);
        record(
          state,
          "agent_retry_requested_by_user",
          `${role} BLOCKED gate retry`,
          {
            agent: role,
            attempt: ownership.attempt,
            sourceAttempt: ownership.attempt,
            sourceOutcome: "BLOCKED",
            sourcePhase: ownership.phase,
          },
        );
        await this.store.save(state);
        return "prepared";
      }
      if (
        plan.kind === "retry-agent" &&
        plan.agentId === role &&
        !state.blocker?.startsWith("Agent execution failed:")
      ) {
        const targetPhase = (Object.keys(phaseRoles) as Phase[]).find((phase) =>
          getPhaseRoles(state, phase)?.includes(role),
        );
        if (!targetPhase) throw new Error(`Unknown agent ${role}`);
        delete state.inFlight;
        state.phase = targetPhase;
        delete state.blocker;
        state.manualRetry = { agent: role, phase: targetPhase };
        this.manualReruns.add(role);
        record(
          state,
          "agent_retry_requested_by_user",
          `${role} interrupted read-only retry`,
          {
            agent: role,
            attempt: this.nextAttempt(state, role) - 1,
          },
        );
        await this.store.save(state);
        return "prepared";
      }
    }
    if (this.retryConfirmation(state, role) && !confirmed)
      throw new Error(
        `Retrying completed ${label} (${role}) requires confirmation.`,
      );
    const targetPhase = (Object.keys(phaseRoles) as Phase[]).find((phase) =>
      getPhaseRoles(state, phase)?.includes(role),
    );
    if (!targetPhase) throw new Error(`Unknown agent ${role}`);
    if (this.nextAttempt(state, role) === 1 && !state.results[role])
      throw new Error(`Agent ${label} (${role}) has no attempt to retry yet.`);
    if (this.running && state.phase !== targetPhase) {
      if (
        targetPhase === "SOLVE" &&
        state.phase === "CRITIQUE" &&
        !state.inFlight &&
        !state.results.critic &&
        this.activeAttempts.size === 0
      ) {
        this.prepareManualRetry(state, role, targetPhase);
        await this.store.save(state);
        return "queued";
      }
      const currentRoles = getPhaseRoles(state, state.phase) ?? [];
      if (
        this.pendingRewind ||
        !state.inFlight ||
        this.activeAttempts.size === 0 ||
        currentRoles.some((currentRole) =>
          mutatingRoles.includes(currentRole),
        ) ||
        ![
          "ORCHESTRATE",
          "RESEARCH",
          "SOLVE",
          "CRITIQUE",
          "REVIEW",
          "CODE_REVIEW",
          "SECURITY_REVIEW",
        ].includes(state.phase)
      )
        throw new Error(
          `Cannot retry ${label} (${role}) while ${state.phase} is running. Stop the workflow before rewinding this agent.`,
        );
      const order = Object.keys(phaseRoles) as Phase[];
      if (order.indexOf(state.phase) <= order.indexOf(targetPhase))
        throw new Error(
          `Agent ${label} (${role}) is not available in the current workflow phase.`,
        );
      if (
        state.results.implementor ||
        state.history.some(
          (event) =>
            event.phase === "IMPLEMENT" && event.event === "phase_started",
        )
      )
        throw new Error(
          `Cannot rewind ${label} (${role}) after implementation; inspect repository changes and start a new workflow.`,
        );
      this.pendingRewind = { workflowId: state.id, role, phase: targetPhase };
      for (const [activeRole, active] of this.activeAttempts)
        if (active.workflowId === state.id && !active.settled) {
          active.intention = "superseded";
          this.emitAgentEvent({ type: "aborting", role: activeRole });
          active.controller.abort();
        }
      return "queued";
    }
    if (this.running && state.phase === targetPhase) {
      this.retryRequests.add(role);
      this.manualReruns.add(role);
      state.manualRetry = { agent: role, phase: targetPhase };
      await this.persistAttempt(
        state,
        "agent_retry_requested_by_user",
        `${role} manual retry queued`,
        {
          agent: role,
          attempt: Math.max(1, this.nextAttempt(state, role) - 1),
        },
      );
      return "queued";
    }
    this.prepareManualRetry(state, role, targetPhase);
    await this.store.save(state);
    return "prepared";
  }
  private async resumePendingRetryLocked(state: WorkflowState, role: Role) {
    const intent = classifyManualRetry(state);
    if (intent.kind !== "unconsumed" || intent.agent !== role)
      throw new Error(`No unconsumed retry for ${role}.`);
    state.phase = intent.phase;
    delete state.blocker;
    delete state.inFlight;
    this.manualReruns.add(role);
    record(
      state,
      "manual_retry_resumed",
      `${role} run ${intent.sourceAttempt + 1}`,
      {
        agent: role,
        attempt: intent.sourceAttempt + 1,
      },
    );
    await this.store.save(state);
  }
  private prepareManualRetry(state: WorkflowState, role: Role, phase: Phase) {
    const label = getAgentDisplayName(state.config, role);
    if (role !== "reporter" && (state.commit || state.phase === "DONE"))
      throw new Error(
        "Completed workflow cannot be retried after commit or completion.",
      );
    const order = Object.keys(phaseRoles) as Phase[];
    const riskReviewRetry =
      role === "securityReviewer" &&
      (state.securityRiskReview !== undefined ||
        isLegacySecurityRiskBlock(state));
    const current = riskReviewRetry
      ? "SECURITY_REVIEW"
      : state.phase === "BLOCKED"
        ? state.history.findLast((e) => e.event === "blocked")?.phase
        : state.phase;
    if (
      (!current || order.indexOf(current) < order.indexOf(phase)) &&
      !(role === "reporter" && state.phase === "DONE")
    )
      throw new Error(
        `Agent ${label} (${role}) is not available in the current workflow phase.`,
      );
    if (state.phase === "BLOCKED") {
      const failure = state.history.findLast(
        (e) => e.event === "agent_failure",
      );
      if (state.blocker?.startsWith("Agent execution failed:")) {
        if (failure?.detail.startsWith(`${role}:`))
          state.agentFailures = Math.max(0, state.agentFailures - 1);
        else if (!state.blocker.includes(`Agent ${role} aborted by user`))
          throw new Error(`Cannot clear unrelated blocker: ${state.blocker}`);
      } else if (state.blocker?.startsWith("Command approval pending for ")) {
        const waiting = state.blocker
          .slice("Command approval pending for ".length)
          .split(";", 1)[0]
          .split(", ");
        if (!waiting.includes(role))
          throw new Error(`Cannot clear unrelated blocker: ${state.blocker}`);
      } else if (riskReviewRetry && isLegacySecurityRiskBlock(state)) {
        // The old accepted-risk blocker is superseded by a fresh review.
      } else if (role === "reporter" && state.reportFailure) {
        // Presentation can be retried after work has completed.
      } else if (
        role === "commitAgent" &&
        state.blocker ===
          "Commit excludes workflow changes or includes unexpected generated files"
      ) {
        // Legacy agent file-list mismatch; retry recomputes host selection.
      } else if (
        role === "commitAgent" &&
        state.blocker?.startsWith("Cannot safely attribute commit path: ") &&
        isNonCommittablePath(
          state.config,
          state.blocker.slice("Cannot safely attribute commit path: ".length),
        )
      ) {
        // Older COMMIT attempts can be retried with the new exclusion policy.
      } else if (!(
        (state.blocker?.startsWith("Insufficient Solver proposals") ||
          state.blocker?.startsWith("Solver quorum not reached")) &&
        role.startsWith("solver")
      ))
        throw new Error(`Cannot clear unrelated blocker: ${state.blocker}`);
    }
    if (
      ["ORCHESTRATE", "RESEARCH", "SOLVE", "CRITIQUE", "REVIEW"].includes(
        phase,
      ) &&
      (state.results.implementor ||
        state.history.some(
          (event) =>
            event.phase === "IMPLEMENT" && event.event === "phase_started",
        ))
    )
      throw new Error(
        `Cannot rewind ${label} (${role}) after implementation; inspect repository changes and start a new workflow.`,
      );
    const pendingSource =
      state.pendingQuestion?.sourceAgent ??
      (state.resumePhase ? phaseRoles[state.resumePhase]?.[0] : undefined);
    if (
      state.pendingQuestion &&
      pendingSource &&
      this.dependentRoles(role).includes(pendingSource)
    ) {
      record(state, "downstream_question_invalidated", pendingSource);
      delete state.pendingQuestion;
      delete state.resumePhase;
    }
    state.phase = phase;
    delete state.blocker;
    if (
      role === "securityReviewer" ||
      this.dependentRoles(role).includes("securityReviewer")
    )
      delete state.securityRiskReview;
    state.manualRetry = { agent: role, phase };
    this.manualReruns.add(role);
    record(state, "agent_retry_requested_by_user", `${role} manual retry`, {
      agent: role,
      attempt: Math.max(1, this.nextAttempt(state, role) - 1),
    });
  }
  private dependentRoles(role: Role): Role[] {
    const all: Role[] = [
      "orchestrator",
      "researcher",
      ...solverIds,
      "critic",
      "reviewer",
      "implementor",
      "codeReviewer",
      "pentester",
      "securityReviewer",
      "tester",
      "commitAgent",
      "reporter",
    ];
    if (role.startsWith("solver")) return all.slice(all.indexOf("critic"));
    return all.slice(all.indexOf(role) + 1);
  }
  private assertActiveAgent(state: WorkflowState, role: Role) {
    if (
      solverIds.includes(role as any) &&
      !getActiveSolverIds(state.config).includes(role as any)
    )
      throw new Error(
        inactiveSolverError(state.config, role) ?? `Unknown agent ${role}`,
      );
  }
  private invalidateDependents(state: WorkflowState, role: Role) {
    if (role === "pentester" || this.dependentRoles(role).includes("pentester"))
      delete state.pentestUnavailabilityReview;
    if (
      role === "securityReviewer" ||
      this.dependentRoles(role).includes("securityReviewer")
    )
      delete state.securityRiskReview;
    for (const dependent of this.dependentRoles(role)) {
      if (state.results[dependent])
        (state.results as Record<string, unknown>)[`previous_${dependent}`] =
          state.results[dependent];
      delete state.results[dependent];
    }
    if (role !== "commitAgent") {
      delete state.gateHashes;
      delete state.gateRepositorySnapshot;
      delete state.commitSelection;
      delete state.commitOutcome;
    }
    delete state.commitIntent;
    record(state, "downstream_invalidated", `After manual retry of ${role}`);
  }
  private nextAttempt(state: WorkflowState, role: Role) {
    return (
      Math.max(
        0,
        ...state.executions
          .filter((e) => e.agent === role)
          .map((e) => e.attempt),
        ...state.history
          .filter(
            (h) =>
              h.event === "agent_attempt_started" && h.meta?.agent === role,
          )
          .map((h) => h.meta!.attempt),
      ) + 1
    );
  }
  private async finalizeCommitOutcome(state: WorkflowState) {
    const selection = state.commitSelection;
    if (!selection) throw new Error("Host commit selection is missing");
    const excluded = (selection.classifications ?? [])
      .filter((classification) =>
        selection.excludedPaths.includes(classification.path),
      )
      .map((classification) => ({
        path: classification.path,
        reason: classification.eligibility,
        detail:
          classification.exclusionReason ??
          "The path was not eligible for automatic commit.",
        manualActionRequired: classification.manualActionRequired,
      }));
    const completedAt = new Date().toISOString();
    const decision =
      selection.decision ??
      (state.commit ? "COMMIT_ELIGIBLE" : "LEAVE_UNCOMMITTED");
    state.commitOutcome = {
      status: state.commit
        ? excluded.length
          ? "PARTIAL_COMMIT"
          : "FULL_COMMIT"
        : "UNCOMMITTED",
      parentHead: selection.expectedHead ?? state.baseline.head,
      ...(state.commit ? { commitHash: state.commit.hash } : {}),
      committedPaths: state.commit?.files ?? [],
      excludedPaths: excluded,
      decision,
      decidedAt: selection.decisionAt ?? selection.validatedAt ?? completedAt,
      completedAt,
      qualityGateReferences: {
        codeReview:
          !state.config.qualityGates.codeReview.enabled ||
          state.results.codeReviewer?.status === "APPROVED",
        securityReview:
          !!state.results.securityReviewer &&
          securityFindings(state).every(
            (finding) =>
              finding.classification !== "CONFIRMED" ||
              securityDisposition(finding) === "document" ||
              acceptedSecurityFinding(state, finding),
          ),
        testing:
          !state.config.qualityGates.testing.enabled ||
          state.results.tester?.status === "PASS",
        ...(state.gateRepositorySnapshot?.id
          ? { gateRepositorySnapshotId: state.gateRepositorySnapshot.id }
          : {}),
      },
      remainingStatus: await git(state.cwd, [
        "status",
        "--short",
        "--untracked-files=all",
      ]),
    };
  }
  private async markInterruptedImplementor(
    state: WorkflowState,
    reason: "user_stop" | "process_interrupted",
  ) {
    const started = state.history.findLast(
      (event) =>
        event.event === "agent_attempt_started" &&
        event.meta?.agent === "implementor",
    );
    const attempt = started?.meta?.attempt;
    if (!attempt) return;
    const startIndex = state.history.lastIndexOf(started);
    if (
      state.history
        .slice(startIndex + 1)
        .some(
          (event) =>
            event.event === "agent_completed" && event.detail === "implementor",
        )
    )
      return;
    const dirty = (await dirtyPaths(this.cwd)).filter(
      (path) => !path.startsWith(".pi/team/"),
    );
    const untracked = new Set(
      (
        await git(this.cwd, [
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
        ])
      )
        .split("\0")
        .filter(Boolean),
    );
    const current: Record<string, string> = {};
    const owned: string[] = [];
    if (reason === "user_stop") {
      for (const path of dirty) {
        try {
          current[path] = (await hashes(this.cwd, [path]))[path];
        } catch {
          continue;
        }
        if (
          state.baseline.dirtyPaths.includes(path) ||
          !state.observedImplementorMutations.some(
            (mutation) =>
              mutation.attempt === attempt &&
              mutation.identity === policyPath(path),
          )
        )
          continue;
        const before = state.implementationStartHashes?.[path];
        if (before === undefined) continue;
        let headHash = "DELETED";
        if (!untracked.has(path)) {
          try {
            headHash = createHash("sha256")
              .update(await git(this.cwd, ["show", `HEAD:${path}`]))
              .digest("hex");
          } catch {
            continue;
          }
        }
        if (before === headHash) owned.push(path);
      }
    }
    state.interruptedMutationRecovery = {
      agent: "implementor",
      phase: "IMPLEMENT",
      attempt,
      reason,
      hashes: current,
      createdPaths: dirty.filter((path) => untracked.has(path)),
      discardablePaths: owned,
    };
    record(
      state,
      "interrupted_mutation_recovery_required",
      `implementor attempt ${attempt}`,
      {
        agent: "implementor",
        attempt,
        count: owned.length,
      },
    );
  }
  async start(task: string, config: TeamConfig, definition?: TeamDefinition) {
    const unlock = await this.store.lock();
    try {
      const state = await this.startLocked(task, config, definition);
      this.ownedState = state;
      return state;
    } finally {
      await unlock();
    }
  }
  private async startLocked(
    task: string,
    config: TeamConfig,
    definition?: TeamDefinition,
  ) {
    const root = projectRootSync(this.cwd);
    if (root !== this.cwd)
      throw new Error("Run /team from the repository root");
    const snapshot = await snapshotDefinition(
      this.cwd,
      config,
      definition?.path,
    );
    const projectInstructions = await loadProjectInstructions(this.cwd);
    if (projectInstructions)
      validateProjectInstructions(projectInstructions, config);
    if (
      definition &&
      (snapshot.configHash !== definition.configHash ||
        JSON.stringify(snapshot.agentPromptHashes) !==
          JSON.stringify(definition.agentPromptHashes))
    )
      throw new Error(
        "Project team definition changed during workflow startup",
      );
    // Exclude only cache files; project team YAML and prompts are versionable.
    const exclude = resolve(
      this.cwd,
      (await git(this.cwd, ["rev-parse", "--git-path", "info/exclude"])).trim(),
    );
    const patterns = ["/.serena/"];
    const current = await readFile(exclude, "utf8").catch(() => "");
    const missing = patterns.filter((p) => !current.split("\n").includes(p));
    if (missing.length)
      await appendFile(
        exclude,
        `\n# Pi Team Serena cache\n${missing.join("\n")}\n`,
      );
    const state = newState(this.cwd, task, config, await baseline(this.cwd));
    state.baselineRepositorySnapshot = await repositorySnapshot(this.cwd);
    state.teamConfigPath = snapshot.path;
    state.teamConfigHash = snapshot.configHash;
    state.semanticConfigHash = snapshot.semanticConfigHash;
    state.driftConfigSnapshot = snapshot.config;
    state.agentPromptHashes = snapshot.agentPromptHashes;
    state.projectInstructions = projectInstructions;
    record(state, "started");
    if (projectInstructions)
      record(state, "project_instructions_loaded", "AGENTS.md", undefined, {
        path: projectInstructions.source,
        sha256: projectInstructions.sha256,
        bytes: projectInstructions.bytes,
      });
    await this.store.save(state);
    return state;
  }
  async invoke<R extends Role>(
    role: R,
    s: WorkflowState,
    signal?: AbortSignal,
    authoritative = s,
    manualStart = false,
  ) {
    if (role === "implementor" && !scopeApproved(s))
      throw new Error(
        "Implementation requires an explicitly approved Contract within the original task boundary",
      );
    if (this.persistenceFailure) throw this.persistenceFailure;
    let failures = 0;
    let automaticRetries = 0;
    let trigger:
      | "initial"
      | "automatic_retry"
      | "manual_retry"
      | "manual_continue"
      | "user_clarification"
      | "fix_local"
      | "fix_design"
      | "fix_requirements"
      | "pentest_remediation"
      | "security_remediation"
      | "test_remediation" =
      manualStart || authoritative.manualRetry?.agent === role
        ? "manual_retry"
        : role === "researcher" && authoritative.researchClarificationPending
          ? "user_clarification"
          : authoritative.phase === this.continuingPhase
            ? "manual_continue"
            : (() => {
                const lastStart = authoritative.history.findLastIndex(
                  (h) =>
                    h.event === "agent_attempt_started" &&
                    h.meta?.agent === role,
                );
                const returned = authoritative.history
                  .slice(lastStart + 1)
                  .findLast((h) =>
                    ["FIX_LOCAL", "FIX_DESIGN", "FIX_REQUIREMENTS"].includes(
                      h.event,
                    ),
                  );
                if (!returned) return "initial";
                if (returned.detail === "CODE_REVIEW")
                  return returned.event === "FIX_LOCAL"
                    ? "fix_local"
                    : returned.event === "FIX_DESIGN"
                      ? "fix_design"
                      : "fix_requirements";
                if (returned.detail === "SECURITY_REVIEW")
                  return "security_remediation";
                if (returned.detail === "PENTEST") return "pentest_remediation";
                if (returned.detail === "TEST") return "test_remediation";
                return "initial";
              })();
    for (;;) {
      const instructionDrift = await projectInstructionsDrift(
        this.cwd,
        authoritative.projectInstructions,
      );
      if (instructionDrift) {
        record(
          authoritative,
          "project_instructions_changed",
          instructionDrift,
          undefined,
          {
            path: "AGENTS.md",
            sha256: authoritative.projectInstructions?.sha256,
          },
        );
        await this.store.save(authoritative);
        throw new Error(instructionDrift);
      }
      const timeoutMs = getAgentTimeoutMs(s.config, role);
      const timeoutMode = timeoutMs === undefined ? "unlimited" : "limited";
      if (role === "pentester" || role === "tester") {
        for (const previous of authoritative.executions.filter(
          (e) => e.agent === role,
        )) {
          // Only a durable recovery acceptance authorizes leaving an older execution behind.
          const accepted = authoritative.history.some(
            (h) =>
              h.event === "interrupted_agent_recovery_accepted" &&
              h.meta?.agent === role &&
              h.meta.attempt === previous.attempt,
          );
          if (
            !accepted &&
            previous.status !== "COMPLETED" &&
            previous.status !== "INTERRUPTED"
          )
            throw new Error(
              `Execution ${previous.id} requires explicit interrupted recovery before another attempt.`,
            );
          const status = await inspectExecution(previous);
          if (status.status !== "TERMINATED")
            throw new Error(
              `Execution ${previous.id}: ${status.status}. ${status.reason}`,
            );
        }
      }
      const nextAttempt = this.nextAttempt(authoritative, role);
      const logged =
        s.config.logging.agentLogs.level === "off"
          ? undefined
          : await this.logs
              .create(s.id, role, nextAttempt)
              .catch(() => undefined);
      const attemptNumber = logged?.attempt ?? nextAttempt;
      const retryNumber =
        new Set(
          authoritative.history
            .filter(
              (h) =>
                h.event === "agent_attempt_started" &&
                h.meta?.agent === role &&
                (h.meta.trigger === "manual_retry" ||
                  h.meta.trigger === "automatic_retry"),
            )
            .map((h) => h.meta!.attempt),
        ).size +
        (trigger === "manual_retry" || trigger === "automatic_retry" ? 1 : 0);
      const control: AttemptControl = {
        workflowId: s.id,
        controller: new AbortController(),
        attempt: attemptNumber,
        manualRetry: trigger === "manual_retry",
      };
      if (this.activeAttempts.has(role))
        throw new Error(`${role} already has an active attempt`);
      this.activeAttempts.set(role, control);
      const abortForWorkflow = () => control.controller.abort();
      signal?.addEventListener("abort", abortForWorkflow, { once: true });
      if (signal?.aborted) control.controller.abort();
      this.retryRequests.delete(role);
      const started = Date.now();
      const calls = new Map<
        string,
        {
          name: string;
          started: number;
          command?: ReturnType<typeof sanitizeCommandForLog>;
          authorization?: { source: string; decision: string };
          providerRequest?: number;
        }
      >();
      const modelToolRequests = new Map<string, number>();
      const networkHistoryWrites: Promise<StatePersistenceError | undefined>[] =
        [];
      let persistenceDiagnosticWritten = false;
      const trackHistoryWrite = (write: Promise<void>) =>
        write.then(
          () => undefined,
          (error) => {
            const failure =
              statePersistenceError(error) ??
              new StatePersistenceError(authoritative.id, error);
            logged?.logger.append({
              type: "workflow_state_persistence_failed",
              agent: role,
              attempt: attemptNumber,
              message: failure.message,
              recovery:
                "The last durable state is unchanged; restart Pi-Team and resume this workflow from persisted state.",
            });
            persistenceDiagnosticWritten = true;
            return failure;
          },
        );
      const backgroundPersistenceFailure = async () =>
        (await Promise.all(networkHistoryWrites)).find(
          (failure): failure is StatePersistenceError => failure !== undefined,
        );
      let providerRequests = 0;
      let failedRequest:
        (ProviderRequestEvent & Record<string, unknown>) | undefined;
      let networkRetries = 0;
      let networkRetriesExhausted = false;
      try {
        if (trigger === "manual_retry")
          logged?.logger.append({
            type: "agent_retry_requested_by_user",
            agent: role,
            previousAttempt: Math.max(0, attemptNumber - 1),
            nextAttempt: attemptNumber,
          });
        logged?.logger.append({
          type: "agent_start",
          agent: role,
          attempt: attemptNumber,
          timeoutMs: timeoutMs ?? null,
          timeoutMode,
          trigger,
        });
        let identityContext: ExecutionContext | undefined;
        if (role === "pentester" || role === "tester") {
          const execution = {
            id: randomUUID(),
            workflowId: authoritative.id,
            agent:
              role === "tester" ? ("tester" as const) : ("pentester" as const),
            attempt: attemptNumber,
            status: "RESERVED" as const,
            owner: await captureProcessIdentity(),
            children: [],
          };
          authoritative.executions.push(execution);
          await this.persistAttempt(
            authoritative,
            "execution_reserved",
            `Execution ${execution.id} reserved; runner not entered`,
            {
              agent: role,
              attempt: attemptNumber,
              executionId: execution.id,
              trigger,
            },
          );
          identityContext = {
            update: async (change) => {
              change(execution);
              await this.persistAttempt(
                authoritative,
                "execution_identity_updated",
                `Execution ${execution.id} identity updated`,
                {
                  agent: role,
                  attempt: attemptNumber,
                  executionId: execution.id,
                },
              );
            },
          };
          await identityContext.update((e) => {
            e.status = "STARTING";
          });
        }
        await this.persistAttempt(
          authoritative,
          "agent_attempt_started",
          `${role} run ${attemptNumber} started`,
          {
            agent: role,
            attempt: attemptNumber,
            retryNumber,
            timeoutMs: timeoutMs ?? null,
            timeoutMode,
            trigger,
          },
        );
        this.emitAgentEvent({
          type: "start",
          role,
          attempt: attemptNumber,
          trigger,
          retryNumber,
        });
        if (
          trigger === "manual_retry" &&
          authoritative.manualRetry?.agent === role
        ) {
          delete authoritative.manualRetry;
          await this.store.save(authoritative);
        }
        const contractOnce = new Map<string, { count: number; path: string }>();
        const consumedContractOnce = new Map<
          string,
          {
            operation: "create" | "modify" | "delete";
            path: string;
            identity: string;
          }
        >();
        const runTracked: AgentRunner["run"] = (...args) =>
          runWithExecutionContext(identityContext, () =>
            this.runner.run(...args),
          );
        const result = parseResult(
          role,
          await runTracked(
            role,
            s,
            control.controller.signal,
            (
              toolName,
              toolCallId,
              innerToolName,
              success,
              input,
              toolResult,
            ) => {
              const key = toolCallId ?? "single";
              let command: ReturnType<typeof commandSummary> | undefined;
              if (toolName) {
                const activity = classifyToolActivity(
                  toolName,
                  s.config,
                  innerToolName,
                );
                const rawName =
                  toolName === "mcp" && innerToolName
                    ? innerToolName
                    : toolName;
                const safeName = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(rawName)
                  ? rawName
                  : "unknown_tool";
                const inputSummary = toolCallSummary(rawName, input, s.cwd);
                const commandId =
                  rawName === "team_command" &&
                  typeof inputSummary?.command === "string"
                    ? inputSummary.command
                    : undefined;
                let approved = commandId
                  ? approvedCommandsForRole(
                      role,
                      effectiveConfig(s, role),
                    ).find((item) => item.id === commandId)
                  : undefined;
                if (!commandId && rawName === "team_command") {
                  try {
                    const requested = normalizedRuntimeCommand(
                      input,
                      role,
                    ).command;
                    approved = approvedCommandsForRole(
                      role,
                      effectiveConfig(s, role),
                    ).find(
                      (item) => commandKey(item) === commandKey(requested),
                    );
                  } catch {
                    /* Malformed model input is never resolved for logging. */
                  }
                }
                command = approved
                  ? commandSummary(approved.id, approved)
                  : commandId
                    ? commandSummary(commandId)
                    : undefined;
                if (rawName === "team_command")
                  command = sanitizeCommandForLog(input, approved);
                const summary = command ?? inputSummary;
                const authorization =
                  rawName === "team_command" && approved
                    ? {
                        source: s.runtimeCommandApprovals.some(
                          (item) =>
                            item.role === role &&
                            commandKey(item.command) === commandKey(approved),
                        )
                          ? "runtime"
                          : "static",
                        decision: "approved",
                      }
                    : undefined;
                calls.set(key, {
                  name: safeName,
                  started: Date.now(),
                  ...(modelToolRequests.has(key)
                    ? { providerRequest: modelToolRequests.get(key) }
                    : {}),
                  ...(command ? { command } : {}),
                  ...(authorization ? { authorization } : {}),
                });
                logged?.logger.append({
                  type: "tool_start",
                  tool: safeName,
                  agent: role,
                  attempt: attemptNumber,
                  ...(toolCallId ? { toolCallId } : {}),
                  ...(modelToolRequests.has(key)
                    ? { providerRequest: modelToolRequests.get(key) }
                    : {}),
                  activity: activity.label,
                  ...(activity.provider ? { provider: activity.provider } : {}),
                  ...(summary ? { summary } : {}),
                  ...(command
                    ? {
                        commandId: command.commandId || null,
                        command: {
                          executable: command.executable ?? null,
                          args: command.args ?? [],
                        },
                      }
                    : {}),
                  ...(authorization ? { authorization } : {}),
                });
              } else {
                const call = calls.get(key);
                if (call) {
                  const outcome =
                    call.name === "team_command"
                      ? commandOutcomeForLog(toolResult, success === false)
                      : undefined;
                  const safeOutcome =
                    outcome && s.config.logging.agentLogs.level === "summary"
                      ? Object.fromEntries(
                          Object.entries(outcome).filter(
                            ([field]) => field !== "sandbox",
                          ),
                        )
                      : outcome;
                  logged?.logger.append({
                    type: "tool_end",
                    tool: call.name,
                    agent: role,
                    attempt: attemptNumber,
                    ...(toolCallId ? { toolCallId } : {}),
                    ...(call.providerRequest === undefined
                      ? {}
                      : { providerRequest: call.providerRequest }),
                    durationMs: Date.now() - call.started,
                    ...(!outcome ? { success: success ?? true } : {}),
                    ...(call.command
                      ? {
                          commandId: call.command.commandId || null,
                          command: {
                            executable: call.command.executable ?? null,
                            args: call.command.args ?? [],
                          },
                        }
                      : {}),
                    ...(call.authorization
                      ? { authorization: call.authorization }
                      : {}),
                    ...(safeOutcome ?? {}),
                  });
                  calls.delete(key);
                  modelToolRequests.delete(key);
                }
              }
              this.emitAgentEvent(
                toolName
                  ? {
                      type: "activity",
                      role,
                      toolName,
                      toolCallId,
                      innerToolName,
                      ...(command ? { command } : {}),
                    }
                  : { type: "activityEnd", role, toolCallId },
              );
            },
            attemptNumber,
            (text) =>
              logged?.logger.append({
                type: "assistant_output",
                text: redactVisibleText(text),
              }),
            (event) => {
              networkRetries = Math.max(networkRetries, event.retry);
              if (event.type === "network_retries_exhausted")
                networkRetriesExhausted = true;
              logged?.logger.append({
                ...event,
                agentAttempt: attemptNumber,
                networkRetry: event.retry,
                message: redactVisibleText(event.message),
              });
              if (
                event.type === "network_error" ||
                event.type === "network_retry_scheduled"
              )
                this.emitAgentEvent({
                  type: "networkRetry",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  providerRequest: providerRequests,
                  retry: event.retry,
                  maxRetries: event.maxRetries,
                  delayMs: event.delayMs ?? 0,
                  category: event.category,
                  ...(event.delayMs === undefined
                    ? {}
                    : { retryAt: Date.now() + event.delayMs }),
                });
              if (event.type === "network_retry_started")
                this.emitAgentEvent({
                  type: "networkStarted",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  providerRequest: providerRequests,
                  retry: event.retry,
                });
              if (
                event.type === "network_recovered" ||
                event.type === "network_retries_exhausted"
              )
                this.emitAgentEvent({
                  type: "networkClear",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  providerRequest: providerRequests,
                  reason:
                    event.type === "network_recovered"
                      ? "recovered"
                      : "exhausted",
                });
              if (
                (event.type === "network_retry_started" && event.retry === 1) ||
                event.type === "network_recovered" ||
                event.type === "network_retries_exhausted"
              )
                networkHistoryWrites.push(
                  trackHistoryWrite(
                    this.persistAttempt(
                      authoritative,
                      event.type,
                      `${role} ${event.type.replaceAll("_", " ")} ${event.retry}`,
                      {
                        agent: role,
                        attempt: attemptNumber,
                        networkRetry: event.retry,
                        reason: event.category,
                      },
                    ),
                  ),
                );
            },
            this.sessions,
            (event) => {
              if (control.intention || control.settled) return;
              const safeTool =
                event.type === "doom_loop_detected" &&
                /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(event.tool)
                  ? event.tool
                  : "unknown_tool";
              logged?.logger.append({
                ...event,
                ...(event.type === "doom_loop_detected"
                  ? { tool: safeTool, reason: event.patternType }
                  : {}),
                agent: role,
                attempt: attemptNumber,
                agentAttempt: attemptNumber,
              });
              const label =
                event.type === "doom_loop_detected"
                  ? `${role} Doom Loop: ${event.patternType} (${event.repeatCount})`
                  : event.type === "tool_call_burst_limited"
                    ? `${role} tool-call burst limited to ${event.allowed}/${event.emitted}`
                    : event.type === "doom_loop_progress_reset"
                      ? `${role} Doom Loop progress: ${event.reason}`
                      : event.type === "doom_loop_steer"
                        ? `${role} automatic steering ${event.intervention}/${event.maxInterventions}`
                        : event.type === "doom_loop_finalization"
                          ? `${role} tool loop persisted; finalizing without tools`
                          : `${role} tool budget exhausted; finalizing without tools`;
              networkHistoryWrites.push(
                trackHistoryWrite(
                  this.persistAttempt(authoritative, event.type, label, {
                    agent: role,
                    attempt: attemptNumber,
                  }),
                ),
              );
              this.emitAgentEvent({ type: "guard", role, event });
            },
            (event) => {
              if (!("providerRequest" in event)) {
                logged?.logger.append({
                  ...event,
                  agent: role,
                  attempt: attemptNumber,
                });
                return;
              }
              if (event.type === "provider_progress") {
                try {
                  logged?.logger.append({
                    ...event,
                    agent: role,
                    attempt: attemptNumber,
                  });
                } catch {
                  // Progress logging is best effort; final request events remain authoritative.
                }
                return;
              }
              providerRequests = Math.max(
                providerRequests,
                event.providerRequest,
              );
              if (
                event.type === "provider_request_start" ||
                (event.type === "provider_request_end" && event.success)
              )
                failedRequest = undefined;
              const abortReason =
                control.intention === "abort"
                  ? "team-abort"
                  : control.intention === "retry"
                    ? "manual retry"
                    : control.intention === "superseded"
                      ? "manual retry"
                      : signal?.aborted
                        ? "team-stop"
                        : event.agentTimeoutTriggered
                          ? "agent timeout"
                          : event.abortSignalAborted
                            ? "agent timeout or workflow abort"
                            : null;
              const record = {
                ...event,
                agent: role,
                attempt: attemptNumber,
                attemptElapsedMs: Date.now() - started,
                abortReason,
              };
              if (event.type === "provider_request_failure")
                failedRequest = record;
              logged?.logger.append(record);
              if (
                [
                  "provider_request_deadline_exceeded",
                  "reasoning_stall_detected",
                  "reasoning_stall_recovery_started",
                  "reasoning_stall_recovery_succeeded",
                  "reasoning_stall_recovery_failed",
                ].includes(event.type)
              )
                networkHistoryWrites.push(
                  trackHistoryWrite(
                    this.persistAttempt(
                      authoritative,
                      event.type,
                      `${role} ${event.type.replaceAll("_", " ")} (provider request ${event.providerRequest})`,
                      {
                        agent: role,
                        attempt: attemptNumber,
                        reason: event.cancellationReason,
                        durationMs:
                          event.reasoningOnlyDurationMs ??
                          event.requestDurationMs,
                      },
                    ),
                  ),
                );
              if (event.type === "provider_request_end" && event.success)
                this.emitAgentEvent({
                  type: "networkClear",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  providerRequest: event.providerRequest,
                  reason: "recovered",
                });
              if (
                event.type === "provider_request_failure" &&
                event.error &&
                containsTerminated(event.error)
              )
                logged?.logger.append({
                  type: "terminated_diagnostic",
                  agent: role,
                  attempt: attemptNumber,
                  providerRequest: event.providerRequest,
                  requestDurationMs: event.requestDurationMs,
                  attemptElapsedMs: Date.now() - started,
                  causeCode: firstErrorCode(event.error) ?? null,
                  abortSignalAborted: event.abortSignalAborted,
                  abortReason,
                });
            },
            (update) => {
              if (control.intention || control.settled) return;
              if ("kind" in update)
                this.emitAgentEvent({
                  type: "modelPreflight",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  update,
                });
              else
                this.emitAgentEvent({
                  type: "providerProgress",
                  role,
                  workflowId: s.id,
                  attempt: attemptNumber,
                  update,
                });
            },
            (command, request, commandSignal, waitForHumanInput, context) =>
              this.runtimeCommandApproval(
                authoritative,
                s,
                role,
                control,
                command,
                request,
                commandSignal,
                (event) => logged?.logger.append(event),
                waitForHumanInput,
                context,
              ),
            (recovery) =>
              logged?.logger.append({
                type: "agent_output_recovered",
                agent: role,
                attempt: attemptNumber,
                ...recovery,
              }),
            async (command, commandEvidence) => {
              if (commandEvidence.executionId && commandEvidence.mutation) {
                const mutation = commandEvidence.mutation;
                authoritative.commandMutationEvidence.push({
                  executionId: commandEvidence.executionId,
                  commandId: command.id,
                  executable: command.executable,
                  args: [...command.args],
                  purpose: command.purpose,
                  agent: role,
                  phase: authoritative.phase,
                  attempt: attemptNumber,
                  risk: mutation.risk,
                  beforeSnapshotId: mutation.beforeSnapshotId,
                  afterSnapshotId: mutation.afterSnapshotId,
                  addedPaths: mutation.drift.added,
                  modifiedPaths: mutation.drift.modified,
                  deletedPaths: mutation.drift.deleted,
                  attribution: mutation.attribution,
                  ...(role === "tester" &&
                  mutation.risk === "DEPENDENCY_MUTATION"
                    ? { authorizedDependencyMutation: true }
                    : {}),
                  observedAt:
                    commandEvidence.completedAt ?? new Date().toISOString(),
                });
                record(
                  authoritative,
                  "command_repository_mutation_observed",
                  `${role} ${command.id}: ${mutation.risk}; ${mutation.drift.added.length} added, ${mutation.drift.modified.length} modified, ${mutation.drift.deleted.length} deleted`,
                  {
                    agent: role,
                    attempt: attemptNumber,
                    commandId: command.id,
                    executionId: commandEvidence.executionId,
                    reason: mutation.risk,
                  },
                );
              }
              const verified = await recordVerifiedCommandResult(
                s,
                command,
                commandEvidence,
                role,
                attemptNumber,
              );
              if (!verified) return;
              authoritative.verifiedCommandResults.push(verified);
              if (s !== authoritative) s.verifiedCommandResults.push(verified);
              const outcome = classifyVerifiedCommand(verified);
              recordCommandPurposeMismatch(authoritative, verified, outcome);
              if (verified.exitCode !== 0) {
                record(
                  authoritative,
                  "test_command_classified",
                  outcome.reason,
                  {
                    agent: role,
                    attempt: attemptNumber,
                    commandId: command.id,
                    executionId: verified.executionId,
                    category: outcome.category,
                  },
                );
              }
              await this.store.save(authoritative);
              logged?.logger.append({
                type: "verified_command_result_recorded",
                commandId: command.id,
                exitCode: verified.exitCode,
                executionId: verified.executionId,
              });
            },
            (message, providerRequest) => {
              if (!logged) return;
              const level = s.config.logging.agentLogs.level;
              const response = normalizedResponseForLog(
                message,
                providerRequest,
                level === "off" ? "summary" : level,
              );
              logged.logger.append({
                ...response,
                agent: role,
                attempt: attemptNumber,
              });
              for (const block of message.content)
                if (block.type === "toolCall")
                  modelToolRequests.set(block.id, providerRequest);
            },
            (event) => {
              if (control.intention || control.settled) return;
              const modelRepair = "repairAttempt" in event;
              const metadata = modelRepair
                ? {
                    agent: role,
                    attempt: attemptNumber,
                    repairAttempt: event.repairAttempt,
                    maxSchemaRepairAttempts: event.maxSchemaRepairAttempts,
                    failureType: event.failureType,
                  }
                : {
                    agent: role,
                    attempt: attemptNumber,
                    method: event.method,
                    originalFailureType: event.originalFailureType,
                    schemaValid: event.schemaValid,
                    skippedReason: event.skippedReason,
                  };
              if (
                modelRepair &&
                role === "tester" &&
                event.type === "schema_repair_started" &&
                /Tester (?:PASS|FAIL|BLOCKED) requires/.test(
                  event.diagnostic ?? "",
                )
              )
                record(
                  authoritative,
                  "tester_result_inconsistent",
                  "Tester status, failed areas, and remediation classification disagree",
                  {
                    agent: role,
                    attempt: attemptNumber,
                  },
                );
              logged?.logger.append({
                ...event,
                ...metadata,
              });
              networkHistoryWrites.push(
                trackHistoryWrite(
                  this.persistAttempt(
                    authoritative,
                    event.type,
                    modelRepair
                      ? `${role} schema repair ${event.repairAttempt}${event.maxSchemaRepairAttempts === 0 ? " (unlimited)" : `/${event.maxSchemaRepairAttempts}`} ${event.type.slice("schema_repair_".length)}`
                      : `${role} ${event.type.replaceAll("_", " ")}${event.method ? ` (${event.method})` : ""}`,
                    metadata,
                  ),
                ),
              );
              this.emitAgentEvent({ type: "schemaRepair", role, event });
            },
            {
              request: async (
                operation,
                path,
                reason,
                requestSignal,
                waitForHumanInput,
              ) => {
                if (!reason.trim() || reason.length > 500)
                  throw new Error(
                    "Contract path request requires a concise reason (1–500 characters)",
                  );
                if (!["create", "modify", "delete"].includes(operation))
                  throw new Error("Invalid contract path operation");
                const key = await validateContractPathRequest(this.cwd, path);
                if (
                  role === "tester" &&
                  (!s.config.tester.mayModifyTests ||
                    operation === "delete" ||
                    !s.config.tester.testPaths.some((prefix) =>
                      isWithinPath(path, prefix),
                    ))
                )
                  throw new Error(
                    "Tester may only modify configured test paths",
                  );
                const contract = s.results.reviewer
                  ? contractSchema.parse(s.results.reviewer)
                  : undefined;
                const already = effectiveContractAuthorization(
                  contract,
                  authoritative.workflowApprovedContractPaths,
                  path,
                  operation,
                  {
                    implementationStartHashes:
                      authoritative.implementationStartHashes,
                  },
                ).allowed;
                if (already) return "already_authorized";
                const requestBaseline = await hashes(this.cwd, [key]);
                const choice = await this.commandApprovals.approveContractPath(
                  authoritative,
                  role,
                  control,
                  operation,
                  key,
                  reason.trim(),
                  requestSignal,
                  (event) => logged?.logger.append(event),
                  requestBaseline[key] === "DELETED",
                  waitForHumanInput,
                );
                if (choice === "once") {
                  const token = `${operation}:${policyPath(key)}`;
                  const grant = contractOnce.get(token);
                  contractOnce.set(token, {
                    count: (grant?.count ?? 0) + 1,
                    path: grant?.path ?? key,
                  });
                } else if (choice === "workflow")
                  s.workflowApprovedContractPaths = structuredClone(
                    authoritative.workflowApprovedContractPaths,
                  );
                return choice !== "deny";
              },
              consumeOnce: (operation, path, toolCallId) => {
                const token = `${operation}:${policyPath(path)}`;
                const grant = contractOnce.get(token);
                if (!grant?.count || control.intention || control.settled)
                  return false;
                if (grant.count === 1) contractOnce.delete(token);
                else
                  contractOnce.set(token, {
                    ...grant,
                    count: grant.count - 1,
                  });
                consumedContractOnce.set(toolCallId, {
                  operation,
                  path: grant.path,
                  identity: policyPath(grant.path),
                });
                return true;
              },
              recordFailure: async (failure) => {
                if (role !== "implementor") return;
                record(
                  authoritative,
                  "host_contract_authorization_blocked",
                  `${failure.operation} ${failure.path}: ${failure.reason}`,
                  { agent: role, attempt: attemptNumber },
                );
                await this.store.save(authoritative);
                logged?.logger.append({
                  type: "host_contract_authorization_blocked",
                  agent: role,
                  attempt: attemptNumber,
                  ...failure,
                });
              },
            },
            (operation, path, fileSignal, waitForHumanInput) =>
              this.commandApprovals.approveFile(
                authoritative,
                role,
                control,
                operation,
                path,
                fileSignal,
                role === "implementor" && s.results.reviewer
                  ? contractSchema.parse(s.results.reviewer).goal
                  : "Agent requested access to a sensitive repository file",
                (event) => logged?.logger.append(event),
                waitForHumanInput,
              ),
            async (mutation: ObservedFileMutation) => {
              const consumed = consumedContractOnce.get(mutation.toolCallId);
              consumedContractOnce.delete(mutation.toolCallId);
              if (
                consumed &&
                (consumed.identity !== mutation.identity ||
                  (consumed.operation === "delete") !==
                    (mutation.kind === "delete"))
              )
                throw new Error(
                  "One-shot Contract approval completion did not match its authorized mutation",
                );
              const completedOneShotContractPaths = [
                ...authoritative.completedOneShotContractPaths,
              ];
              if (
                consumed &&
                !completedOneShotContractPaths.some(
                  (path) => policyPath(path) === consumed.identity,
                )
              )
                completedOneShotContractPaths.push(
                  normalizedRepositoryPath(consumed.path),
                );
              if (role !== "implementor") {
                if (!consumed) return;
                const candidate = validateState({
                  ...authoritative,
                  completedOneShotContractPaths,
                });
                await this.store.save(candidate);
                authoritative.completedOneShotContractPaths =
                  candidate.completedOneShotContractPaths;
                return;
              }
              const { toolCallId: _toolCallId, ...observedMutation } = mutation;
              const recordItem = {
                attempt: attemptNumber,
                ...observedMutation,
              };
              const observedImplementorMutations = [
                ...authoritative.observedImplementorMutations,
              ];
              if (
                !observedImplementorMutations.some(
                  (item) =>
                    item.attempt === recordItem.attempt &&
                    item.identity === recordItem.identity &&
                    item.kind === recordItem.kind,
                )
              )
                observedImplementorMutations.push(recordItem);
              if (
                !consumed &&
                observedImplementorMutations.length ===
                  authoritative.observedImplementorMutations.length
              )
                return;
              const candidate = validateState({
                ...authoritative,
                completedOneShotContractPaths,
                observedImplementorMutations,
              });
              await this.store.save(candidate);
              authoritative.completedOneShotContractPaths =
                candidate.completedOneShotContractPaths;
              authoritative.observedImplementorMutations =
                candidate.observedImplementorMutations;
              logged?.logger.append({
                type: "implementor_file_mutation_recorded",
                attempt: attemptNumber,
                path: mutation.path,
                kind: mutation.kind,
              });
            },
          ),
        );
        if (control.intention)
          throw new Error("Agent operation superseded by user");
        control.settled = true;
        const backgroundFailure = await backgroundPersistenceFailure();
        if (backgroundFailure) throw backgroundFailure;
        if (control.intention)
          throw new Error("Agent operation superseded by user");
        logged?.logger.append({
          type: "agent_complete",
          durationMs: Date.now() - started,
          providerRequests,
          networkRetries,
        });
        await logged?.logger.flush();
        await this.persistAttempt(
          authoritative,
          "agent_attempt_completed",
          `${role} run ${attemptNumber} completed`,
          {
            agent: role,
            attempt: attemptNumber,
            retryNumber,
            durationMs: Date.now() - started,
          },
        );
        if (control.intention)
          throw new Error("Agent operation superseded by user");
        if (role !== "commitAgent" || result.type === "QUESTION_REQUEST")
          this.emitAgentEvent({ type: "complete", role });
        return {
          result,
          failures,
        };
      } catch (e) {
        const backgroundFailure = await backgroundPersistenceFailure();
        const persistenceFailure =
          backgroundFailure ?? statePersistenceError(e);
        if (persistenceFailure) {
          this.stopForPersistenceFailure(persistenceFailure);
          if (!persistenceDiagnosticWritten)
            logged?.logger.append({
              type: "workflow_state_persistence_failed",
              agent: role,
              attempt: attemptNumber,
              message: persistenceFailure.message,
              recovery:
                "The last durable state is unchanged; restart Pi-Team and resume this workflow from persisted state.",
            });
          await logged?.logger.flush();
          throw persistenceFailure;
        }
        if (control.intention) {
          const execution = authoritative.executions.find(
            (e) => e.agent === role && e.attempt === attemptNumber,
          );
          if (execution) execution.status = "INTERRUPTED";
        }
        if (control.intention === "superseded") {
          logged?.logger.append({
            type: "agent_superseded_by_upstream_retry",
            agent: role,
            attempt: attemptNumber,
            durationMs: Date.now() - started,
          });
          await logged?.logger.flush();
          await this.persistAttempt(
            authoritative,
            "agent_superseded_by_upstream_retry",
            `${role} stopped for upstream manual retry`,
            {
              agent: role,
              attempt: attemptNumber,
              durationMs: Date.now() - started,
            },
          );
          this.emitAgentEvent({ type: "superseded", role });
          throw new AgentSupersededForRetryError(role, attemptNumber);
        }
        if (control.intention === "abort" || control.intention === "retry") {
          const restarting = control.intention === "retry";
          logged?.logger.append({
            type: restarting
              ? "agent_retry_requested_by_user"
              : "agent_aborted_by_user",
            agent: role,
            attempt: attemptNumber,
            ...(restarting
              ? {
                  previousAttempt: attemptNumber,
                  nextAttempt: attemptNumber + 1,
                }
              : {}),
          });
          await logged?.logger.flush();
          await this.persistAttempt(
            authoritative,
            restarting
              ? "agent_retry_requested_by_user"
              : "agent_aborted_by_user",
            restarting
              ? `${role} manual retry requested`
              : `${role} aborted by user`,
            { agent: role, attempt: attemptNumber },
          );
          if (restarting) {
            trigger = "manual_retry";
            this.emitAgentEvent({
              type: "restarting",
              role,
              attempt: attemptNumber + 1,
            });
            continue;
          }
          this.emitAgentEvent({ type: "aborted", role });
          throw new AgentAbortedByUserError(role, attemptNumber);
        }
        const failure = classifyFailure(e);
        const transportFailure = failedRequest?.classification === "network";
        const failureRule =
          transportFailure &&
          !(e instanceof AgentTimeoutError) &&
          !(e instanceof AgentDoomLoopError) &&
          !signal?.aborted
            ? (failedRequest?.matchedRule ?? null)
            : explainFailure(e).matchedRule;
        if (e instanceof AgentDoomLoopError) {
          logged?.logger.append({
            type: "doom_loop_failed",
            agentAttempt: attemptNumber,
            intervention: e.interventions,
            reason: e.reason,
          });
          await this.persistAttempt(
            authoritative,
            "doom_loop_failed",
            e.reason === "invalid_output"
              ? `${role} repeated an invalid final output without progress`
              : `${role} could not finalize after repeated tool loops`,
            { agent: role, attempt: attemptNumber, reason: e.reason },
          );
        }
        const category =
          e instanceof AgentDoomLoopError
            ? "doom_loop"
            : e instanceof AgentTimeoutError
              ? "timeout"
              : signal?.aborted
                ? "cancelled"
                : transportFailure
                  ? "network"
                  : failure;
        const agentTimeoutMs =
          e instanceof AgentTimeoutError ? e.timeoutMs : undefined;
        const failureTimeoutMs =
          e instanceof ProviderRequestDeadlineError
            ? e.deadlineMs
            : e instanceof ReasoningStallError
              ? e.thresholdMs
              : agentTimeoutMs;
        const label = safeFailureLabel(category, failureTimeoutMs);
        const durationMs = Date.now() - started;
        const error =
          category === "provider_request_deadline" ||
          category === "reasoning_stall"
            ? serializeErrorDiagnostics(e)
            : (failedRequest?.error ?? serializeErrorDiagnostics(e));
        const abortReason =
          control.intention === "abort"
            ? "team-abort"
            : control.intention === "retry" ||
                control.intention === "superseded"
              ? "manual retry"
              : signal?.aborted
                ? "team-stop"
                : e instanceof AgentTimeoutError
                  ? "agent timeout"
                  : null;
        logged?.logger.append({
          type: "provider_error",
          agent: role,
          attempt: attemptNumber,
          category,
          classification: category,
          matchedRule:
            category === "cancelled" ? "workflow signal aborted" : failureRule,
          label,
          durationMs,
          attemptElapsedMs: durationMs,
          providerRequest: failedRequest?.providerRequest ?? null,
          requestDurationMs: failedRequest?.requestDurationMs ?? null,
          timeToFirstEventMs: failedRequest?.timeToFirstEventMs,
          timeSinceLastActivityMs: failedRequest?.timeSinceLastActivityMs,
          error,
          ...(e instanceof AgentOutputError
            ? {
                outputFailureKind: e.kind,
                rawFinalResponsePreview: e.rawFinalResponsePreview,
                outputDiagnostic: e.diagnostic,
              }
            : {}),
          agentTimeoutMs: timeoutMs ?? null,
          agentTimeoutMode: timeoutMode,
          agentTimeoutElapsedMs: failedRequest?.agentTimeoutElapsedMs,
          agentTimeoutRemainingMs: failedRequest?.agentTimeoutRemainingMs,
          abortSignalAborted:
            failedRequest?.abortSignalAborted ??
            (e instanceof AgentTimeoutError ||
              control.controller.signal.aborted),
          abortReason,
          doomLoop: failedRequest?.doomLoop ?? {
            interventions:
              this.sessions.get(s.id, role)?.doomLoopInterventions ?? 0,
            toolsDisabledForFinalization:
              this.sessions.get(s.id, role)?.toolsDisabledForFinalization ??
              false,
          },
          toolCalls:
            failedRequest?.toolCalls ??
            this.sessions.get(s.id, role)?.toolCalls ??
            0,
          maxToolCalls:
            s.config.agents[role].maxToolCalls ??
            s.config.workflow.maxToolCalls,
          toolBudgetUnlimited:
            (s.config.agents[role].maxToolCalls ??
              s.config.workflow.maxToolCalls) === 0,
          toolBudgetExhausted: failedRequest?.toolBudgetExhausted ?? false,
          networkRetry: failedRequest?.networkRetryState ?? {
            currentRetry: networkRetries,
            maxRetries:
              s.config.agents[role].networkRetry?.maxRetries ??
              s.config.workflow.networkRetry.maxRetries,
            waiting: false,
          },
          ...(failedRequest
            ? {
                providerTimeouts: {
                  ...failedRequest.providerTimeouts,
                  requestTimeoutMs:
                    failedRequest.providerTimeouts?.requestTimeoutMs ??
                    resolveRequestTimeout(s.config, role),
                  providerRequestDeadlineMs:
                    failedRequest.providerTimeouts?.providerRequestDeadlineMs ??
                    resolveProviderRequestLimits(s.config, role)
                      .providerRequestDeadlineMs,
                  reasoningStallTimeoutMs:
                    failedRequest.providerTimeouts?.reasoningStallTimeoutMs ??
                    resolveProviderRequestLimits(s.config, role)
                      .reasoningStallTimeoutMs,
                },
              }
            : {
                providerTimeouts: {
                  requestTimeoutMs: resolveRequestTimeout(s.config, role),
                },
              }),
          ...(agentTimeoutMs ? { timeoutMs: agentTimeoutMs } : {}),
        });
        await logged?.logger.flush();
        await this.persistAttempt(
          authoritative,
          "agent_attempt_failed",
          `${role} run ${attemptNumber}: ${label}`,
          {
            agent: role,
            attempt: attemptNumber,
            retryNumber,
            reason: category,
            durationMs,
            finalError: {
              ...(typeof error.name === "string" ? { name: error.name } : {}),
              ...(typeof error.message === "string"
                ? { message: error.message }
                : {}),
              ...(firstErrorCode(error) ? { code: firstErrorCode(error) } : {}),
              ...(typeof error.cause?.message === "string"
                ? { causeMessage: error.cause.message }
                : {}),
              ...(typeof failedRequest?.requestDurationMs === "number"
                ? { requestDurationMs: failedRequest.requestDurationMs }
                : {}),
            },
            ...(agentTimeoutMs ? { timeoutMs: agentTimeoutMs } : {}),
          },
        );
        if (signal?.aborted) throw e;
        if (!(e instanceof MutationStatePersistenceError)) failures++;
        const transient = e instanceof AgentTimeoutError;
        if (
          s.agentFailures + failures >= s.config.workflow.maxAgentFailures ||
          automaticRetries === 1 ||
          mutatingRoles.includes(role) ||
          !transient
        ) {
          this.emitAgentEvent({ type: "fail", role, error: String(e) });
          const terminalError =
            category === "network" && networkRetriesExhausted
              ? new Error(
                  `network retries exhausted; last provider code: ${firstErrorCode(error) ?? "unknown"}; ${getErrorMessage(e)}`,
                  { cause: e },
                )
              : e instanceof Error
                ? e
                : new Error(String(e));
          Object.assign(terminalError, { failures });
          throw terminalError;
        }
        logged?.logger.append({
          type: "retry",
          nextAttempt: attemptNumber + 1,
          category,
          label,
        });
        await logged?.logger.flush();
        await this.persistAttempt(
          authoritative,
          "agent_retry",
          `${role} retry ${automaticRetries + 1}/1: ${label}`,
          {
            agent: role,
            attempt: attemptNumber,
            reason: category,
            ...(agentTimeoutMs ? { timeoutMs: agentTimeoutMs } : {}),
          },
        );
        this.emitAgentEvent({
          type: "retry",
          role,
          attempt: automaticRetries + 1,
          reason: label,
        });
        automaticRetries++;
        trigger = "automatic_retry";
      } finally {
        signal?.removeEventListener("abort", abortForWorkflow);
        if (this.activeAttempts.get(role) === control)
          this.activeAttempts.delete(role);
      }
    }
  }
  async recover(s: WorkflowState) {
    if (s.cwd !== this.cwd)
      throw new Error("Workflow belongs to a different repository");
    if (s.inFlight) {
      const unsafe = s.inFlight.roles.some((r) => mutatingRoles.includes(r));
      if (unsafe) {
        if (
          s.inFlight.phase === "IMPLEMENT" &&
          s.inFlight.roles.includes("implementor") &&
          !s.interruptedMutationRecovery
        )
          await this.markInterruptedImplementor(s, "process_interrupted");
        block(
          s,
          `Interrupted ${s.inFlight.phase}; inspect repository effects before recovery. Automatic replay of mutating work is disabled.`,
        );
        delete s.inFlight;
        await this.store.save(s);
        return;
      }
      record(s, "recovered", s.inFlight.phase);
      delete s.inFlight;
      await this.store.save(s);
    }
  }
  /** Approval resolution ends the wait, not the attempt's recovery obligations.
   * The marker and blocker replacement share StateStore's atomic state write.
   */
  private async reconcileCommandApproval(s: WorkflowState): Promise<boolean> {
    const approval = resolvedCommandApproval(s);
    if (
      !approval ||
      this.activeAttempts.size ||
      this.sessions.list(s.id).length
    )
      return false;
    if (
      approval.execution &&
      (await inspectExecution(approval.execution)).status !== "TERMINATED"
    )
      return false;
    const blocker = commandApprovalRecoveryBlocker(
      approval.agent,
      approval.attempt,
    );
    if (s.blocker === blocker && !s.inFlight) return true;
    if (approval.agent === "implementor" && !s.interruptedMutationRecovery) {
      await this.markInterruptedImplementor(s, "process_interrupted");
      if (s.interruptedMutationRecovery) {
        // Preserve the existing mutation-recovery marker -> blocked chronology,
        // attributing the new block to its original phase. No phase is run.
        s.phase = approval.phase;
        block(s, blocker);
      }
    }
    s.blocker = blocker;
    delete s.blockerMeta;
    delete s.inFlight;
    record(
      s,
      commandApprovalRecoveryEvent,
      `${approval.agent} command permission resolved (${approval.decisions.join(", ")}); ended continuation requires explicit recovery`,
      {
        agent: approval.agent,
        attempt: approval.attempt,
        sourcePhase: approval.phase,
        executionId: approval.execution?.id,
      },
    );
    await this.store.save(s);
    return true;
  }
  async resumeReadonly(s: WorkflowState) {
    // Resume may be invoked before run(); acquire the same lock used by run.
    if (this.running) return this.resumeReadonlyLocked(s);
    const unlock = await this.store.lock();
    try {
      if (s !== this.ownedState) {
        const latest = await this.store.load(s.id);
        for (const key of Object.keys(s))
          delete (s as Record<string, unknown>)[key];
        Object.assign(s, latest);
      }
      await this.resumeReadonlyLocked(s);
    } finally {
      await unlock();
    }
  }
  private async resumeReadonlyLocked(s: WorkflowState) {
    await this.reconcileCommandApproval(s);
    if (s.teamConfigHash && s.agentPromptHashes && s.teamConfigPath) {
      const current = await loadConfig(this.cwd);
      const drift = analyzeConfigDrift(s, current);
      if (drift.changed && !drift.blocking) {
        acceptConfigDrift(s, current, drift);
        await this.store.save(s);
      }
    }
    if (
      s.phase !== "BLOCKED" ||
      !s.blocker?.startsWith("Agent execution failed:")
    )
      return;
    const phase = s.history.findLast((e) => e.event === "blocked")?.phase;
    const roles = phase ? getPhaseRoles(s, phase) : undefined;
    // A failed Tester assertion with zero executed commands and no write tools
    // proves there are no command/source side effects to replay.
    const emptyReadOnlyTest =
      phase === "TEST" &&
      !s.config.tester.mayModifyTests &&
      s.blocker.includes("Tester produced no executed validation commands");
    if (
      !phase ||
      !roles ||
      (roles.some((r) => mutatingRoles.includes(r)) && !emptyReadOnlyTest) ||
      getFailureBudgetUsed(s) >= s.config.workflow.maxAgentFailures
    )
      return;
    record(s, "explicit_resume", phase);
    s.phase = phase;
    delete s.blocker;
    await this.store.save(s);
  }
  async continueBlocked(s: WorkflowState, signal?: AbortSignal) {
    const unlock = await this.store.lock();
    let handedToRun = false;
    try {
      const latest = await this.store.load(s.id);
      const plan = await getWorkflowRecoveryPlan(
        latest,
        this.cwd,
        this.running || this.activeAttempts.size > 0,
      );
      if (plan.kind !== "continue" && plan.kind !== "unconsumed-manual-retry")
        throw new Error(
          `${plan.reason} Next safe action: ${plan.actions.map((a) => a.command).join(" · ")}`,
        );
      for (const key of Object.keys(s))
        delete (s as Record<string, unknown>)[key];
      Object.assign(s, latest);
      if (plan.kind === "unconsumed-manual-retry") {
        await this.resumePendingRetryLocked(s, plan.agentId);
        handedToRun = true;
        return await this.run(s, signal, unlock);
      }
      if (isLegacySecurityRiskBlock(s)) requestSecurityRiskReview(s);
      if (s.blocker === "Local fix cycle limit reached") s.localFixCycle++;
      if (s.blocker?.startsWith("Research clarification limit reached")) {
        const questions = [
          ...new Set(
            (s.results.researcher?.unresolvedQuestions ?? [])
              .map((question) => question.trim())
              .filter(Boolean),
          ),
        ];
        if (!questions.length)
          throw new Error("Research questions are missing");
        s.pendingResearchQuestions = questions;
        s.resumePhase = "RESEARCH";
        s.researchClarificationCount++;
      }
      record(s, "workflow_continue_requested", "", undefined);
      s.phase = plan.nextPhase;
      delete s.blocker;
      record(s, "workflow_continued", plan.nextPhase);
      this.continuingPhase = plan.nextPhase;
      await this.store.save(s);
      handedToRun = true;
      return await this.run(s, signal, unlock);
    } finally {
      this.continuingPhase = undefined;
      if (!handedToRun) await unlock();
    }
  }
  async run(
    s: WorkflowState,
    signal?: AbortSignal,
    existingUnlock?: () => Promise<void>,
  ) {
    const unlock = existingUnlock ?? (await this.store.lock());
    // An interrupted or independent run starts a new commit attempt.
    this.credentialOneShot = [];
    this.running = true;
    this.runningWorkflowId = s.id;
    try {
      if (!existingUnlock && s !== this.ownedState) {
        const latest = await this.store.load(s.id);
        for (const key of Object.keys(s))
          delete (s as Record<string, unknown>)[key];
        Object.assign(s, latest);
      }
      // A process restart loses the suspended agent session. A workflow grant
      // survives; a one-shot grant cannot be replayed without its tool call.
      if (s.pendingContractPaths.length && this.activeAttempts.size === 0) {
        for (const pending of [...s.pendingContractPaths]) {
          if (signal?.aborted) break;
          const request = this.commandApprovals.contractPathPrompt(
            s,
            pending.agentId,
            pending.operation,
            pending.path,
            pending.reason,
          );
          request.prompt +=
            "\n\nThe requesting agent session ended. This decision will not execute the mutation; retry the agent after recovery.";
          request.options = request.options.filter(
            (option) => option.value !== "allow_once",
          );
          const selected = await this.ui.approve?.(request, signal);
          const choice = selected?.length === 1 ? selected[0] : undefined;
          if (
            !choice ||
            !request.options.some((option) => option.value === choice)
          )
            break;
          if (
            choice === "allow_workflow" &&
            !s.workflowApprovedContractPaths.some(
              (item) =>
                policyPath(item.path) === policyPath(pending.path) &&
                item.operation === pending.operation,
            )
          )
            s.workflowApprovedContractPaths.push({
              path: pending.path,
              operation: pending.operation,
              source: "runtime_request",
              ...(pending.operation === "create" && pending.authorizedFromAbsent
                ? { authorizedFromAbsent: true }
                : {}),
            });
          s.pendingContractPaths = s.pendingContractPaths.filter(
            (item) => item.requestId !== pending.requestId,
          );
          record(
            s,
            choice === "deny"
              ? "contract_path_approval_denied"
              : "contract_path_approval_granted_workflow",
            `${pending.agentId} ${pending.operation} ${pending.path}: ${choice}`,
            { agent: pending.agentId, attempt: pending.run },
          );
          await this.store.save(s);
        }
        if (s.pendingContractPaths.length) {
          this.ui.progress(s);
          return s;
        }
        if (s.phase === "WAITING_USER")
          s.phase = s.inFlight?.phase ?? "IMPLEMENT";
      }
      // A process restart loses the suspended agent session. Re-present saved
      // requests without ever replaying the command or consuming an allow-once grant.
      if (s.pendingRuntimeFiles.length && this.activeAttempts.size === 0) {
        for (const pending of [...s.pendingRuntimeFiles]) {
          if (signal?.aborted) break;
          const request = this.commandApprovals.runtimeFileApprovalPrompt(
            s,
            pending.agentId,
            pending.operation,
            pending.path,
            "The requesting run ended before this decision.",
          );
          request.prompt +=
            "\n\nThis decision will not execute the file operation; retry the agent after recovery.";
          request.options = request.options.filter(
            (option) => option.value !== "allow_once",
          );
          const selected = await this.ui.approve?.(request, signal);
          const choice = selected?.length === 1 ? selected[0] : undefined;
          if (
            !choice ||
            !request.options.some((option) => option.value === choice)
          )
            break;
          if (
            choice === "allow_workflow" &&
            !s.runtimeFileApprovals.some(
              (item) =>
                item.role === pending.agentId &&
                item.operation === pending.operation &&
                item.path === pending.path,
            )
          )
            s.runtimeFileApprovals.push({
              role: pending.agentId,
              operation: pending.operation,
              path: pending.path,
            });
          s.pendingRuntimeFiles = s.pendingRuntimeFiles.filter(
            (item) => item.requestId !== pending.requestId,
          );
          record(
            s,
            choice === "deny"
              ? "file_access_approval_denied"
              : "file_access_approval_granted_workflow",
            `${pending.agentId} ${pending.operation} ${pending.path}: ${choice}`,
            { agent: pending.agentId, attempt: pending.run },
          );
          await this.store.save(s);
        }
        if (s.pendingRuntimeFiles.length) {
          this.ui.progress(s);
          return s;
        }
      }
      if (s.pendingRuntimeCommands.length && this.activeAttempts.size === 0) {
        const mismatch = savedCommandApprovalMismatch(s);
        if (mismatch) throw new Error(mismatch);
        for (const pending of [...s.pendingRuntimeCommands]) {
          if (signal?.aborted) break;
          const request = this.runtimeApprovalPrompt(
            s,
            pending.agentId,
            pending.command,
            pending.purpose,
            pending.mutationRisk
              ? {
                  mutation: {
                    risk: pending.mutationRisk,
                    reason:
                      pending.mutationReason ??
                      "Persisted host mutation classification",
                    potentialRepositoryChanges:
                      pending.potentialRepositoryChanges ?? [],
                    ...(pending.mutationPackageManager
                      ? { packageManager: pending.mutationPackageManager }
                      : {}),
                  },
                  requiresDependencyMutationApproval:
                    pending.mutationRisk === "DEPENDENCY_MUTATION",
                  requiresExplicitMutationApproval:
                    pending.mutationRisk === "DEPENDENCY_MUTATION" ||
                    (pending.mutationRisk === "UNKNOWN" &&
                      Boolean(pending.mutationPackageManager)),
                }
              : undefined,
          );
          request.prompt +=
            "\n\nThe requesting run has ended. This decision will not execute the command; retry the agent after recovery.";
          request.options = request.options.filter(
            (option) => option.value !== "allow_once",
          );
          const selected = await this.ui.approve?.(request, signal);
          const choice = selected?.length === 1 ? selected[0] : undefined;
          if (
            !choice ||
            !request.options.some((option) => option.value === choice)
          )
            break;
          this.saveRuntimeApproval(s, pending.agentId, pending.command, choice);
          s.pendingRuntimeCommands = s.pendingRuntimeCommands.filter(
            (item) => item.requestId !== pending.requestId,
          );
          if (s.config.logging.agentLogs.level !== "off") {
            const log = new AttemptLogger(
              this.logs.path(s.id, pending.agentId, pending.run),
            );
            log.append({
              type: "command_approval_decided",
              agent: pending.agentId,
              requestingRole: pending.agentId,
              category: pending.command.purpose,
              approvalScope: choice === "deny" ? "none" : "role-and-workflow",
              commandId: pending.command.id,
              run: pending.run,
              requestId: pending.requestId,
              decision: choice,
              ...(choice === "allow_similar"
                ? { rule: proposeSimilarRule(pending.command, pending.agentId) }
                : {}),
            });
            await log.flush();
          }
          record(
            s,
            "command_approval_decided",
            `${pending.agentId} ${choice} ${pending.command.id}`,
            {
              agent: pending.agentId,
              attempt: pending.run,
              commandId: pending.command.id,
              requestId: pending.requestId,
              executionId: s.executions.find(
                (e) => e.agent === pending.agentId && e.attempt === pending.run,
              )?.id,
            },
          );
          if (!(await this.reconcileCommandApproval(s)))
            await this.store.save(s);
        }
        if (s.pendingRuntimeCommands.length) {
          this.ui.progress(s);
          return s;
        }
      }
      const resolvedApproval = resolvedCommandApproval(s);
      if (resolvedApproval) {
        await this.reconcileCommandApproval(s);
        this.ui.progress(s);
        return s;
      }
      if (s.findingWriteIntent)
        await persistManagedFindings(
          s,
          () => this.store.save(s),
          () => this.store.assertLockOwner(),
        );
      await this.recover(s);
      if (
        (["TEST", "COMMIT", "REPORT"] as Phase[]).includes(s.phase) &&
        !s.results.securityReviewer
      ) {
        if (s.commit) {
          block(
            s,
            "Legacy workflow reached commit without Security Review; inspect the commit manually",
          );
        } else {
          record(
            s,
            "security_review_migration",
            "Security Review required before downstream gates",
          );
          for (const role of ["tester", "commitAgent", "reporter"]) {
            if (s.results[role])
              s.results[`previous_${role}`] = s.results[role];
            delete s.results[role];
          }
          delete s.reportInput;
          s.phase = "SECURITY_REVIEW";
        }
        await this.store.save(s);
      }
      if (s.pendingApproval?.kind === "commands") {
        s.phase = s.resumePhase ?? "RESEARCH";
        delete s.pendingApproval;
        delete s.resumePhase;
        s.commandApprovalComplete = false;
        record(s, "legacy_command_approval_skipped");
        await this.store.save(s);
      }
      while (!["DONE", "BLOCKED", "ABORTED"].includes(s.phase)) {
        if (signal?.aborted) {
          record(s, "interrupted");
          await this.store.save(s);
          break;
        }
        restoreAcceptedSecurityRiskReview(s);
        this.ui.progress(s);
        const instructionDrift = await projectInstructionsDrift(
          this.cwd,
          s.projectInstructions,
        );
        if (instructionDrift) {
          record(
            s,
            "project_instructions_changed",
            instructionDrift,
            undefined,
            { path: "AGENTS.md", sha256: s.projectInstructions?.sha256 },
          );
          block(s, instructionDrift);
          await this.store.save(s);
          break;
        }
        if (s.pendingApproval?.kind !== "configDrift") {
          if (!s.teamConfigHash || !s.agentPromptHashes || !s.teamConfigPath) {
            block(
              s,
              "Legacy workflow lacks project configuration and prompt hashes; start a new workflow after /team-init --from-global.",
            );
            break;
          }
          let current: TeamDefinition;
          try {
            current = await loadConfig(this.cwd);
          } catch (configError) {
            if (s.phase !== "REPORT") throw configError;
            s.reportFailure = `Reporter configuration unavailable: ${String(configError)}`;
            s.reportInput ??= await buildCompletionReportInput(s);
            s.results.reporter ??= fallbackReport(
              s.reportInput as CompletionReportInput,
            );
            record(s, "report_fallback", s.reportFailure);
            s.phase = "DONE";
            await this.store.save(s);
            break;
          }
          const drift = analyzeConfigDrift(s, current);
          const changed = [
            ...drift.semanticChanges,
            ...drift.runtimeChanges,
            ...drift.presentationChanges,
            ...drift.futureAgentChanges,
          ];
          if (drift.blocking && s.phase === "REPORT") {
            record(s, "configuration_drift", changed.join(", "));
            s.reportFailure = `Configuration changed during REPORT: ${drift.semanticChanges.join(", ")}`;
            s.reportInput ??= await buildCompletionReportInput(s);
            s.results.reporter ??= fallbackReport(
              s.reportInput as CompletionReportInput,
            );
            s.phase = "DONE";
            await this.store.save(s);
            break;
          }
          if (drift.blocking) {
            delete s.pendingCredentialFinding;
            const postImplementation = Boolean(
              s.results.implementor || s.commitIntent || s.commit,
            );
            const cycleLimit =
              Object.keys(s.results).length > 0 &&
              s.fullCycle >= s.config.workflow.maxFullCycles;
            s.driftCandidate = {
              configPath: current.path,
              configHash: current.configHash,
              agentPromptHashes: current.agentPromptHashes,
              changed,
            };
            s.pendingApproval = {
              kind: "configDrift",
              title: "Project team definition changed",
              prompt: `Configuration drift detected.\n${driftSummary(drift)}\n${postImplementation ? "Resume is unavailable after implementation because the existing work was based on the previous team definition." : cycleLimit ? "Resume is unavailable because the full design cycle limit has been reached." : "Resuming restarts reasoning with the new team definition and original cycle limits."}`,
              options: [
                ...(!postImplementation && !cycleLimit
                  ? [
                      {
                        value: "resume",
                        label: "Resume with new config",
                        description:
                          "Restart reasoning before implementation with refreshed project prompts and config",
                      },
                    ]
                  : []),
                {
                  value: "abort",
                  label: "Abort this workflow",
                  description: "Preserve state and repository for inspection",
                },
              ],
            };
            s.resumePhase = s.phase;
            s.phase = "WAITING_USER";
            record(s, "configuration_drift", changed.join(", "));
            await this.store.save(s);
            continue;
          }
          if (drift.changed) {
            acceptConfigDrift(s, current, drift);
            await this.store.save(s);
          }
        }
        if (
          ["TEST", "COMMIT", "REPORT"].includes(s.phase) &&
          currentSecurityRiskReview(s) &&
          !(
            s.securityRiskReview?.status === "accepted" &&
            matchingSecurityRiskReview(s)
          )
        ) {
          for (const role of ["tester", "commitAgent", "reporter"] as const) {
            if (s.results[role])
              (s.results as Record<string, unknown>)[`previous_${role}`] =
                s.results[role];
            delete s.results[role];
          }
          delete s.reportInput;
          delete s.commitSelection;
          s.phase = "SECURITY_REVIEW";
          transition(s);
          await this.store.save(s);
          continue;
        }
        if (s.phase === "WAITING_USER") {
          if (s.pendingContractExtensions.length) {
            const pending = s.pendingContractExtensions[0];
            let selected: string[] | undefined;
            try {
              selected = await this.ui.approve?.(
                this.contractExtensionPrompt(pending),
                signal,
              );
            } catch {
              await this.store.save(s);
              break;
            }
            if (!selected?.length) {
              await this.store.save(s);
              break;
            }
            if (
              selected.length !== 1 ||
              !["include", "deny"].includes(selected[0])
            )
              throw new Error(
                "Contract extension approval requires Include or Deny",
              );
            const current = await unexpectedWorkflowChanges(s);
            const matching = current.find(
              (change) =>
                change.operation === pending.operation &&
                policyPath(change.path) === policyPath(pending.path),
            );
            if (!matching) {
              record(
                s,
                "contract_extension_approval_cancelled",
                JSON.stringify({
                  workflowId: s.id,
                  path: pending.path,
                  operation: pending.operation,
                  reason: "repository_changed",
                }),
              );
              s.pendingContractExtensions = s.pendingContractExtensions.filter(
                (item) => item.requestId !== pending.requestId,
              );
              if (current.length) {
                await this.queueContractExtensionApproval(s, current);
                continue;
              }
              s.phase = s.resumePhase ?? pending.detectedPhase;
              delete s.resumePhase;
              await this.store.save(s);
              continue;
            }
            try {
              await assertContractExtensionEligible(s, matching);
            } catch (error) {
              record(
                s,
                "contract_extension_rejected_by_security",
                getErrorMessage(error),
              );
              block(
                s,
                `Contract extension rejected by repository security: ${getErrorMessage(error)}`,
              );
              await this.store.save(s);
              break;
            }
            if (selected[0] === "deny") {
              record(
                s,
                "contract_extension_approval_denied",
                JSON.stringify({
                  workflowId: s.id,
                  phase: pending.detectedPhase,
                  path: pending.path,
                  operation: pending.operation,
                  decision: "deny",
                }),
              );
              s.pendingContractExtensions = [];
              delete s.resumePhase;
              block(
                s,
                `Contract extension denied: ${pending.path} (${pending.operation}). Working tree preserved.`,
              );
              await this.store.save(s);
              break;
            }
            if (
              !s.workflowApprovedContractPaths.some(
                (approval) =>
                  approval.operation === pending.operation &&
                  policyPath(approval.path) === policyPath(pending.path),
              )
            )
              s.workflowApprovedContractPaths.push({
                path: pending.path,
                operation: pending.operation,
                source: "repository_change_user_approval",
                ...(pending.operation === "create"
                  ? { authorizedFromAbsent: true }
                  : {}),
              });
            record(
              s,
              "contract_extension_approval_granted",
              JSON.stringify({
                workflowId: s.id,
                phase: pending.detectedPhase,
                path: pending.path,
                operation: pending.operation,
                decision: "include",
                source: "user_approval",
              }),
            );
            if (s.gateHashes && pending.detectedPhase !== "CODE_REVIEW") {
              for (const role of [
                "codeReviewer",
                "pentester",
                "securityReviewer",
                "tester",
                "commitAgent",
              ] as const) {
                if (s.results[role])
                  (s.results as Record<string, unknown>)[`previous_${role}`] =
                    s.results[role];
                delete s.results[role];
              }
              delete s.gateHashes;
              delete s.gateRepositorySnapshot;
              delete s.securityRiskReview;
              delete s.commitSelection;
              delete s.reportInput;
              s.resumePhase = "CODE_REVIEW";
              record(
                s,
                "contract_extension_quality_gates_invalidated",
                JSON.stringify({
                  path: pending.path,
                  operation: pending.operation,
                  resumePhase: "CODE_REVIEW",
                }),
              );
            }
            s.pendingContractExtensions = s.pendingContractExtensions.filter(
              (item) => item.requestId !== pending.requestId,
            );
            const remaining = await unexpectedWorkflowChanges(s);
            record(
              s,
              "contract_extension_revalidated",
              JSON.stringify({
                path: pending.path,
                operation: pending.operation,
                remaining: remaining.length,
              }),
            );
            if (remaining.length) {
              await this.queueContractExtensionApproval(s, remaining);
              continue;
            }
            s.pendingContractExtensions = [];
            s.phase = s.resumePhase ?? pending.detectedPhase;
            delete s.resumePhase;
            record(
              s,
              "contract_extension_resume",
              JSON.stringify({
                workflowId: s.id,
                phase: s.phase,
                path: pending.path,
                operation: pending.operation,
              }),
            );
            await this.store.save(s);
            continue;
          }
          if (
            s.pendingCredentialFinding &&
            s.pendingApproval?.kind === "credentialFinding"
          ) {
            const pending = s.pendingCredentialFinding;
            let selected: string[] | undefined;
            try {
              selected = await this.ui.approve?.(
                credentialFindingPrompt(pending),
                signal,
              );
            } catch {
              await this.store.save(s);
              break;
            }
            if (
              !selected ||
              selected.length !== 1 ||
              ![
                "allow_once",
                "allow_workflow",
                "allow_file_finding_type",
                "allow_workflow_finding_type",
                "deny",
              ].includes(selected[0])
            ) {
              await this.store.save(s);
              break;
            }
            const currentHash = (await hashes(s.cwd, [pending.path]))[
              pending.path
            ];
            const scan = await scanCommitSecrets(s.cwd, [pending.path]);
            const matching = scan.findings.some(
              (finding) =>
                sameCredentialFinding(
                  credentialIdentity(scan, finding),
                  pending,
                ) && finding.classification === "reviewable",
            );
            if (
              currentHash !== pending.fileSha256 ||
              !matching ||
              (await head(s.cwd)) !== s.baseline.head
            ) {
              record(
                s,
                "credential_finding_approval_invalidated",
                JSON.stringify({
                  path: pending.path,
                  ruleId: pending.ruleId,
                  fingerprint: pending.findingFingerprint,
                }),
              );
              delete s.pendingCredentialFinding;
              delete s.pendingApproval;
              delete s.resumePhase;
              block(
                s,
                "Credential finding or repository changed during approval; inspect before retrying",
              );
              await this.store.save(s);
              break;
            }
            const decision = selected[0];
            const approvalDetail = {
              scanner: pending.scanner,
              findingType: pending.ruleId,
              path: pending.path,
              line: pending.line,
              fingerprint: pending.findingFingerprint,
            };
            const workflowApproval: CredentialFindingApproval | undefined =
              decision === "allow_workflow"
                ? {
                    scope: "workflow_exact_finding",
                    scanner: pending.scanner,
                    ruleId: pending.ruleId,
                    path: pending.path,
                    fileSha256: pending.fileSha256,
                    findingFingerprint: pending.findingFingerprint,
                    approvedAt: new Date().toISOString(),
                  }
                : decision === "allow_file_finding_type"
                  ? {
                      scope: "workflow_file_finding_type",
                      scanner: pending.scanner,
                      ruleId: pending.ruleId,
                      path: pending.path,
                      approvedAt: new Date().toISOString(),
                    }
                  : decision === "allow_workflow_finding_type"
                    ? {
                        scope: "workflow_finding_type",
                        scanner: pending.scanner,
                        ruleId: pending.ruleId,
                        approvedAt: new Date().toISOString(),
                      }
                    : undefined;
            record(
              s,
              decision === "deny"
                ? "credential_finding_denied"
                : decision === "allow_once"
                  ? "credential_finding_approved_once"
                  : decision === "allow_workflow"
                    ? "credential_finding_approved_workflow"
                    : "credential_finding_type_approval_granted",
              JSON.stringify({
                ...approvalDetail,
                ...(workflowApproval && "scope" in workflowApproval
                  ? { scope: workflowApproval.scope }
                  : {}),
              }),
            );
            if (
              workflowApproval &&
              !s.workflowApprovedCredentialFindings.some((item) =>
                sameCredentialApproval(item, workflowApproval),
              )
            )
              s.workflowApprovedCredentialFindings.push(workflowApproval);
            if (decision === "allow_once") this.credentialOneShot.push(pending);
            delete s.pendingCredentialFinding;
            delete s.pendingApproval;
            delete s.resumePhase;
            if (decision === "deny") {
              block(
                s,
                `Credential finding denied for ${pending.path}${pending.line ? `:${pending.line}` : ""}`,
              );
              await this.store.save(s);
              break;
            }
            s.phase = "COMMIT";
            await this.store.save(s);
            continue;
          }
          if (
            s.pentestUnavailabilityReview &&
            s.pentestUnavailabilityReview.status !== "pending" &&
            !s.pentestUnavailabilityReview.transitionedAt &&
            !s.pendingApproval
          ) {
            this.applyRecordedPentestDecision(s);
            await this.store.save(s);
            continue;
          }
          if (
            s.securityRiskReview &&
            !s.pendingApproval &&
            !s.pendingQuestion &&
            !s.pendingResearchQuestions?.length
          ) {
            const review = s.securityRiskReview;
            if (
              securityFindings(s).some(
                (finding) => finding.classification === "CONFIRMED",
              )
            ) {
              s.phase = "SECURITY_REVIEW";
              transition(s);
              await this.store.save(s);
              continue;
            }
            if (!matchingSecurityRiskReview(s)) {
              if (!currentSecurityRiskReview(s)) {
                block(
                  s,
                  "Security Reviewer result changed during risk review; rerun Security Review",
                );
                await this.store.save(s);
                break;
              }
              requestSecurityRiskReview(s);
              await this.store.save(s);
              continue;
            }
            if (review.status === "accepted") {
              s.phase = "SECURITY_REVIEW";
              transition(s);
              record(s, "phase_completed");
              await this.store.save(s);
              continue;
            }
            let selected: string[] | undefined;
            try {
              selected = await this.ui.approve?.(
                {
                  kind: "securityRisk",
                  title: "Review accepted security risks",
                  prompt: securityRiskQuestion(review),
                  options: [
                    {
                      value: "yes",
                      label: "Yes",
                      description: "Accept the displayed risks and continue",
                    },
                    {
                      value: "no",
                      label: "No",
                      description: "Abort the workflow",
                    },
                  ],
                },
                signal,
              );
            } catch (error) {
              record(
                s,
                "security_risk_review_interrupted",
                getErrorMessage(error),
              );
              await this.store.save(s);
              break;
            }
            if (!selected?.length) {
              await this.store.save(s);
              break;
            }
            if (selected.length !== 1 || !["yes", "no"].includes(selected[0])) {
              record(
                s,
                "security_risk_review_interrupted",
                "Invalid selection",
              );
              await this.store.save(s);
              break;
            }
            if (selected[0] === "no") {
              record(
                s,
                "security_risk_review_rejected",
                "User rejected accepted security risks",
                {
                  agent: "securityReviewer",
                  attempt: review.securityReviewerAttempt ?? 1,
                  count: review.findings.length,
                },
              );
              this.abortState(s, "User rejected accepted security risks");
              await this.store.save(s);
              break;
            }
            review.status = "accepted";
            rememberAcceptedSecurityRisks(s);
            review.reviewedAt = new Date().toISOString();
            record(s, "security_risk_review_accepted", "", {
              agent: "securityReviewer",
              attempt: review.securityReviewerAttempt ?? 1,
              count: review.findings.length,
            });
            await this.store.save(s);
            continue;
          }
          if (s.pendingResearchQuestions?.length && !s.pendingApproval) {
            const questions = s.pendingResearchQuestions;
            const answers = await this.ui.askResearchQuestions?.(
              questions,
              signal,
            );
            if (!answers) {
              await this.store.save(s);
              break;
            }
            if (
              answers.length !== questions.length ||
              answers.some(
                (answer, index) =>
                  answer.question !== questions[index] || !answer.answer.trim(),
              )
            )
              throw new Error(
                "Research clarification must answer every pending question in order",
              );
            s.answers.push(
              ...answers.map((answer) => ({
                ...answer,
                sourceAgent: "researcher" as const,
                cycle: s.fullCycle,
              })),
            );
            record(s, "research_questions_answered", "", {
              agent: "researcher",
              attempt: Math.max(1, this.nextAttempt(s, "researcher") - 1),
              count: answers.length,
            });
            if (s.results.researcher)
              s.results.previous_researcher = s.results.researcher;
            delete s.results.researcher;
            delete s.pendingResearchQuestions;
            delete s.resumePhase;
            s.researchClarificationPending = true;
            s.phase = "RESEARCH";
            await this.store.save(s);
            continue;
          }
          if (s.pendingApproval) {
            if (
              s.pendingApproval.kind !== "implementationScope" &&
              s.questionCount >= s.config.workflow.maxQuestions
            ) {
              block(s, "User-question limit reached");
              break;
            }
            const request = s.pendingApproval;
            const selected = await this.ui.approve?.(request, signal);
            if (selected === undefined) {
              await this.store.save(s);
              break;
            }
            if (
              new Set(selected).size !== selected.length ||
              selected.some((v) => !request.options.some((o) => o.value === v))
            )
              throw new Error(
                "Approval contains an unknown or duplicate option",
              );
            if (request.kind !== "implementationScope") s.questionCount++;
            record(
              s,
              "approval_submitted",
              JSON.stringify({ kind: request.kind, selected }),
            );
            if (request.kind === "pentestContractClarification") {
              if (
                selected.length !== 1 ||
                !["required", "not_required", "stop"].includes(selected[0])
              )
                throw new Error(
                  "Pentest Contract clarification requires exactly one listed action",
                );
              const result = pentestSchema.parse(s.results.pentester);
              if (result.status !== "PENTEST_UNAVAILABLE")
                throw new Error(
                  "Pentest evidence changed while Contract clarification was pending",
                );
              const decision = selected[0];
              record(
                s,
                "pentest_contract_classification_recorded",
                JSON.stringify({
                  workflowId: s.id,
                  decision,
                  affectedTests: result.affectedTests?.map((test) => test.id),
                  capabilityIds: result.affectedTests?.map(
                    (test) => test.capabilityId,
                  ),
                }),
              );
              delete s.pendingApproval;
              delete s.resumePhase;
              if (decision === "required") {
                s.phase = "PENTEST";
                fix(
                  s,
                  "FIX_LOCAL",
                  "The user confirmed that the unavailable Pentest capability is required by the Implementation Contract.",
                );
              } else if (decision === "not_required") {
                const attempt =
                  s.history.findLast(
                    (event) =>
                      event.event === "agent_attempt_started" &&
                      event.meta?.agent === "pentester",
                  )?.meta?.attempt ?? 1;
                s.pendingApproval = pentestUnavailabilityRequest(
                  s,
                  result,
                  attempt,
                );
                s.resumePhase = "PENTEST";
                s.phase = "WAITING_USER";
              } else {
                s.phase = "ABORTED";
                record(
                  s,
                  "workflow_stopped_by_user",
                  JSON.stringify({
                    reason: "Unclear Pentest Contract requirement",
                    resultingTransition: "ABORTED",
                  }),
                );
              }
              await this.store.save(s);
              continue;
            } else if (request.kind === "pentestUnavailability") {
              if (
                selected.length !== 1 ||
                !["ignore", "skip", "stop"].includes(selected[0])
              )
                throw new Error(
                  "Pentest availability decision requires exactly one listed action",
                );
              const review = s.pentestUnavailabilityReview;
              const result = pentestSchema.parse(s.results.pentester);
              if (
                !review ||
                review.status !== "pending" ||
                result.status !== "PENTEST_UNAVAILABLE" ||
                pentestUnavailableResultHash(result) !== review.resultHash
              )
                throw new Error(
                  "Pentest evidence changed while the decision was pending",
                );
              const decision = selected[0] as "ignore" | "skip" | "stop";
              review.status =
                decision === "ignore"
                  ? "ignored"
                  : decision === "skip"
                    ? "skipped"
                    : "stopped";
              review.decidedAt = new Date().toISOString();
              record(
                s,
                "pentest_user_decision_recorded",
                JSON.stringify({
                  workflowId: s.id,
                  pentesterAttempt: review.pentesterAttempt,
                  decision,
                  resultHash: review.resultHash,
                  affectedTests: review.affectedTests.map((test) => test.id),
                  evidenceIds: review.affectedTests.flatMap(
                    (test) => test.evidenceIds,
                  ),
                  resultingTransition:
                    decision === "ignore"
                      ? "PENTEST"
                      : decision === "skip"
                        ? "SECURITY_REVIEW"
                        : "ABORTED",
                }),
              );
              delete s.pendingApproval;
              delete s.resumePhase;
              // Persist authorization before applying its transition. A restart
              // reconciles this recorded decision exactly once.
              await this.store.save(s);
              continue;
            } else if (request.kind === "implementationScope") {
              if (
                selected.length !== 1 ||
                !["approve", "abort"].includes(selected[0])
              )
                throw new Error(
                  "Scope approval requires one explicit decision",
                );
              if (selected[0] === "abort") s.phase = "ABORTED";
              else {
                const contract = contractSchema.parse(s.results.reviewer);
                s.originalTask ??= s.task;
                if (
                  s.scopeApprovalRequest?.contractHash !==
                    contractIdentity(contract) ||
                  s.scopeApprovalRequest.originalTaskHash !==
                    digest(s.originalTask)
                )
                  throw new Error(
                    "Implementation Contract changed while scope approval was pending",
                  );
                delete s.scopeApprovalRequest;
                s.scopeApprovals.push({
                  contractHash: contractIdentity(contract),
                  contract,
                  originalTaskHash: digest(s.originalTask),
                  approvedAt: new Date().toISOString(),
                });
                record(
                  s,
                  "user_implementation_scope_approved",
                  JSON.stringify({
                    contractHash: contractIdentity(contract),
                    originalTaskHash: digest(s.originalTask),
                  }),
                );
              }
            } else if (request.kind === "technicalRecovery") {
              if (
                selected.length !== 1 ||
                !["retry_implementor", "revise_requirements", "abort"].includes(
                  selected[0],
                )
              )
                throw new Error(
                  "Technical recovery requires exactly one listed action",
                );
              const decision = selected[0];
              delete s.pendingApproval;
              delete s.resumePhase;
              if (decision === "retry_implementor") {
                if (s.results.implementor)
                  s.results.previous_implementor = s.results.implementor;
                delete s.results.implementor;
                this.invalidateDependents(s, "implementor");
                delete s.reportInput;
                delete s.reportFailure;
                delete s.blocker;
                s.phase = "IMPLEMENT";
                s.manualRetry = {
                  agent: "implementor",
                  phase: "IMPLEMENT",
                };
                this.manualReruns.add("implementor");
                record(
                  s,
                  "technical_recovery_retry_implementor",
                  "Preserved Contract, upstream results, and working tree",
                  {
                    agent: "implementor",
                    attempt: Math.max(
                      1,
                      this.nextAttempt(s, "implementor") - 1,
                    ),
                  },
                );
              } else if (decision === "revise_requirements") {
                s.phase = "IMPLEMENT";
                const blocked = s.results.implementor;
                fix(
                  s,
                  "FIX_REQUIREMENTS",
                  blocked?.status === "IMPLEMENTATION_BLOCKED"
                    ? blocked.reason
                    : "Clarify the blocking requirement.",
                );
                record(
                  s,
                  "technical_recovery_requirements_revision_selected",
                  "User explicitly selected requirements revision",
                );
              } else {
                this.abortState(
                  s,
                  "User aborted after a technical implementation blocker",
                );
                record(
                  s,
                  "technical_recovery_aborted",
                  "Working tree preserved",
                );
              }
              await this.store.save(s);
              continue;
            } else if (request.kind === "commands") {
              const commands = s.discoveredCommands
                .filter((c) => selected.includes(c.command.id))
                .map((c) => c.command);
              s.approvedCommands = [...s.approvedCommands, ...commands].filter(
                (c, i, all) =>
                  all.findIndex(
                    (other) => commandKey(other) === commandKey(c),
                  ) === i,
              );
              s.commandApprovalComplete = true;
            } else if (request.kind === "dirtyPaths") {
              for (const path of selected) {
                assertRelative(path);
                if (
                  !s.baseline.dirtyPaths.includes(path) ||
                  !workflowScopePaths(s).includes(path)
                )
                  throw new Error(
                    "Dirty-path approval is outside the contract/baseline",
                  );
              }
              s.approvedDirtyPaths = [
                ...new Set([...s.approvedDirtyPaths, ...selected]),
              ];
              if (request.options.some((o) => !selected.includes(o.value)))
                block(
                  s,
                  "Contract touches pre-existing user changes: dirty file approval denied",
                );
            } else if (request.kind === "manualCommit") {
              if (selected.length !== 1)
                throw new Error(
                  "Manual commit decision requires exactly one option",
                );
              const decision = selected[0];
              if (decision === "acknowledge") {
                // Historical requests offered acknowledgment only. It remains
                // readable, but it is not Git-write authorization. COMMIT will
                // recompute the plan and request an explicit decision.
                record(
                  s,
                  "legacy_manual_commit_acknowledgment_received",
                  "A new explicit partial-commit decision is required",
                );
                delete s.commitSelection;
              } else {
                if (!s.commitSelection)
                  throw new Error(
                    "Manual commit decision has no current host commit plan",
                  );
                if (
                  !["commit_eligible", "leave_uncommitted"].includes(decision)
                )
                  throw new Error("Unknown manual commit decision");
                s.commitSelection.decision =
                  decision === "commit_eligible"
                    ? "COMMIT_ELIGIBLE"
                    : "LEAVE_UNCOMMITTED";
                s.commitSelection.decisionAt = new Date().toISOString();
                record(
                  s,
                  "partial_commit_decision_recorded",
                  s.commitSelection.decision,
                  {
                    agent: "commitAgent",
                    attempt: Math.max(
                      1,
                      this.nextAttempt(s, "commitAgent") - 1,
                    ),
                    paths: s.commitSelection.commitPaths,
                  },
                );
              }
            } else if (request.kind === "sensitivePaths") {
              const contract = contractSchema.parse(s.results.reviewer);
              const identity = effectiveContractIdentity(
                contract,
                s.workflowApprovedContractPaths,
              );
              const required = [
                ...new Set(
                  workflowScopePaths(s)
                    .filter(
                      (path) => classifyPath(path) === "requires_user_approval",
                    )
                    .map(policyPath),
                ),
              ];
              if (
                s.sensitiveApprovalContractHash !== identity ||
                selected.length !== 1 ||
                selected[0] !== "allow" ||
                !required.length
              )
                block(s, "Sensitive path approval denied or contract changed");
              else {
                s.approvedSensitivePaths = required;
                record(s, "sensitive_paths_approved", JSON.stringify(required));
              }
            } else if (request.kind === "orphanedImplementation") {
              const prior = s.priorImplementation;
              const classification = await classifyOrphanedImplementation(s);
              const orphaned = [
                ...classification.discardable,
                ...classification.ambiguous,
              ];
              if (
                !prior ||
                selected.length !== 1 ||
                !["keep", "discard", "abort"].includes(selected[0])
              )
                block(s, "Orphaned implementation decision was invalid");
              else if (selected[0] !== "discard")
                block(
                  s,
                  selected[0] === "keep"
                    ? `Orphaned implementation retained: ${orphaned.join(", ")}. Revise the contract to include these paths before continuing.`
                    : "Workflow aborted with orphaned implementation preserved",
                );
              else {
                await discardAttributedImplementation(
                  s,
                  classification.discardable,
                  prior,
                );
                if (classification.discardable.length)
                  record(
                    s,
                    "orphaned_implementation_discarded",
                    classification.discardable.join(", "),
                  );
                delete s.gateHashes;
                delete s.gateRepositorySnapshot;
                if (classification.ambiguous.length)
                  block(
                    s,
                    `Ambiguous orphaned changes require manual reconciliation or a revised contract: ${classification.ambiguous.join(", ")}`,
                  );
                else {
                  delete s.priorImplementation;
                }
              }
            } else if (request.kind === "configDrift") {
              if (selected.length !== 1 || selected[0] !== "resume") {
                block(
                  s,
                  "Configuration drift was not approved; state and repository preserved.",
                );
              } else {
                const candidate = s.driftCandidate,
                  current = await loadConfig(this.cwd);
                const analysis = analyzeConfigDrift(s, current);
                if (
                  !candidate ||
                  candidate.configPath !== current.path ||
                  candidate.configHash !== current.configHash ||
                  JSON.stringify(candidate.agentPromptHashes) !==
                    JSON.stringify(current.agentPromptHashes)
                )
                  block(
                    s,
                    "Team definition changed again during approval; inspect and start a new workflow.",
                  );
                else if (!analysis.blocking) {
                  acceptConfigDrift(s, current, analysis);
                  s.phase = s.resumePhase ?? s.manualRetry?.phase ?? "RESEARCH";
                } else if (s.results.implementor || s.commitIntent || s.commit)
                  block(
                    s,
                    "Project team changed after implementation; inspect repository effects and start a new workflow.",
                  );
                else if (
                  Object.keys(s.results).length &&
                  s.fullCycle >= s.config.workflow.maxFullCycles
                )
                  block(
                    s,
                    "Full design cycle limit reached before configuration refresh",
                  );
                else {
                  if (Object.keys(s.results).length) s.fullCycle++;
                  for (const role of Object.keys(phaseRoles).flatMap(
                    (phase) => getPhaseRoles(s, phase as Phase) ?? [],
                  ))
                    delete s.results[role];
                  s.config = current.config;
                  s.teamConfigPath = current.path;
                  s.teamConfigHash = current.configHash;
                  s.semanticConfigHash = current.semanticConfigHash;
                  s.driftConfigSnapshot = current.config;
                  s.agentPromptHashes = current.agentPromptHashes;
                  s.phase = "ORCHESTRATE";
                  delete s.pendingQuestion;
                  delete s.manualRetry;
                  delete s.pendingResearchQuestions;
                  delete s.researchClarificationPending;
                  delete s.securityRiskReview;
                  delete s.resumePhase;
                  delete s.gateHashes;
                  delete s.gateRepositorySnapshot;
                  record(
                    s,
                    "configuration_refresh",
                    "Reasoning restarted with project definition",
                  );
                }
              }
              delete s.driftCandidate;
            } else
              block(
                s,
                "Manual commit required: inspect and stage approved dirty files yourself. Automatic commit is disabled because hunk ownership cannot be established.",
              );
            if ((s.phase as Phase) === "WAITING_USER")
              s.phase = s.resumePhase ?? "RESEARCH";
            else if (
              (s.phase as Phase) !== "BLOCKED" &&
              (s.phase as Phase) !== "ABORTED" &&
              request.kind !== "configDrift"
            )
              s.phase = s.resumePhase ?? "RESEARCH";
            delete s.pendingApproval;
            delete s.resumePhase;
            await this.store.save(s);
            continue;
          }
          if (!s.pendingQuestion) {
            block(s, "Missing pending question");
            break;
          }
          if (s.questionCount >= s.config.workflow.maxQuestions) {
            block(s, "User-question limit reached");
            break;
          }
          const answer = await this.ui.ask(s.pendingQuestion, signal);
          if (!answer) {
            await this.store.save(s);
            break;
          }
          s.questionCount++;
          s.answers.push({ question: s.pendingQuestion.question, answer });
          record(s, "user_answer");
          if (s.resumePhase === "ORCHESTRATE" && s.results.researcher) {
            if (s.fullCycle >= s.config.workflow.maxFullCycles) {
              block(
                s,
                "Full design cycle limit reached after requirement clarification",
              );
              await this.store.save(s);
              break;
            }
            s.fullCycle++;
          }
          s.phase = s.resumePhase ?? "ORCHESTRATE";
          delete s.pendingQuestion;
          delete s.resumePhase;
          await this.store.save(s);
          continue;
        }
        if (
          s.phase !== "REPORT" &&
          getFailureBudgetUsed(s) >= s.config.workflow.maxAgentFailures
        ) {
          block(s, "Agent failure limit reached");
          break;
        }
        if (
          s.phase === "COMMIT" &&
          s.commitIntent &&
          !s.commit &&
          (await head(this.cwd)) !== s.baseline.head
        ) {
          s.commit = await recoverCommitFromIntent(s);
          if (s.commit) {
            if (!s.commitSelection)
              throw new Error(
                "Recovered commit has no persisted host commit selection",
              );
            s.commitSelection.completed = true;
            record(s, "commit_recovered_from_intent", s.commit.hash, {
              agent: "commitAgent",
              attempt: Math.max(1, this.nextAttempt(s, "commitAgent") - 1),
              paths: s.commit.files,
            });
            await this.store.save(s);
          }
        }
        if (
          s.phase !== "REPORT" &&
          (await head(this.cwd)) !== s.baseline.head &&
          !(s.phase === "COMMIT" && s.commit)
        ) {
          block(s, "Git HEAD changed during workflow");
          break;
        }
        if (s.phase === "COMMIT" && s.commit) {
          if (!s.commitSelection)
            throw new Error("Committed workflow has no host commit selection");
          s.commitSelection.completed = true;
          await this.finalizeCommitOutcome(s);
          delete s.inFlight;
          transition(s);
          record(s, "phase_completed");
          await this.store.save(s);
          continue;
        }
        if (s.phase !== "ORCHESTRATE" && !s.commandApprovalComplete) {
          s.discoveredCommands = await discoverCommands(this.cwd);
          s.commandApprovalComplete = true;
        }
        if (s.phase === "IMPLEMENT") {
          const contract = contractSchema.parse(s.results.reviewer);
          const paths = workflowScopePaths(s);
          await validateContractPaths(this.cwd, contract);
          if (!(await this.ensureSensitivePathApproval(s))) continue;
          const overlap = paths.filter(
            (path) =>
              s.baseline.dirtyPaths.includes(path) &&
              !s.approvedDirtyPaths.includes(path),
          );
          if (overlap.length) {
            await this.requestApproval(s, {
              kind: "dirtyPaths",
              title: "Allow editing pre-existing user changes?",
              prompt:
                "These exact files already contain user changes. Selected files may be edited using their existing content. They cannot be automatically committed; manual inspection/staging will be required. Select none to deny.",
              options: overlap.map((path) => ({
                value: path,
                label: path,
                description:
                  "Approve editing this exact path for this workflow only",
              })),
            });
            continue;
          }
        }
        if (
          s.phase === "PENTEST" &&
          !(
            s.manualRetry?.agent === "pentester" &&
            s.history.findLast(
              (e) =>
                e.event === "interrupted_agent_recovery_accepted" &&
                e.meta?.agent === "pentester",
            )?.meta?.attempt ===
              this.nextAttempt(s, "pentester") - 1
          )
        ) {
          if (s.pentestCycle >= s.config.workflow.maxPentestCycles) {
            block(s, "Pentest cycle limit reached");
            break;
          }
          s.pentestCycle++;
        }
        if (s.phase === "IMPLEMENT" && !scopeApproved(s)) {
          const contract = contractSchema.parse(s.results.reviewer);
          s.scopeApprovalRequest = {
            contractHash: contractIdentity(contract),
            originalTaskHash: digest(s.originalTask ?? s.task),
          };
          await this.requestApproval(s, {
            kind: "implementationScope",
            title: "Approve implementation scope",
            prompt: `Original user request (authoritative boundary):\n${s.originalTask ?? s.task}\n\nProposed Implementation Contract:\n${JSON.stringify(contract, null, 2)}\n\nApprove only changes satisfying the request, necessary dependencies, or explicit user scope extensions. Agent recommendations do not authorize additional work. Approval binds this exact Contract; later revisions require approval again.`,
            options: [
              {
                value: "approve",
                label: "Approve exact scope",
                description:
                  "Authorize this Contract and record the user decision",
              },
              {
                value: "abort",
                label: "Stop",
                description: "Preserve repository and workflow evidence",
              },
            ],
          });
          continue;
        }
        if (s.findingWriteIntent)
          await persistManagedFindings(
            s,
            () => this.store.save(s),
            () => this.store.assertLockOwner(),
          );
        // Bind all quality gates to the same file contents. Commands may produce output,
        // but any source change invalidates review rather than silently passing to commit.
        if (
          [
            "CODE_REVIEW",
            "PENTEST",
            "SECURITY_REVIEW",
            "TEST",
            "COMMIT",
          ].includes(s.phase)
        ) {
          if (!(await this.queueContractExtensionApproval(s))) continue;
          if (!(await this.ensureSensitivePathApproval(s))) continue;
          const snapshot = await gateSnapshot(s);
          const repositoryState = await repositorySnapshot(s.cwd);
          if (
            (s.gateHashes &&
              JSON.stringify(snapshot) !== JSON.stringify(s.gateHashes)) ||
            (s.gateRepositorySnapshot &&
              repositoryState.id !== s.gateRepositorySnapshot.id)
          ) {
            const report = s.gateRepositorySnapshot
              ? compareRepositorySnapshots(
                  s.gateRepositorySnapshot,
                  repositoryState,
                )
              : undefined;
            const evidence = report
              ? s.commandMutationEvidence.findLast(
                  (item) =>
                    item.beforeSnapshotId === s.gateRepositorySnapshot?.id &&
                    item.afterSnapshotId === repositoryState.id &&
                    item.attribution === "OBSERVED",
                )
              : undefined;
            block(
              s,
              report
                ? `${formatRepositoryDrift(report, s.phase)}${
                    evidence
                      ? `\nPossible source: ${evidence.agent}\nCommand: ${formatCommandLine({ ...evidence, id: evidence.commandId })}\nExecution: ${evidence.executionId}`
                      : "\nPossible source: ambiguous or external modification"
                  }\nRecovery: review repository changes before retrying. Mandatory quality gates cannot be bypassed.`
                : "Repository changed after a quality gate; rerun review",
            );
            break;
          }
          s.gateHashes = snapshot;
          s.gateRepositorySnapshot = repositoryState;
        }
        if (s.phase === "COMMIT") {
          let selection;
          try {
            selection = await determineAuthoritativeCommitSelection(
              s,
              this.credentialOneShot,
            );
          } catch (error) {
            if (error instanceof ContractExtensionApprovalRequired) {
              await this.queueContractExtensionApproval(s, error.changes);
              continue;
            }
            if (!(error instanceof CredentialApprovalRequired)) throw error;
            await this.requestCredentialFindingApproval(s, error);
            continue;
          }
          const priorSelection = s.commitSelection;
          const samePlan =
            priorSelection?.expectedHead === selection.expectedHead &&
            priorSelection?.expectedRepositorySnapshotId ===
              selection.expectedRepositorySnapshotId &&
            JSON.stringify(priorSelection.commitPaths) ===
              JSON.stringify(selection.commitPaths) &&
            JSON.stringify(priorSelection.excludedPaths) ===
              JSON.stringify(selection.excludedPaths);
          const manualExclusions = selection.classifications.filter(
            (classification) =>
              selection.excludedPaths.includes(classification.path) &&
              classification.manualActionRequired &&
              !isNonCommittablePath(s.config, classification.path) &&
              [
                "PREEXISTING_DIRTY",
                "AMBIGUOUS_OWNERSHIP",
                "UNVERIFIED",
                "SENSITIVE",
              ].includes(classification.eligibility),
          );
          s.commitSelection = {
            ...selection,
            ...(samePlan && priorSelection?.decision
              ? {
                  decision: priorSelection.decision,
                  decisionAt: priorSelection.decisionAt,
                }
              : manualExclusions.length
                ? {}
                : {
                    decision: "COMMIT_ELIGIBLE" as const,
                    decisionAt: new Date().toISOString(),
                  }),
            validatedAt: new Date().toISOString(),
            completed: false,
          };
          record(
            s,
            "commit_selection_prepared",
            JSON.stringify({
              workflowPaths: selection.workflowPaths.length,
              excludedPaths: selection.excludedPaths.length,
              commitPaths: selection.commitPaths.length,
            }),
          );
          if (selection.excludedPaths.length)
            record(
              s,
              "commit_paths_excluded",
              selection.excludedPaths.join(", "),
              {
                agent: "commitAgent",
                attempt: Math.max(1, this.nextAttempt(s, "commitAgent") - 1),
                paths: selection.excludedPaths,
                reason: "non_committable",
              },
            );
          await this.store.save(s);
          if (manualExclusions.length && !s.commitSelection.decision) {
            const excluded = manualExclusions
              .map(
                (classification) =>
                  `- ${classification.path}: ${classification.exclusionReason}`,
              )
              .join("\n");
            await this.requestApproval(s, {
              kind: "manualCommit",
              title: "Choose how to finish the commit phase",
              prompt: `Some files cannot be committed automatically.\n\nExcluded:\n${excluded}\n\nEligible for automatic commit: ${selection.commitPaths.length} file(s).\n\nExcluded files will remain unchanged and unstaged. A partial commit does not contain all validated working-tree changes.`,
              options: [
                ...(selection.commitPaths.length
                  ? [
                      {
                        value: "commit_eligible",
                        label: "Commit eligible files and continue",
                        description:
                          "Create an exact-path partial commit and continue to the report",
                      },
                    ]
                  : []),
                {
                  value: "leave_uncommitted",
                  label: "Leave all changes uncommitted",
                  description:
                    "Create no commit and continue to the report with an uncommitted outcome",
                },
              ],
            });
            continue;
          }
          if (s.commitSelection.decision === "LEAVE_UNCOMMITTED") {
            delete s.results.commitAgent;
            delete s.manualRetry;
            s.commitSelection.completed = true;
            await this.finalizeCommitOutcome(s);
            record(
              s,
              "commit_declined_by_user",
              "All repository changes were preserved without creating a commit",
            );
            transition(s);
            record(s, "phase_completed");
            await this.store.save(s);
            continue;
          }
          if (!selection.commitPaths.length) {
            delete s.results.commitAgent;
            delete s.manualRetry;
            s.commitSelection.completed = true;
            await this.finalizeCommitOutcome(s);
            record(
              s,
              "commit_nothing_committable",
              selection.excludedPaths.join(", "),
            );
            transition(s);
            record(s, "phase_completed");
            await this.store.save(s);
            continue;
          }
        }
        if (s.phase === "REPORT" && !s.reportInput) {
          s.reportInput = await buildCompletionReportInput(s);
          await this.store.save(s);
        }
        if (
          s.phase === "SOLVE" &&
          (!s.results.researcher ||
            s.results.researcher.unresolvedQuestions.length !== 0)
        ) {
          block(
            s,
            "Solvers require a current Researcher result with no unresolved questions",
          );
          await this.store.save(s);
          break;
        }
        const allRoles = getPhaseRoles(s, s.phase);
        if (!allRoles) {
          block(s, "Unknown workflow phase");
          break;
        }
        const runRoles = allRoles.filter(
          (r) =>
            s.phase !== "SOLVE" || !s.results[r] || s.manualRetry?.agent === r,
        );
        if (s.phase === "IMPLEMENT") {
          const contract = contractSchema.parse(s.results.reviewer);
          const identity = contractIdentity(contract);
          if (
            s.implementationStartHashes &&
            !s.implementationBaselineContractHash
          ) {
            // Legacy states already carry the authoritative implementation
            // baseline. Adopt it without resnapshotting partial artifacts.
            s.implementationBaselineContractHash = identity;
          } else if (s.implementationBaselineContractHash !== identity) {
            s.implementationStartHashes = await hashes(
              this.cwd,
              workflowScopePaths(s),
            );
            s.implementationBaselineContractHash = identity;
          }
        }
        const manualAtStart = new Set<Role>([
          ...this.manualReruns,
          ...(s.manualRetry ? [s.manualRetry.agent] : []),
        ]);
        this.manualReruns.clear();
        s.inFlight = { phase: s.phase, roles: runRoles };
        record(s, "phase_started", runRoles.join(", "));
        await this.store.save(s);
        // Use isolated snapshots. A solver can never observe a sibling's initial output.
        const results = await Promise.allSettled(
          runRoles.map(async (role) => {
            const snapshot = structuredClone(s);
            if (snapshot.manualRetry?.agent === role)
              delete snapshot.results[role];
            return {
              role,
              ...(await this.invoke(
                role,
                snapshot,
                signal,
                s,
                manualAtStart.has(role),
              )),
            };
          }),
        );
        const phasePersistenceFailure = results.find(
          (item) =>
            item.status === "rejected" &&
            statePersistenceError(item.reason) !== undefined,
        );
        if (phasePersistenceFailure?.status === "rejected")
          throw statePersistenceError(phasePersistenceFailure.reason)!;
        if (s.pendingContractPaths.length) {
          s.phase = "WAITING_USER";
          await this.store.save(s);
          this.ui.progress(s);
          break;
        }
        if (s.pendingRuntimeCommands.length || s.pendingRuntimeFiles.length) {
          const waiting = [
            ...new Set(
              [...s.pendingRuntimeCommands, ...s.pendingRuntimeFiles].map(
                (request) => request.agentId,
              ),
            ),
          ];
          block(
            s,
            `${s.pendingRuntimeFiles.length ? "File" : "Command"} approval pending for ${waiting.join(", ")}; review it with /team resume, then inspect and retry the agent.`,
          );
          delete s.inFlight;
          await this.store.save(s);
          break;
        }
        if (this.continuingPhase === s.phase) this.continuingPhase = undefined;
        // Failure accounting belongs to the authoritative parent, not the isolated snapshots.
        let error: string | undefined;
        let mutationPersistenceFailed = false;
        let aborted: Role | undefined;
        let pending: Question | undefined;
        let solverFailures = 0;
        for (let i = 0; i < results.length; i++) {
          const item = results[i];
          if (item.status === "rejected") {
            if (item.reason instanceof AgentAbortedByUserError) {
              aborted = runRoles[i];
              continue;
            }
            if (item.reason instanceof AgentSupersededForRetryError) continue;
            if (item.reason?.code === "MUTATION_STATE_PERSISTENCE_FAILED")
              mutationPersistenceFailed = true;
            const failures = item.reason?.failures ?? 1;
            s.agentFailures += failures;
            if (s.phase === "SOLVE") solverFailures += failures;
            record(
              s,
              "agent_failure",
              `${runRoles[i]}: ${String(item.reason)}`,
            );
            error = String(item.reason);
            continue;
          }
          const { role, result, failures } = item.value;
          s.agentFailures += failures;
          if (failures)
            record(
              s,
              "agent_recovered",
              `${role}: ${failures} transient failure(s)`,
            );
          if (result.type === "QUESTION_REQUEST") {
            pending = pending
              ? {
                  ...pending,
                  question: `${pending.question}\n${result.question}`,
                  reason: `${pending.reason}\n${result.reason}`,
                }
              : result;
          } else {
            if (manualAtStart.has(role)) {
              this.invalidateDependents(s, role);
              delete s.manualRetry;
            }
            try {
              (s.results as Record<string, unknown>)[role] =
                role === "reporter"
                  ? finalizeReport(
                      s.reportInput as CompletionReportInput,
                      result,
                    )
                  : result;
              if (role === "reporter") delete s.reportFailure;
            } catch (invalid) {
              error = `Invalid reporter result: ${String(invalid)}`;
              continue;
            }
            if (role !== "commitAgent") record(s, "agent_completed", role);
          }
        }
        for (const role of [...this.manualReruns]) {
          if (!allRoles.includes(role)) continue;
          this.manualReruns.delete(role);
          this.retryRequests.delete(role);
          try {
            const snapshot = structuredClone(s);
            delete snapshot.results[role];
            const replay = await this.invoke(role, snapshot, signal, s, true);
            s.agentFailures += replay.failures;
            if (replay.result.type !== "QUESTION_REQUEST") {
              this.invalidateDependents(s, role);
              (s.results as Record<string, unknown>)[role] =
                role === "reporter"
                  ? finalizeReport(
                      s.reportInput as CompletionReportInput,
                      replay.result,
                    )
                  : replay.result;
              if (role === "reporter") delete s.reportFailure;
              delete s.manualRetry;
              record(s, "agent_completed", role);
            } else pending = replay.result;
          } catch (retryError) {
            const persistenceFailure = statePersistenceError(retryError);
            if (persistenceFailure) throw persistenceFailure;
            if (retryError instanceof AgentAbortedByUserError) aborted = role;
            else {
              s.agentFailures += (retryError as any)?.failures ?? 1;
              error = String(retryError);
            }
          }
        }
        delete s.inFlight;
        if (signal?.aborted) {
          record(s, "interrupted");
          if (runRoles.some((r) => mutatingRoles.includes(r))) {
            if (s.phase === "IMPLEMENT" && runRoles.includes("implementor"))
              await this.markInterruptedImplementor(s, "user_stop");
            block(
              s,
              "Interrupted mutating phase; inspect effects before recovery",
            );
          }
          await this.store.save(s);
          break;
        }
        if (this.pendingRewind?.workflowId === s.id) {
          const rewind = this.pendingRewind;
          this.pendingRewind = undefined;
          this.prepareManualRetry(s, rewind.role, rewind.phase);
          await this.store.save(s);
          continue;
        }
        if (s.phase === "SOLVE") {
          const solverCount = s.config.workflow.solverCount;
          const required = getRequiredSuccessfulSolverCount(solverCount);
          const valid = getActiveSolverIds(s.config).filter(
            (role) => !!s.results[role],
          ).length;
          if (valid >= required && !manualAtStart.size) {
            record(
              s,
              "solver_quorum_satisfied",
              JSON.stringify({
                successfulSolvers: valid,
                requiredSuccessfulSolvers: required,
                configuredSolvers: solverCount,
                coveredFailures: solverFailures,
              }),
            );
            aborted = undefined;
            error = undefined;
          } else if ((aborted || error) && !s.manualRetry) {
            block(
              s,
              `Solver quorum not reached: ${valid}/${required} successful (${solverCount} configured).`,
            );
            await this.store.save(s);
            break;
          }
        }
        if (aborted && !error) error = `Agent ${aborted} aborted by user`;
        if ((error || pending) && s.phase === "REPORT") {
          s.reportFailure =
            error ?? "Reporter requested additional information";
          s.results.reporter ??= fallbackReport(
            s.reportInput as CompletionReportInput,
          );
          record(s, "report_fallback", s.reportFailure);
          s.phase = "DONE";
          await this.store.save(s);
          break;
        }
        if (error) {
          // A prepared manual retry has now executed and failed. Its intent
          // must not block the user's next explicit retry.
          delete s.manualRetry;
          if (mutationPersistenceFailed) {
            record(
              s,
              "workflow_state_persistence_failed",
              "A successful file mutation could not publish its validated workflow state",
            );
            await this.markInterruptedImplementor(s, "process_interrupted");
          }
          block(
            s,
            mutationPersistenceFailed
              ? "Technical workflow state persistence failure after a file mutation; inspect the working tree and use /team-retry implementor keep to reconcile without repeating destructive commands."
              : `Agent execution failed: ${error}`,
          );
          await this.store.save(s);
          break;
        }
        if (pending) {
          record(s, "question_requested", pending.question);
          s.pendingQuestion = pending;
          s.resumePhase = s.phase;
          s.phase = "WAITING_USER";
          await this.store.save(s);
          continue;
        }
        if (s.phase === "RESEARCH") {
          if (!s.results.researcher)
            throw new Error("Missing Researcher result");
          s.researchClarificationPending = false;
          const questions: string[] = [
            ...new Set<string>(
              s.results.researcher.unresolvedQuestions
                .map((question) => question.trim())
                .filter(Boolean),
            ),
          ];
          s.results.researcher.unresolvedQuestions = questions;
          if (questions.length) {
            if (
              s.config.workflow.maxResearchClarifications > 0 &&
              s.researchClarificationCount >=
                s.config.workflow.maxResearchClarifications
            )
              block(
                s,
                `Research clarification limit reached. The Researcher still has unresolved questions after ${s.researchClarificationCount} clarification rounds.`,
              );
            else {
              s.pendingResearchQuestions = questions;
              s.resumePhase = "RESEARCH";
              s.researchClarificationCount++;
              record(s, "research_questions_requested", "", {
                agent: "researcher",
                attempt: Math.max(1, this.nextAttempt(s, "researcher") - 1),
                count: questions.length,
              });
              s.phase = "WAITING_USER";
            }
            await this.store.save(s);
            if ((s.phase as Phase) === "BLOCKED") break;
            continue;
          }
        }
        if (s.phase === "REVIEW") {
          const contract = contractSchema.parse(s.results.reviewer);
          await validateContractPaths(this.cwd, contract);
          if (
            new Set(contractPaths(contract)).size !==
            contractPaths(contract).length
          )
            throw new Error("Contract file lists overlap");
          const classification = await classifyOrphanedImplementation(s);
          const orphaned = [
            ...classification.discardable,
            ...classification.ambiguous,
          ];
          if (orphaned.length) {
            record(s, "orphaned_implementation_detected", orphaned.join(", "));
            if (classification.ambiguous.length)
              record(
                s,
                "orphaned_change_ambiguous",
                classification.ambiguous.join(", "),
              );
            await this.requestApproval(s, {
              kind: "orphanedImplementation",
              title: "Old implementation files outside the new contract",
              prompt: `Safe to discard: ${classification.discardable.join(", ") || "none"}. Ambiguous ownership (never automatically discarded): ${classification.ambiguous.join(", ") || "none"}. Keep and revise the contract, discard only safe changes, or abort?`,
              options: [
                {
                  value: "keep",
                  label: "Keep",
                  description: "Preserve files; revise contract",
                },
                {
                  value: "discard",
                  label: "Discard",
                  description: "Restore only observed safe file mutations",
                },
                {
                  value: "abort",
                  label: "Abort",
                  description: "Stop and preserve files",
                },
              ],
            });
            continue;
          }
          delete s.priorImplementation;
        }
        if (s.phase === "SOLVE")
          for (const role of getActiveSolverIds(s.config))
            if (s.results[role] && s.results[role]?.solverId !== role)
              throw new Error(`Solver identity mismatch: ${role}`);
        if (s.phase === "TEST" && s.gateHashes) {
          const snapshot = await gateSnapshot(s);
          const changed = Object.keys(snapshot).filter(
            (path) => snapshot[path] !== s.gateHashes?.[path],
          );
          if (changed.length) {
            const contract = contractSchema.parse(s.results.reviewer);
            const allowed = new Set(workflowScopePaths(s).map(policyPath));
            const permitted =
              s.config.tester.mayModifyTests &&
              changed.every(
                (path) =>
                  allowed.has(policyPath(path)) &&
                  s.config.tester.testPaths.some((prefix) =>
                    isWithinPath(path, prefix),
                  ),
              );
            if (!permitted)
              throw new Error("Validation changed reviewed files");
            if (s.testMutationCycles >= 3)
              throw new Error(
                "Tester changed tests repeatedly; inspect before retrying",
              );
            s.testMutationCycles++;
            for (const role of [
              "codeReviewer",
              "pentester",
              "securityReviewer",
              "tester",
            ])
              delete s.results[role];
            delete s.gateHashes;
            delete s.gateRepositorySnapshot;
            record(s, "test_source_changed", changed.join(", "));
            s.phase = "CODE_REVIEW";
            await this.store.save(s);
            continue;
          }
        }
        if (s.phase === "COMMIT") {
          const result = s.results.commitAgent;
          if (!result) throw new Error("Missing Commit Agent result");
          try {
            this.emitAgentEvent({
              type: "activity",
              role: "commitAgent",
              toolName: "commit_inspect",
            });
            const selection = s.commitSelection;
            if (!selection) throw new Error("Host commit selection is missing");
            const intent = await prepareCommit(
              s,
              selection.commitPaths,
              result.message,
              false,
              this.credentialOneShot,
            );
            if (intent.files.length) {
              s.commitIntent = intent;
              // Persist intent before a non-idempotent operation. Interrupted commits require inspection.
              s.inFlight = { phase: "COMMIT", roles: ["commitAgent"] };
              await this.store.save(s);
              this.emitAgentEvent({
                type: "activity",
                role: "commitAgent",
                toolName: "commit_create",
              });
              s.commit = await createCommit(s, this.credentialOneShot);
              delete s.inFlight;
            } else
              record(
                s,
                "commit_nothing_committable",
                selection.excludedPaths.join(", "),
              );
            selection.completed = true;
            await this.finalizeCommitOutcome(s);
            this.emitAgentEvent({ type: "complete", role: "commitAgent" });
            record(s, "agent_completed", "commitAgent");
          } catch (error) {
            if (error instanceof ContractExtensionApprovalRequired) {
              delete s.inFlight;
              delete s.commitIntent;
              await this.queueContractExtensionApproval(s, error.changes);
              continue;
            }
            if (error instanceof CredentialApprovalRequired) {
              delete s.inFlight;
              delete s.commitIntent;
              await this.requestCredentialFindingApproval(s, error);
              continue;
            }
            this.emitAgentEvent({
              type: "fail",
              role: "commitAgent",
              error: String(error),
            });
            throw error;
          }
        }
        if (
          s.phase === "IMPLEMENT" &&
          s.results.implementor?.status === "IMPLEMENTATION_BLOCKED" &&
          s.results.implementor.suggestedRoute === "FIX_DESIGN"
        ) {
          const oldContract = contractSchema.parse(s.results.reviewer);
          const dirty = await dirtyPaths(this.cwd);
          const oldPaths = new Set(workflowScopePaths(s).map(policyPath));
          const baselinePaths = new Set(s.baseline.dirtyPaths.map(policyPath));
          const startHashes = new Map(
            Object.entries(s.implementationStartHashes ?? {}).map(
              ([path, hash]) => [policyPath(path), hash],
            ),
          );
          const contractAfter = await hashes(this.cwd, workflowScopePaths(s));
          const contractAfterByIdentity = new Map(
            Object.entries(contractAfter).map(([path, hash]) => [
              policyPath(path),
              hash,
            ]),
          );
          const candidates = dirty.filter(
            (path) =>
              !path.startsWith(".pi/team/") &&
              (oldPaths.has(policyPath(path))
                ? !baselinePaths.has(policyPath(path)) ||
                  startHashes.get(policyPath(path)) !==
                    contractAfterByIdentity.get(policyPath(path))
                : !baselinePaths.has(policyPath(path))),
          );
          const after = await hashes(this.cwd, candidates);
          const attempt = s.history.findLast(
            (entry) =>
              entry.event === "agent_attempt_started" &&
              entry.meta?.agent === "implementor",
          )?.meta?.attempt;
          const owned = candidates.filter(
            (path) =>
              oldPaths.has(policyPath(path)) &&
              !baselinePaths.has(policyPath(path)) &&
              startHashes.get(policyPath(path)) !== after[path] &&
              attempt !== undefined &&
              s.observedImplementorMutations.some(
                (mutation) =>
                  mutation.attempt === attempt &&
                  mutation.identity === policyPath(path),
              ),
          );
          const untracked = new Set(
            (
              await git(this.cwd, [
                "ls-files",
                "--others",
                "--exclude-standard",
                "-z",
              ])
            )
              .split("\0")
              .filter(Boolean),
          );
          s.priorImplementation = {
            attempt,
            hashes: after,
            createdPaths: candidates.filter((path) => untracked.has(path)),
            discardablePaths: owned,
          };
        }
        // Preserve the host's pre-implementation hashes through COMMIT so
        // ignored local-only changes can be reported without agent claims.
        if (s.phase === "SECURITY_REVIEW") {
          await validateSecurityAttribution(s);
          recordHistoricalStatusUpdates(s);
          recordSecurityHistory(s);
          if (
            securityFindings(s).some(
              (f) => securityDisposition(f) === "document",
            ) ||
            s.results.securityReviewer?.historicalUpdates?.length
          )
            await persistManagedFindings(
              s,
              () => this.store.save(s),
              () => this.store.assertLockOwner(),
            );
        }
        transition(s);
        record(s, "phase_completed");
        await this.store.save(s);
      }
      await this.store.save(s);
      this.ui.progress(s);
      return s;
    } catch (e) {
      const persistenceFailure =
        statePersistenceError(e) ?? this.persistenceFailure;
      if (persistenceFailure)
        throw this.stopForPersistenceFailure(persistenceFailure);
      block(s, getErrorMessage(e));
      await this.store.save(s);
      this.ui.progress(s);
      return s;
    } finally {
      this.running = false;
      this.runningWorkflowId = undefined;
      if (this.pendingRewind?.workflowId === s.id)
        this.pendingRewind = undefined;
      await unlock();
    }
  }
  async requestApproval(s: WorkflowState, request: ApprovalRequest) {
    s.pendingApproval = request;
    s.resumePhase = s.phase;
    s.phase = "WAITING_USER";
    record(s, "approval_requested", request.kind);
    await this.store.save(s);
  }
}
