import test from "node:test";
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config, contract, repository } from "./helpers.ts";
import { baseline } from "../src/workflow/git.ts";
import { newState } from "../src/workflow/state.ts";
import { discoverCommands } from "../src/agents/discovery.ts";
import { execute } from "../src/agents/commands.ts";
import {
  recordVerifiedCommandResult,
  repositoryEvidenceState,
  currentVerifiedCommandResults,
} from "../src/workflow/verified-commands.ts";
import {
  executeRequiredValidationStage,
  requiredValidationBlockReason,
} from "../src/workflow/required-validation-execution.ts";
import { PiRunner } from "../src/agents/runner.ts";

async function angularFixture() {
  const cwd = await repository();
  await writeFile(
    join(cwd, "package.json"),
    JSON.stringify({
      type: "module",
      scripts: {
        build: "node synthetic-build.js",
        test: "node synthetic-test.js",
      },
    }),
  );
  await writeFile(join(cwd, "angular.json"), "{}\n");
  await writeFile(
    join(cwd, "synthetic-build.js"),
    "console.log('synthetic angular build passed');\n",
  );
  await writeFile(
    join(cwd, "synthetic-test.js"),
    "console.log('10 test files passed'); console.log('158 tests passed');\n",
  );
  const cfg = config();
  cfg.commands = [];
  const state = newState(
    cwd,
    "Change the Angular frontend",
    cfg,
    await baseline(cwd),
  );
  state.results.reviewer = {
    ...contract,
    filesToModify: ["src/app.component.ts"],
    requiredTests: [
      {
        description: "Angular regression suite passes",
        action: "existing",
        file: "src/app.component.spec.ts",
        scope: "unit",
      },
    ],
  };
  state.results.implementor = {
    status: "IMPLEMENTED",
    summary: "Changed the Angular frontend",
    changedFiles: ["src/app.component.ts"],
    checks: [],
  };
  state.discoveredCommands = await discoverCommands(cwd);
  return { cwd, state };
}

async function addImplementorEvidence(
  state: Awaited<ReturnType<typeof angularFixture>>["state"],
) {
  for (const candidate of state.discoveredCommands) {
    const evidence = await execute(candidate.command, state.cwd);
    const verified = await recordVerifiedCommandResult(
      state,
      candidate.command,
      evidence,
      "implementor",
      1,
    );
    assert.ok(verified);
    state.verifiedCommandResults.push(verified);
  }
}

test("host executes the exact Angular incident obligations without a Tester tool call", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await addImplementorEvidence(state);
  const priorIds = state.verifiedCommandResults.map((item) => item.executionId);
  const approvals: string[] = [];
  const observed: string[] = [];

  const first = await executeRequiredValidationStage({
    state,
    attempt: 1,
    runtimeApproval: async (command, request, _signal, _wait, context) => {
      approvals.push(command.id);
      assert.match(request.purpose, new RegExp(command.id));
      assert.equal(context?.requiresExplicitMutationApproval, true);
      return "allow";
    },
    onResult: async (command, evidence) => {
      observed.push(command.id);
      const verified = await recordVerifiedCommandResult(
        state,
        command,
        evidence,
        "tester",
        1,
      );
      assert.ok(verified);
      state.verifiedCommandResults.push(verified);
    },
  });

  assert.equal(first.blocked, undefined);
  assert.deepEqual(first.required.map((command) => command.id).sort(), [
    "detected-063ff8887a48",
    "detected-8c6935abb5ae",
  ]);
  assert.deepEqual(first.executed.sort(), [
    "detected-063ff8887a48",
    "detected-8c6935abb5ae",
  ]);
  assert.deepEqual(observed.sort(), first.executed.sort());
  assert.equal(approvals.length, 2);
  assert.equal(first.matches.length, 2);
  assert.ok(first.matches.every((match) => match.matchType === "EXACT"));
  assert.ok(
    priorIds.every((executionId) =>
      state.verifiedCommandResults.some(
        (item) =>
          item.executionId === executionId && item.agent === "implementor",
      ),
    ),
    "Implementor audit evidence must remain intact",
  );

  const testerEvidence = currentVerifiedCommandResults(
    state,
    await repositoryEvidenceState(state),
  ).filter((item) => item.agent === "tester");
  assert.equal(testerEvidence.length, 2);

  const second = await executeRequiredValidationStage({
    state,
    attempt: 2,
    runtimeApproval: async () => {
      throw new Error("current persisted Tester evidence should be reused");
    },
    onResult: async () => {
      throw new Error("no duplicate execution should occur on retry");
    },
  });
  assert.deepEqual(second.executed, []);
  assert.equal(second.matches.length, 2);
  assert.equal(state.verifiedCommandResults.length, 4);
});

test("PiRunner resolves required validations before accepting an empty-command Tester PASS", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await addImplementorEvidence(state);
  let promptInput: any;
  let testerEvidenceAtPrompt = 0;
  const runner = new PiRunner();
  runner.createSession = async () =>
    ({
      messages: [],
      prompt: async (input: string) => {
        promptInput = JSON.parse(input);
        testerEvidenceAtPrompt = state.verifiedCommandResults.filter(
          (item) => item.agent === "tester",
        ).length;
      },
      getLastAssistantText: () =>
        JSON.stringify({ status: "PASS", commands: [], failedAreas: [] }),
      extensionRunner: { emit: async () => {} },
      dispose: () => {},
      abort: async () => {},
    }) as any;

  const result = (await runner.run(
    "tester",
    state,
    undefined,
    undefined,
    2,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => "allow",
  )) as any;

  assert.equal(testerEvidenceAtPrompt, 2);
  assert.equal(promptInput.requiredValidationExecution.owner, "host");
  assert.deepEqual(
    promptInput.requiredValidationExecution.executedObligationIds.sort(),
    ["detected-063ff8887a48", "detected-8c6935abb5ae"],
  );
  assert.equal(result.status, "PASS", result.reason);
  assert.equal(result.commands.length, 2);
  assert.ok(result.commands.every((item: any) => item.exitCode === 0));
  assert.equal(result.validationOutcomes.length, 2);
});

test("historical Implementor evidence is audit-only and cannot satisfy TEST obligations", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await addImplementorEvidence(state);
  let executions = 0;
  const stage = await executeRequiredValidationStage({
    state,
    attempt: 3,
    runtimeApproval: async () => "allow",
    onResult: async (command, evidence) => {
      executions++;
      const verified = await recordVerifiedCommandResult(
        state,
        command,
        evidence,
        "tester",
        3,
      );
      assert.ok(verified);
      state.verifiedCommandResults.push(verified);
    },
  });
  assert.equal(executions, 2);
  assert.equal(stage.matches.length, 2);
  assert.ok(stage.matches.every((match) => match.executionId));
});

test("a JavaScript lockfile change invalidates persisted host validation evidence", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let executions = 0;
  const run = (attempt: number) =>
    executeRequiredValidationStage({
      state,
      attempt,
      runtimeApproval: async () => "allow",
      onResult: async (command, evidence) => {
        executions++;
        const verified = await recordVerifiedCommandResult(
          state,
          command,
          evidence,
          "tester",
          attempt,
        );
        assert.ok(verified);
        state.verifiedCommandResults.push(verified);
      },
    });

  assert.equal((await run(1)).executed.length, 2);
  await writeFile(join(cwd, "package-lock.json"), '{"lockfileVersion":3}\n');
  const retried = await run(2);
  assert.equal(retried.executed.length, 2);
  assert.equal(executions, 4);
  assert.ok(
    state.verifiedCommandResults
      .filter((item) => item.attempt === 2)
      .every(
        (item) => item.repoState.validationConfigHashes?.["package-lock.json"],
      ),
  );
});

test("repository drift during the validation batch blocks a mixed-state verdict", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, "synthetic-test.js"),
    "import { mkdirSync, writeFileSync } from 'node:fs'; mkdirSync('src', { recursive: true }); writeFileSync('src/app.component.ts', 'changed during validation\\n'); console.log('158 tests passed');\n",
  );
  const stage = await executeRequiredValidationStage({
    state,
    attempt: 1,
    runtimeApproval: async () => "allow",
    onResult: async (command, evidence) => {
      const verified = await recordVerifiedCommandResult(
        state,
        command,
        evidence,
        "tester",
        1,
      );
      assert.ok(verified);
      state.verifiedCommandResults.push(verified);
    },
  });
  assert.equal(stage.blocked?.code, "REPOSITORY_CHANGED_DURING_VALIDATION");
  assert.equal(stage.matches.length, 1);
  assert.match(
    requiredValidationBlockReason(stage.blocked!),
    /one current state/,
  );
});

test("authorization denial blocks the exact obligation without starting a process", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let observed = false;
  const stage = await executeRequiredValidationStage({
    state,
    attempt: 1,
    runtimeApproval: async () => "deny",
    onResult: async () => {
      observed = true;
    },
  });
  assert.equal(observed, false);
  assert.ok(stage.blocked);
  assert.match(stage.blocked.code, /DENIED/);
  assert.match(
    requiredValidationBlockReason(stage.blocked),
    /Required obligation:\ndetected-/,
  );
  assert.equal(state.verifiedCommandResults.length, 0);
});

test("a missing executable produces an actionable host blocker and no PASS evidence", async (t) => {
  const cwd = await repository();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const cfg = config();
  cfg.commands = [
    {
      id: "required-missing-tool",
      executable: "pi-team-definitely-missing-executable",
      args: ["--check"],
      purpose: "static",
      timeoutMs: 1_000,
    },
  ];
  const state = newState(cwd, "Validate the project", cfg, await baseline(cwd));
  const stage = await executeRequiredValidationStage({
    state,
    attempt: 1,
    onResult: async () => {
      throw new Error("a process that never starts must not create evidence");
    },
  });
  assert.equal(stage.blocked?.code, "EXECUTABLE_NOT_FOUND");
  assert.match(requiredValidationBlockReason(stage.blocked!), /Executable/);
  assert.equal(state.verifiedCommandResults.length, 0);
});

for (const recovered of ["pass", "assertion"] as const) {
  test(`Tester retry recovers runtime failure after restart: ${recovered}`, async (t) => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { StateStore } = await import("../src/workflow/persistence.ts");
    const { transition } = await import("../src/workflow/router.ts");
    const { classifyVerifiedCommand } =
      await import("../src/workflow/verified-commands.ts");
    const fixture = await angularFixture();
    let state = fixture.state;
    const cwd = fixture.cwd;
    const external = await mkdtemp(join(tmpdir(), "pi-team-runtime-"));
    t.after(() =>
      Promise.all([
        rm(cwd, { recursive: true, force: true }),
        rm(external, { recursive: true, force: true }),
      ]),
    );
    const marker = join(external, "runtime.json");
    await writeFile(marker, JSON.stringify("incompatible"));
    // Only external execution-environment state changes between attempts.
    for (const name of ["synthetic-build.js", "synthetic-test.js"])
      await writeFile(
        join(cwd, name),
        `import { readFileSync } from 'node:fs';
const runtime = JSON.parse(readFileSync(${JSON.stringify(marker)}, 'utf8'));
if (runtime === 'incompatible') { console.error('Node.js version v18.19.1 detected.\\nThe Angular CLI requires a minimum Node.js version v22.22.3 or v24.15.0 or v26.0.0.'); process.exit(3); }
${name.includes("test") ? "if (runtime === 'assertion') { console.log('Tests: 1 failed, 334 passed\\nAssertionError: expected true'); process.exit(1); }" : ""}
console.log('335 tests passed');
`,
      );
    const snapshot = await repositoryEvidenceState(state);
    const approvals: string[] = [];
    const runner = new PiRunner();
    runner.createSession = async () =>
      ({
        messages: [],
        prompt: async () => {},
        getLastAssistantText: () =>
          JSON.stringify({ status: "PASS", commands: [], failedAreas: [] }),
        extensionRunner: { emit: async () => {} },
        dispose: () => {},
        abort: async () => {},
      }) as any;
    const run = (attempt: number) =>
      runner.run(
        "tester",
        state,
        undefined,
        undefined,
        attempt,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        async (command) => {
          approvals.push(command.id);
          return "allow";
        },
      ) as Promise<any>;
    const initial = await run(1);
    assert.equal(initial.status, "BLOCKED");
    assert.ok(
      initial.validationOutcomes.every(
        (item: any) => item.outcome === "INFRASTRUCTURE_ERROR",
      ),
    );
    assert.match(initial.reason, /runtime.*execution environment/i);
    const originalIds = state.verifiedCommandResults.map(
      (item) => item.executionId,
    );
    const store = new StateStore(cwd);
    await store.save(state);
    state = await store.load(state.id);
    for (const decision of ["deny", "pending"] as const) {
      const blocked = await executeRequiredValidationStage({
        state,
        attempt: 2,
        runtimeApproval: async () => decision,
        onResult: async () => {
          assert.fail("old one-shot approval must not be replayed");
        },
      });
      assert.match(
        blocked.blocked!.code,
        decision === "deny" ? /DENIED/ : /PENDING/,
      );
      assert.equal(state.verifiedCommandResults.length, 2);
    }
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      executeRequiredValidationStage({
        state,
        attempt: 2,
        signal: controller.signal,
        onResult: async () => {
          assert.fail("cancelled retry cannot execute");
        },
      }),
      /interrupted/,
    );
    const unchanged = await run(2);
    assert.equal(unchanged.status, "BLOCKED");
    assert.match(unchanged.reason, /Correct the runtime/);
    assert.equal(state.verifiedCommandResults.length, 4);
    await writeFile(marker, JSON.stringify(recovered));
    const result = await run(3);
    assert.deepEqual(await repositoryEvidenceState(state), snapshot);
    assert.equal(
      result.status,
      recovered === "pass" ? "PASS" : "FAIL",
      result.reason,
    );
    assert.equal(state.verifiedCommandResults.length, 6);
    assert.ok(
      originalIds.every((id) =>
        state.verifiedCommandResults.some((item) => item.executionId === id),
      ),
    );
    for (const attempt of [1, 2, 3])
      assert.deepEqual(
        state.verifiedCommandResults
          .filter((item) => item.attempt === attempt)
          .map((item) => [item.command.executable, item.command.args])
          .sort(),
        [
          ["npm", ["run", "build"]],
          ["npm", ["test"]],
        ].sort(),
      );
    assert.equal(approvals.length, 6);
    const current = currentVerifiedCommandResults(state, snapshot);
    assert.equal(current.length, 2);
    assert.ok(current.every((item) => item.attempt === 3));
    if (recovered === "assertion") {
      assert.equal(result.classification, "FIX_LOCAL");
      assert.ok(result.failureFingerprint);
      assert.equal(
        classifyVerifiedCommand(
          current.find((item) => item.command.args[0] === "test")!,
        ).category,
        "TEST_FAILURE",
      );
      state.results.tester = result;
      state.phase = "TEST";
      transition(state);
      assert.equal(state.phase, "IMPLEMENT");
    }
    await store.save(state);
    assert.equal((await store.load(state.id)).verifiedCommandResults.length, 6);
  });
}

test("supplemental Vitest initialization failures neither replace nor block required project scripts", async (t) => {
  const { cwd, state } = await angularFixture();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const runner = new PiRunner();
  runner.createSession = async () =>
    ({
      messages: [],
      prompt: async () => {
        const command = {
          id: "supplemental-vitest",
          executable: "npx",
          args: ["vitest", "run"],
          purpose: "test" as const,
          timeoutMs: 1000,
        };
        const result = await recordVerifiedCommandResult(
          state,
          command,
          {
            id: command.id,
            exitCode: 1,
            output:
              "ReferenceError: window is not defined; localStorage is not defined",
            sandbox: {
              mode: "none",
              network: "host",
              temporaryHome: true,
              filesystemIsolation: false,
            },
          },
          "tester",
          1,
        );
        assert.ok(result);
        state.verifiedCommandResults.push(result);
      },
      getLastAssistantText: () =>
        JSON.stringify({ status: "PASS", commands: [], failedAreas: [] }),
      extensionRunner: { emit: async () => {} },
      dispose: () => {},
      abort: async () => {},
    }) as any;
  const result = (await runner.run(
    "tester",
    state,
    undefined,
    undefined,
    1,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => "allow",
  )) as any;
  assert.equal(result.status, "PASS", result.reason);
  const supplemental = result.validationOutcomes.find(
    (item: any) => item.id === "supplemental-vitest",
  );
  assert.equal(supplemental.outcome, "INDETERMINATE");
  assert.equal(supplemental.applicability, "OPTIONAL");
  assert.equal(supplemental.requiredCommandId, undefined);
  assert.equal(
    result.validationOutcomes.filter((item: any) => item.requiredCommandId)
      .length,
    2,
  );
  assert.equal(state.verifiedCommandResults.length, 3);
});

test("manual engine Tester retry replaces persisted environment evidence without rerunning upstream roles", async (t) => {
  const { WorkflowEngine } = await import("../src/workflow/engine.ts");
  const { FixtureRunner } = await import("./helpers.ts");
  const cwd = await repository();
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const cfg = config();
  cfg.qualityGates.commit.enabled = false;
  const tester = new PiRunner();
  tester.createSession = async () =>
    ({
      messages: [],
      prompt: async () => {},
      getLastAssistantText: () =>
        JSON.stringify({ status: "PASS", commands: [], failedAreas: [] }),
      extensionRunner: { emit: async () => {} },
      dispose: () => {},
      abort: async () => {},
    }) as any;
  const fixtureRunner = new FixtureRunner();
  let testerAttempts = 0;
  const engineRunner = {
    run: async (...args: Parameters<PiRunner["run"]>) => {
      const [role] = args;
      if (role !== "tester") return fixtureRunner.run(...args);
      testerAttempts++;
      if (testerAttempts === 1) {
        const command = cfg.commands[0];
        await args[13]!(command, {
          id: command.id,
          exitCode: 3,
          output:
            "The Angular CLI requires a minimum Node.js version compatible with this CLI.",
          sandbox: {
            mode: "none",
            network: "host",
            temporaryHome: true,
            filesystemIsolation: false,
          },
        });
      }
      return tester.run(...args);
    },
  };
  const ui = { progress: () => {}, ask: async () => undefined };
  const engine = new WorkflowEngine(cwd, engineRunner, ui);
  const state = await engine.start("Fix addition", cfg);
  await engine.run(state);
  assert.equal(state.phase, "BLOCKED", state.blocker);
  assert.match(state.blocker!, /Runtime\/toolchain incompatibility/);
  const upstreamCalls = fixtureRunner.calls.filter((role) => role !== "tester");
  const restarted = new WorkflowEngine(cwd, engineRunner, ui);
  const loaded = await restarted.store.load(state.id);
  const { getWorkflowRecoveryPlan } =
    await import("../src/workflow/recovery.ts");
  const plan = await getWorkflowRecoveryPlan(loaded, cwd);
  assert.equal(plan.kind, "completed-quality-gate-blocked");
  assert.match(plan.reason, /execution environment/);
  assert.ok(
    plan.actions.some((action) => action.command === "/team-retry tester"),
  );
  assert.equal(await restarted.retryAgent(loaded, "tester"), "prepared");
  await restarted.run(loaded);
  assert.equal(loaded.results.tester?.status, "PASS", loaded.blocker);
  assert.equal(loaded.phase, "DONE", loaded.blocker);
  assert.deepEqual(
    fixtureRunner.calls.filter(
      (role) => role !== "tester" && role !== "reporter",
    ),
    upstreamCalls.filter((role) => role !== "reporter"),
  );
  const evidence = loaded.verifiedCommandResults.filter(
    (item) => item.agent === "tester",
  );
  assert.equal(evidence.length, 2);
  assert.deepEqual(
    evidence.map((item) => [item.attempt, item.exitCode]),
    [
      [1, 3],
      [2, 0],
    ],
  );
  assert.ok(
    loaded.history.some(
      (event) =>
        event.event === "agent_attempt_started" &&
        event.meta?.agent === "tester" &&
        event.meta?.trigger === "manual_retry",
    ),
  );
});
