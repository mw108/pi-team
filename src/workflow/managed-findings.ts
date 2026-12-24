import {
  securityFindings,
  acceptedSecurityFinding,
  findingOrigin,
  findingIdentity,
  digest,
  securityDisposition,
  validateSecurityAttribution,
} from "./security-scope.ts";
import { readFile, open, rename, unlink, lstat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { assertWithin } from "../agents/permissions.ts";
import { redactVisibleText } from "../agents/redaction.ts";
import {
  gateSnapshot,
  hashes,
  repositorySnapshot,
  baselineFileContent,
} from "./git.ts";

import { record, type WorkflowState } from "./state.ts";

const path = "FINDINGS.md";
const quote = (value: string) =>
  redactVisibleText(value)
    .replaceAll("<!--", "&lt;!--")
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");
function decodeReport(bytes: Buffer) {
  const text = bytes.toString("utf8");
  if (!Buffer.from(text).equals(bytes))
    throw new Error(
      "FINDINGS.md contains invalid UTF-8; preserve and reconcile it manually",
    );
  return text;
}
async function baselineReport(s: WorkflowState) {
  const bytes = await baselineFileContent(s.cwd, s.baseline.head, path);
  return bytes === undefined ? "" : decodeReport(bytes);
}
async function content(s: WorkflowState) {
  await assertWithin(s.cwd, path);
  try {
    if (!(await lstat(join(s.cwd, path))).isFile())
      throw new Error("FINDINGS.md must be a regular file");
    return decodeReport(await readFile(join(s.cwd, path)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
export async function verifyManagedFindings(s: WorkflowState) {
  const managed = s.managedFindings;
  if (!managed) return;
  if (!managed.transitions.length)
    throw new Error(
      "Managed FINDINGS.md has no host repository transition provenance",
    );
  for (const transition of managed.transitions) {
    for (const snapshot of [transition.before, transition.after]) {
      if (
        digest(
          JSON.stringify({ head: snapshot.head, entries: snapshot.entries }),
        ) !== snapshot.id
      )
        throw new Error("Managed finding snapshot provenance is invalid");
    }
    if (
      transition.before.head !== transition.after.head ||
      JSON.stringify(
        transition.before.entries.filter((e) => e.path !== path),
      ) !==
        JSON.stringify(transition.after.entries.filter((e) => e.path !== path))
    )
      throw new Error(
        "Managed finding transition contains unrelated repository mutations",
      );
  }
  const last = managed.transitions.at(-1)!;
  if (
    !last.after.entries.some(
      (e) => e.path === path && e.hash === managed.contentHash,
    ) ||
    !s.history.some((event) => {
      if (event.event !== "finding_persistence_completed") return false;
      try {
        const evidence = JSON.parse(event.detail);
        return (
          evidence.path === path &&
          evidence.before === last.before.id &&
          evidence.after === last.after.id &&
          evidence.contentHash === managed.contentHash
        );
      } catch {
        return false;
      }
    })
  )
    throw new Error("Managed FINDINGS.md lacks matching host audit evidence");
  if ((await hashes(s.cwd, [path]))[path] !== managed.contentHash)
    throw new Error(
      "Managed FINDINGS.md changed externally; repository integrity review required",
    );
}
/** Caller holds the existing repository/workflow lock. Intent is durable before rename.
 * Historical gate snapshots are retained in the transition; only the verified next
 * repository state advances. Recovery accepts exactly the before or expected after bytes.
 */
export async function persistManagedFindings(
  s: WorkflowState,
  save: () => Promise<void>,
  assertLock: () => Promise<void>,
) {
  await assertLock();
  if (!s.findingWriteIntent) {
    await verifyManagedFindings(s);
    await validateSecurityAttribution(s);
    const before = await repositorySnapshot(s.cwd);
    if (s.gateRepositorySnapshot && s.gateRepositorySnapshot.id !== before.id)
      throw new Error("Repository changed before finding persistence");
    const reportBeforeHash = (await hashes(s.cwd, [path]))[path];
    const old = await content(s);
    if (
      (reportBeforeHash === "DELETED" && old !== "") ||
      (reportBeforeHash !== "DELETED" && digest(old) !== reportBeforeHash)
    )
      throw new Error(
        "FINDINGS.md changed while reading finding persistence input",
      );
    let next = old;
    const ids = [...(s.managedFindings?.ids ?? [])];
    for (const f of securityFindings(s)) {
      if (securityDisposition(f) !== "document") continue;
      const origin = findingOrigin(s, f);
      if (!origin)
        throw new Error(
          "Recordable finding requires originating Pentest evidence",
        );
      const stable = digest(findingIdentity(s, f));
      const observation = digest(
        JSON.stringify([
          stable,
          s.id,
          f.evidence,
          f.attributionEvidence,
          { ...origin, id: undefined },
        ]),
      );
      const marker = `<!-- pi-team-finding:${observation} -->`;
      if (!ids.includes(observation)) ids.push(observation);
      if (next.includes(marker)) continue;
      const existing = next.includes(`<!-- pi-team-identity:${stable} -->`);
      if (!next)
        next =
          "# Security findings\n\nConfirmed findings outside the authorized implementation scope.\n";
      next += `\n${marker}\n<!-- pi-team-identity:${stable} -->\n## ${existing ? "Observation" : "Finding"} SEC-${stable}\n\n`;
      const fields: Record<string, string> = {
        "Discovery date": new Date().toISOString().slice(0, 10),
        Workflow: s.id,
        Title: origin.title,
        Severity: origin.severity,
        "Affected component": origin.affectedComponent,
        Evidence: `${origin.evidence}\n${f.evidence}\n${f.attributionEvidence!.comparison}`,
        Reproduction: origin.reproductionSteps.join("\n"),
        Attribution: "PRE_EXISTING_UNRELATED",
        "Outside task because": f.attributionEvidence!.scopeReason,
        "Recommended future remediation": origin.suggestedFix,
        Status: acceptedSecurityFinding(s, f) ? "ACCEPTED_RISK" : "OPEN",
        Origin: `Pentest ${origin.id}; Security Review ${f.id}; workflow ${s.id}`,
      };
      for (const [label, value] of Object.entries(fields))
        next += `**${label}**\n\n${quote(value)}\n\n`;
    }
    for (const update of s.results.securityReviewer?.historicalUpdates ?? []) {
      const history = s.securityFindingHistory.findLast(
        (h) => h.finding.id === update.id,
      );
      if (!history || history.finding.attribution !== "PRE_EXISTING_UNRELATED")
        continue;
      if (
        update.status === "ACCEPTED_RISK" &&
        !acceptedSecurityFinding(s, history.finding)
      )
        throw new Error("Historical acceptance lacks explicit user approval");
      const marker = `<!-- pi-team-status:${digest(JSON.stringify([history.identity, update]))} -->`;
      if (next.includes(marker)) continue;
      if (!next) next = "# Security findings\n";
      next += `\n${marker}\n## Status update SEC-${digest(history.identity)}\n\n${quote(`Workflow: ${s.id}\nFinding: ${update.id}\nStatus: ${update.status}\nEvidence: ${update.evidence}`)}\n`;
    }
    if (next === old) return;
    s.findingWriteIntent = {
      before,
      beforeHash: reportBeforeHash,
      commitContent:
        s.managedFindings?.commitContent !== undefined
          ? s.managedFindings.commitContent + next.slice(old.length)
          : (await baselineReport(s)) + next.slice(old.length),
      content: next,
      contentHash: digest(next),
      ids,
      gateHashes: s.gateHashes,
    };
    record(
      s,
      "finding_persistence_prepared",
      JSON.stringify({
        path,
        before: before.id,
        contentHash: digest(next),
        ids,
      }),
    );
    await save();
  }
  const intent = s.findingWriteIntent;
  if (digest(intent.content) !== intent.contentHash)
    throw new Error("Invalid finding write intent");
  const currentHash = (await hashes(s.cwd, [path]))[path];
  const current = await repositorySnapshot(s.cwd);
  if (currentHash === intent.beforeHash) {
    if (current.id !== intent.before.id)
      throw new Error("Repository changed during finding persistence");
    await assertWithin(s.cwd, path);
    const temp = join(s.cwd, `.pi/team/findings-${randomUUID()}.tmp`);
    try {
      const file = await open(temp, "wx", 0o600);
      try {
        await file.writeFile(intent.content);
        await file.sync();
      } finally {
        await file.close();
      }
      await assertLock();
      if (
        (await repositorySnapshot(s.cwd)).id !== intent.before.id ||
        (await hashes(s.cwd, [path]))[path] !== intent.beforeHash
      )
        throw new Error("Repository changed before finding write");
      await rename(temp, join(s.cwd, path));
      if (process.platform !== "win32") {
        const directory = await open(s.cwd, "r");
        try {
          await directory.sync();
        } finally {
          await directory.close();
        }
      }
    } finally {
      await unlink(temp).catch(() => {});
    }
  } else if (currentHash !== intent.contentHash)
    throw new Error("FINDINGS.md conflicts with durable finding write intent");
  await assertLock();
  const after = await repositorySnapshot(s.cwd);
  // Only this one exact path may differ, including on crash recovery.
  const withoutReport = (entries: typeof after.entries) =>
    entries.filter((e) => e.path !== path);
  if (
    after.head !== intent.before.head ||
    JSON.stringify(withoutReport(after.entries)) !==
      JSON.stringify(withoutReport(intent.before.entries)) ||
    !after.entries.some((e) => e.path === path && e.hash === intent.contentHash)
  )
    throw new Error(
      "Finding persistence changed unexpected repository state or report is ignored",
    );
  if ((await hashes(s.cwd, [path]))[path] !== intent.contentHash)
    throw new Error("FINDINGS.md changed after persistence");
  const transition = {
    before: intent.before,
    after,
    at: new Date().toISOString(),
  };
  s.managedFindings = {
    contentHash: intent.contentHash,
    commitContent: intent.commitContent,
    ids: intent.ids,
    transitions: [...(s.managedFindings?.transitions ?? []), transition],
  };
  if (s.gateRepositorySnapshot) {
    if (s.gateRepositorySnapshot.id !== intent.before.id)
      throw new Error("Finding transition does not extend the gate snapshot");
    const nextHashes = await gateSnapshot(s);
    for (const [file, hash] of Object.entries(intent.gateHashes ?? {})) {
      if (file !== path && nextHashes[file] !== hash)
        throw new Error("Reviewed source changed during finding persistence");
    }
    if ((await repositorySnapshot(s.cwd)).id !== after.id)
      throw new Error("Repository changed while verifying finding transition");
    s.gateRepositorySnapshot = after;
    s.gateHashes = nextHashes;
  }
  record(
    s,
    "finding_persistence_completed",
    JSON.stringify({
      path,
      before: intent.before.id,
      after: after.id,
      contentHash: intent.contentHash,
    }),
  );
  delete s.findingWriteIntent;
  await save();
}
