import {
  acceptedSecurityFinding,
  findingEvidenceHash,
} from "../workflow/security-scope.ts";
import type { Role } from "./schemas.ts";
import type { WorkflowState } from "../workflow/state.ts";
import { providerDiff } from "../workflow/git.ts";
import { redactStructured } from "./redaction.ts";
import { effectiveConfig } from "./discovery.ts";
import { allowedCommandCategories } from "./command-policy.ts";
import { buildCompletionReportInput } from "../workflow/report.ts";
import { getActiveSolverIds } from "../config/solvers.ts";
import { testerValidationContext } from "./validation-context.ts";
import { projectInstructionsForAgent } from "../workflow/project-instructions.ts";
import { packageManagerContractGuidance } from "../workflow/package-manager.ts";
import {
  currentVerifiedCommandResults,
  repositoryEvidenceState,
} from "../workflow/verified-commands.ts";
import { validationApplicability } from "../workflow/validation-applicability.ts";
export async function contextFor(
  role: Role,
  s: WorkflowState,
): Promise<Record<string, any>> {
  if (role === "reporter")
    return sanitizeContextForProvider({
      ...((s.reportInput as Record<string, any> | undefined) ??
        (await buildCompletionReportInput(s))),
      ...(s.projectInstructions
        ? {
            projectInstructions: projectInstructionsForAgent(
              s.projectInstructions,
              s.config,
              role,
            ),
          }
        : {}),
    });
  const context: Record<string, unknown> = {
    task: s.originalTask ?? s.task,
    originalTaskBoundary: {
      request: s.originalTask ?? s.task,
      instruction:
        "Only the initial user request, technically necessary dependencies and consistency changes, fixes for security problems caused by this implementation, and explicit user scope extensions authorize implementation. The Implementation Contract translates that boundary into a plan; agents cannot authorize unrelated functionality by adding it to the Contract. Recommendations and historical security findings never broaden scope. The accepted Contract proceeds automatically without user approval; ask only genuine clarification questions or use the existing explicit scope-extension tools.",
    },
    requirements: s.requirements,
    answers: s.answers,
    workflowPosition: {
      role,
      phase: s.phase,
      uncommittedChangesExpected: !["commitAgent"].includes(role),
      laterGates:
        "Code review → optional Pentest → Security Review → Tester → Commit Agent. A commit is forbidden until all earlier enabled gates pass.",
    },
  };
  if (s.workflowApprovedContractPaths.length)
    context.workflowApprovedContractPaths = s.workflowApprovedContractPaths;
  if (s.projectInstructions)
    context.projectInstructions = projectInstructionsForAgent(
      s.projectInstructions,
      s.config,
      role,
    );
  const copy = (...keys: string[]) => {
    for (const key of keys) if (s.results[key]) context[key] = s.results[key];
  };
  if (role === "orchestrator")
    context.repositoryBaseline = {
      isGitRepository: true,
      workingTreeDirty: s.baseline.dirtyPaths.length > 0,
      status: s.baseline.status,
      nextPhase:
        "Researcher inspects repository files, source, tests and instructions",
    };
  if (role === "researcher") {
    copy("previous_researcher", "previous_codeReviewer", "previous_tester");
    if (s.answers.some((answer) => answer.sourceAgent === "researcher"))
      context.researchClarification = {
        instruction:
          "The researcher entries in answers are user answers to your previous unresolved questions. Incorporate them into your new research result. Remove answered questions from unresolvedQuestions unless an answer creates a genuinely new blocking ambiguity.",
      };
  }
  if (role.startsWith("solver")) {
    copy("researcher");
    context.solverId = role;
  }
  if (role === "critic" || role === "reviewer")
    copy("researcher", ...getActiveSolverIds(s.config));
  if (role === "reviewer") {
    copy("critic");
    context.packageManagerContractGuidance =
      await packageManagerContractGuidance(s);
  }
  if (role === "implementor")
    copy("reviewer", "researcher", "previous_codeReviewer", "previous_tester");
  if (role === "implementor" && s.manualRetry?.agent === "implementor")
    context.manualRetry = {
      instruction:
        "This is a fresh attempt on the existing working tree. Inspect current files and diff before editing. Preserve all existing changes; do not reset or revert them.",
    };
  if (role === "implementor" && s.approvedDirtyPaths.length)
    context.preExistingChanges = {
      approvedExactPaths: s.approvedDirtyPaths,
      // Existing user edits are identified by path, without exposing their content.
      instruction:
        "Preserve all existing working-tree content and user edits as the implementation base. Do not restore/reset or overwrite unrelated hunks. Read before editing. Automatic commit is prohibited for these files.",
    };
  if (
    [
      "codeReviewer",
      "pentester",
      "securityReviewer",
      "tester",
      "commitAgent",
    ].includes(role)
  ) {
    copy("reviewer", "implementor");
    context.actualDiff = await providerDiff(s);
    context.baselineDirtyPaths = s.baseline.dirtyPaths;
  }
  if (role === "securityReviewer" && s.config.qualityGates.pentest.enabled) {
    copy("pentester");
    if (s.pentestUnavailabilityReview)
      context.pentestGate = {
        status:
          s.results.pentester?.status === "PENTEST_SKIPPED_BY_USER"
            ? "SKIPPED_BY_USER"
            : s.results.pentester?.status,
        userDecision: s.pentestUnavailabilityReview.status,
        scope: "this workflow only",
        affectedTests: s.pentestUnavailabilityReview.affectedTests,
        instruction:
          "A skipped or limited Pentest is not a successful Pentest. Independently review the current code, classify every preserved finding, account for unverified checks, and require remediation for confirmed vulnerabilities.",
      };
  }
  if (
    ["researcher", "implementor"].includes(role) &&
    s.results.previous_securityReviewer
  ) {
    context.authorizedSecurityRemediation = [
      ...s.results.previous_securityReviewer.findings,
      ...(s.results.previous_securityReviewer.additionalFindings ?? []),
    ]
      .map((f) => ({
        ...f,
        details:
          f.details ??
          s.securityFindingHistory.findLast(
            (h) =>
              h.finding.id === f.id &&
              h.evidenceHash ===
                findingEvidenceHash(
                  { ...f, details: f.details ?? h.finding.details },
                  s,
                ),
          )?.finding.details,
      }))
      .filter(
        (f) =>
          ["INTRODUCED", "REGRESSION", "MATERIALLY_WORSENED"].includes(
            f.attribution ?? "",
          ) &&
          f.classification === "CONFIRMED" &&
          !acceptedSecurityFinding(s, f),
      );
  }
  if (["pentester", "securityReviewer"].includes(role)) {
    context.currentFindingIds =
      role === "securityReviewer"
        ? (s.results.pentester?.findings.map((f) => f.id) ?? [])
        : [];
    context.historicalSecurityFindings = s.securityFindingHistory;
    context.securityAttribution = {
      baselineHead: s.baseline.head,
      baselineDirtyPaths: s.baseline.dirtyPaths,
      instruction:
        "Compare baseline git blobs and current file SHA-256 hashes for affected execution paths. Supply attribution and attributionEvidence (baselineHead, paths with path/baselineHash/currentHash, comparison, scopeReason, optional designReason). Uncertain causality is UNDETERMINED. PRE_EXISTING_UNRELATED is documentation only, regardless of severity. MATERIALLY_WORSENED requires demonstrated causality. Classify each currentFindingId exactly once; historical findings belong only in historicalUpdates. Independently discovered new findings belong in additionalFindings with full details (a Pentest finding object) and matching IDs; never drop them to match the current ID set. Supply a stableId representing the vulnerability across retries, even if its title changes. FIX_DESIGN requires a genuine architectural decision and designReason explaining why FIX_LOCAL is insufficient.",
    };
  }
  if (role === "pentester")
    context.localHttpPolicy = {
      ...s.config.pentest.localHttp,
      allowedOrigins: [
        ...s.config.pentest.localHttp.allowedOrigins,
        ...s.config.pentest.localUrls.map((value) => new URL(value).origin),
      ],
    };
  if (
    role === "pentester" &&
    s.pentestUnavailabilityReview?.status === "ignored"
  )
    context.pentestContinuation = {
      acceptedLimitations: s.pentestUnavailabilityReview.affectedTests,
      instruction:
        "The user accepted only the listed unavailable test methods. Do not retry them. Continue other applicable checks, preserve every existing finding and completed check, and keep each accepted limitation explicitly unverified. Do not claim it passed. Return COMPLETED_WITH_LIMITATIONS when all feasible checks are complete. Return PENTEST_UNAVAILABLE again only for materially different evidence or scope.",
    };
  if (role === "tester") {
    const plan = testerValidationContext(
      s,
      currentVerifiedCommandResults(s, await repositoryEvidenceState(s)),
      await validationApplicability(s),
    );
    const planned = new Set(
      plan.candidateValidationCommands.map((command) =>
        JSON.stringify([command.executable, command.args]),
      ),
    );
    context.approvedCommands = effectiveConfig(s, role).commands.filter(
      (command) =>
        allowedCommandCategories(role).includes(command.purpose) &&
        planned.has(JSON.stringify([command.executable, command.args])),
    );
    Object.assign(context, plan);
    context.candidateValidationCommandList = (
      context.candidateValidationCommands as {
        executable: string;
        args: string[];
      }[]
    ).map(
      (command, index) =>
        `${index + 1}. ${[command.executable, ...command.args].join(" ")}`,
    );
  }
  if (role === "commitAgent") {
    copy("codeReviewer", "securityReviewer", "tester");
    if (!s.commitSelection) throw new Error("Host commit selection is missing");
    context.managedFindings = s.managedFindings;
    context.authoritativeCommitPaths = s.commitSelection.commitPaths;
    context.excludedCommitPaths = s.commitSelection.excludedPaths;
    context.commitPathClassifications = s.commitSelection.classifications;
    context.commitPathInstruction =
      "The host has validated the exact file set. Generate a Conventional Commit message for authoritativeCommitPaths. Do not add, remove, or propose paths. excludedCommitPaths remain unchanged and unstaged; their presence is not an error, and this commit may be incomplete until they are integrated manually.";
  }
  context.previousFindings = s.history
    .filter((e) => e.event.startsWith("FIX_"))
    .slice(-5)
    .map((e) => e.event);
  return sanitizeContextForProvider(context);
}

export function sanitizeContextForProvider<T>(context: T): T {
  if (
    !context ||
    typeof context !== "object" ||
    Array.isArray(context) ||
    !("projectInstructions" in context)
  )
    return redactStructured(context);
  const { projectInstructions, ...otherContext } = context as Record<
    string,
    unknown
  >;
  // Project instructions are model input exactly as loaded. This exception
  // grants no host capabilities; tool and commit authorization remain host-side.
  return {
    ...redactStructured(otherContext),
    projectInstructions,
  } as T;
}
