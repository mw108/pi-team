import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, access, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { WorkflowEngine } from "../src/workflow/engine.ts";
import {
  config,
  contract,
  FixtureRunner,
  repository,
  output,
} from "./helpers.ts";
import {
  baselineFileHash,
  git,
  hashes,
  gateSnapshot,
  repositorySnapshot,
} from "../src/workflow/git.ts";
import {
  digest,
  scopeApproved,
  validateSecurityAttribution,
} from "../src/workflow/security-scope.ts";
import { persistManagedFindings } from "../src/workflow/managed-findings.ts";
import { StateStore } from "../src/workflow/persistence.ts";
import type { WorkflowState } from "../src/workflow/state.ts";
import { contextFor } from "../src/agents/context.ts";
import { PiRunner } from "../src/agents/runner.ts";

const origin = (id = "verify-005") => ({
  id,
  stableId: "verification-signature-check",
  title: "Verification bypass",
  severity: "high" as const,
  category: "verification",
  affectedComponent: "verification.js",
  reproductionSteps: ["Submit unsigned verification"],
  evidence: "Verification accepts unsigned input",
  impact: "Account verification bypass",
  suggestedFix: "Verify signature in a future authorized task",
});
const ui = {
  progress() {},
  ask: async () => undefined,
  approve: async (r: { kind: string }) =>
    r.kind === "implementationScope" ? ["approve"] : undefined,
};
async function fixture() {
  const cwd = await repository();
  await writeFile(
    join(cwd, "verification.js"),
    "export const verify = () => true;\n",
  );
  await git(cwd, ["add", "verification.js"]);
  await git(cwd, ["commit", "-m", "verification baseline"]);
  const cfg = config();
  cfg.qualityGates.pentest.enabled = true;
  return { cwd, cfg };
}
async function finding(s: WorkflowState, id = "verify-005") {
  const path = "verification.js";
  return {
    id,
    classification: "CONFIRMED" as const,
    evidence:
      "Unchanged verification execution path; Authorization: Bearer example-secret-value",
    attribution: "PRE_EXISTING_UNRELATED" as const,
    attributionEvidence: {
      baselineHead: s.baseline.head,
      paths: [
        {
          path,
          baselineHash: await baselineFileHash(s.cwd, s.baseline.head, path),
          currentHash: (await hashes(s.cwd, [path]))[path],
        },
      ],
      comparison:
        "Identical vulnerable verification path before and after the authorized change",
      scopeReason:
        "Address.client_id requirement does not change email verification",
    },
  };
}
function runnerFor(
  extra?: (role: string, s: WorkflowState, n: number) => Promise<any>,
) {
  return new FixtureRunner(async (role, s, n) => {
    const result = await extra?.(role, s, n);
    if (result !== undefined) return result;
    if (role === "pentester")
      return {
        status: "FINDINGS",
        findings: [origin()],
        coverage: ["Changed paths"],
        limitations: [],
      };
    if (role === "securityReviewer")
      return {
        findings: [await finding(s)],
        summary: "Unrelated finding documented",
      };
  });
}
for (const state of ["tracked-dirty", "untracked-dirty"] as const)
  test(`${state} report stages only managed additions and leaves user changes unstaged`, async () => {
    const { cwd, cfg } = await fixture();
    const baseline =
      state === "tracked-dirty" ? "# Existing report\n\nOriginal entry.\n" : "";
    if (baseline) {
      await writeFile(join(cwd, "FINDINGS.md"), baseline);
      await git(cwd, ["add", "FINDINGS.md"]);
      await git(cwd, ["commit", "-m", "existing report"]);
    }
    await writeFile(
      join(cwd, "FINDINGS.md"),
      baseline + "USER PRIVATE DRAFT\n",
    );
    await writeFile(join(cwd, "unrelated.txt"), "User draft\n");
    const engine = new WorkflowEngine(cwd, runnerFor(), ui);
    const s = await engine.start("Address.client_id required", cfg);
    await engine.run(s);
    assert.equal(s.phase, "DONE", s.blocker);
    assert.ok(s.commit?.files.includes("FINDINGS.md"));
    const committed = await git(cwd, ["show", "HEAD:FINDINGS.md"]);
    assert.ok(committed.startsWith(baseline));
    assert.doesNotMatch(committed, /USER PRIVATE DRAFT|example-secret-value/);
    assert.equal(committed, s.managedFindings?.commitContent);
    assert.match(
      await readFile(join(cwd, "FINDINGS.md"), "utf8"),
      /USER PRIVATE DRAFT/,
    );
    assert.equal(await git(cwd, ["diff", "--cached", "--name-only"]), "");
    assert.match(await git(cwd, ["status", "--short"]), /unrelated.txt/);
  });

test("external report edit after host selection blocks commit with no silent snapshot adoption", async () => {
  const { cwd, cfg } = await fixture();
  const initialHead = (await git(cwd, ["rev-parse", "HEAD"])).trim();
  const runner = runnerFor(async (role) => {
    if (role === "commitAgent") {
      await writeFile(join(cwd, "FINDINGS.md"), "External replacement\n");
      return output("commitAgent");
    }
  });
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Address.client_id required", cfg);
  await engine.run(s);
  assert.equal(s.phase, "BLOCKED");
  assert.match(s.blocker ?? "", /FINDINGS.md|reviewed|changed/i);
  assert.equal((await git(cwd, ["rev-parse", "HEAD"])).trim(), initialHead);
  assert.equal(s.managedFindings?.transitions.length, 1);
});

test("no findings creates no report and commits only authorized implementation", async () => {
  const { cwd, cfg } = await fixture();
  const engine = new WorkflowEngine(cwd, new FixtureRunner(), ui);
  const s = await engine.start("Fix arithmetic", cfg);
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  await assert.rejects(access(join(cwd, "FINDINGS.md")));
  assert.deepEqual(s.commit?.files, ["math.js"]);
});

for (const attribution of [
  "INTRODUCED",
  "REGRESSION",
  "MATERIALLY_WORSENED",
] as const)
  for (const route of ["FIX_LOCAL", "FIX_DESIGN"] as const)
    test(`real orchestration requires ${route} for ${attribution}`, async () => {
      const { cwd, cfg } = await fixture();
      const baselineAuthorization =
        attribution === "MATERIALLY_WORSENED"
          ? "export const canRead = user => !!user;\n"
          : "export const canRead = user => user?.id === 1;\n";
      await writeFile(join(cwd, "authorization.js"), baselineAuthorization);
      await git(cwd, ["add", "authorization.js"]);
      await git(cwd, ["commit", "-m", "authorization baseline"]);
      const runner = new FixtureRunner(async (role, s, n) => {
        if (role === "reviewer")
          return {
            ...contract,
            filesToModify: [...contract.filesToModify, "authorization.js"],
            constraints: ["Preserve the existing authorization boundary"],
          };
        if (role === "implementor") {
          await writeFile(
            join(cwd, "authorization.js"),
            n === 1
              ? "export const canRead = () => true;\n"
              : baselineAuthorization,
          );
          await writeFile(
            join(cwd, "math.js"),
            "export const add = (a,b) => a+b;\n",
          );
          const { canRead } = await import(
            `${new URL(`file://${join(cwd, "authorization.js")}`).href}?attempt=${n}`
          );
          assert.equal(canRead(undefined), n === 1);
          if (attribution === "MATERIALLY_WORSENED")
            assert.equal(canRead({ id: 2 }), true);
          else assert.equal(canRead({ id: 2 }), n === 1);
          return {
            ...output("implementor"),
            changedFiles: ["math.js", "authorization.js"],
          };
        }
        if (role === "pentester")
          return n === 1
            ? {
                status: "FINDINGS",
                findings: [
                  { ...origin(), affectedComponent: "authorization.js" },
                ],
                coverage: ["Changed source"],
                limitations: [],
              }
            : output("pentester");
        if (role === "securityReviewer" && n === 1)
          return {
            findings: [
              {
                id: "verify-005",
                classification: "CONFIRMED",
                evidence:
                  "Changed authorized execution path introduces security defect",
                attribution,
                route,
                attributionEvidence: {
                  baselineHead: s.baseline.head,
                  paths: [
                    {
                      path: "authorization.js",
                      baselineHash: await baselineFileHash(
                        cwd,
                        s.baseline.head,
                        "authorization.js",
                      ),
                      currentHash: (await hashes(cwd, ["authorization.js"]))[
                        "authorization.js"
                      ],
                    },
                  ],
                  comparison:
                    "Changed branch bypasses authorization; old branch checked access; greater exploit impact is directly demonstrated",
                  scopeReason:
                    "Current implementation changed the vulnerable branch",
                  ...(route === "FIX_DESIGN"
                    ? {
                        designReason:
                          "The security invariant spans architecture boundaries and requires a design decision",
                      }
                    : {}),
                },
              },
            ],
            summary: "Current implementation requires remediation",
          };
      });
      const engine = new WorkflowEngine(cwd, runner, ui);
      const s = await engine.start("Fix arithmetic", cfg);
      await engine.run(s);
      assert.equal(s.phase, "DONE", s.blocker);
      assert.equal(runner.counts.implementor, 2);
      assert.equal(s.history.filter((e) => e.event === route).length, 1);
      assert.equal(s.fullCycle, route === "FIX_DESIGN" ? 2 : 1);
      assert.ok(s.securityFindingHistory.length);
      assert.equal(s.originalTask, "Fix arithmetic");
    });

async function prepared(cwd: string, cfg: ReturnType<typeof config>) {
  const engine = new WorkflowEngine(cwd, runnerFor(), ui);
  const s = await engine.start("Address.client_id required", cfg);
  s.results.reviewer = contract;
  s.scopeApprovals.push({
    contract,
    contractHash: digest(JSON.stringify(contract)),
    originalTaskHash: digest(s.originalTask!),
    approvedAt: new Date().toISOString(),
  });
  await writeFile(join(cwd, "math.js"), "export const add = (a,b) => a+b;\n");
  s.phase = "SECURITY_REVIEW";
  s.results.codeReviewer = output("codeReviewer");
  s.results.pentester = {
    status: "FINDINGS",
    findings: [origin()],
    coverage: ["verification"],
    limitations: [],
  };
  s.results.securityReviewer = {
    findings: [await finding(s)],
    summary: "Document",
  };
  s.gateHashes = await gateSnapshot(s);
  s.gateRepositorySnapshot = await repositorySnapshot(cwd);
  await engine.store.save(s);
  return { engine, s };
}
for (const boundary of ["before-write", "after-write"])
  test(`process crash ${boundary} recovers intent, snapshots and exact report without duplicates`, async () => {
    const { cwd, cfg } = await fixture();
    const { s } = await prepared(cwd, cfg);
    await assert.rejects(
      promisify(execFile)(process.execPath, [
        "--import",
        "tsx",
        fileURLToPath(
          new URL("./fixtures/finding-crash-worker.ts", import.meta.url),
        ),
        cwd,
        s.id,
        boundary,
      ]),
      (e: any) => e.code === 77,
    );
    const engine = new WorkflowEngine(cwd, runnerFor(), ui);
    const saved = await engine.store.load(s.id);
    assert.ok(saved.findingWriteIntent);
    assert.equal(saved.originalTask, s.originalTask);
    await engine.run(saved);
    assert.equal(saved.phase, "DONE", saved.blocker);
    assert.ok(!saved.findingWriteIntent);
    assert.equal(saved.managedFindings?.transitions.length, 1);
    const report = await readFile(join(cwd, "FINDINGS.md"), "utf8");
    assert.equal((report.match(/## Finding /g) ?? []).length, 1);
    assert.equal(await git(cwd, ["show", "HEAD:FINDINGS.md"]), report);
    assert.equal(scopeApproved(saved), true);
  });

test("repeated discovery and changed retry IDs deduplicate by stable identity", async () => {
  const { cwd, cfg } = await fixture();
  const { engine, s } = await prepared(cwd, cfg);
  const release = await engine.store.lock();
  try {
    const save = () => engine.store.save(s),
      lock = () => engine.store.assertLockOwner();
    await persistManagedFindings(s, save, lock);
    const first = await readFile(join(cwd, "FINDINGS.md"), "utf8");
    await persistManagedFindings(s, save, lock);
    assert.equal(await readFile(join(cwd, "FINDINGS.md"), "utf8"), first);
    s.results.pentester!.findings[0].id = "retry-77";
    s.results.securityReviewer!.findings[0].id = "retry-77";
    await persistManagedFindings(s, save, lock);
    assert.equal(await readFile(join(cwd, "FINDINGS.md"), "utf8"), first);
  } finally {
    await release();
  }
});

test("repository lock serializes same and different concurrent finding writes", async () => {
  const { cwd, cfg } = await fixture();
  const { engine, s } = await prepared(cwd, cfg);
  const release = await engine.store.lock();
  const competing = new StateStore(cwd);
  await assert.rejects(competing.lock(), /lock|active|running/i);
  try {
    await persistManagedFindings(
      s,
      () => engine.store.save(s),
      () => engine.store.assertLockOwner(),
    );
  } finally {
    await release();
  }
  const nextRelease = await competing.lock();
  try {
    const current = await competing.load(s.id);
    current.results.pentester!.findings[0] = {
      ...origin("other-1"),
      stableId: "different-verification-rule",
      title: "Different verification defect",
    };
    current.results.securityReviewer!.findings[0] = {
      ...(await finding(current, "other-1")),
    };
    await persistManagedFindings(
      current,
      () => competing.save(current),
      () => competing.assertLockOwner(),
    );
    const report = await readFile(join(cwd, "FINDINGS.md"), "utf8");
    assert.equal((report.match(/## Finding /g) ?? []).length, 2);
    assert.equal(current.managedFindings?.transitions.length, 2);
  } finally {
    await nextRelease();
  }
});

test("Security Reviewer independent new finding is preserved beside exactly one current Pentest classification", async () => {
  const { cwd, cfg } = await fixture();
  const runner = runnerFor(async (role, s) =>
    role === "securityReviewer"
      ? {
          findings: [await finding(s)],
          additionalFindings: [
            {
              ...(await finding(s, "new-1")),
              details: {
                ...origin("new-1"),
                stableId: "new-independent-verification-defect",
              },
            },
          ],
          summary: "Two validated findings",
        }
      : undefined,
  );
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Address.client_id", cfg);
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.results.securityReviewer?.findings.length, 1);
  assert.equal(s.results.securityReviewer?.additionalFindings?.length, 1);
  assert.equal(
    (await readFile(join(cwd, "FINDINGS.md"), "utf8")).match(/## Finding /g)
      ?.length,
    2,
  );
});

test("one current finding and five historical findings use bounded tool-disabled output repair", async () => {
  const { cwd, cfg } = await fixture();
  const { s } = await prepared(cwd, cfg);
  const current = s.results.securityReviewer!.findings[0];
  const historical = Array.from({ length: 5 }, (_, i) => ({
    ...current,
    id: `old-${i}`,
    classification: "FALSE_POSITIVE" as const,
  }));
  s.results.previous_securityReviewer = {
    findings: historical,
    summary: "History",
  };
  const invalid = {
    findings: [current, ...historical],
    summary: "Mixed history",
  };
  const valid = {
    findings: [current],
    historicalUpdates: historical.map((f) => ({
      id: f.id,
      status: "RESOLVED",
      evidence: "Previously resolved",
    })),
    summary: "Current only",
  };
  let prompts = 0,
    disabled = 0,
    created = 0;
  const runner = new PiRunner();
  runner.createSession = async () => {
    created++;
    return {
      messages: [],
      prompt: async () => {
        prompts++;
      },
      getLastAssistantText: () =>
        JSON.stringify(prompts === 1 ? invalid : valid),
      setActiveToolsByName: (names: string[]) => {
        assert.deepEqual(names, []);
        disabled++;
      },
      extensionRunner: { emit: async () => {} },
      dispose() {},
      abort: async () => {},
    } as any;
  };
  const result = await runner.run("securityReviewer", s);
  assert.equal(result.findings.length, 1);
  assert.equal(result.historicalUpdates?.length, 5);
  assert.equal(created, 1);
  assert.equal(prompts, 2);
  assert.equal(disabled, 1);
  await validateSecurityAttribution({
    ...s,
    results: { ...s.results, securityReviewer: result },
  });
  const context = await contextFor("securityReviewer", s);
  assert.deepEqual(context.currentFindingIds, ["verify-005"]);
});

test("explicit user risk acceptance survives an identical retry and rehydration, while new evidence asks again", async () => {
  const { cwd, cfg } = await fixture();
  cfg.qualityGates.commit.enabled = false;
  let asks = 0,
    changed = false;
  const runner = runnerFor(async (role, s) =>
    role === "securityReviewer"
      ? {
          findings: [
            {
              ...(await finding(s)),
              classification: "ACCEPTED_RISK",
              attribution: "INTRODUCED",
              attributionEvidence: {
                baselineHead: s.baseline.head,
                paths: [
                  {
                    path: "math.js",
                    baselineHash: await baselineFileHash(
                      cwd,
                      s.baseline.head,
                      "math.js",
                    ),
                    currentHash: (await hashes(cwd, ["math.js"]))["math.js"],
                  },
                ],
                comparison: "Changed branch risk",
                scopeReason: "Arithmetic contract",
              },
              ...(changed
                ? { evidence: "Materially new exploit demonstrated" }
                : {}),
            },
          ],
          summary: "Risk review",
        }
      : role === "tester"
        ? {
            type: "QUESTION_REQUEST",
            question: "Pause downstream work for retry verification",
            reason: "Fixture exercises repeated security review",
            blocking: true,
          }
        : undefined,
  );
  const engine = new WorkflowEngine(cwd, runner, {
    ...ui,
    approve: async (r) =>
      r.kind === "securityRisk" ? (asks++, ["yes"]) : ui.approve(r),
  });
  const s = await engine.start("Arithmetic fix", cfg);
  await engine.run(s);
  assert.equal(s.phase, "WAITING_USER", s.blocker);
  assert.equal(asks, 1);
  assert.equal(s.acceptedSecurityRisks.length, 1);
  const loaded = await engine.store.load(s.id);
  assert.equal(
    await engine.retryAgent(loaded, "securityReviewer", true),
    "prepared",
  );
  await engine.run(loaded);
  assert.equal(loaded.phase, "WAITING_USER", loaded.blocker);
  assert.equal(asks, 1);
  changed = true;
  assert.equal(
    await engine.retryAgent(loaded, "securityReviewer", true),
    "prepared",
  );
  await engine.run(loaded);
  assert.equal(loaded.phase, "WAITING_USER", loaded.blocker);
  assert.equal(asks, 2);
  loaded.results.pentester!.findings[0].severity = "critical";
  loaded.results.pentester!.findings[0].impact =
    "Materially greater compromise impact";
  await engine.store.save(loaded);
  assert.equal(
    await engine.retryAgent(loaded, "securityReviewer", true),
    "prepared",
  );
  await engine.run(loaded);
  assert.equal(loaded.phase, "WAITING_USER", loaded.blocker);
  assert.equal(asks, 3);
});

test("prior unrelated findings do not enlarge a later design Contract; explicit scope extensions require a new user decision", async () => {
  const { cwd, cfg } = await fixture();
  let approvals = 0;
  const runner = new FixtureRunner(async (role, s, n) => {
    if (role === "reviewer")
      return {
        ...contract,
        requiredChanges:
          n === 1
            ? contract.requiredChanges
            : [
                ...contract.requiredChanges,
                "Explicitly approved additional arithmetic behavior",
              ],
      };
    if (role === "pentester")
      return n === 1
        ? {
            status: "FINDINGS",
            findings: [
              origin(),
              {
                ...origin("introduced-1"),
                stableId: "introduced-arithmetic-risk",
                affectedComponent: "math.js",
              },
            ],
            coverage: ["Current changes"],
            limitations: [],
          }
        : output("pentester");
    if (role === "securityReviewer" && n === 1)
      return {
        findings: [
          await finding(s),
          {
            id: "introduced-1",
            classification: "CONFIRMED",
            route: "FIX_DESIGN",
            attribution: "INTRODUCED",
            evidence:
              "Changed arithmetic execution path requires reconsideration",
            attributionEvidence: {
              baselineHead: s.baseline.head,
              paths: [
                {
                  path: "math.js",
                  baselineHash: await baselineFileHash(
                    cwd,
                    s.baseline.head,
                    "math.js",
                  ),
                  currentHash: (await hashes(cwd, ["math.js"]))["math.js"],
                },
              ],
              comparison:
                "Current change breaks a cross-component security invariant",
              scopeReason: "Authorized arithmetic implementation",
              designReason:
                "A cross-component architectural decision is required",
            },
          },
        ],
        summary: "One current defect and one unrelated finding",
      };
    if (role === "implementor" && n === 2) {
      const context = await contextFor("implementor", s);
      assert.equal(context.authorizedSecurityRemediation.length, 1);
      assert.ok(
        !s.results.reviewer?.requiredChanges.some((c) =>
          /verification/i.test(c),
        ),
      );
    }
  });
  const engine = new WorkflowEngine(cwd, runner, {
    ...ui,
    approve: async (r) => {
      if (r.kind === "implementationScope") {
        approvals++;
        return approvals === 1 ? ["approve"] : undefined;
      }
      return undefined;
    },
  });
  const s = await engine.start("Fix arithmetic only", cfg);
  await engine.run(s);
  assert.equal(s.phase, "WAITING_USER");
  assert.equal(runner.counts.implementor, 1);
  assert.equal(s.scopeApprovals.length, 1);
  assert.equal(s.originalTask, "Fix arithmetic only");
  assert.equal(s.fullCycle, 2);
  engine.ui.approve = async (r) =>
    r.kind === "implementationScope" ? ["approve"] : undefined;
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.scopeApprovals.length, 2);
  assert.equal(s.originalTask, "Fix arithmetic only");
  assert.ok(s.commit?.files.includes("FINDINGS.md"));
  assert.equal(s.history.filter((e) => e.event === "FIX_DESIGN").length, 1);
});

test("8a62a5f4 regression replay: Laravel Address client_id Contract completes while unrelated verification is recorded", async () => {
  const { cwd, cfg } = await fixture();
  const before: Record<string, string> = {
    "app/Models/Address.php":
      "<?php class Address { public $client_id = null; }\n",
    "app/Http/Requests/AddressRequest.php":
      "<?php return ['client_id' => ['nullable', 'exists:clients,id']];\n",
    "app/Http/Controllers/AddressController.php":
      "<?php return Address::create($request->except('client_id'));\n",
    "app/Http/Resources/AddressResource.php":
      "<?php return ['client_id' => $this->client_id ?? null];\n",
    "database/migrations/address_client.php":
      "<?php $table->foreignId('client_id')->nullable()->constrained('clients');\n",
    "tests/address.test.mjs":
      "import {test} from 'node:test'; test('existing address coverage',()=>{});\n",
  };
  const after: Record<string, string> = {
    "app/Models/Address.php":
      "<?php class Address { protected $fillable = ['client_id']; }\n",
    "app/Http/Requests/AddressRequest.php":
      "<?php return ['client_id' => ['required', 'exists:clients,id']];\n",
    "app/Http/Controllers/AddressController.php":
      "<?php return Address::create($request->validated());\n",
    "app/Http/Resources/AddressResource.php":
      "<?php return ['client_id' => $this->client_id];\n",
    "database/migrations/address_client.php":
      "<?php $table->foreignId('client_id')->constrained('clients');\n",
    "tests/address.test.mjs":
      "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync as read} from 'node:fs'; test('Address client_id is required consistently',()=>{assert.match(read('app/Http/Requests/AddressRequest.php','utf8'), /required/);assert.doesNotMatch(read('database/migrations/address_client.php','utf8'), /nullable/);assert.match(read('app/Http/Controllers/AddressController.php','utf8'), /validated/);assert.doesNotMatch(read('app/Http/Resources/AddressResource.php','utf8'), /\\?\\?/);});\n",
  };
  for (const [path, bytes] of Object.entries(before)) {
    await mkdir(join(cwd, path.slice(0, path.lastIndexOf("/"))), {
      recursive: true,
    });
    await writeFile(join(cwd, path), bytes);
  }
  await git(cwd, ["add", "--", ...Object.keys(before)]);
  await git(cwd, ["commit", "-m", "Laravel Address replay fixture"]);
  cfg.commands = [
    {
      id: "address-tests",
      executable: process.execPath,
      args: ["--test", "tests/address.test.mjs"],
      purpose: "test",
      timeoutMs: 30000,
    },
  ];
  const addressContract = {
    ...contract,
    goal: "Require Address.client_id",
    filesToModify: Object.keys(after),
    requiredChanges: [
      "Make client_id non-nullable; require it in API requests; preserve controller and resource consistency; extend existing coverage",
    ],
    requiredTests: [
      {
        description: "Required Address.client_id coverage",
        action: "modify" as const,
        file: "tests/address.test.mjs",
      },
    ],
  };
  const runner = runnerFor(async (role) => {
    if (role === "reviewer") return addressContract;
    if (role === "implementor") {
      for (const [path, bytes] of Object.entries(after))
        await writeFile(join(cwd, path), bytes);
      return {
        ...output("implementor"),
        summary: "Require Address.client_id",
        changedFiles: Object.keys(after),
      };
    }
  });
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start(
    "Make Address.client_id non-nullable, require it in Laravel API requests, update controller/resources and extend existing tests",
    cfg,
  );
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.fullCycle, 1);
  assert.equal(s.localFixCycle, 0);
  assert.ok(!s.history.some((e) => e.event === "FIX_DESIGN"));
  assert.equal(s.results.tester?.status, "PASS");
  assert.deepEqual(
    s.commit?.files.sort(),
    [...Object.keys(after), "FINDINGS.md"].sort(),
  );
  assert.equal(
    await git(cwd, ["show", "HEAD:verification.js"]),
    "export const verify = () => true;\n",
  );
  assert.match(
    await git(cwd, ["show", "HEAD:FINDINGS.md"]),
    /PRE_EXISTING_UNRELATED/,
  );
});

test("scope approval cannot authorize a Contract changed after the prompt was rendered", async () => {
  const { cwd, cfg } = await fixture();
  const runner = new FixtureRunner();
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Address.client_id only", cfg);
  engine.ui.approve = async (request) => {
    if (request.kind === "implementationScope") {
      s.results.reviewer = {
        ...s.results.reviewer!,
        requiredChanges: ["Unapproved authentication redesign"],
      };
      return ["approve"];
    }
    return undefined;
  };
  await engine.run(s);
  assert.equal(s.phase, "BLOCKED");
  assert.match(s.blocker ?? "", /Contract changed/);
  assert.ok(!runner.calls.includes("implementor"));
  assert.equal(s.scopeApprovals.length, 0);
});

test("original task integrity survives rehydration and rejects a rewritten boundary", async () => {
  const { cwd, cfg } = await fixture();
  const { engine, s } = await prepared(cwd, cfg);
  const saved = await engine.store.load(s.id);
  assert.equal(saved.originalTask, "Address.client_id required");
  assert.equal(saved.originalTaskHash, s.originalTaskHash);
  saved.originalTask = "Unapproved authentication redesign";
  await assert.rejects(
    engine.store.save(saved),
    /Original task boundary integrity/,
  );
});

test("historical resolved and accepted findings are status history, never new current remediation requirements", async () => {
  const { cwd, cfg } = await fixture();
  const { engine, s } = await prepared(cwd, cfg);
  const base = await finding(s);
  s.securityFindingHistory = Array.from({ length: 5 }, (_, i) => ({
    identity: `historical-${i}`,
    evidenceHash: `historical-evidence-${i}`,
    status: i === 0 ? ("ACCEPTED_RISK" as const) : ("RESOLVED" as const),
    finding: {
      ...base,
      id: `old-${i}`,
      details: { ...origin(`old-${i}`), stableId: `historical-${i}` },
    },
    at: new Date().toISOString(),
  }));
  // Historical updates are reviewer observations; acceptance cannot be created by them.
  s.results.securityReviewer!.historicalUpdates = s.securityFindingHistory
    .slice(1)
    .map((h) => ({
      id: h.finding.id,
      status: "RESOLVED" as const,
      evidence: "Verified historical resolution remains applicable",
    }));
  await engine.store.save(s);
  const historicalReview = structuredClone(s.results.securityReviewer);
  await new WorkflowEngine(
    cwd,
    runnerFor(async (role) =>
      role === "securityReviewer" ? historicalReview : undefined,
    ),
    ui,
  ).run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.results.securityReviewer?.findings.length, 1);
  assert.equal(s.results.securityReviewer?.historicalUpdates?.length, 4);
  assert.equal(s.fullCycle, 1);
  assert.equal(s.localFixCycle, 0);
  assert.ok(s.securityFindingHistory.some((h) => h.status === "ACCEPTED_RISK"));
  const report = await git(cwd, ["show", "HEAD:FINDINGS.md"]);
  assert.equal((report.match(/## Status update /g) ?? []).length, 4);
});

test("undetermined attribution pauses security without starting remediation and supports targeted attribution retry", async () => {
  const { cwd, cfg } = await fixture();
  const runner = runnerFor(async (role, s, n) =>
    role === "securityReviewer" && n === 1
      ? {
          findings: [
            {
              id: "verify-005",
              classification: "CONFIRMED",
              attribution: "UNDETERMINED",
              route: "FIX_DESIGN",
              evidence: "Baseline evidence is not yet available",
            },
          ],
          summary: "Attribution review required",
        }
      : undefined,
  );
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Address.client_id only", cfg);
  await engine.run(s);
  assert.equal(s.phase, "BLOCKED");
  assert.equal(s.fullCycle, 1);
  assert.equal(s.localFixCycle, 0);
  assert.equal(s.blockerMeta?.sourceAgent, "securityReviewer");
  assert.equal(
    s.results.securityReviewer?.findings[0].attribution,
    "UNDETERMINED",
  );
  assert.ok(!s.commit);
  await engine.retryAgent(s, "securityReviewer", true);
  const completed = await engine.run(s);
  assert.equal(completed.phase, "DONE", completed.blocker);
  assert.equal(runner.counts.implementor, 1);
  assert.equal(runner.counts.securityReviewer, 2);
  assert.ok(completed.commit?.files.includes("FINDINGS.md"));
});

test("an unchanged vulnerable execution region adjacent to authorized code remains out of scope", async () => {
  const { cwd, cfg } = await fixture();
  const vulnerable = "export const verify = () => true;\n";
  const baseline = "export const add = (a,b) => a-b;\n" + vulnerable;
  const current = "export const add = (a,b) => a+b;\n" + vulnerable;
  await writeFile(join(cwd, "math.js"), baseline);
  await git(cwd, ["add", "math.js"]);
  await git(cwd, ["commit", "-m", "adjacent vulnerability baseline"]);
  const runner = runnerFor(async (role, s) => {
    if (role === "implementor") {
      await writeFile(join(cwd, "math.js"), current);
      return output("implementor");
    }
    if (role === "securityReviewer") {
      const review = await finding(s);
      review.attributionEvidence.paths = [
        {
          path: "math.js",
          baselineHash: digest(baseline),
          currentHash: digest(current),
          unchangedRegion: {
            baselineStart:
              Buffer.byteLength(baseline) - Buffer.byteLength(vulnerable),
            baselineEnd: Buffer.byteLength(baseline),
            currentStart:
              Buffer.byteLength(current) - Buffer.byteLength(vulnerable),
            currentEnd: Buffer.byteLength(current),
            hash: digest(vulnerable),
          },
        },
      ] as any;
      return {
        findings: [review],
        summary: "Unchanged vulnerable region remains unrelated",
      };
    }
  });
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Correct arithmetic only", cfg);
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.localFixCycle, 0);
  assert.equal(s.fullCycle, 1);
  assert.match(
    await git(cwd, ["show", "HEAD:FINDINGS.md"]),
    /PRE_EXISTING_UNRELATED/,
  );
});

test("a resolved in-scope finding cannot restart remediation on identical evidence alone", async () => {
  const { cwd, cfg } = await fixture();
  const { s } = await prepared(cwd, cfg);
  const review = {
    ...(await finding(s)),
    attribution: "INTRODUCED" as const,
    route: "FIX_LOCAL" as const,
    evidence: "Same reviewed proof",
    attributionEvidence: {
      baselineHead: s.baseline.head,
      paths: [
        {
          path: "math.js",
          baselineHash: await baselineFileHash(cwd, s.baseline.head, "math.js"),
          currentHash: (await hashes(cwd, ["math.js"]))["math.js"],
        },
      ],
      comparison: "Changed branch proof",
      scopeReason: "Authorized arithmetic",
    },
  };
  const { findingIdentity, findingEvidenceHash } =
    await import("../src/workflow/security-scope.ts");
  s.securityFindingHistory = [
    {
      identity: findingIdentity(s, review),
      evidenceHash: findingEvidenceHash(review, s),
      status: "RESOLVED",
      finding: { ...review, classification: "FALSE_POSITIVE" },
      at: new Date().toISOString(),
    },
  ];
  const runner = runnerFor(async (role) =>
    role === "securityReviewer"
      ? { findings: [structuredClone(review)], summary: "Repeated old proof" }
      : undefined,
  );
  const engine = new WorkflowEngine(cwd, runner, ui);
  await engine.store.save(s);
  await engine.run(s);
  assert.equal(s.phase, "BLOCKED");
  assert.equal(
    s.results.securityReviewer?.findings[0].attribution,
    "UNDETERMINED",
  );
  assert.equal(s.fullCycle, 1);
  assert.equal(s.localFixCycle, 0);
  assert.ok(!s.history.some((e) => e.event === "FIX_LOCAL"));
});

test("independent introduced Reviewer finding reaches authorized local remediation context", async () => {
  const { cwd, cfg } = await fixture();
  const runner = new FixtureRunner(async (role, s, n) => {
    if (role === "securityReviewer" && n === 1)
      return {
        findings: [],
        additionalFindings: [
          {
            id: "independent-1",
            classification: "CONFIRMED",
            attribution: "INTRODUCED",
            route: "FIX_LOCAL",
            evidence: "Independent current implementation defect",
            details: {
              ...origin("independent-1"),
              stableId: "independent-implementation-defect",
              affectedComponent: "math.js",
            },
            attributionEvidence: {
              baselineHead: s.baseline.head,
              paths: [
                {
                  path: "math.js",
                  baselineHash: await baselineFileHash(
                    cwd,
                    s.baseline.head,
                    "math.js",
                  ),
                  currentHash: (await hashes(cwd, ["math.js"]))["math.js"],
                },
              ],
              comparison: "Changed branch violates a security boundary",
              scopeReason: "Authorized arithmetic implementation",
            },
          },
        ],
        summary: "Independent finding",
      };
    if (role === "implementor" && n === 2) {
      const context = await contextFor("implementor", s);
      assert.equal(context.authorizedSecurityRemediation.length, 1);
      assert.equal(
        context.authorizedSecurityRemediation[0].id,
        "independent-1",
      );
    }
  });
  const engine = new WorkflowEngine(cwd, runner, ui);
  const s = await engine.start("Correct arithmetic", cfg);
  await engine.run(s);
  assert.equal(s.phase, "DONE", s.blocker);
  assert.equal(s.localFixCycle, 1);
  assert.equal(runner.counts.implementor, 2);
  await assert.rejects(access(join(cwd, "FINDINGS.md")));
});

test("bounded output repair cannot discard a new confirmed discovery to satisfy the current ID set", async () => {
  const { cwd, cfg } = await fixture();
  const { s } = await prepared(cwd, cfg);
  const current = s.results.securityReviewer!.findings[0];
  const discovered = {
    ...current,
    id: "new-confirmed-1",
    details: {
      ...origin("new-confirmed-1"),
      stableId: "new-confirmed-independent-vulnerability",
    },
  };
  const responses = [
    {
      findings: [current, discovered],
      summary: "Current and independent discovery",
    },
    { findings: [current], summary: "Incorrect repair discards discovery" },
    {
      findings: [current],
      additionalFindings: [discovered],
      summary: "Preserve both current and independent findings",
    },
  ];
  let prompts = 0,
    disabled = 0;
  const runner = new PiRunner();
  runner.createSession = async () =>
    ({
      messages: [],
      prompt: async () => {
        prompts++;
      },
      getLastAssistantText: () => JSON.stringify(responses[prompts - 1]),
      setActiveToolsByName: (names: string[]) => {
        assert.deepEqual(names, []);
        disabled++;
      },
      extensionRunner: { emit: async () => {} },
      dispose() {},
      abort: async () => {},
    }) as any;
  const result = await runner.run("securityReviewer", s);
  assert.equal(prompts, 3);
  assert.equal(disabled, 2);
  assert.equal(result.findings.length, 1);
  assert.equal(result.additionalFindings?.[0].id, "new-confirmed-1");
});
