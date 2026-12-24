import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { WorkflowEngine } from "../src/workflow/engine.ts";
import { config, FixtureRunner, repository } from "./helpers.ts";
import { digest } from "../src/workflow/security-scope.ts";
import { git, hashes } from "../src/workflow/git.ts";

for (const existing of [false, true])
  test(`unrelated high severity finding is committed with implementation; existing report=${existing}`, async () => {
    const cwd = await repository();
    await writeFile(
      join(cwd, "verification.js"),
      "export const verify = () => true;\n",
    );
    if (existing)
      await writeFile(
        join(cwd, "FINDINGS.md"),
        "# User findings\n\nPreserve this entry.\n",
      );
    await git(cwd, [
      "add",
      "verification.js",
      ...(existing ? ["FINDINGS.md"] : []),
    ]);
    await git(cwd, ["commit", "-m", "fixture verification baseline"]);
    const cfg = config();
    cfg.qualityGates.pentest.enabled = true;
    const runner = new FixtureRunner(async (role, s) => {
      if (role === "pentester")
        return {
          status: "FINDINGS",
          findings: [
            {
              id: "verify-005",
              title: "Verification bypass",
              severity: "high",
              category: "verification",
              affectedComponent: "verification.js",
              reproductionSteps: ["Call verify without a signed link"],
              evidence: "Baseline verification returns true",
              impact: "Verification bypass",
              suggestedFix: "Require signed verification links",
            },
          ],
          coverage: ["Changed paths and verification"],
          limitations: [],
        };
      if (role === "securityReviewer") {
        const hash = (await hashes(cwd, ["verification.js"]))[
          "verification.js"
        ];
        return {
          findings: [
            {
              id: "verify-005",
              classification: "CONFIRMED",
              evidence: "Unchanged baseline behavior",
              attribution: "PRE_EXISTING_UNRELATED",
              attributionEvidence: {
                baselineHead: s.baseline.head,
                paths: [
                  {
                    path: "verification.js",
                    baselineHash: hash,
                    currentHash: hash,
                  },
                ],
                comparison:
                  "Same verification execution path before and after arithmetic change",
                scopeReason: "Arithmetic change does not alter verification",
              },
            },
          ],
          summary: "Document unrelated verification vulnerability",
        };
      }
    });
    const engine = new WorkflowEngine(cwd, runner, {
      progress() {},
      ask: async () => undefined,
      approve: async (r) =>
        r.kind === "implementationScope" ? ["approve"] : undefined,
    });
    const s = await engine.start("Fix addition only", cfg);
    await engine.run(s);
    assert.equal(
      s.phase,
      "DONE",
      s.blocker ?? JSON.stringify(s.pendingApproval),
    );
    assert.equal(s.fullCycle, 1);
    assert.equal(s.localFixCycle, 0);
    assert.equal(
      s.results.reporter?.validation.find((entry) => entry.label === "Pentest")
        ?.status,
      "warning",
    );
    const report = await readFile(join(cwd, "FINDINGS.md"), "utf8");
    assert.match(report, /PRE_EXISTING_UNRELATED/);
    if (existing) assert.match(report, /Preserve this entry/);
    assert.equal(await git(cwd, ["show", "HEAD:FINDINGS.md"]), report);
    assert.equal(s.managedFindings?.contentHash, digest(report));
    assert.ok(s.managedFindings?.transitions.length);
    const transition = s.managedFindings!.transitions.at(-1)!;
    assert.notEqual(transition.before.id, transition.after.id);
    const reportEntry = transition.after.entries.find(
      (e) => e.path === "FINDINGS.md",
    );
    assert.equal(reportEntry?.hash, digest(report));
    assert.equal(reportEntry?.untracked, !existing);
    assert.equal(s.gateRepositorySnapshot?.id, transition.after.id);
    assert.deepEqual(s.commit?.files.sort(), ["FINDINGS.md", "math.js"]);
  });

test("agent contract cannot authorize implementation without explicit user scope approval", async () => {
  const cwd = await repository();
  const runner = new FixtureRunner();
  const engine = new WorkflowEngine(cwd, runner, {
    progress() {},
    ask: async () => undefined,
  });
  const s = await engine.start("Fix addition only", config());
  await engine.run(s);
  assert.equal(s.phase, "WAITING_USER");
  assert.equal(s.pendingApproval?.kind, "implementationScope");
  assert.equal(s.originalTask, "Fix addition only");
  assert.ok(!runner.calls.includes("implementor"));
  await assert.rejects(
    engine.invoke("implementor", s),
    /explicitly approved Contract/,
  );
  assert.ok(!runner.calls.includes("implementor"));
});

import { newState } from "../src/workflow/state.ts";
import { transition } from "../src/workflow/router.ts";
for (const attribution of [
  "INTRODUCED",
  "REGRESSION",
  "MATERIALLY_WORSENED",
  "PRE_EXISTING_UNRELATED",
  "UNDETERMINED",
] as const)
  for (const route of ["FIX_LOCAL", "FIX_DESIGN"] as const)
    test(`${attribution} routes ${route} independently of high severity`, () => {
      const s = newState(
        "/tmp/scope-test",
        "Address.client_id required",
        config(),
        { head: null, dirtyPaths: [], status: "", diff: "", cachedDiff: "" },
      );
      s.phase = "SECURITY_REVIEW";
      s.results.securityReviewer = {
        summary: "Attribution review",
        findings: [
          {
            id: "F1",
            classification: "CONFIRMED",
            evidence: "Execution path comparison",
            attribution,
            route,
            attributionEvidence: {
              baselineHead: null,
              paths: [
                {
                  path: "Address.php",
                  baselineHash: "before",
                  currentHash: "after",
                },
              ],
              comparison: "Causal execution path comparison",
              scopeReason: "Address contract",
              designReason: "Architecture decision required",
            },
          },
        ],
      };
      transition(s);
      assert.equal(
        s.phase,
        attribution === "UNDETERMINED"
          ? "BLOCKED"
          : attribution === "PRE_EXISTING_UNRELATED"
            ? "TEST"
            : route === "FIX_LOCAL"
              ? "IMPLEMENT"
              : "RESEARCH",
      );
    });
