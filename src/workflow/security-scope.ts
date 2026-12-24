import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { contractIdentity, workflowScopePaths } from "../agents/permissions.ts";
import { policyPath } from "../agents/path-policy.ts";
import { baselineFileHash, baselineFileContent, hashes } from "./git.ts";
import { record, type WorkflowState } from "./state.ts";

export type SecurityFinding = NonNullable<
  WorkflowState["results"]["securityReviewer"]
>["findings"][number];
export const digest = (content: string | Buffer) =>
  createHash("sha256").update(content).digest("hex");
export function securityFindings(s: WorkflowState): SecurityFinding[] {
  const review = s.results.securityReviewer;
  return review
    ? [...review.findings, ...(review.additionalFindings ?? [])]
    : [];
}
export function findingOrigin(s: WorkflowState, f: SecurityFinding) {
  return s.results.pentester?.findings.find((p) => p.id === f.id) ?? f.details;
}
export function findingIdentity(s: WorkflowState, f: SecurityFinding) {
  const origin = findingOrigin(s, f);
  return (
    origin?.stableId ??
    digest(
      JSON.stringify(
        origin
          ? [
              origin.category.trim().toLowerCase(),
              origin.affectedComponent.trim().toLowerCase(),
              origin.title.trim().toLowerCase(),
            ]
          : [f.id],
      ),
    )
  );
}
export function findingEvidenceHash(f: SecurityFinding, s?: WorkflowState) {
  const origin = s ? findingOrigin(s, f) : f.details;
  return digest(
    JSON.stringify([
      f.evidence,
      f.attribution,
      f.attributionEvidence,
      origin?.severity,
      origin?.impact,
    ]),
  );
}
export function acceptedSecurityFinding(s: WorkflowState, f: SecurityFinding) {
  return s.acceptedSecurityRisks.some(
    (a) =>
      a.identity === findingIdentity(s, f) &&
      a.evidenceHash === findingEvidenceHash(f, s),
  );
}
export function recordSecurityHistory(s: WorkflowState) {
  const attempt = s.history.findLast(
    (e) =>
      e.event === "agent_attempt_started" &&
      e.meta?.agent === "securityReviewer",
  )?.meta?.attempt;
  for (const f of securityFindings(s)) {
    const identity = findingIdentity(s, f),
      evidenceHash = findingEvidenceHash(f, s);
    const status = acceptedSecurityFinding(s, f)
      ? "ACCEPTED_RISK"
      : ["FALSE_POSITIVE", "ENVIRONMENT_ARTIFACT"].includes(f.classification)
        ? "RESOLVED"
        : "OPEN";
    if (
      !s.securityFindingHistory.some(
        (h) =>
          h.identity === identity &&
          h.evidenceHash === evidenceHash &&
          h.status === status &&
          h.reviewAttempt === attempt,
      )
    )
      s.securityFindingHistory.push({
        identity,
        evidenceHash,
        status,
        finding: structuredClone({ ...f, details: findingOrigin(s, f) }),
        at: new Date().toISOString(),
        reviewAttempt: attempt,
      });
  }
}
export function recordHistoricalStatusUpdates(s: WorkflowState) {
  for (const update of s.results.securityReviewer?.historicalUpdates ?? []) {
    const prior = s.securityFindingHistory.findLast(
      (h) => h.finding.id === update.id,
    );
    if (!prior) continue;
    if (
      update.status === "ACCEPTED_RISK" &&
      !acceptedSecurityFinding(s, prior.finding)
    )
      throw new Error(
        "Historical risk acceptance requires an existing explicit user decision",
      );
    const evidenceHash = digest(JSON.stringify([prior.identity, update]));
    if (
      !s.securityFindingHistory.some(
        (h) => h.identity === prior.identity && h.evidenceHash === evidenceHash,
      )
    )
      s.securityFindingHistory.push({
        ...prior,
        evidenceHash,
        status: update.status,
        finding: prior.finding,
        statusEvidence: update.evidence,
        at: new Date().toISOString(),
      });
  }
}
export function rememberAcceptedSecurityRisks(s: WorkflowState) {
  for (const f of securityFindings(s).filter(
    (f) => f.classification === "ACCEPTED_RISK",
  ))
    if (!acceptedSecurityFinding(s, f))
      s.acceptedSecurityRisks.push({
        identity: findingIdentity(s, f),
        evidenceHash: findingEvidenceHash(f, s),
        acceptedAt: new Date().toISOString(),
      });
  recordSecurityHistory(s);
}
export function assertAdditionalFindingSet(
  s: WorkflowState,
  review = s.results.securityReviewer,
) {
  if (!review) throw new Error("Missing Security Reviewer result");
  const historical = new Set([
    ...s.securityFindingHistory.map((h) => h.finding.id),
    ...(s.results.previous_securityReviewer?.findings ?? []).map((f) => f.id),
    ...(s.results.previous_pentester?.findings ?? []).map((f) => f.id),
  ]);
  const updates = new Set<string>();
  for (const update of review.historicalUpdates ?? []) {
    if (!historical.has(update.id) || updates.has(update.id))
      throw new Error(
        "historicalUpdates must reference distinct known historical findings. Preserve independently discovered new findings in additionalFindings with full details.",
      );
    updates.add(update.id);
  }
  const ids = new Set(review.findings.map((f) => f.id));
  for (const finding of review.additionalFindings ?? []) {
    if (ids.has(finding.id) || finding.details.id !== finding.id)
      throw new Error(
        "Additional Security Reviewer finding has a duplicate or mismatched ID",
      );
    ids.add(finding.id);
  }
}
export function scopeApproved(s: WorkflowState) {
  const contract = s.results.reviewer;
  return (
    !!contract &&
    s.scopeApprovals.some(
      (a) =>
        a.contractHash === contractIdentity(contract) &&
        a.originalTaskHash === digest(s.originalTask ?? s.task),
    )
  );
}
export function assertCurrentFindingSet(
  s: WorkflowState,
  findings: { id: string }[],
) {
  const ids = findings.map((f) => f.id).sort();
  if (new Set(ids).size !== ids.length)
    throw new Error("Security review contains duplicate current finding IDs");
  if (s.config.qualityGates.pentest.enabled) {
    const expected = s.results.pentester?.findings.map((f) => f.id).sort();
    if (
      !expected ||
      new Set(expected).size !== expected.length ||
      JSON.stringify(ids) !== JSON.stringify(expected)
    )
      throw new Error(
        `Security review must classify every current pentest finding exactly once. Current IDs: ${JSON.stringify(expected ?? [])}. Historical findings belong only in historicalUpdates; preserve every new finding.`,
      );
  }
}
export function securityDisposition(f: SecurityFinding) {
  if (!["CONFIRMED", "ACCEPTED_RISK"].includes(f.classification))
    return "dismissed";
  if (
    !f.attribution ||
    f.attribution === "UNDETERMINED" ||
    !f.attributionEvidence
  )
    return "review";
  if (f.attribution === "PRE_EXISTING_UNRELATED") return "document";
  return "remediate";
}
/** Check claimed comparisons against actual baseline blobs and current file contents.
 * Causality remains a review judgment; an unverified comparison never waives a gate.
 */
export async function validateSecurityAttribution(s: WorkflowState) {
  const review = s.results.securityReviewer;
  if (!review) throw new Error("Missing Security Reviewer result");
  assertCurrentFindingSet(s, review.findings);
  assertAdditionalFindingSet(s, review);
  const scope = new Set(workflowScopePaths(s).map(policyPath));
  for (const f of securityFindings(s)) {
    const disposition = securityDisposition(f);
    if (disposition === "dismissed" || disposition === "review") continue;
    if (
      disposition === "remediate" &&
      f.classification === "CONFIRMED" &&
      s.securityFindingHistory.some(
        (h) =>
          h.status === "RESOLVED" &&
          h.identity === findingIdentity(s, f) &&
          h.evidenceHash === findingEvidenceHash(f, s),
      )
    ) {
      f.attribution = "UNDETERMINED";
      record(s, "security_resolution_requires_new_evidence", f.id);
      continue;
    }
    const evidence = f.attributionEvidence!;
    if (evidence.baselineHead !== s.baseline.head)
      throw new Error(
        `Finding ${f.id}: attribution baseline does not match workflow baseline`,
      );
    let changed = false;
    for (const path of evidence.paths) {
      const identity = policyPath(path.path);
      if (s.baseline.dirtyPaths.some((p) => policyPath(p) === identity))
        throw new Error(
          `Finding ${f.id}: dirty baseline cannot establish attribution for ${path.path}`,
        );
      const before = await baselineFileHash(s.cwd, s.baseline.head, path.path);
      const current = (await hashes(s.cwd, [path.path]))[path.path];
      if (before !== path.baselineHash || current !== path.currentHash)
        throw new Error(
          `Finding ${f.id}: attribution content comparison is stale or unsupported`,
        );
      if (
        before !== current &&
        scope.has(identity) &&
        path.path !== "FINDINGS.md"
      )
        changed = true;
      if (disposition === "document" && before !== current) {
        const region = path.unchangedRegion;
        const original = await baselineFileContent(
          s.cwd,
          s.baseline.head,
          path.path,
        );
        const updated =
          current === "DELETED"
            ? undefined
            : await readFile(join(s.cwd, path.path));
        if (
          !region ||
          !original ||
          !updated ||
          region.baselineEnd <= region.baselineStart ||
          region.currentEnd <= region.currentStart ||
          region.baselineEnd > original.length ||
          region.currentEnd > updated.length ||
          digest(
            original.subarray(region.baselineStart, region.baselineEnd),
          ) !== region.hash ||
          digest(updated.subarray(region.currentStart, region.currentEnd)) !==
            region.hash
        )
          throw new Error(
            `Finding ${f.id}: changed module requires a verified unchanged vulnerable execution region and attribution review`,
          );
      }
    }
    if (disposition === "remediate" && !changed)
      throw new Error(
        `Finding ${f.id}: no changed authorized execution path supports causality`,
      );
    if (
      disposition === "remediate" &&
      f.route === "FIX_DESIGN" &&
      !evidence.designReason
    )
      throw new Error(
        `Finding ${f.id}: FIX_DESIGN requires evidence explaining why a local correction is insufficient`,
      );
  }
}
