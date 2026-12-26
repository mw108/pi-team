import test from "node:test";
import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
  terminalApprovalComponent,
  askLongApproval,
} from "../src/integrations/terminal-approval.ts";
import type { ApprovalRequest } from "../src/workflow/state.ts";

function request(content: string): ApprovalRequest {
  return {
    kind: "runtimeCommand",
    title: "Implementor command approval",
    prompt: `Workflow: isolated-fixture\nAgent: implementor\nMutation risk: UNKNOWN\nCommand: node -e ${content}\nEND_OF_COMMAND`,
    options: [
      {
        value: "allow_once",
        label: "Allow once",
        description: "One execution",
      },
      {
        value: "allow_workflow",
        label: "Allow for workflow",
        description: "This workflow",
      },
      { value: "deny", label: "Deny", description: "No execution" },
    ],
  };
}
const theme = { fg: (_color: any, text: string) => text };
for (const [width, height] of [
  [80, 24],
  [100, 30],
  [120, 40],
  [40, 24],
]) {
  for (const content of [
    "x".repeat(1000),
    "x".repeat(5000),
    "x".repeat(12000),
    "const a = 1;\n".repeat(1000),
    "/long/path/".repeat(1000),
    "日本🙂".repeat(3000),
  ]) {
    test(`bounded terminal ${width}x${height}, ${content.length} characters`, () => {
      let result: string[] | undefined;
      const component = terminalApprovalComponent(
        request(content),
        () => height,
        theme,
        (value) => {
          result = value;
        },
      );
      const preview = component.render(width);
      assert.ok(preview.length <= height - 4);
      assert.ok(preview.every((line) => visibleWidth(line) <= width));
      assert.match(preview.join("\n"), /UNKNOWN/);
      assert.match(preview.join("\n"), /Allow once/);
      assert.match(preview.join("\n"), /Allow for workflow/);
      assert.match(preview.join("\n"), /Deny/);
      component.handleInput("\r");
      assert.match(component.render(width).join("\n"), /Full review/);
      component.handleInput("\x1b[F");
      assert.match(component.render(width).join("\n"), /END_OF_COMMAND/);
      component.handleInput("\x1b[H");
      assert.match(
        component.render(width).join("\n"),
        /Workflow: isolated-fixture/,
      );
      component.handleInput("\x1b");
      component.handleInput("\x1b[B");
      component.handleInput("\r");
      assert.deepEqual(result, ["allow_once"]);
    });
  }
}
for (const [downs, expected] of [
  [2, ["allow_workflow"]],
  [3, ["deny"]],
  [4, undefined],
] as const) {
  test(`bounded terminal decision ${downs}`, () => {
    let result: unknown = "pending";
    const component = terminalApprovalComponent(
      request("x".repeat(10000)),
      () => 24,
      theme,
      (value) => {
        result = value;
      },
    );
    for (let i = 0; i < downs; i++) component.handleInput("\x1b[B");
    component.handleInput("\r");
    assert.deepEqual(result, expected);
  });
}
test("abort closes a long terminal review and late decisions cannot authorize", async () => {
  const controller = new AbortController();
  let component: ReturnType<typeof terminalApprovalComponent>;
  const context = {
    ui: {
      custom: (factory: any) =>
        new Promise((resolve) => {
          component = factory(
            { terminal: { rows: 24 }, requestRender() {} },
            theme,
            {},
            resolve,
          );
        }),
    },
  };
  const pending = askLongApproval(
    context as any,
    request("x".repeat(12000)),
    controller.signal,
  );
  controller.abort();
  assert.equal(await pending, undefined);
  component!.handleInput("\x1b[B");
  component!.handleInput("\r");
  assert.equal(await pending, undefined);
});
