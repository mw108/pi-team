import {
  securityFindings,
  acceptedSecurityFinding,
  findingIdentity,
  findingOrigin,
  securityDisposition,
} from "./security-scope.ts";
import { completionReportSchema, roles, type Role } from "../agents/schemas.ts";
import { getAgentDisplayName } from "../ui/agent-name.ts";
import { dirtyPaths } from "./git.ts";
import type { WorkflowState } from "./state.ts";
import { matchingSecurityRiskReview } from "./security-risk-review.ts";
import { recoveryAction, type WorkflowRecoveryPlan } from "./recovery.ts";
import { redactVisibleText } from "../agents/redaction.ts";

export type CompletionReport = ReturnType<typeof completionReportSchema.parse>;
export interface ValidationCommandResult {
  id: string;
  executable?: string;
  args?: string[];
  purpose?: string;
  success: boolean;
  exitCode: number;
  timedOut: boolean;
  durationMs?: number;
  applicability?: "REQUIRED" | "OPTIONAL" | "NOT_APPLICABLE" | "AMBIGUOUS";
  applicabilityReasonCode?: string;
  requiredCommandId?: string;
  matchType?: "EXACT" | "VERIFIED_EQUIVALENT";
  matchReasonCode?: string;
}
export interface CompletionReportInput {
  workflowId: string;
  task: string;
  managedSecurityFindings?: {
    path: "FINDINGS.md";
    contentHash: string;
    findings: {
      id: string;
      identity: string;
      title: string;
      severity: string;
      attribution: string;
    }[];
  };
  requirements: string[];
  outcome: "FULL_COMMIT" | "PARTIAL_COMMIT" | "UNCOMMITTED" | "done";
  implementation: {
    contractSummary?: string;
    implementedSummary?: string;
    changedFiles: string[];
  };
  validation: CompletionReport["validation"];
  validationCommands: ValidationCommandResult[];
  commit: CompletionReport["commit"];
  excludedCommitPaths: {
    path: string;
    reason:
      | "PREEXISTING_DIRTY"
      | "AMBIGUOUS_OWNERSHIP"
      | "EXPLICITLY_EXCLUDED"
      | "SENSITIVE"
      | "UNVERIFIED"
      | "non-committable";
    detail?: string;
    manualActionRequired?: boolean;
  }[];
  cycles: { design: number; localFix: number; pentest: number };
  warnings: string[];
  unresolvedIssues: string[];
  limitations: string[];
}

const unique = (values: string[]) => [...new Set(values)].sort();
export async function buildCompletionReportInput(
  s: WorkflowState,
  historical = false,
): Promise<CompletionReportInput> {
  const implementation = s.results.implementor;
  const contract = s.results.reviewer;
  const current =
    s.commit || historical ? [] : await dirtyPaths(s.cwd).catch(() => []);
  const claimed = new Set(
    implementation?.status === "IMPLEMENTED" ? implementation.changedFiles : [],
  );
  const changedFiles = unique([
    ...(s.managedFindings ? ["FINDINGS.md"] : []),
    ...(s.commit?.files ??
      current.filter(
        (path) =>
          !path.startsWith(".pi/team/") &&
          (!s.baseline.dirtyPaths.includes(path) || claimed.has(path)),
      )),
    ...(s.commitSelection?.excludedPaths ?? []),
  ]);
  const validation: CompletionReport["validation"] = [];
  const gate = (
    label: string,
    enabled: boolean,
    result: unknown,
    passed: boolean,
    detail?: string,
  ) => {
    validation.push({
      label,
      status: !enabled
        ? "disabled"
        : !result
          ? "not-run"
          : passed
            ? "passed"
            : "failed",
      ...(detail ? { detail } : {}),
    });
  };
  const review = s.results.codeReviewer;
  gate(
    "Code review",
    s.config.qualityGates.codeReview.enabled,
    review,
    review?.status === "APPROVED",
  );
  const pentest = s.results.pentester;
  gate(
    "Pentest",
    s.config.qualityGates.pentest.enabled,
    pentest,
    pentest?.status === "PASS",
    pentest?.status === "BLOCKED"
      ? `BLOCKED: ${pentest.blocker?.message ?? "Required testing incomplete"}`
      : pentest?.status === "FINDINGS"
        ? `FINDINGS: ${pentest.findings.length} issue(s)`
        : pentest?.status === "COMPLETED_WITH_LIMITATIONS"
          ? `COMPLETED WITH LIMITATIONS: ${pentest.affectedTests?.length ?? 0} check(s) remain unverified`
          : pentest?.status === "PENTEST_SKIPPED_BY_USER"
            ? "SKIPPED BY USER: workflow-scoped waiver; Security Review still required"
            : pentest?.status === "PENTEST_UNAVAILABLE"
              ? `UNAVAILABLE: ${pentest.affectedTests?.length ?? 0} check(s) could not run`
              : pentest?.status === "PASS"
                ? "PASS"
                : undefined,
  );
  if (
    [
      "COMPLETED_WITH_LIMITATIONS",
      "PENTEST_SKIPPED_BY_USER",
      "PENTEST_UNAVAILABLE",
    ].includes(pentest?.status ?? "")
  )
    validation.find((entry) => entry.label === "Pentest")!.status = "warning";
  const security = s.results.securityReviewer;

  if (
    s.config.qualityGates.pentest.enabled &&
    pentest?.status === "FINDINGS" &&
    !!security &&
    securityFindings(s).every(
      (finding) =>
        ["FALSE_POSITIVE", "ENVIRONMENT_ARTIFACT"].includes(
          finding.classification,
        ) ||
        securityDisposition(finding) === "document" ||
        acceptedSecurityFinding(s, finding),
    )
  ) {
    const pentestGate = validation.find((entry) => entry.label === "Pentest")!;
    pentestGate.status = "warning";
    pentestGate.detail = `FINDINGS: ${pentest.findings.length} finding(s) classified by security review`;
  }
  gate(
    "Security review",
    s.config.qualityGates.pentest.enabled,
    security,
    !!security &&
      securityFindings(s).every(
        (f) =>
          (f.classification !== "CONFIRMED" ||
            securityDisposition(f) === "document" ||
            acceptedSecurityFinding(s, f)) &&
          (f.classification !== "ACCEPTED_RISK" ||
            securityDisposition(f) === "document" ||
            acceptedSecurityFinding(s, f) ||
            (s.securityRiskReview?.status === "accepted" &&
              matchingSecurityRiskReview(s))),
      ),
    s.securityRiskReview?.status === "accepted" && matchingSecurityRiskReview(s)
      ? "Accepted security risks explicitly approved by the user"
      : undefined,
  );
  const tester = s.results.tester;
  gate(
    "Testing",
    s.config.qualityGates.testing.enabled,
    tester,
    tester?.status === "PASS",
  );
  if (s.config.qualityGates.commit.enabled) {
    const outcome = s.commitOutcome?.status;
    validation.push({
      label: "Commit",
      status:
        outcome === "FULL_COMMIT"
          ? "passed"
          : outcome === "PARTIAL_COMMIT" || outcome === "UNCOMMITTED"
            ? "warning"
            : "not-run",
      detail:
        outcome === "PARTIAL_COMMIT"
          ? "A partial commit was created; excluded working-tree changes remain."
          : outcome === "UNCOMMITTED"
            ? "No commit was created; implementation and validation evidence remain separate from commit completeness."
            : outcome === "FULL_COMMIT"
              ? "All eligible workflow changes were committed."
              : "No commit outcome was recorded.",
    });
  }
  const validationCommands: ValidationCommandResult[] = [];
  for (const result of tester?.commands ?? []) {
    const outcome = tester?.validationOutcomes?.find(
      (candidate) =>
        candidate.id === result.id ||
        candidate.satisfiedByCommandId === result.id,
    );
    const command = [
      ...s.approvedCommands,
      ...s.config.commands,
      ...s.discoveredCommands.map((candidate) => candidate.command),
      ...s.verifiedCommandResults.map((candidate) => candidate.command),
    ].find(
      (candidate) =>
        candidate.id === result.id ||
        candidate.id === outcome?.satisfiedByCommandId,
    );
    validationCommands.push({
      id: result.id,
      ...(command
        ? {
            executable: command.executable,
            args: command.args,
            purpose: command.purpose,
          }
        : {}),
      success: result.exitCode === 0 && !result.timedOut,
      exitCode: result.exitCode,
      timedOut: !!result.timedOut,
      ...(outcome?.applicability
        ? { applicability: outcome.applicability }
        : {}),
      ...(outcome?.applicabilityReasonCode
        ? { applicabilityReasonCode: outcome.applicabilityReasonCode }
        : {}),
      ...(outcome?.requiredCommandId
        ? { requiredCommandId: outcome.requiredCommandId }
        : {}),
      ...(outcome?.matchType ? { matchType: outcome.matchType } : {}),
      ...(outcome?.matchReasonCode
        ? { matchReasonCode: outcome.matchReasonCode }
        : {}),
      ...(typeof result.durationMs === "number"
        ? { durationMs: result.durationMs }
        : {}),
    });
    validation.push({
      label: command
        ? [command.executable, ...command.args].join(" ")
        : `Command ${result.id}`,
      status:
        outcome?.applicability === "NOT_APPLICABLE"
          ? "not-applicable"
          : result.exitCode === 0 && !result.timedOut
            ? "passed"
            : "failed",
      detail:
        outcome?.applicability === "NOT_APPLICABLE"
          ? `${outcome.applicabilityExplanation ?? outcome.reason} Recorded execution: exit ${result.exitCode}${result.timedOut ? "; timed out" : ""}.`
          : `${outcome?.matchType === "VERIFIED_EQUIVALENT" ? `Required validation ${outcome.requiredCommandId} was satisfied by this verified-equivalent execution (${outcome.matchReasonCode}). ` : ""}exit ${result.exitCode}${result.timedOut ? "; timed out" : ""}`,
    });
  }
  const reportedCommands = new Set(
    (tester?.commands ?? []).map((result) => result.id),
  );
  for (const outcome of tester?.validationOutcomes ?? [])
    if (
      outcome.applicability === "NOT_APPLICABLE" &&
      !reportedCommands.has(outcome.id)
    )
      validation.push({
        label: `Build ${outcome.id}`,
        status: "not-applicable",
        detail: outcome.applicabilityExplanation ?? outcome.reason,
      });
  const unresolvedIssues = unique([
    ...(review?.findings ?? []).map((f) => `${f.severity}: ${f.problem}`),
    ...(pentest?.findings ?? [])
      .filter(
        (f) =>
          security?.findings?.find((r) => r.id === f.id)?.classification ===
          "ACCEPTED_RISK",
      )
      .map((f) => `${f.severity}: ${f.title}`),
  ]);
  const documented = securityFindings(s)
    .filter((f) => securityDisposition(f) === "document")
    .map((f) => ({
      id: redactVisibleText(f.id),
      identity: redactVisibleText(findingIdentity(s, f)),
      title: redactVisibleText(findingOrigin(s, f)?.title ?? f.id),
      severity: findingOrigin(s, f)?.severity ?? "unknown",
      attribution: f.attribution!,
    }));
  const warnings = unique([
    ...documented.map(
      (f) =>
        `Recorded out-of-scope security finding ${f.identity}: ${f.title} (${f.severity}) in FINDINGS.md.`,
    ),
    ...validation
      .filter(
        (v) =>
          v.status === "disabled" ||
          v.status === "not-run" ||
          v.status === "failed" ||
          v.status === "warning",
      )
      .map((v) => `${v.label}: ${v.status}`),
    ...(s.reportFailure ? [`Narrative report failed: ${s.reportFailure}`] : []),
    ...(pentest?.affectedTests ?? []).map(
      (test) => `Pentest check remains unverified: ${test.description}`,
    ),
  ]);
  const commitResult = s.results.commitAgent;
  const excludedCommitPaths = s.commitOutcome
    ? s.commitOutcome.excludedPaths.map((entry) => ({
        path: entry.path,
        reason: entry.reason as Exclude<
          CompletionReportInput["excludedCommitPaths"][number]["reason"],
          "non-committable"
        >,
        detail: entry.detail,
        manualActionRequired: entry.manualActionRequired,
      }))
    : unique(s.commitSelection?.excludedPaths ?? []).map((path) => ({
        path,
        reason: "non-committable" as const,
      }));
  return {
    workflowId: s.id,
    task: s.task,
    requirements: s.requirements,
    outcome: s.commitOutcome?.status ?? "done",
    implementation: {
      contractSummary: contract?.goal,
      implementedSummary:
        implementation?.status === "IMPLEMENTED"
          ? implementation.summary
          : undefined,
      changedFiles,
    },
    validation,
    validationCommands,
    excludedCommitPaths,
    commit: {
      created: !!s.commit,
      ...(s.commitOutcome ? { outcome: s.commitOutcome.status } : {}),
      ...(s.commit
        ? {
            hash: s.commit.hash,
            message:
              s.commit.message ??
              s.commitIntent?.message ??
              commitResult?.message,
          }
        : {
            detail: s.config.qualityGates.commit.enabled
              ? s.commitSelection?.completed &&
                !s.commitSelection.commitPaths.length
                ? "Nothing committable; local-only changes remain in the working tree."
                : (s.blocker ?? "No commit was recorded.")
              : "Disabled by configuration.",
          }),
    },
    cycles: {
      design: s.fullCycle,
      localFix: s.localFixCycle,
      pentest: s.pentestCycle,
    },
    ...(s.managedFindings
      ? {
          managedSecurityFindings: {
            path: "FINDINGS.md" as const,
            contentHash: s.managedFindings.contentHash,
            findings: documented,
          },
        }
      : {}),
    warnings,
    unresolvedIssues,
    limitations: unique([
      ...(pentest?.limitations ?? []),
      ...(s.commitOutcome?.status === "PARTIAL_COMMIT"
        ? [
            "The committed revision does not contain every validated working-tree change. Review and integrate the excluded paths separately before relying on the commit as a complete implementation.",
          ]
        : []),
      ...(s.commitOutcome?.status === "UNCOMMITTED"
        ? [
            "Implementation and validation completed without a commit. The commit quality gate is not satisfied.",
          ]
        : []),
      ...(historical && !s.commit && !s.commitSelection?.completed
        ? [
            "Changed paths are unavailable in this older workflow state without a recorded commit.",
          ]
        : []),
    ]),
  };
}

function supportedSummary(input: CompletionReportInput, candidate?: string) {
  if (!candidate) return undefined;
  const mentionedFiles =
    candidate.match(
      /\b[A-Za-z0-9_./-]+\.(?:tsx?|jsx?|mjs|cjs|py|rs|go|java|php|vue|css|scss|html|json|ya?ml|md)\b/g,
    ) ?? [];
  const knownFiles = new Set(
    input.implementation.changedFiles.flatMap((path) => [
      path,
      path.split("/").at(-1)!,
    ]),
  );
  return mentionedFiles.every((path) => knownFiles.has(path))
    ? candidate
    : undefined;
}

export function fallbackReport(input: CompletionReportInput): CompletionReport {
  const implementedSummary = supportedSummary(
    input,
    input.implementation.implementedSummary,
  );
  return {
    summary: implementedSummary ?? `Workflow completed: ${input.task}`,
    implemented: implementedSummary ? [implementedSummary] : [],
    changedFiles: input.implementation.changedFiles,
    validation: input.validation,
    notes: [...input.warnings, ...input.limitations],
    excludedCommitPaths: input.excludedCommitPaths,
    unresolvedIssues: input.unresolvedIssues,
    commit: input.commit,
  };
}

export function finalizeReport(
  input: CompletionReportInput,
  candidate: unknown,
): CompletionReport {
  const prose = completionReportSchema.parse(candidate);
  const implementedSummary = supportedSummary(
    input,
    input.implementation.implementedSummary,
  );
  const summary =
    supportedSummary(input, prose.summary) ??
    implementedSummary ??
    `Workflow completed: ${input.task}`;
  return completionReportSchema.parse({
    ...prose,
    summary,
    implemented: implementedSummary ? [implementedSummary] : [],
    changedFiles: input.implementation.changedFiles,
    validation: input.validation,
    unresolvedIssues: input.unresolvedIssues,
    commit: input.commit,
    notes: unique([...input.warnings, ...input.limitations]),
    excludedCommitPaths: input.excludedCommitPaths,
  });
}

export function renderReport(report: CompletionReport, failure?: string) {
  const lines = [
    report.commit.outcome === "PARTIAL_COMMIT"
      ? "Team DONE · completed with exclusions"
      : report.commit.outcome === "UNCOMMITTED"
        ? "Team DONE · completed without a commit"
        : "Team DONE",
    "",
    "Summary",
    report.summary,
  ];
  if (failure)
    lines.push("", "Report generation", `Narrative report failed: ${failure}`);
  const section = (title: string, items: string[]) => {
    lines.push(
      "",
      title,
      ...(items.length ? items.map((item) => `- ${item}`) : ["None."]),
    );
  };
  section("Implemented", report.implemented);
  section("Changed files", report.changedFiles);
  if (report.excludedCommitPaths?.length)
    section(
      "Modified locally but intentionally not committed",
      report.excludedCommitPaths.map(
        (entry) =>
          `${entry.path}${entry.detail ? ` — ${entry.detail}` : ""}${entry.manualActionRequired ? " (manual review and commit required)" : ""}`,
      ),
    );
  section(
    "Validation",
    report.validation.map(
      (v) =>
        `${v.status === "passed" ? "✓" : "⚠"} ${v.label}: ${v.status}${v.detail ? ` (${v.detail})` : ""}`,
    ),
  );
  lines.push(
    "",
    "Commit",
    report.commit.created
      ? `${report.commit.hash ?? "Hash unavailable"}${report.commit.message ? ` ${report.commit.message}` : ""}`
      : `Not created: ${report.commit.detail ?? "No commit recorded."}`,
  );
  if (report.notes.length) section("Notes", report.notes);
  section("Open issues", report.unresolvedIssues);
  return redactVisibleText(lines.join("\n"));
}

export function renderBlocked(
  s: WorkflowState,
  recovery?: WorkflowRecoveryPlan,
) {
  const stopped =
    s.history.findLast((entry) => entry.event === "blocked")?.phase ?? s.phase;
  const failed = s.history.findLast(
    (entry) =>
      entry.phase === stopped &&
      (entry.event === "agent_failure" ||
        entry.event === "agent_attempt_failed"),
  );
  const candidate =
    failed?.meta?.agent ?? /^([a-zA-Z0-9]+):/.exec(failed?.detail ?? "")?.[1];
  const role = roles.includes(candidate as Role)
    ? (candidate as Role)
    : undefined;
  const completed = s.history
    .filter((entry) => entry.event === "agent_completed")
    .map((entry) => {
      const agent = entry.detail as Role;
      const blocked =
        (agent === "tester" || agent === "pentester") &&
        s.results[agent]?.status === "BLOCKED";
      const label = roles.includes(agent)
        ? getAgentDisplayName(s.config, agent)
        : entry.detail;
      return `${blocked ? "◉" : "✓"} ${label}${blocked ? " · BLOCKED" : ""}`;
    });
  const diagnostics = s.history.findLast(
    (entry) =>
      entry.phase === stopped &&
      entry.event === "agent_attempt_failed" &&
      (!role || entry.meta?.agent === role),
  )?.meta;
  const next = recovery
    ? recoveryAction(recovery)
    : s.results.pentester?.status === "BLOCKED"
      ? "/team-retry pentester"
      : s.pendingQuestion
        ? "Answer the pending question."
        : s.blocker?.includes("repository") ||
            s.blocker?.includes("commit") ||
            s.blocker?.includes("mutating")
          ? "Inspect repository changes before retrying."
          : role && s.blocker?.startsWith("Agent execution failed:")
            ? `/team-retry ${role}`
            : "Use /team-status and /team-log for details.";
  const reason =
    recovery?.kind === "unconsumed-manual-retry"
      ? recovery.reason
      : role && s.blocker
        ? s.blocker
            .replaceAll(
              `Agent ${role}`,
              `Agent ${getAgentDisplayName(s.config, role)} (${role})`,
            )
            .replace(
              `Agent execution failed: ${role}:`,
              `Agent execution failed: ${getAgentDisplayName(s.config, role)} (${role}):`,
            )
        : (s.blocker ?? "Unknown blocker");
  return redactVisibleText(
    [
      "Team BLOCKED",
      "",
      "Stopped at",
      `${stopped}${role ? ` · ${getAgentDisplayName(s.config, role)} (${role})` : ""}`,
      "",
      "Reason",
      reason,
      "",
      "Completed",
      ...(completed.length ? unique(completed) : ["None recorded."]),
      "",
      "Repository changes",
      s.commit
        ? `Commit ${s.commit.hash}`
        : s.results.implementor
          ? "Implementation may have changed files; inspect the working tree."
          : "No implementation recorded.",
      "",
      "Diagnostics",
      `- Agent failures: ${s.agentFailures}/${s.config.workflow.maxAgentFailures}`,
      ...(diagnostics?.timeoutMs
        ? [`- Agent timeout: ${(diagnostics.timeoutMs / 1000).toFixed(1)}s`]
        : []),
      ...(diagnostics?.finalError?.requestDurationMs
        ? [
            `- Provider request: ${(diagnostics.finalError.requestDurationMs / 1000).toFixed(1)}s`,
          ]
        : []),
      ...(diagnostics?.finalError?.code
        ? [`- Provider code: ${diagnostics.finalError.code}`]
        : []),
      "",
      "Next action",
      next,
    ].join("\n"),
  );
}
