import type { Role } from "../src/agents/schemas.ts";
import type { WorkflowState } from "../src/workflow/state.ts";
import { digest, scopeApproved } from "../src/workflow/security-scope.ts";
import { contract } from "./helpers.ts";
import {
  WorkflowEngine as Engine,
  type EngineUI,
} from "../src/workflow/engine.ts";
import type { AgentRunner } from "../src/agents/runner.ts";
export type { EngineUI } from "../src/workflow/engine.ts";

/** Existing scenario fixtures explicitly authorize their generated Contract.
 * Scope-approval regression tests use the production Engine directly.
 */
export class WorkflowEngine extends Engine {
  constructor(cwd: string, runner: AgentRunner, ui: EngineUI) {
    super(cwd, runner, {
      ...ui,
      approve: (request, signal) =>
        request.kind === "implementationScope"
          ? Promise.resolve(["approve"])
          : (ui.approve?.(request, signal) ?? Promise.resolve(undefined)),
    });
  }
  override async invoke<R extends Role>(
    role: R,
    s: WorkflowState,
    signal?: AbortSignal,
    authoritative = s,
    manualStart = false,
  ) {
    // Low-level runner scenarios explicitly authorize a fixture Contract too.
    if (role === "implementor" && !scopeApproved(s)) {
      s.results.reviewer ??= contract;
      s.scopeApprovals.push({
        contract: s.results.reviewer,
        contractHash: digest(JSON.stringify(s.results.reviewer)),
        originalTaskHash: digest(s.originalTask ?? s.task),
        approvedAt: new Date().toISOString(),
      });
    }
    return super.invoke(role, s, signal, authoritative, manualStart);
  }
}
