import { executionIdentitySchema } from "./execution-identity.ts";
import { z } from "zod";
import { randomUUID, createHash } from "node:crypto";
import {
  configSchema,
  commandSchema,
  discoveredCommandSchema,
  type TeamConfig,
} from "../config/schema.ts";
import { assertRelative } from "../agents/permissions.ts";
import { normalizedRepositoryPath, policyPath } from "../agents/path-policy.ts";
import { detectedCommandId } from "../agents/discovery.ts";
import {
  normalizedRuntimeCommand,
  similarCommandRuleSchema,
} from "../agents/runtime-commands.ts";
import { posix } from "node:path";
import { verifiedCommandResultSchema } from "./verified-commands.ts";
import type { ProjectInstructions } from "./project-instructions.ts";
import {
  redactVisibleText,
  redactStructured,
  redactStructuredInPlace,
} from "../agents/redaction.ts";
const exactPath = z.string().superRefine((path, ctx) => {
  try {
    assertRelative(path);
    if (
      path.includes("\\") ||
      /[?*\[\]]/.test(path) ||
      posix.normalize(path) !== path ||
      path === "." ||
      path.endsWith("/")
    )
      throw new Error("Not an exact normalized path");
  } catch {
    ctx.addIssue({
      code: "custom",
      message: "Approval requires an exact normalized repository-relative path",
    });
  }
});
export const approvalSchema = z.object({
  kind: z.enum([
    "commands",
    "dirtyPaths",
    "manualCommit",
    "configDrift",
    "manualRetry",
    "runtimeCommand",
    "runtimeFile",
    "contractPath",
    "contractExtension",
    "sensitivePaths",
    "orphanedImplementation",
    "securityRisk",
    "pentestUnavailability",
    "pentestContractClarification",
    "credentialFinding",
    "technicalRecovery",
  ]),
  title: z.string(),
  prompt: z.string(),
  options: z.array(
    z.object({ value: z.string(), label: z.string(), description: z.string() }),
  ),
});
export type ApprovalRequest = z.infer<typeof approvalSchema>;
import {
  roles,
  type Role,
  parseResult,
  questionSchema,
  pentestSchema,
  contractSchema,
  securityFindingSchema,
  persistedTestSchema,
  type WorkflowResults,
} from "../agents/schemas.ts";
export const phases = [
  "ORCHESTRATE",
  "RESEARCH",
  "SOLVE",
  "CRITIQUE",
  "REVIEW",
  "IMPLEMENT",
  "CODE_REVIEW",
  "PENTEST",
  "SECURITY_REVIEW",
  "TEST",
  "COMMIT",
  "REPORT",
  "WAITING_USER",
  "BLOCKED",
  "DONE",
  "ABORTED",
] as const;
export type Phase = (typeof phases)[number];
export const pendingQuestionSchema = questionSchema.extend({
  route: z.literal("FIX_REQUIREMENTS").optional(),
  sourceAgent: z.enum(roles).optional(),
  sourcePhase: z.enum(phases).optional(),
});
export const securityRiskReviewSchema = z.object({
  status: z.enum(["pending", "accepted"]),
  findings: z.array(
    z.object({
      id: z.string(),
      classification: z.literal("ACCEPTED_RISK"),
      evidence: z.string(),
      subjectHash: z.string().optional(),
    }),
  ),
  resultHash: z.string().regex(/^[a-f0-9]{64}$/),
  securityReviewerAttempt: z.number().int().positive().optional(),
  reviewedAt: z.string().optional(),
});
export type SecurityRiskReview = z.infer<typeof securityRiskReviewSchema>;
export const pentestUnavailabilityReviewSchema = z
  .object({
    status: z.enum(["pending", "ignored", "skipped", "stopped"]),
    resultHash: z.string().regex(/^[a-f0-9]{64}$/),
    scopeHash: z.string().regex(/^[a-f0-9]{64}$/),
    contractHash: z.string().regex(/^[a-f0-9]{64}$/),
    pentesterAttempt: z.number().int().positive(),
    requestedAt: z.string().datetime(),
    decidedAt: z.string().datetime().optional(),
    transitionedAt: z.string().datetime().optional(),
    affectedTests: z.array(
      z
        .object({
          id: z.string(),
          capabilityId: z.string(),
          description: z.string(),
          requiredCapability: z.string(),
          testMethod: z.enum(["HTTP", "COMMAND", "STATIC", "OTHER"]),
          unavailableBecause: z.string(),
          alternativeEvidence: z.string().optional(),
          evidenceIds: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((review, ctx) => {
    if (review.status === "pending" && review.decidedAt)
      ctx.addIssue({
        code: "custom",
        message: "Pending Pentest review cannot have decidedAt",
      });
    if (review.status !== "pending" && !review.decidedAt)
      ctx.addIssue({
        code: "custom",
        message: "Resolved Pentest review requires decidedAt",
      });
  });
export type PentestUnavailabilityReview = z.infer<
  typeof pentestUnavailabilityReviewSchema
>;
export const credentialFindingIdentitySchema = z
  .object({
    scanner: z.enum(["builtin", "gitleaks"]),
    ruleId: z.string().min(1),
    path: exactPath,
    fileSha256: z.string().regex(/^[a-f0-9]{64}$/),
    findingFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type CredentialFindingIdentity = z.infer<
  typeof credentialFindingIdentitySchema
>;
const credentialFindingApprovalBaseSchema = z.object({
  scanner: credentialFindingIdentitySchema.shape.scanner,
  ruleId: z.string().min(1),
  approvedAt: z.string(),
});
export const credentialFindingApprovalSchema = z.union([
  credentialFindingIdentitySchema
    .extend({
      scope: z.literal("workflow_exact_finding"),
      approvedAt: z.string(),
    })
    .strict(),
  // Workflow states written before finding-type approvals had no scope field.
  credentialFindingIdentitySchema.extend({ approvedAt: z.string() }).strict(),
  credentialFindingApprovalBaseSchema
    .extend({
      scope: z.literal("workflow_file_finding_type"),
      path: exactPath,
    })
    .strict(),
  credentialFindingApprovalBaseSchema
    .extend({ scope: z.literal("workflow_finding_type") })
    .strict(),
]);
export type CredentialFindingApproval = z.infer<
  typeof credentialFindingApprovalSchema
>;
export const baselineSchema = z.object({
  head: z.string().nullable(),
  dirtyPaths: z.array(z.string()),
  status: z.string(),
  diff: z.string(),
  cachedDiff: z.string(),
});
const repositorySnapshotSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  head: z.string().nullable(),
  capturedAt: z.string().datetime(),
  entries: z.array(
    z.object({
      path: exactPath,
      hash: z.string(),
      indexStatus: z.string().length(1),
      worktreeStatus: z.string().length(1),
      untracked: z.boolean(),
      renamedFrom: exactPath.optional(),
    }),
  ),
});
export const commitEligibilitySchema = z.enum([
  "SAFE",
  "PREEXISTING_DIRTY",
  "AMBIGUOUS_OWNERSHIP",
  "OUTSIDE_CONTRACT",
  "EXPLICITLY_EXCLUDED",
  "SENSITIVE",
  "EXTERNAL_CHANGE",
  "UNVERIFIED",
]);
export type CommitEligibility = z.infer<typeof commitEligibilitySchema>;
export const commitPathClassificationSchema = z
  .object({
    path: exactPath,
    eligibility: commitEligibilitySchema,
    gitStatus: z.string().min(1).max(20),
    baselineStatus: z.string().min(1).max(20),
    currentContentIdentity: z.string().min(1),
    workflowEvidence: z.array(z.string()),
    contractAuthorized: z.boolean(),
    ownership: z.enum([
      "WORKFLOW",
      "PREEXISTING",
      "AMBIGUOUS",
      "EXTERNAL",
      "UNVERIFIED",
    ]),
    exclusionReason: z.string().optional(),
    stagingPermitted: z.boolean(),
    manualActionRequired: z.boolean(),
  })
  .strict();
export type CommitPathClassification = z.infer<
  typeof commitPathClassificationSchema
>;
export const stateSchema = z.object({
  version: z.literal(3),
  id: z.string().uuid(),
  cwd: z.string(),
  task: z.string().min(1),
  originalTask: z.string().min(1).optional(),
  originalTaskHash: z.string().optional(),
  securityFindingHistory: z
    .array(
      z.object({
        identity: z.string(),
        evidenceHash: z.string(),
        status: z.enum(["OPEN", "RESOLVED", "ACCEPTED_RISK"]),
        finding: securityFindingSchema,
        statusEvidence: z.string().optional(),
        at: z.string().datetime(),
        reviewAttempt: z.number().int().positive().optional(),
      }),
    )
    .default([]),
  acceptedSecurityRisks: z
    .array(
      z.object({
        identity: z.string(),
        evidenceHash: z.string(),
        acceptedAt: z.string().datetime(),
      }),
    )
    .default([]),
  managedFindings: z
    .object({
      contentHash: z.string(),
      commitContent: z.string().optional(),
      ids: z.array(z.string()),
      transitions: z.array(
        z.object({
          before: repositorySnapshotSchema,
          after: repositorySnapshotSchema,
          at: z.string().datetime(),
        }),
      ),
    })
    .optional(),
  findingWriteIntent: z
    .object({
      before: repositorySnapshotSchema,
      beforeHash: z.string(),
      commitContent: z.string().optional(),
      content: z.string(),
      contentHash: z.string(),
      ids: z.array(z.string()),
      gateHashes: z.record(z.string()).optional(),
    })
    .optional(),
  requirements: z.array(z.string()),
  phase: z.enum(phases),
  config: configSchema,
  teamConfigPath: z.string().optional(),
  teamConfigHash: z.string().optional(),
  semanticConfigHash: z.string().optional(),
  driftConfigSnapshot: configSchema.optional(),
  agentPromptHashes: z.record(z.string()).optional(),
  projectInstructions: z
    .object({
      source: z.literal("AGENTS.md"),
      content: z.string(),
      sha256: z.string(),
      bytes: z.number().int().nonnegative(),
      loadedAt: z.string(),
    })
    .nullable()
    .optional() as z.ZodType<ProjectInstructions | null | undefined>,
  driftCandidate: z
    .object({
      configPath: z.string(),
      configHash: z.string(),
      agentPromptHashes: z.record(z.string()),
      changed: z.array(z.string()),
    })
    .optional(),
  fullCycle: z.number().int().min(1),
  localFixCycle: z.number().int().min(0),
  pentestCycle: z.number().int().min(0),
  agentFailures: z.number().int().min(0),
  questionCount: z.number().int().min(0),
  researchClarificationCount: z.number().int().min(0).default(0),
  results: z.record(z.unknown()).transform((value): WorkflowResults => value),
  baseline: baselineSchema,
  history: z.array(
    z.object({
      at: z.string(),
      phase: z.enum(phases),
      event: z.string(),
      detail: z.string(),
      instruction: z
        .object({
          path: z.literal("AGENTS.md"),
          sha256: z.string().optional(),
          bytes: z.number().int().nonnegative().optional(),
        })
        .optional(),
      meta: z
        .object({
          agent: z.enum(roles),
          attempt: z.number().int().positive(),
          retryNumber: z.number().int().min(0).optional(),
          reason: z.string().optional(),
          timeoutMs: z.number().int().nullable().optional(),
          timeoutMode: z.enum(["limited", "unlimited"]).optional(),
          durationMs: z.number().int().nonnegative().optional(),
          networkRetry: z.number().int().nonnegative().optional(),
          finalError: z
            .object({
              name: z.string().optional(),
              message: z.string().optional(),
              code: z.string().optional(),
              causeMessage: z.string().optional(),
              requestDurationMs: z.number().int().nonnegative().optional(),
            })
            .optional(),
          trigger: z
            .enum([
              "initial",
              "automatic_retry",
              "manual_retry",
              "manual_continue",
              "user_clarification",
              "fix_local",
              "fix_design",
              "fix_requirements",
              "pentest_remediation",
              "security_remediation",
              "test_remediation",
            ])
            .optional(),
          count: z.number().int().nonnegative().optional(),
          sourcePhase: z.enum(phases).optional(),
          sourceOutcome: z.literal("BLOCKED").optional(),
          sourceAttempt: z.number().int().positive().optional(),
          paths: z.array(z.string()).optional(),
          commandId: z.string().optional(),
          requestId: z.string().uuid().optional(),
          executionId: z.string().uuid().optional(),
          category: z
            .enum([
              "PASS",
              "TEST_FAILURE",
              "STATIC_FORMAT_FAILURE",
              "STATIC_ANALYSIS_FAILURE",
              "BUILD_FAILURE",
              "DIAGNOSTIC_FAILURE",
              "TOOL_UNAVAILABLE",
              "NOT_APPLICABLE",
              "INVOCATION_ERROR",
              "INFRASTRUCTURE_ERROR",
              "INDETERMINATE",
            ])
            .optional(),
          declaredPurpose: z.enum(["test", "static"]).optional(),
          effectiveValidationType: z
            .enum(["TEST", "STATIC", "BUILD", "DIAGNOSTIC"])
            .optional(),
          detectedTool: z
            .enum([
              "LARAVEL_PINT",
              "PHP_CS_FIXER",
              "PHPSTAN",
              "PSALM",
              "ESLINT",
              "PRETTIER",
              "TYPESCRIPT",
              "PHP_LINT",
              "VITE",
              "WEBPACK",
              "NEXT",
              "ANGULAR",
              "PHPUNIT",
              "PHP_DIAGNOSTIC",
              "COMPOSITE",
            ])
            .optional(),
          validatorSource: z
            .enum(["direct", "interpreter", "package_script"])
            .optional(),
          resolution: z.literal("verified_command_identity").optional(),
          supersededBy: z.string().uuid().optional(),
          repositoryVerified: z.boolean().optional(),
          applicability: z
            .enum(["REQUIRED", "OPTIONAL", "NOT_APPLICABLE", "AMBIGUOUS"])
            .optional(),
          applicabilityReasonCode: z.string().max(120).optional(),
          applicabilityEvidence: z
            .array(
              z.object({
                source: z.string().max(120),
                reference: z.string().max(500).optional(),
                detail: z.string().max(1000).optional(),
              }),
            )
            .max(8)
            .optional(),
          failedAreas: z.array(z.string()).optional(),
        })
        .optional(),
    }),
  ),
  pendingQuestion: pendingQuestionSchema.optional(),
  securityRiskReview: securityRiskReviewSchema.optional(),
  pentestUnavailabilityReview: pentestUnavailabilityReviewSchema.optional(),
  pendingResearchQuestions: z.array(z.string().min(1)).optional(),
  researchClarificationPending: z.boolean().optional(),
  resumePhase: z.enum(phases).optional(),
  answers: z.array(
    z.object({
      question: z.string(),
      answer: z.string(),
      sourceAgent: z.enum(roles).optional(),
      cycle: z.number().int().positive().optional(),
    }),
  ),
  discoveredCommands: z.array(discoveredCommandSchema).default([]),
  approvedCommands: z.array(commandSchema).default([]),
  runtimeApprovedCommandIds: z.array(z.string()).default([]),
  runtimeCommandApprovals: z
    .array(z.object({ role: z.enum(roles), command: commandSchema }))
    .default([]),
  verifiedCommandResults: z.array(verifiedCommandResultSchema).default([]),
  similarCommandRules: z.array(similarCommandRuleSchema).default([]),
  pendingRuntimeCommands: z
    .array(
      z
        .object({
          workflowId: z.string().uuid(),
          agentId: z.enum(roles),
          run: z.number().int().positive(),
          requestId: z.string().uuid(),
          command: commandSchema,
          purpose: z.string().max(500),
          mutationRisk: z
            .enum([
              "READ_ONLY",
              "GENERATED_OUTPUT",
              "DEPENDENCY_MUTATION",
              "SOURCE_MUTATION",
              "UNKNOWN",
            ])
            .optional(),
          mutationReason: z.string().max(500).optional(),
          mutationPackageManager: z
            .enum(["npm", "pnpm", "yarn", "bun", "composer"])
            .optional(),
          potentialRepositoryChanges: z.array(z.string().max(500)).optional(),
        })
        .strict(),
    )
    .default([]),
  runtimeFileApprovals: z
    .array(
      z
        .object({
          role: z.enum(roles),
          operation: z.enum(["read", "write"]),
          path: exactPath,
        })
        .strict(),
    )
    .default([]),
  workflowApprovedContractPaths: z
    .array(
      z
        .object({
          path: exactPath,
          operation: z.enum(["create", "modify", "delete"]),
          source: z
            .enum(["runtime_request", "repository_change_user_approval"])
            .optional(),
          authorizedFromAbsent: z.boolean().optional(),
        })
        .strict(),
    )
    .default([]),
  completedOneShotContractPaths: z.array(exactPath).default([]),
  pendingContractPaths: z
    .array(
      z
        .object({
          workflowId: z.string().uuid(),
          agentId: z.enum(roles),
          run: z.number().int().positive(),
          requestId: z.string().uuid(),
          path: exactPath,
          operation: z.enum(["create", "modify", "delete"]),
          reason: z.string().min(1).max(500),
          authorizedFromAbsent: z.boolean().optional(),
        })
        .strict(),
    )
    .default([]),
  pendingContractExtensions: z
    .array(
      z
        .object({
          workflowId: z.string().uuid(),
          requestId: z.string().uuid(),
          path: exactPath,
          operation: z.enum(["create", "modify", "delete"]),
          detectedPhase: z.enum([
            "CODE_REVIEW",
            "PENTEST",
            "SECURITY_REVIEW",
            "TEST",
            "COMMIT",
          ]),
        })
        .strict(),
    )
    .default([]),
  pendingRuntimeFiles: z
    .array(
      z
        .object({
          workflowId: z.string().uuid(),
          agentId: z.enum(roles),
          run: z.number().int().positive(),
          requestId: z.string().uuid(),
          operation: z.enum(["read", "write"]),
          path: exactPath,
        })
        .strict(),
    )
    .default([]),
  commandApprovalComplete: z.boolean().default(false),
  approvedDirtyPaths: z.array(exactPath).default([]),
  approvedSensitivePaths: z.array(z.string()).default([]),
  workflowApprovedCredentialFindings: z
    .array(credentialFindingApprovalSchema)
    .default([]),
  pendingCredentialFinding: credentialFindingIdentitySchema
    .extend({
      line: z.number().int().positive().optional(),
      excerpt: z.string().max(240).optional(),
    })
    .strict()
    .optional(),
  sensitiveApprovalContractHash: z.string().optional(),
  pendingApproval: approvalSchema.optional(),
  executions: z.array(executionIdentitySchema).default([]),
  inFlight: z
    .object({ phase: z.enum(phases), roles: z.array(z.enum(roles)) })
    .optional(),
  manualRetry: z
    .object({ agent: z.enum(roles), phase: z.enum(phases) })
    .optional(),
  interruptedMutationRecovery: z
    .object({
      agent: z.enum(roles),
      phase: z.enum(phases),
      attempt: z.number().int().positive(),
      reason: z.enum(["user_stop", "process_interrupted"]),
      hashes: z.record(z.string()),
      createdPaths: z.array(exactPath),
      discardablePaths: z.array(exactPath),
    })
    .optional(),
  blocker: z.string().optional(),
  blockerMeta: z
    .object({
      sourcePhase: z.enum(phases),
      sourceAgent: z.enum(roles),
      sourceAttempt: z.number().int().positive(),
      kind: z.literal("quality_gate_blocked"),
    })
    .optional(),
  gateHashes: z.record(z.string()).optional(),
  baselineRepositorySnapshot: repositorySnapshotSchema.optional(),
  gateRepositorySnapshot: repositorySnapshotSchema.optional(),
  commandMutationEvidence: z
    .array(
      z.object({
        executionId: z.string().uuid(),
        commandId: z.string(),
        executable: z.string(),
        args: z.array(z.string()),
        purpose: z.enum(["development", "test", "static", "pentest"]),
        agent: z.enum(roles),
        phase: z.enum(phases),
        attempt: z.number().int().positive(),
        risk: z.enum([
          "READ_ONLY",
          "GENERATED_OUTPUT",
          "DEPENDENCY_MUTATION",
          "SOURCE_MUTATION",
          "UNKNOWN",
        ]),
        beforeSnapshotId: z.string().regex(/^[a-f0-9]{64}$/),
        afterSnapshotId: z.string().regex(/^[a-f0-9]{64}$/),
        addedPaths: z.array(exactPath),
        modifiedPaths: z.array(exactPath),
        deletedPaths: z.array(exactPath),
        attribution: z.enum(["OBSERVED", "AMBIGUOUS"]),
        authorizedDependencyMutation: z.boolean().optional(),
        observedAt: z.string().datetime(),
      }),
    )
    .default([]),
  testMutationCycles: z.number().int().min(0).default(0),
  priorImplementation: z
    .object({
      attempt: z.number().int().positive().optional(),
      hashes: z.record(z.string()),
      createdPaths: z.array(z.string()),
      discardablePaths: z.array(exactPath).default([]),
    })
    .optional(),
  observedImplementorMutations: z
    .array(
      z
        .object({
          attempt: z.number().int().positive(),
          path: exactPath,
          identity: z.string(),
          kind: z.enum(["edit", "write", "delete"]),
        })
        .strict(),
    )
    .default([]),
  implementationStartHashes: z.record(z.string()).optional(),
  implementationBaselineContractHash: z.string().optional(),
  commitIntent: z
    .object({
      head: z.string().nullable(),
      files: z.array(z.string()),
      message: z.string(),
      hashes: z.record(z.string()),
      managedReportContent: z.string().optional(),
    })
    .optional(),
  commitSelection: z
    .object({
      workflowPaths: z.array(z.string()),
      excludedPaths: z.array(z.string()),
      commitPaths: z.array(z.string()),
      classifications: z.array(commitPathClassificationSchema).optional(),
      expectedHead: z.string().nullable().optional(),
      expectedRepositorySnapshotId: z.string().optional(),
      mode: z.enum(["FULL", "PARTIAL", "NONE"]).optional(),
      decision: z.enum(["COMMIT_ELIGIBLE", "LEAVE_UNCOMMITTED"]).optional(),
      decisionAt: z.string().datetime().optional(),
      validatedAt: z.string().optional(),
      completed: z.boolean().default(false),
    })
    .optional(),
  commit: z
    .object({
      hash: z.string(),
      files: z.array(z.string()),
      message: z.string().optional(),
    })
    .optional(),
  commitOutcome: z
    .object({
      status: z.enum(["FULL_COMMIT", "PARTIAL_COMMIT", "UNCOMMITTED"]),
      parentHead: z.string().nullable(),
      commitHash: z.string().optional(),
      committedPaths: z.array(exactPath),
      excludedPaths: z.array(
        z
          .object({
            path: exactPath,
            reason: commitEligibilitySchema,
            detail: z.string(),
            manualActionRequired: z.boolean(),
          })
          .strict(),
      ),
      decision: z.enum(["COMMIT_ELIGIBLE", "LEAVE_UNCOMMITTED"]),
      decidedAt: z.string().datetime(),
      completedAt: z.string().datetime(),
      qualityGateReferences: z.object({
        codeReview: z.boolean(),
        securityReview: z.boolean(),
        testing: z.boolean(),
        gateRepositorySnapshotId: z.string().optional(),
      }),
      remainingStatus: z.string(),
    })
    .strict()
    .optional(),
  reportFailure: z.string().optional(),
  reportInput: z.unknown().optional(),
});
export type WorkflowState = z.infer<typeof stateSchema>;
function migrateState(value: unknown): unknown {
  if (value && typeof value === "object") {
    const old = value as Record<string, any>;
    if (
      (old.version === 1 || old.version === 2 || old.version === 3) &&
      old.config?.agents &&
      !old.config.agents.reporter
    )
      value = {
        ...old,
        config: {
          ...old.config,
          agents: {
            ...old.config.agents,
            reporter: {
              role: "reporter",
              prompt: "agents/reporter.md",
              provider: old.config.agents.orchestrator.provider,
              model: old.config.agents.orchestrator.model,
              temperature: 0.1,
              thinking: "off",
              timeoutMs: 600000,
            },
          },
        },
      };
  }
  if (!value || typeof value !== "object") return value;
  const obsolete = value as Record<string, any>;
  if (
    obsolete.pendingApproval?.kind === "implementationScope" ||
    obsolete.scopeApprovalRequest ||
    obsolete.scopeApprovals
  ) {
    const migrated = { ...obsolete };
    const originalTaskHash = createHash("sha256")
      .update(obsolete.originalTask ?? obsolete.task)
      .digest("hex");
    const contractHash = (contract: unknown) =>
      createHash("sha256").update(JSON.stringify(contract)).digest("hex");
    const history = [...(obsolete.history ?? [])];
    for (const approval of obsolete.scopeApprovals ?? []) {
      if (
        approval.originalTaskHash !== originalTaskHash ||
        approval.contractHash !== contractHash(approval.contract)
      )
        throw new Error("Implementation scope approval integrity mismatch");
      history.push({
        at: approval.approvedAt,
        phase: obsolete.phase,
        event: "legacy_contract_approval_archived",
        detail: JSON.stringify(approval),
      });
    }
    if (obsolete.pendingApproval?.kind === "implementationScope") {
      if (
        obsolete.phase !== "WAITING_USER" ||
        obsolete.resumePhase !== "IMPLEMENT" ||
        obsolete.scopeApprovalRequest?.originalTaskHash !== originalTaskHash ||
        obsolete.scopeApprovalRequest?.contractHash !==
          contractHash(contractSchema.parse(obsolete.results?.reviewer))
      )
        throw new Error(
          "Obsolete Contract approval has inconsistent recovery state",
        );
      migrated.phase = "IMPLEMENT";
      delete migrated.pendingApproval;
      delete migrated.resumePhase;
      history.push({
        at: new Date().toISOString(),
        phase: "IMPLEMENT",
        event: "legacy_contract_approval_removed",
        detail:
          "Resume through normal implementation permissions and repository integrity checks",
      });
    }
    delete migrated.scopeApprovalRequest;
    delete migrated.scopeApprovals;
    migrated.history = history;
    value = migrated;
  }
  const selection = (value as Record<string, any>).commitSelection;
  if (selection && !Array.isArray(selection.workflowPaths))
    value = {
      ...(value as Record<string, unknown>),
      commitSelection: {
        workflowPaths: selection.requestedPaths ?? [],
        excludedPaths: selection.excludedPaths ?? [],
        commitPaths: selection.commitFiles ?? [],
        completed: selection.completed ?? false,
      },
    };
  // Earlier runtime grants had category scope, and old similarity rules allowed
  // arbitrary suffixes. Their requesting role cannot be recovered safely.
  const legacy = value as Record<string, any>;
  const revokedIds = new Set<string>(legacy.runtimeApprovedCommandIds ?? []);
  const revokedRules = (legacy.similarCommandRules ?? []).filter(
    (rule: any) => rule.allowRemainingArgs || !rule.role,
  );
  if (revokedIds.size || revokedRules.length) {
    value = {
      ...legacy,
      approvedCommands: (legacy.approvedCommands ?? []).filter(
        (command: any) => !revokedIds.has(command.id),
      ),
      runtimeApprovedCommandIds: [],
      similarCommandRules: (legacy.similarCommandRules ?? []).filter(
        (rule: any) => !rule.allowRemainingArgs && rule.role,
      ),
      history: [
        ...(legacy.history ?? []),
        {
          at: new Date().toISOString(),
          phase: legacy.phase,
          event: "legacy_runtime_approvals_revoked",
          detail: `${revokedIds.size} exact and ${revokedRules.length} similar grants require reapproval`,
        },
      ],
    };
  }
  const versioned = value as Record<string, unknown>;
  if (versioned.version === 2) return { ...versioned, version: 3 };
  if (versioned.version !== 1) return value;
  const old = value as Record<string, unknown>;
  const results = { ...((old.results ?? {}) as Record<string, unknown>) };
  for (const key of ["reviewer", "previous_reviewer"]) {
    const contract = results[key];
    if (!contract || typeof contract !== "object") continue;
    const raw = contract as Record<string, unknown>;
    if (!Array.isArray(raw.requiredTests)) continue;
    results[key] = {
      ...raw,
      requiredTests: raw.requiredTests.map((test) =>
        typeof test === "string"
          ? { description: test, action: "existing" }
          : test,
      ),
    };
  }
  return { ...old, version: 3, results };
}
export function validateState(value: unknown): WorkflowState {
  const state = stateSchema.parse(migrateState(value));
  state.originalTask ??= state.task;
  const taskHash = createHash("sha256")
    .update(state.originalTask)
    .digest("hex");
  if (state.originalTaskHash && state.originalTaskHash !== taskHash)
    throw new Error("Original task boundary integrity mismatch");
  state.originalTaskHash ??= taskHash;
  const executionIds = new Set<string>();
  const executionAttempts = new Set<string>();
  for (const execution of state.executions) {
    const key = `${execution.agent}:${execution.attempt}`;
    if (
      execution.workflowId !== state.id ||
      executionIds.has(execution.id) ||
      executionAttempts.has(key)
    )
      throw new Error(
        "Execution reservation has duplicate or mismatched workflow/attempt identity",
      );
    executionIds.add(execution.id);
    executionAttempts.add(key);
    const children = new Set(execution.children.map((child) => child.id));
    if (children.size !== execution.children.length)
      throw new Error("Duplicate child execution identity");
  }
  for (const mutation of state.observedImplementorMutations)
    if (policyPath(mutation.path) !== mutation.identity)
      throw new Error(
        "Observed Implementor mutation has invalid path identity",
      );
  // Version 3 predates explicit Pentest completion. Legacy empty findings
  // cannot be promoted to PASS on reload.
  const oldPentest = state.results.pentester as
    Record<string, unknown> | undefined;
  if (oldPentest && !oldPentest.status) {
    if (Array.isArray(oldPentest.findings) && oldPentest.findings.length) {
      state.results.pentester = pentestSchema.parse({
        ...oldPentest,
        status: "FINDINGS",
      });
    } else {
      state.results.pentester = pentestSchema.parse({
        ...oldPentest,
        status: "BLOCKED",
        blocker: {
          code: "LEGACY_PENTEST_REQUIRES_RERUN",
          message:
            "Legacy Pentest result has no completion status; rerun required.",
          remediation: "Use /team-retry pentester.",
        },
      });
      if (
        [
          "PENTEST",
          "SECURITY_REVIEW",
          "TEST",
          "COMMIT",
          "REPORT",
          "DONE",
        ].includes(state.phase)
      ) {
        state.pentestCycle = Math.max(0, state.pentestCycle - 1);
        state.phase = "PENTEST";
        block(
          state,
          "Pentest blocked: Legacy Pentest result has no completion status; rerun required.",
        );
        for (const role of [
          "securityReviewer",
          "tester",
          "commitAgent",
          "reporter",
        ])
          delete state.results[role];
      }
    }
  }
  for (const command of state.approvedCommands)
    if (
      !state.runtimeApprovedCommandIds.includes(command.id) &&
      !state.discoveredCommands.some(
        (c) => JSON.stringify(c.command) === JSON.stringify(command),
      )
    )
      throw new Error("Approved command is not an exact discovered command");
  for (const id of state.runtimeApprovedCommandIds)
    if (
      !state.approvedCommands.some(
        (command) => command.id === id && detectedCommandId(command) === id,
      )
    )
      throw new Error(
        "Runtime command approval has no matching deterministic command",
      );
  for (const approval of state.runtimeCommandApprovals) {
    const command = approval.command;
    const expected = normalizedRuntimeCommand(
      {
        executable: command.executable,
        args: command.args,
        purpose: "Persisted runtime approval",
        category: command.purpose,
      },
      approval.role,
    ).command;
    if (command.id !== expected.id)
      throw new Error("Runtime role approval identity mismatch");
  }
  for (const result of state.verifiedCommandResults)
    if (
      result.commandIdentity !==
      JSON.stringify([result.command.executable, result.command.args])
    )
      throw new Error("Verified command result identity mismatch");
  for (const rule of state.similarCommandRules)
    normalizedRuntimeCommand(
      {
        executable: rule.executable,
        args: rule.argsPrefix,
        purpose: "Persisted similar approval",
        category: rule.category,
      },
      rule.role,
    );
  for (const pending of state.pendingRuntimeCommands)
    if (
      pending.workflowId !== state.id ||
      pending.command.id !== detectedCommandId(pending.command)
    )
      throw new Error("Pending command approval identity mismatch");
  for (const pending of state.pendingRuntimeFiles)
    if (
      pending.workflowId !== state.id ||
      policyPath(pending.path) !== pending.path
    )
      throw new Error("Pending file approval identity mismatch");
  for (const approval of state.runtimeFileApprovals)
    if (policyPath(approval.path) !== approval.path)
      throw new Error("Runtime file approval identity mismatch");
  for (const pending of state.pendingContractPaths)
    if (
      pending.workflowId !== state.id ||
      normalizedRepositoryPath(pending.path) !== pending.path
    )
      throw new Error("Pending contract path identity mismatch");
  for (const approval of state.workflowApprovedContractPaths)
    policyPath(approval.path);
  for (const pending of state.pendingContractExtensions)
    if (pending.workflowId !== state.id)
      throw new Error("Pending contract extension identity mismatch");
  const pendingExtensionIdentities = new Set<string>();
  for (const pending of state.pendingContractExtensions) {
    const identity = `${pending.operation}:${policyPath(pending.path)}`;
    if (pendingExtensionIdentities.has(identity))
      throw new Error("Duplicate pending contract extension");
    pendingExtensionIdentities.add(identity);
  }
  const extensionIdentities = new Set<string>();
  for (const approval of state.workflowApprovedContractPaths) {
    const identity = `${approval.operation}:${policyPath(approval.path)}`;
    if (extensionIdentities.has(identity))
      throw new Error("Duplicate contract path approval");
    extensionIdentities.add(identity);
  }
  const credentialApprovalIdentities = new Set<string>();
  for (const approval of state.workflowApprovedCredentialFindings) {
    let identity: string;
    if (!("scope" in approval) || approval.scope === "workflow_exact_finding")
      identity = JSON.stringify([
        "workflow_exact_finding",
        approval.scanner,
        approval.ruleId,
        approval.path,
        approval.fileSha256,
        approval.findingFingerprint,
      ]);
    else if (approval.scope === "workflow_file_finding_type")
      identity = JSON.stringify([
        approval.scope,
        approval.scanner,
        approval.ruleId,
        approval.path,
      ]);
    else
      identity = JSON.stringify([
        approval.scope,
        approval.scanner,
        approval.ruleId,
      ]);
    if (credentialApprovalIdentities.has(identity))
      throw new Error("Duplicate credential finding approval");
    credentialApprovalIdentities.add(identity);
  }
  for (const path of state.completedOneShotContractPaths)
    if (normalizedRepositoryPath(path) !== path)
      throw new Error("One-shot contract mutation identity mismatch");
  for (const path of state.approvedDirtyPaths)
    if (!state.baseline.dirtyPaths.includes(path))
      throw new Error("Approved dirty path is not in the baseline");
  for (const [key, result] of Object.entries(state.results))
    if ((roles as readonly string[]).includes(key))
      key === "tester"
        ? persistedTestSchema.parse(result)
        : parseResult(
            key as Role,
            key === "commitAgent" && result && typeof result === "object"
              ? { message: (result as Record<string, unknown>).message }
              : result,
          );
  return state;
}
export function newState(
  cwd: string,
  task: string,
  config: TeamConfig,
  baseline: z.infer<typeof baselineSchema>,
): WorkflowState {
  return {
    version: 3,
    id: randomUUID(),
    cwd,
    task,
    originalTask: task,
    originalTaskHash: createHash("sha256").update(task).digest("hex"),
    securityFindingHistory: [],
    acceptedSecurityRisks: [],
    requirements: [],
    phase: "ORCHESTRATE",
    config,
    fullCycle: 1,
    executions: [],
    localFixCycle: 0,
    pentestCycle: 0,
    agentFailures: 0,
    questionCount: 0,
    researchClarificationCount: 0,
    results: {},
    baseline,
    history: [],
    answers: [],
    discoveredCommands: [],
    approvedCommands: [],
    runtimeApprovedCommandIds: [],
    runtimeCommandApprovals: [],
    verifiedCommandResults: [],
    similarCommandRules: [],
    pendingRuntimeCommands: [],
    runtimeFileApprovals: [],
    pendingRuntimeFiles: [],
    workflowApprovedContractPaths: [],
    completedOneShotContractPaths: [],
    pendingContractPaths: [],
    pendingContractExtensions: [],
    approvedDirtyPaths: [],
    approvedSensitivePaths: [],
    workflowApprovedCredentialFindings: [],
    commandApprovalComplete: false,
    testMutationCycles: 0,
    observedImplementorMutations: [],
    commandMutationEvidence: [],
  };
}
export function record(
  state: WorkflowState,
  event: string,
  detail = "",
  meta?: WorkflowState["history"][number]["meta"],
  instruction?: WorkflowState["history"][number]["instruction"],
) {
  const persistedMeta = meta
    ? {
        ...meta,
        ...(meta.timeoutMs === undefined || meta.timeoutMs === null
          ? {}
          : {
              timeoutMs: toPersistedDurationMs(
                meta.timeoutMs,
                "history.meta.timeoutMs",
              ),
            }),
        ...(meta.durationMs === undefined
          ? {}
          : {
              durationMs: toPersistedDurationMs(
                meta.durationMs,
                "history.meta.durationMs",
              ),
            }),
        ...(meta.finalError?.requestDurationMs === undefined
          ? {}
          : {
              finalError: {
                ...meta.finalError,
                requestDurationMs: toPersistedDurationMs(
                  meta.finalError.requestDurationMs,
                  "history.meta.finalError.requestDurationMs",
                ),
              },
            }),
      }
    : undefined;
  state.history.push({
    at: new Date().toISOString(),
    phase: state.phase,
    event,
    detail: redactVisibleText(detail).slice(0, 4000),
    ...(persistedMeta ? { meta: redactStructured(persistedMeta) } : {}),
    ...(instruction ? { instruction } : {}),
  });
}

/** Convert a high-resolution runtime duration to the persisted millisecond contract. */
export function toPersistedDurationMs(value: unknown, field = "durationMs") {
  if (typeof value !== "number")
    throw new TypeError(`${field} must be a number`);
  if (!Number.isFinite(value)) throw new TypeError(`${field} must be finite`);
  if (value < 0) throw new RangeError(`${field} must not be negative`);
  const rounded = Math.round(value);
  if (!Number.isSafeInteger(rounded))
    throw new RangeError(`${field} exceeds the safe integer range`);
  return rounded;
}
export function block(
  state: WorkflowState,
  reason: string,
  provenance?: WorkflowState["blockerMeta"],
) {
  record(state, "blocked", reason);
  state.phase = "BLOCKED";
  state.blocker = redactVisibleText(reason).slice(0, 4000);
  if (provenance) state.blockerMeta = provenance;
  else delete state.blockerMeta;
}

/** Sanitize free text before each new state write; operational argv stays intact. */
export function sanitizeWorkflowStateText(state: WorkflowState): void {
  // Preserve projectInstructions.content exactly for later agent attempts.
  // Only diagnostic copies of that content are redacted.
  state.task = redactVisibleText(state.task);
  state.requirements = state.requirements.map(redactVisibleText);
  // Security Reviewer's result is the exact subject of a user risk decision.
  // Keep it intact in private workflow state; diagnostic copies remain redacted.
  for (const [key, result] of Object.entries(state.results)) {
    if (key === "securityReviewer") continue;
    (state.results as Record<string, unknown>)[key] =
      typeof result === "string"
        ? redactVisibleText(result)
        : redactStructuredInPlace(result);
  }
  redactStructuredInPlace(state.answers);
  redactStructuredInPlace(state.history);
  if (state.blocker) state.blocker = redactVisibleText(state.blocker);
  if (state.reportFailure)
    state.reportFailure = redactVisibleText(state.reportFailure);
  if (state.reportInput)
    state.reportInput = redactStructured(state.reportInput);
  if (state.pendingQuestion)
    state.pendingQuestion = redactStructured(state.pendingQuestion);
  if (state.pendingResearchQuestions)
    state.pendingResearchQuestions =
      state.pendingResearchQuestions.map(redactVisibleText);
  if (state.pendingApproval)
    state.pendingApproval = redactStructured(state.pendingApproval);
  if (state.pentestUnavailabilityReview)
    state.pentestUnavailabilityReview = redactStructured(
      state.pentestUnavailabilityReview,
    );
  if (state.pendingCredentialFinding?.excerpt)
    state.pendingCredentialFinding.excerpt = redactVisibleText(
      state.pendingCredentialFinding.excerpt,
    ).slice(0, 240);
  state.pendingRuntimeCommands = state.pendingRuntimeCommands.map((entry) => ({
    ...entry,
    purpose: redactVisibleText(entry.purpose),
  }));
  state.baseline.diff = "";
  state.baseline.cachedDiff = "";
}
