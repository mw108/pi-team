import {
  securityFindings,
  acceptedSecurityFinding,
  securityDisposition,
  validateSecurityAttribution,
} from "./security-scope.ts";
import { verifyManagedFindings } from "./managed-findings.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  readFile,
  writeFile,
  lstat,
  realpath,
  unlink,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, posix } from "node:path";
import { tmpdir } from "node:os";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  assertRelative,
  effectiveContractIdentity,
  assertWithin,
  contractPaths,
  workflowScopePaths,
  isWorkflowContractOperationAllowed,
  type ContractOperation,
} from "../agents/permissions.ts";
import { contractSchema } from "../agents/schemas.ts";
import {
  classifyPath,
  isSensitiveReadPath,
  policyPath,
  permissionPatternMatches,
} from "../agents/path-policy.ts";
import { scanCommitSecrets } from "../security/secret-scan.ts";
import { redactVisibleText } from "../agents/redaction.ts";
import {
  record,
  type CommitPathClassification,
  type WorkflowState,
} from "./state.ts";
import { classifyCommitPaths, isNonCommittablePath } from "./commit-paths.ts";
import { matchingSecurityRiskReview } from "./security-risk-review.ts";
import {
  CredentialApprovalRequired,
  credentialIdentity,
  matchingCredentialApproval,
} from "./credential-findings.ts";
import type { CredentialFindingIdentity } from "./state.ts";
const exec = promisify(execFile);
export async function git(cwd: string, args: string[]) {
  return (
    await exec("git", args, {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    })
  ).stdout;
}
async function gitWithEnvironment(
  cwd: string,
  args: string[],
  environment: NodeJS.ProcessEnv,
) {
  return (
    await exec("git", args, {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        ...environment,
        GIT_TERMINAL_PROMPT: "0",
      },
    })
  ).stdout;
}
/** Byte-exact baseline evidence; only a verified absent blob is treated as absent. */
export async function baselineFileContent(
  cwd: string,
  revision: string | null,
  path: string,
): Promise<Buffer | undefined> {
  assertRelative(path);
  if (!revision) return undefined;
  const entries = await git(cwd, ["ls-tree", "-z", revision, "--", path]);
  if (!entries) return undefined;
  if (!/^100(?:644|755) blob /.test(entries))
    throw new Error("Attribution baseline path must be a regular file");
  const result = await exec("git", ["show", `${revision}:${path}`], {
    cwd,
    encoding: "buffer",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return result.stdout;
}
export async function baselineFileHash(
  cwd: string,
  revision: string | null,
  path: string,
) {
  const content = await baselineFileContent(cwd, revision, path);
  return content === undefined
    ? "DELETED"
    : createHash("sha256").update(content).digest("hex");
}
export async function head(cwd: string) {
  try {
    return (await git(cwd, ["rev-parse", "HEAD"])).trim();
  } catch {
    return null;
  }
}
export async function dirtyPaths(cwd: string) {
  const status = await git(cwd, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
  ]);
  const entries = status.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    paths.push(entry.slice(3));
    if (/[RC]/.test(entry.slice(0, 2))) paths.push(entries[++i]);
  }
  return [...new Set(paths.filter(Boolean))];
}

export interface RepositorySnapshotEntry {
  path: string;
  hash: string;
  indexStatus: string;
  worktreeStatus: string;
  untracked: boolean;
  renamedFrom?: string;
}
export interface RepositorySnapshot {
  id: string;
  head: string | null;
  capturedAt: string;
  entries: RepositorySnapshotEntry[];
}
export interface RepositoryDriftReport {
  previousSnapshotId: string;
  currentSnapshotId: string;
  added: string[];
  modified: string[];
  deleted: string[];
  renamed: { from: string; to: string }[];
  staged: string[];
  unstaged: string[];
  untracked: string[];
  overflow: number;
}

function safeDisplayPath(path: string) {
  if (isSensitiveReadPath(path)) return "[sensitive path]";
  return redactVisibleText(path.replace(/[\0\r\n\t]/g, "�").slice(0, 500));
}

async function snapshotPathHash(cwd: string, path: string) {
  assertRelative(path);
  await assertWithin(cwd, path);
  try {
    const stat = await lstat(join(cwd, path));
    if (stat.isSymbolicLink()) return "SYMLINK";
    if (!stat.isFile()) return `NON_FILE:${stat.mode}`;
    return createHash("sha256")
      .update(await readFile(join(cwd, path)))
      .digest("hex");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "DELETED";
    throw error;
  }
}

/** Snapshot all non-ignored working-tree differences without persisting content. */
export async function repositorySnapshot(
  cwd: string,
): Promise<RepositorySnapshot> {
  const output = await git(cwd, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
  ]);
  const raw = output.split("\0");
  const entries: RepositorySnapshotEntry[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index];
    if (!item) continue;
    const indexStatus = item[0] ?? " ";
    const worktreeStatus = item[1] ?? " ";
    const path = item.slice(3).replaceAll("\\", "/");
    if (!path || path.startsWith(".pi/team/")) {
      if (/[RC]/.test(item.slice(0, 2))) index++;
      continue;
    }
    let renamedFrom: string | undefined;
    if (/[RC]/.test(item.slice(0, 2)))
      renamedFrom = raw[++index]?.replaceAll("\\", "/");
    entries.push({
      path,
      hash: await snapshotPathHash(cwd, path),
      indexStatus,
      worktreeStatus,
      untracked: item.slice(0, 2) === "??",
      ...(renamedFrom ? { renamedFrom } : {}),
    });
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const snapshotIdentity = {
    head: await head(cwd),
    entries,
  };
  return {
    ...snapshotIdentity,
    id: createHash("sha256")
      .update(JSON.stringify(snapshotIdentity))
      .digest("hex"),
    capturedAt: new Date().toISOString(),
  };
}

export function compareRepositorySnapshots(
  previous: RepositorySnapshot,
  current: RepositorySnapshot,
  limit = 40,
): RepositoryDriftReport {
  const before = new Map(
    previous.entries.map((entry) => [policyPath(entry.path), entry]),
  );
  const after = new Map(
    current.entries.map((entry) => [policyPath(entry.path), entry]),
  );
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  const renamed: { from: string; to: string }[] = [];
  const staged: string[] = [];
  const unstaged: string[] = [];
  const untracked: string[] = [];
  for (const [identity, entry] of after) {
    const old = before.get(identity);
    let changed = false;
    if (!old) {
      changed = true;
      if (entry.hash === "DELETED") deleted.push(entry.path);
      else added.push(entry.path);
    } else if (
      old.hash !== entry.hash ||
      old.indexStatus !== entry.indexStatus ||
      old.worktreeStatus !== entry.worktreeStatus ||
      old.renamedFrom !== entry.renamedFrom
    ) {
      changed = true;
      modified.push(entry.path);
    }
    if (changed && entry.renamedFrom)
      renamed.push({ from: entry.renamedFrom, to: entry.path });
    if (changed) {
      if (entry.untracked) untracked.push(entry.path);
      else {
        if (entry.indexStatus !== " ") staged.push(entry.path);
        if (entry.worktreeStatus !== " ") unstaged.push(entry.path);
      }
    }
  }
  for (const [identity, entry] of before)
    if (!after.has(identity))
      (entry.untracked ? deleted : modified).push(entry.path);
  const unique = (paths: string[]) => [...new Set(paths)].sort();
  const all = [added, modified, deleted, staged, unstaged, untracked].map(
    unique,
  );
  const total =
    all.reduce((count, paths) => count + paths.length, 0) + renamed.length;
  let remaining = Math.max(0, limit);
  const bounded = (paths: string[]) => {
    const selected = paths.slice(0, remaining);
    remaining -= selected.length;
    return selected;
  };
  const resultLists = all.map(bounded);
  const boundedRenames = renamed.slice(0, remaining);
  const displayed =
    resultLists.reduce((count, paths) => count + paths.length, 0) +
    boundedRenames.length;
  return {
    previousSnapshotId: previous.id,
    currentSnapshotId: current.id,
    added: resultLists[0],
    modified: resultLists[1],
    deleted: resultLists[2],
    renamed: boundedRenames,
    staged: resultLists[3],
    unstaged: resultLists[4],
    untracked: resultLists[5],
    overflow: Math.max(0, total - displayed),
  };
}

export function formatRepositoryDrift(
  report: RepositoryDriftReport,
  phase?: string,
) {
  const lines = [
    `Repository drift detected${phase ? ` after ${phase}` : ""}.`,
    "",
  ];
  const section = (name: string, paths: string[]) => {
    lines.push(`${name}:`);
    lines.push(
      ...(paths.length
        ? paths.map((path) => `  ${safeDisplayPath(path)}`)
        : ["  none"]),
    );
  };
  section("Added", report.added);
  section("Modified", report.modified);
  section("Deleted", report.deleted);
  if (report.renamed.length) {
    lines.push("Renamed:");
    lines.push(
      ...report.renamed.map(
        (item) =>
          `  ${safeDisplayPath(item.from)} -> ${safeDisplayPath(item.to)}`,
      ),
    );
  }
  section("Staged", report.staged);
  section("Unstaged", report.unstaged);
  section("Untracked", report.untracked);
  if (report.overflow)
    lines.push(`Additional entries omitted: ${report.overflow}`);
  lines.push(
    `Previous snapshot: ${report.previousSnapshotId}`,
    `Current snapshot: ${report.currentSnapshotId}`,
  );
  return lines.join("\n");
}
export async function baseline(cwd: string) {
  const canonical = await realpath(cwd);
  await git(cwd, ["rev-parse", "--show-toplevel"]).then(async (root) => {
    if ((await realpath(root.trim())) !== canonical)
      throw new Error("Start /team at the Git repository root");
  });
  return {
    head: await head(cwd),
    dirtyPaths: await dirtyPaths(cwd),
    status: await git(cwd, ["status", "--short"]),
    // Dirty-path metadata is enough for attribution. Raw pre-existing user
    // diffs must not be persisted or sent to a provider.
    diff: "",
    cachedDiff: "",
  };
}
export async function providerDiff(s: WorkflowState): Promise<string> {
  const contract = s.results.reviewer
    ? contractSchema.safeParse(s.results.reviewer)
    : undefined;
  const paths = [
    ...new Set([
      ...(contract?.success ? workflowScopePaths(s) : []),
      ...s.approvedDirtyPaths,
    ]),
  ].filter((path) => !isSensitiveReadPath(path));
  if (!paths.length) return "";
  for (const path of paths) {
    assertRelative(path);
    if (isSensitiveReadPath(await assertWithin(s.cwd, path)))
      throw new Error("Provider diff contains a sensitive path alias");
  }
  let diff = await git(s.cwd, [
    "diff",
    "--no-ext-diff",
    "HEAD",
    "--",
    ...paths,
  ]);
  const untracked = new Set(
    (await git(s.cwd, ["ls-files", "--others", "--exclude-standard", "-z"]))
      .split("\0")
      .filter(Boolean),
  );
  for (const path of paths) {
    if (!untracked.has(path)) continue;
    const stat = await lstat(join(s.cwd, path));
    if (!stat.isFile() || stat.size > 200000)
      throw new Error("Untracked review file requires manual inspection");
    diff += `\nNEW FILE ${path}\n${await readFile(join(s.cwd, path), "utf8")}`;
  }
  if (diff.length > 300000)
    throw new Error("Diff too large for automatic review");
  return redactVisibleText(diff);
}
export async function actualDiff(cwd: string) {
  let diff = await git(cwd, [
    "diff",
    "--no-ext-diff",
    "HEAD",
    "--",
    ".",
    ":(exclude).pi/team/**",
  ]).catch(() =>
    git(cwd, ["diff", "--no-ext-diff", "--", ".", ":(exclude).pi/team/**"]),
  );
  const untracked = (
    await git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"])
  )
    .split("\0")
    .filter((path) => Boolean(path) && !path.startsWith(".pi/team/"));
  for (const path of untracked) {
    assertRelative(path);
    await assertWithin(cwd, path);
    const stat = await lstat(join(cwd, path));
    if (stat.isSymbolicLink())
      throw new Error("Untracked symlink requires user review");
    if (stat.size > 200000)
      throw new Error(`Untracked file too large to review: ${path}`);
    diff += `\nNEW FILE ${path}\n${await readFile(join(cwd, path), "utf8")}`;
  }
  if (diff.length > 300000)
    throw new Error("Diff too large for automatic review; split the task");
  return diff;
}
export async function hashes(cwd: string, paths: string[]) {
  const result: Record<string, string> = {};
  for (const path of paths) {
    if (path.startsWith(".pi/team/")) continue;
    assertRelative(path);
    await assertWithin(cwd, path);
    try {
      const stat = await lstat(join(cwd, path));
      if (!stat.isFile())
        throw new Error("Only regular files may be committed automatically");
      result[path] = createHash("sha256")
        .update(await readFile(join(cwd, path)))
        .digest("hex");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        result[path] = "DELETED";
      else throw e;
    }
  }
  return result;
}
/** Gate contents are the contract, pre-existing dirty files, and files already reviewed. */
export async function gateSnapshot(s: WorkflowState) {
  const contract = s.results.reviewer
    ? contractSchema.safeParse(s.results.reviewer)
    : undefined;
  const paths = [
    ...new Set([
      ...Object.keys(s.gateHashes ?? {}),
      ...s.baseline.dirtyPaths,
      ...(contract?.success ? workflowScopePaths(s) : []),
      ...(contract?.success
        ? contract.data.requiredTests.flatMap((test) =>
            test.file ? [test.file] : [],
          )
        : []),
    ]),
  ];
  return hashes(s.cwd, paths.sort());
}

/** Only a narrow set of known, untracked command outputs is excluded. */
export async function runtimeArtifacts(cwd: string): Promise<Set<string>> {
  const untracked = (
    await git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"])
  )
    .split("\0")
    .filter(Boolean);
  return new Set(untracked.filter((path) => path === ".phpunit.result.cache"));
}
export type UnexpectedWorkflowChange = {
  path: string;
  operation: ContractOperation;
};
export async function assertContractExtensionEligible(
  s: WorkflowState,
  change: UnexpectedWorkflowChange,
): Promise<void> {
  const { path } = change;
  if (policyPath(path) === "findings.md")
    throw new Error(
      "FINDINGS.md mutations require the dedicated host finding-persistence operation",
    );
  assertRelative(path);
  if (
    path.includes("\\") ||
    /[?*\[\]]/.test(path) ||
    posix.normalize(path) !== path ||
    path === "." ||
    path.endsWith("/")
  )
    throw new Error("Contract extension requires an exact normalized path");
  const actual = await assertWithin(s.cwd, path);
  if (policyPath(actual) !== policyPath(path))
    throw new Error(`Repository path aliases another path: ${path}`);
  try {
    if ((await lstat(join(s.cwd, path))).isSymbolicLink())
      throw new Error(
        `Symbolic-link changes require manual inspection: ${path}`,
      );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (await head(s.cwd)) {
    const tree = await git(s.cwd, ["ls-tree", "HEAD", "--", path]);
    if (/^120000\s/m.test(tree))
      throw new Error(
        `Symbolic-link changes require manual inspection: ${path}`,
      );
  }
}
async function pathsAtHead(cwd: string, paths: string[]): Promise<Set<string>> {
  if (!(await head(cwd)) || !paths.length) return new Set();
  const output = await git(cwd, [
    "ls-tree",
    "-r",
    "--name-only",
    "-z",
    "HEAD",
    "--",
    ...paths,
  ]);
  return new Set(output.split("\0").filter(Boolean).map(policyPath));
}
async function pathExists(cwd: string, path: string): Promise<boolean> {
  try {
    await lstat(join(cwd, path));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
/** Classifies repository changes against HEAD so rename pairs become delete/create. */
export async function unexpectedWorkflowChanges(
  s: WorkflowState,
): Promise<UnexpectedWorkflowChange[]> {
  const contract = s.results.reviewer
    ? contractSchema.safeParse(s.results.reviewer)
    : undefined;
  const dirty = (await dirtyPaths(s.cwd)).filter(
    (path) => !path.startsWith(".pi/team/"),
  );
  const identities = new Map<string, string>();
  for (const path of dirty) {
    const identity = policyPath(path);
    const previous = identities.get(identity);
    if (previous && previous !== path)
      throw new Error(
        `Repository paths collide by case-insensitive identity: ${previous}, ${path}`,
      );
    identities.set(identity, path);
  }
  const tracked = await pathsAtHead(s.cwd, dirty);
  const artifacts = await runtimeArtifacts(s.cwd);
  const artifactIdentities = new Set([...artifacts].map(policyPath));
  const baseline = new Set(s.baseline.dirtyPaths.map(policyPath));
  const changes: UnexpectedWorkflowChange[] = [];
  for (const path of dirty) {
    const identity = policyPath(path);
    if (path === "FINDINGS.md" && s.managedFindings) {
      await verifyManagedFindings(s);
      continue;
    }
    if (baseline.has(identity) || artifactIdentities.has(identity)) continue;
    const exists = await pathExists(s.cwd, path);
    const operation: ContractOperation = tracked.has(identity)
      ? exists
        ? "modify"
        : "delete"
      : "create";
    const allowed =
      (contract?.success &&
        isWorkflowContractOperationAllowed(
          contract.data,
          s.workflowApprovedContractPaths,
          path,
          operation,
          { implementationStartHashes: s.implementationStartHashes },
        )) ||
      s.completedOneShotContractPaths.some(
        (candidate) => policyPath(candidate) === identity,
      );
    if (!allowed) changes.push({ path, operation });
  }
  return changes;
}
export async function unexpectedWorkflowPaths(
  s: WorkflowState,
): Promise<string[]> {
  return (await unexpectedWorkflowChanges(s)).map((change) => change.path);
}
type DiscardEvidence = NonNullable<WorkflowState["priorImplementation"]>;
export async function classifyAttributedImplementation(
  s: WorkflowState,
  prior: DiscardEvidence | undefined,
  scope: "orphan" | "interrupted",
) {
  if (!prior) return { discardable: [] as string[], ambiguous: [] as string[] };
  const allowed =
    scope === "orphan"
      ? new Set(workflowScopePaths(s).map(policyPath))
      : new Set<string>();
  const baseline = new Set(s.baseline.dirtyPaths.map(policyPath));
  const artifacts =
    scope === "orphan" ? await runtimeArtifacts(s.cwd) : new Set<string>();
  const dirty = await dirtyPaths(s.cwd);
  const candidates = dirty.filter(
    (path) =>
      !path.startsWith(".pi/team/") &&
      (!baseline.has(policyPath(path)) ||
        (scope === "orphan"
          ? Object.hasOwn(prior.hashes, path)
          : s.observedImplementorMutations.some(
              (mutation) =>
                mutation.attempt === prior.attempt &&
                mutation.identity === policyPath(path),
            ))) &&
      !allowed.has(policyPath(path)) &&
      !artifacts.has(path),
  );
  const current: Record<string, string> = {};
  for (const path of candidates) {
    try {
      Object.assign(current, await hashes(s.cwd, [path]));
    } catch {
      // Non-regular files and unsafe path aliases remain ambiguous.
    }
  }
  const staged = new Set(
    (await git(s.cwd, ["diff", "--cached", "--name-only", "-z"]))
      .split("\0")
      .filter(Boolean)
      .map(policyPath),
  );
  const untracked = new Set(
    (await git(s.cwd, ["ls-files", "--others", "--exclude-standard", "-z"]))
      .split("\0")
      .filter(Boolean),
  );
  const headUnchanged = (await head(s.cwd)) === s.baseline.head;
  const observed = new Set(
    s.observedImplementorMutations
      .filter((mutation) => mutation.attempt === prior.attempt)
      .map((mutation) => mutation.identity),
  );
  const discardable = candidates.filter(
    (path) =>
      headUnchanged &&
      !baseline.has(policyPath(path)) &&
      prior.discardablePaths.includes(path) &&
      observed.has(policyPath(path)) &&
      Object.hasOwn(current, path) &&
      Object.hasOwn(prior.hashes, path) &&
      prior.hashes[path] === current[path] &&
      !staged.has(policyPath(path)) &&
      prior.createdPaths.includes(path) === untracked.has(path),
  );
  const safe = new Set(discardable);
  return {
    discardable,
    ambiguous: candidates.filter((path) => !safe.has(path)),
  };
}
export function classifyOrphanedImplementation(s: WorkflowState) {
  return classifyAttributedImplementation(s, s.priorImplementation, "orphan");
}
export async function discardAttributedImplementation(
  s: WorkflowState,
  paths: string[],
  evidence: DiscardEvidence,
) {
  for (const path of paths) {
    assertRelative(path);
    await assertWithin(s.cwd, path);
    if (evidence.createdPaths.includes(path)) await unlink(join(s.cwd, path));
    else
      await git(s.cwd, ["restore", "--source=HEAD", "--worktree", "--", path]);
  }
}
export function gitInspectTool(s: WorkflowState): ToolDefinition {
  return {
    name: "team_git_inspect",
    label: "Inspect Git",
    description: "Read repository status and actual tracked/untracked diff.",
    parameters: Type.Object({}),
    async execute() {
      const info = {
        status: redactVisibleText(await git(s.cwd, ["status", "--short"])),
        diff: await providerDiff(s),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(info) }],
        details: {},
      };
    },
  };
}
/** Repository and contract evidence, never LLM output, determines staging paths. */
export async function determineAuthoritativeCommitSelection(
  s: WorkflowState,
  oneShot: readonly CredentialFindingIdentity[] = [],
) {
  await verifyManagedFindings(s);
  const unexpected = await unexpectedWorkflowChanges(s);
  if (unexpected.length)
    throw new ContractExtensionApprovalRequired(unexpected);
  const allowedPaths = workflowScopePaths(s);
  const allowed = new Map(allowedPaths.map((path) => [policyPath(path), path]));
  const baselineDirty = new Set(s.baseline.dirtyPaths.map(policyPath));
  const currentRepository = await repositorySnapshot(s.cwd);
  const currentEntries = new Map(
    currentRepository.entries.map((entry) => [policyPath(entry.path), entry]),
  );
  const baselineEntries = new Map(
    (s.baselineRepositorySnapshot?.entries ?? []).map((entry) => [
      policyPath(entry.path),
      entry,
    ]),
  );
  const observed = new Set(
    s.observedImplementorMutations.map((mutation) => mutation.identity),
  );
  const commandObserved = new Set(
    s.commandMutationEvidence
      .filter(
        (evidence) =>
          evidence.agent === "implementor" &&
          evidence.attribution === "OBSERVED",
      )
      .flatMap((evidence) => [
        ...evidence.addedPaths,
        ...evidence.modifiedPaths,
        ...evidence.deletedPaths,
      ])
      .map(policyPath),
  );
  const baselineStatus = (path: string) => {
    const entry = baselineEntries.get(policyPath(path));
    if (entry)
      return entry.untracked
        ? "UNTRACKED"
        : `${entry.indexStatus}${entry.worktreeStatus}`;
    if (!baselineDirty.has(policyPath(path))) return "CLEAN";
    const line = s.baseline.status
      .split(/\r?\n/)
      .find(
        (candidate) =>
          candidate.length >= 4 &&
          policyPath(candidate.slice(3).replaceAll("\\", "/")) ===
            policyPath(path),
      );
    return line?.startsWith("??")
      ? "UNTRACKED"
      : (line?.slice(0, 2) ?? "DIRTY");
  };
  const classify = (
    path: string,
    gitStatus: string,
    currentContentIdentity: string,
  ): CommitPathClassification => {
    const identity = policyPath(path);
    const contractAuthorized = allowed.has(identity);
    const preexisting = baselineDirty.has(identity);
    const workflowEvidence = [
      ...(path === "FINDINGS.md" && s.managedFindings
        ? ["host_managed_finding_transition"]
        : []),
      ...(observed.has(identity) ? ["observed_implementor_file_mutation"] : []),
      ...(commandObserved.has(identity)
        ? ["observed_implementor_command_mutation"]
        : []),
      ...(s.implementationStartHashes?.[path] !== undefined &&
      s.implementationStartHashes[path] !== currentContentIdentity
        ? ["host_content_changed_since_implementation_start"]
        : []),
    ];
    const result = (
      eligibility: CommitPathClassification["eligibility"],
      ownership: CommitPathClassification["ownership"],
      exclusionReason: string | undefined,
      stagingPermitted: boolean,
      manualActionRequired: boolean,
    ): CommitPathClassification => ({
      path,
      eligibility,
      gitStatus,
      baselineStatus: baselineStatus(path),
      currentContentIdentity,
      workflowEvidence,
      contractAuthorized,
      ownership,
      ...(exclusionReason ? { exclusionReason } : {}),
      stagingPermitted,
      manualActionRequired,
    });
    if (!contractAuthorized)
      return result(
        "OUTSIDE_CONTRACT",
        preexisting ? "PREEXISTING" : "EXTERNAL",
        "Path is not authorized by the Implementation Contract.",
        false,
        false,
      );
    if (
      preexisting &&
      !(
        path === "FINDINGS.md" && s.managedFindings?.commitContent !== undefined
      )
    )
      return result(
        workflowEvidence.length ? "AMBIGUOUS_OWNERSHIP" : "PREEXISTING_DIRTY",
        workflowEvidence.length ? "AMBIGUOUS" : "PREEXISTING",
        workflowEvidence.length
          ? "Pre-existing and workflow changes cannot be separated safely."
          : "The path was already modified when the workflow started.",
        false,
        true,
      );
    if (isNonCommittablePath(s.config, path))
      return result(
        "EXPLICITLY_EXCLUDED",
        "WORKFLOW",
        "The path is excluded by the commit policy.",
        false,
        true,
      );
    if (classifyPath(path) === "requires_user_approval") {
      const contract = contractSchema.parse(s.results.reviewer);
      const writeAuthorized =
        s.config.permissions.files.allowWrite.some((pattern) =>
          permissionPatternMatches(pattern, path),
        ) ||
        s.runtimeFileApprovals.some(
          (grant) =>
            grant.role === "implementor" &&
            grant.operation === "write" &&
            grant.path === identity,
        ) ||
        (s.sensitiveApprovalContractHash ===
          effectiveContractIdentity(
            contract,
            s.workflowApprovedContractPaths,
          ) &&
          s.approvedSensitivePaths.includes(identity));
      if (!writeAuthorized)
        return result(
          "SENSITIVE",
          "UNVERIFIED",
          "Sensitive-path write authorization is missing.",
          false,
          true,
        );
    }
    if (!workflowEvidence.length)
      workflowEvidence.push(
        s.implementationStartHashes
          ? "clean_baseline_contract_change"
          : "legacy_clean_baseline_contract_change",
      );
    return result("SAFE", "WORKFLOW", undefined, true, false);
  };
  const classifications: CommitPathClassification[] =
    currentRepository.entries.map((entry) =>
      classify(
        entry.path,
        entry.untracked ? "??" : `${entry.indexStatus}${entry.worktreeStatus}`,
        entry.hash,
      ),
    );
  // Git status omits ignored local-only files. Compare host snapshots taken
  // immediately before implementation to include those workflow changes.
  const excludedContractPaths = allowedPaths.filter((path) =>
    isNonCommittablePath(s.config, path),
  );
  const currentExcluded = await hashes(s.cwd, excludedContractPaths);
  const changedExcluded = excludedContractPaths.filter(
    (path) =>
      (s.implementationStartHashes?.[path] !== undefined &&
        s.implementationStartHashes[path] !== currentExcluded[path]) ||
      s.observedImplementorMutations.some((mutation) => mutation.path === path),
  );
  for (const path of changedExcluded)
    if (!currentEntries.has(policyPath(path)))
      classifications.push(classify(path, "IGNORED", currentExcluded[path]));
  classifications.sort((a, b) => a.path.localeCompare(b.path));
  const workflowClassifications = classifications.filter(
    (classification) => classification.contractAuthorized,
  );
  const workflowPaths = workflowClassifications.map(({ path }) => path);
  const commitPaths = workflowClassifications
    .filter(({ stagingPermitted }) => stagingPermitted)
    .map(({ path }) => path);
  const excludedPaths = workflowClassifications
    .filter(({ stagingPermitted }) => !stagingPermitted)
    .map(({ path }) => path);
  const selection = {
    workflowPaths,
    excludedPaths,
    commitPaths,
    classifications,
    expectedHead: s.baseline.head,
    expectedRepositorySnapshotId: currentRepository.id,
    mode: (commitPaths.length
      ? excludedPaths.length
        ? "PARTIAL"
        : "FULL"
      : "NONE") as "FULL" | "PARTIAL" | "NONE",
  };
  // Apply all commit safety checks, including secret scanning, before the model
  // sees the selection. prepareCommit repeats them after message generation.
  await prepareCommit(
    s,
    selection.commitPaths,
    "commit selection validation",
    true,
    oneShot,
  );
  return selection;
}
export async function prepareCommit(
  s: WorkflowState,
  files: string[],
  message: string,
  allowEmpty = false,
  oneShot: readonly CredentialFindingIdentity[] = [],
) {
  if (
    s.config.qualityGates.codeReview.enabled &&
    s.results.codeReviewer?.status !== "APPROVED"
  )
    throw new Error("Code review has not passed");
  if (
    s.config.qualityGates.testing.enabled &&
    s.results.tester?.status !== "PASS"
  )
    throw new Error("Testing has not passed");
  if (
    !s.results.securityReviewer ||
    securityFindings(s).some(
      (f) =>
        (f.classification === "CONFIRMED" &&
          securityDisposition(f) !== "document" &&
          !acceptedSecurityFinding(s, f)) ||
        (f.classification === "ACCEPTED_RISK" &&
          securityDisposition(f) !== "document" &&
          !acceptedSecurityFinding(s, f) &&
          !(
            s.securityRiskReview?.status === "accepted" &&
            matchingSecurityRiskReview(s)
          )),
    )
  )
    throw new Error("Security gate has not passed");
  await validateSecurityAttribution(s);
  if (securityFindings(s).some((f) => securityDisposition(f) === "review"))
    throw new Error(
      "Unresolved finding attribution requires review before commit",
    );
  await verifyManagedFindings(s);
  if (s.managedFindings && !files.includes("FINDINGS.md"))
    throw new Error(
      "Managed FINDINGS.md must be included in the authorized implementation commit",
    );
  if ((await head(s.cwd)) !== s.baseline.head)
    throw new Error("Git HEAD changed since workflow start");
  const contract = contractSchema.parse(s.results.reviewer),
    allowed = workflowScopePaths(s),
    dirty = await dirtyPaths(s.cwd);
  const writeAuthorized = (path: string) =>
    s.config.permissions.files.allowWrite.some((pattern) =>
      permissionPatternMatches(pattern, path),
    ) ||
    s.runtimeFileApprovals.some(
      (grant) =>
        grant.role === "implementor" &&
        grant.operation === "write" &&
        grant.path === policyPath(path),
    ) ||
    (s.sensitiveApprovalContractHash ===
      effectiveContractIdentity(contract, s.workflowApprovedContractPaths) &&
      s.approvedSensitivePaths.includes(policyPath(path)));
  for (const path of allowed) {
    assertRelative(path);
    if (policyPath(await assertWithin(s.cwd, path)) !== policyPath(path))
      throw new Error(`Commit path aliases another repository path: ${path}`);
    if (
      classifyPath(path) === "requires_user_approval" &&
      !writeAuthorized(path)
    )
      throw new Error(`Sensitive path approval missing: ${path}`);
  }
  if (
    s.gateHashes &&
    JSON.stringify(await gateSnapshot(s)) !== JSON.stringify(s.gateHashes)
  )
    throw new Error("Reviewed files changed before commit");
  const unexpected = await unexpectedWorkflowChanges(s);
  if (unexpected.length)
    throw new ContractExtensionApprovalRequired(unexpected);
  if ((!files.length && !allowEmpty) || new Set(files).size !== files.length)
    throw new Error("Commit files must be unique and nonempty");
  for (const path of files) {
    assertRelative(path);
    if (isNonCommittablePath(s.config, path))
      throw new Error(`Non-committable path cannot be staged: ${path}`);
    if (
      !allowed.includes(path) ||
      (s.baseline.dirtyPaths.includes(path) &&
        !(
          path === "FINDINGS.md" &&
          s.managedFindings?.commitContent !== undefined
        )) ||
      !dirty.includes(path)
    )
      throw new Error(`Cannot safely attribute commit path: ${path}`);
  }
  const artifacts = await runtimeArtifacts(s.cwd);
  const produced = dirty.filter(
    (p) =>
      !s.baseline.dirtyPaths.includes(p) &&
      !p.startsWith(".pi/team/") &&
      !isNonCommittablePath(s.config, p) &&
      !(artifacts.has(p) && !allowed.includes(p)),
  );
  const missing = produced.filter((path) => !files.includes(path));
  if (missing.length)
    throw new Error(
      `Commit selection no longer matches repository changes: ${missing.join(", ")}`,
    );
  if ((await git(s.cwd, ["diff", "--cached", "--name-only"])).trim())
    throw new Error("Existing staged changes prevent automatic commit");
  for (const path of files) {
    if (
      /(^|\/)(\.env(?:\..*)?|auth\.json|.*\.(pem|key)|id_rsa)$/.test(path) &&
      !/(^|\/)\.env\.example$/.test(path)
    )
      throw new Error("Credential-like file denied");
  }
  const scan = await scanCommitSecrets(s.cwd, files);
  const mandatory = scan.findings.find(
    (finding) => finding.classification === "mandatory_block",
  );
  if (mandatory) {
    throw new Error(
      `Commit blocked: possible ${mandatory.kind} in ${redactVisibleText(mandatory.path)}${mandatory.line ? `:${mandatory.line}` : ""} (${scan.scanner})`,
    );
  }
  const broadApprovalApplications = new Map<
    string,
    {
      scope: "workflow_file_finding_type" | "workflow_finding_type";
      scanner: string;
      findingType: string;
      path?: string;
      count: number;
    }
  >();
  for (const finding of scan.findings) {
    const identity = credentialIdentity(scan, finding);
    const approval = matchingCredentialApproval(
      s.workflowApprovedCredentialFindings,
      oneShot,
      identity,
    );
    if (approval) {
      if (
        approval === "workflow_file_finding_type" ||
        approval === "workflow_finding_type"
      ) {
        const summary = {
          scope: approval,
          scanner: identity.scanner,
          findingType: identity.ruleId,
          ...(approval === "workflow_file_finding_type"
            ? { path: identity.path }
            : {}),
        };
        const key = JSON.stringify(summary);
        const existing = broadApprovalApplications.get(key);
        broadApprovalApplications.set(key, {
          ...summary,
          count: (existing?.count ?? 0) + 1,
        });
      }
      continue;
    }
    throw new CredentialApprovalRequired(
      identity,
      finding.line,
      finding.excerpt,
    );
  }
  if (broadApprovalApplications.size) {
    const detail = JSON.stringify({
      approvals: [...broadApprovalApplications.values()],
    });
    if (
      !s.history.some(
        (entry) =>
          entry.event === "credential_finding_type_approval_applied" &&
          entry.detail === detail,
      )
    )
      record(s, "credential_finding_type_approval_applied", detail);
  }
  return {
    head: s.baseline.head,
    files,
    message,
    hashes: await hashes(s.cwd, files),
    ...(files.includes("FINDINGS.md") &&
    s.managedFindings?.commitContent !== undefined
      ? { managedReportContent: s.managedFindings.commitContent }
      : {}),
  };
}
export class ContractExtensionApprovalRequired extends Error {
  constructor(readonly changes: UnexpectedWorkflowChange[]) {
    super(
      `Approval required for repository changes outside the Implementation Contract: ${changes.map((change) => `${change.path} (${change.operation})`).join(", ")}`,
    );
    this.name = "ContractExtensionApprovalRequired";
  }
}
export async function createCommit(
  s: WorkflowState,
  oneShot: readonly CredentialFindingIdentity[] = [],
) {
  const intent = s.commitIntent;
  if (!intent) throw new Error("No commit intent");
  if (!intent.files.length) throw new Error("Empty commit intent denied");
  // Revalidate gates and baseline attribution immediately before staging, even
  // when called independently or after preparing a persisted intent.
  await prepareCommit(s, intent.files, intent.message, false, oneShot);
  if (
    intent.managedReportContent !== s.managedFindings?.commitContent &&
    intent.files.includes("FINDINGS.md")
  )
    throw new Error("Managed report commit content does not match provenance");
  if ((await head(s.cwd)) !== intent.head)
    throw new Error("HEAD changed; inspect commit recovery manually");
  if (
    JSON.stringify(await hashes(s.cwd, intent.files)) !==
    JSON.stringify(intent.hashes)
  )
    throw new Error("Files changed after commit preparation");
  const userIndexTree = (await git(s.cwd, ["write-tree"])).trim();
  const temporary = await mkdtemp(join(tmpdir(), "pi-team-index-"));
  const isolatedIndex = join(temporary, "index");
  const indexEnvironment = { GIT_INDEX_FILE: isolatedIndex };
  try {
    if (intent.head)
      await gitWithEnvironment(
        s.cwd,
        ["read-tree", intent.head],
        indexEnvironment,
      );
    else
      await gitWithEnvironment(
        s.cwd,
        ["read-tree", "--empty"],
        indexEnvironment,
      );
    await gitWithEnvironment(
      s.cwd,
      ["add", "--all", "--", ...intent.files],
      indexEnvironment,
    );
    if (intent.managedReportContent !== undefined) {
      const reportBlob = join(temporary, "findings.md");
      await writeFile(reportBlob, intent.managedReportContent);
      const object = (
        await git(s.cwd, ["hash-object", "-w", "--", reportBlob])
      ).trim();
      await gitWithEnvironment(
        s.cwd,
        [
          "update-index",
          "--add",
          "--cacheinfo",
          "100644",
          object,
          "FINDINGS.md",
        ],
        indexEnvironment,
      );
    }
    const staged = (
      await gitWithEnvironment(
        s.cwd,
        ["diff", "--cached", "--name-only", "-z"],
        indexEnvironment,
      )
    )
      .split("\0")
      .filter(Boolean);
    if (
      staged.some((path) => !intent.files.includes(path)) ||
      intent.files.some((path) => !staged.includes(path))
    )
      throw new Error("Isolated staged changes do not match commit intent");
    await gitWithEnvironment(
      s.cwd,
      [
        ...(s.config.commit.runHooks ? [] : ["-c", "core.hooksPath=/dev/null"]),
        "commit",
        "-m",
        intent.message,
      ],
      indexEnvironment,
    );
    const hash = await head(s.cwd);
    if (!hash) throw new Error("Commit hash unavailable");
    const committed = (
      await git(s.cwd, [
        "diff-tree",
        "--root",
        "--no-commit-id",
        "--name-only",
        "-r",
        "-z",
        hash,
      ])
    )
      .split("\0")
      .filter(Boolean);
    if (
      committed.some((path) => !intent.files.includes(path)) ||
      intent.files.some((path) => !committed.includes(path))
    )
      throw new Error("Created commit does not match commit intent");
    for (const path of intent.files) {
      const expected =
        path === "FINDINGS.md" && intent.managedReportContent !== undefined
          ? createHash("sha256")
              .update(intent.managedReportContent)
              .digest("hex")
          : intent.hashes[path];
      if ((await baselineFileHash(s.cwd, hash, path)) !== expected)
        throw new Error(
          `Created commit content does not match intent: ${path}`,
        );
    }
    if ((await git(s.cwd, ["write-tree"])).trim() !== userIndexTree)
      throw new Error(
        "Git index changed during commit creation; the commit exists but index recovery requires inspection",
      );
    if (
      JSON.stringify(await hashes(s.cwd, intent.files)) !==
      JSON.stringify(intent.hashes)
    )
      throw new Error(
        "Eligible files changed during commit creation; the commit exists but recovery requires inspection",
      );
    // The user's index was verified empty and unchanged. Refresh only the exact
    // committed paths so it follows the new HEAD without touching exclusions.
    await git(s.cwd, ["reset", "--quiet", "HEAD", "--", ...intent.files]);
    if ((await git(s.cwd, ["diff", "--cached", "--name-only"])).trim())
      throw new Error(
        "Git index did not return to its verified empty state after commit",
      );
    return { hash, files: intent.files, message: intent.message };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Recover a commit created after intent persistence but before state persistence. */
export async function recoverCommitFromIntent(s: WorkflowState) {
  const intent = s.commitIntent;
  if (!intent) return undefined;
  const currentHead = await head(s.cwd);
  if (!currentHead || currentHead === intent.head) return undefined;
  const parents = (
    await git(s.cwd, ["rev-list", "--parents", "-n", "1", currentHead])
  )
    .trim()
    .split(/\s+/);
  const parent = parents[1] ?? null;
  if (parent !== intent.head)
    throw new Error(
      "HEAD changed after commit preparation and does not match the intended commit parent",
    );
  const message = (
    await git(s.cwd, ["log", "-1", "--format=%B", currentHead])
  ).trimEnd();
  if (message !== intent.message.trimEnd())
    throw new Error(
      "HEAD commit message does not match the persisted commit intent",
    );
  const committed = (
    await git(s.cwd, [
      "diff-tree",
      "--root",
      "--no-commit-id",
      "--name-only",
      "-r",
      "-z",
      currentHead,
    ])
  )
    .split("\0")
    .filter(Boolean);
  if (
    committed.some((path) => !intent.files.includes(path)) ||
    intent.files.some((path) => !committed.includes(path))
  )
    throw new Error(
      "HEAD commit paths do not match the persisted commit intent",
    );
  if (
    JSON.stringify(await hashes(s.cwd, intent.files)) !==
    JSON.stringify(intent.hashes)
  )
    throw new Error(
      "Committed working-tree paths changed before commit recovery could verify them",
    );
  for (const path of intent.files) {
    if (intent.hashes[path] === "DELETED") {
      const existsInCommit = await git(s.cwd, [
        "cat-file",
        "-e",
        `${currentHead}:${path}`,
      ]).then(
        () => true,
        () => false,
      );
      if (existsInCommit)
        throw new Error(`Deleted commit path still exists in HEAD: ${path}`);
      continue;
    }
    if (path === "FINDINGS.md" && intent.managedReportContent !== undefined) {
      if (
        (await baselineFileHash(s.cwd, currentHead, path)) !==
        createHash("sha256").update(intent.managedReportContent).digest("hex")
      )
        throw new Error("Committed report does not match durable intent");
      continue;
    }
    const [workingObject, committedObject] = await Promise.all([
      git(s.cwd, ["hash-object", "--", path]).then((value) => value.trim()),
      git(s.cwd, ["rev-parse", `${currentHead}:${path}`]).then((value) =>
        value.trim(),
      ),
    ]);
    if (workingObject !== committedObject)
      throw new Error(`HEAD content does not match commit intent: ${path}`);
  }
  const cached = (await git(s.cwd, ["diff", "--cached", "--name-only"])).trim();
  if (cached) {
    if (!intent.head)
      throw new Error("Cannot safely recover the Git index for a root commit");
    const priorTree = (
      await git(s.cwd, ["rev-parse", `${intent.head}^{tree}`])
    ).trim();
    if ((await git(s.cwd, ["write-tree"])).trim() !== priorTree)
      throw new Error(
        "Git index changed after commit creation; recovery will not overwrite it",
      );
    await git(s.cwd, ["reset", "--quiet", "HEAD", "--", ...intent.files]);
    if ((await git(s.cwd, ["diff", "--cached", "--name-only"])).trim())
      throw new Error("Git index recovery did not restore an empty index");
  }
  return { hash: currentHead, files: intent.files, message: intent.message };
}
