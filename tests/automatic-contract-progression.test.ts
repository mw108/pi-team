import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { WorkflowEngine } from "../src/workflow/engine.ts";
import type { WorkflowState } from "../src/workflow/state.ts";
import { digest } from "../src/workflow/security-scope.ts";
import { git } from "../src/workflow/git.ts";
import { contextFor } from "../src/agents/context.ts";
import {
  TELEGRAM_INTERACTION_DISCOVERY_CHANNEL,
  UserInteractionService,
  type TelegramService,
} from "../src/integrations/user-interaction.ts";
import {
  config,
  contract,
  FixtureRunner,
  output,
  repository,
} from "./helpers.ts";

const noInteraction = {
  progress() {},
  ask: async () => {
    assert.fail("Unexpected clarification");
  },
  approve: async () => {
    assert.fail("Unexpected approval");
  },
};

async function persistedImplementation(obsoleteApproval: boolean) {
  const cwd = await repository();
  const initial = new WorkflowEngine(cwd, new FixtureRunner(), noInteraction);
  const state = await initial.start("Fix addition only", config());
  state.phase = "IMPLEMENT";
  for (const role of [
    "orchestrator",
    "researcher",
    "solver1",
    "solver2",
    "solver3",
    "critic",
    "reviewer",
  ] as const)
    (state.results as Record<string, unknown>)[role] = output(role);
  await initial.store.save(state);
  const raw = JSON.parse(await readFile(initial.store.path(state.id), "utf8"));
  if (obsoleteApproval) {
    raw.phase = "WAITING_USER";
    raw.resumePhase = "IMPLEMENT";
    raw.scopeApprovalRequest = {
      contractHash: digest(JSON.stringify(contract)),
      originalTaskHash: state.originalTaskHash,
    };
    raw.scopeApprovals = [];
    raw.pendingApproval = {
      kind: "implementationScope",
      title: "Approve implementation scope",
      prompt: JSON.stringify(contract),
      options: [
        { value: "approve", label: "Approve", description: "Exact Contract" },
      ],
    };
  }
  const saveRaw = () =>
    writeFile(initial.store.path(state.id), JSON.stringify(raw));
  await saveRaw();
  return { cwd, initial, state, raw, saveRaw };
}

for (const obsolete of [false, true])
  test(`restart progresses automatically to implementation; obsolete contract approval=${obsolete}`, async () => {
    const { cwd, state } = await persistedImplementation(obsolete);
    const runner = new FixtureRunner();
    const restarted = new WorkflowEngine(cwd, runner, noInteraction);
    const loaded = await restarted.store.load(state.id);
    assert.equal(loaded.phase, "IMPLEMENT");
    assert.equal(loaded.pendingApproval, undefined);
    assert.equal(loaded.resumePhase, undefined);
    await restarted.run(loaded);
    assert.equal(loaded.phase, "DONE", loaded.blocker);
    assert.equal(runner.counts.reviewer, undefined);
    assert.equal(runner.counts.implementor, 1);
    assert.deepEqual(loaded.commit?.files, ["math.js"]);
    assert.equal(loaded.questionCount, 0);
    assert.equal(
      loaded.history.filter(
        (e) => e.event === "legacy_contract_approval_removed",
      ).length,
      obsolete ? 1 : 0,
    );
    const saved = await restarted.store.load(state.id);
    await new WorkflowEngine(cwd, runner, noInteraction).run(saved);
    assert.equal(runner.counts.implementor, 1);
    assert.equal(saved.phase, "DONE");
    const serialized = await readFile(restarted.store.path(state.id), "utf8");
    assert.doesNotMatch(
      serialized,
      /"scopeApprovalRequest"|"scopeApprovals"|"implementationScope"/,
    );
  });

test("obsolete contract approval recovery still checks HEAD drift before implementation", async () => {
  const { cwd, state } = await persistedImplementation(true);
  await writeFile(join(cwd, "external.txt"), "Concurrent change\n");
  await git(cwd, ["add", "external.txt"]);
  await git(cwd, ["commit", "-m", "external change"]);
  const runner = new FixtureRunner();
  const restarted = new WorkflowEngine(cwd, runner, noInteraction);
  const loaded = await restarted.store.load(state.id);
  await restarted.run(loaded);
  assert.equal(loaded.phase, "BLOCKED");
  assert.match(loaded.blocker ?? "", /HEAD changed/);
  assert.ok(!runner.calls.includes("implementor"));
});

test("obsolete contract approval recovery retains sensitive file approval", async () => {
  const { cwd, state, raw, saveRaw } = await persistedImplementation(true);
  raw.results.reviewer = {
    ...contract,
    filesToModify: ["math.js", "package.json"],
  };
  raw.scopeApprovalRequest.contractHash = digest(
    JSON.stringify(raw.results.reviewer),
  );
  await saveRaw();
  const requests: string[] = [];
  const runner = new FixtureRunner();
  const restarted = new WorkflowEngine(cwd, runner, {
    ...noInteraction,
    approve: async (r) => {
      requests.push(r.kind);
      return undefined;
    },
  });
  const loaded = await restarted.store.load(state.id);
  await restarted.run(loaded);
  assert.equal(loaded.phase, "WAITING_USER");
  assert.equal(loaded.pendingApproval?.kind, "sensitivePaths");
  assert.deepEqual(requests, ["sensitivePaths"]);
  assert.ok(!runner.calls.includes("implementor"));
});

for (const mismatch of ["contract", "originalTask", "resumePhase"])
  test(`inconsistent obsolete approval recovery preserves the original state: ${mismatch}`, async () => {
    const { initial, state, raw, saveRaw } =
      await persistedImplementation(true);
    if (mismatch === "contract")
      raw.results.reviewer.requiredChanges = ["Unrelated redesign"];
    if (mismatch === "originalTask")
      raw.scopeApprovalRequest.originalTaskHash = "changed";
    if (mismatch === "resumePhase") raw.resumePhase = "COMMIT";
    await saveRaw();
    const before = await readFile(initial.store.path(state.id), "utf8");
    await assert.rejects(
      initial.store.load(state.id),
      /inconsistent recovery state/,
    );
    assert.equal(await readFile(initial.store.path(state.id), "utf8"), before);
  });

test("completed legacy contract decisions are archived once without becoming a new approval gate", async () => {
  const { cwd, initial, state, raw, saveRaw } =
    await persistedImplementation(false);
  const decision = {
    contract,
    contractHash: digest(JSON.stringify(contract)),
    originalTaskHash: state.originalTaskHash,
    approvedAt: new Date().toISOString(),
  };
  raw.scopeApprovals = [decision];
  await saveRaw();
  const runner = new FixtureRunner();
  const restarted = new WorkflowEngine(cwd, runner, noInteraction);
  const loaded = await initial.store.load(state.id);
  await restarted.run(loaded);
  assert.equal(loaded.phase, "DONE", loaded.blocker);
  const saved = await restarted.store.load(state.id);
  const archive = saved.history.filter(
    (e) => e.event === "legacy_contract_approval_archived",
  );
  assert.equal(archive.length, 1);
  assert.deepEqual(JSON.parse(archive[0].detail!), decision);
});

test("normal orchestration through the Telegram router sends no Contract approval or replacement confirmation", async () => {
  const cwd = await repository();
  const requests: Parameters<TelegramService["request"]>[0][] = [];
  const localRequests: unknown[] = [];
  const service: TelegramService = {
    protocolVersion: 1,
    state: "RUNNING",
    pendingCount: 0,
    capabilities: { completeDelivery: true },
    async request(request) {
      requests.push(request);
      return { requestId: request.id, selectedOptionIds: [], cancelled: true };
    },
  };
  const pi = {
    events: {
      emit(channel: string, value: { accept(service: TelegramService): void }) {
        if (channel === TELEGRAM_INTERACTION_DISCOVERY_CHANNEL)
          value.accept(service);
      },
    },
    appendEntry(_type: string, data: unknown) {
      localRequests.push(data);
    },
  } as unknown as ExtensionAPI;
  let state: WorkflowState;
  const interaction = new UserInteractionService(
    pi,
    { mode: "print", hasUI: false, cwd } as ExtensionContext,
    () => state,
  );
  const runner = new FixtureRunner(async (role, s) => {
    const context = await contextFor(role, s);
    assert.equal(
      context.originalTaskBoundary?.request ?? context.task,
      "Fix addition only",
    );
    if (role !== "reporter") {
      assert.equal(context.originalTaskBoundary.approvedContracts, undefined);
      assert.match(
        context.originalTaskBoundary.instruction,
        /cannot authorize unrelated functionality/,
      );
    }
  });
  const engine = new WorkflowEngine(cwd, runner, {
    progress() {},
    ask: (q, signal) => interaction.ask(q, signal),
    approve: (r, signal) => interaction.approve(r, signal),
  });
  const cfg = config();
  cfg.ui.approvals.transport = "telegram";
  state = await engine.start("Fix addition only", cfg);
  await engine.run(state);
  assert.equal(state.phase, "DONE", state.blocker);
  assert.equal(runner.counts.reviewer, 1);
  assert.equal(runner.counts.implementor, 1);
  assert.deepEqual(requests, []);
  assert.deepEqual(localRequests, []);
});
