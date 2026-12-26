import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { loadConfig } from "../src/config/loader.ts";
import { UserInteractionService } from "../src/integrations/user-interaction.ts";
import {
  withTerminalPrompt,
  withApprovalPrompt,
} from "../src/integrations/approval-presentation.ts";
import type { WorkflowState } from "../src/workflow/state.ts";

// Deterministic Telegram API double, actual companion service/transport, actual
// Pi 1.4 TUI. No Telegram credentials, project command, or model call is used.
export default function smoke(pi: ExtensionAPI) {
  pi.registerCommand("long-approval-smoke", {
    description:
      "Synthetic complete Telegram delivery and bounded terminal review",
    handler: async (args, ctx) => {
      const scenario = args.trim() || "long";
      const { config } = await loadConfig(ctx.cwd);
      config.ui.approvals.transport = "telegram";
      const state = {
        id: "synthetic-workflow",
        cwd: ctx.cwd,
        config,
      } as WorkflowState;
      const companion = resolve(ctx.cwd, "../pi-ask-user-telegram/src");
      const { Transport } = await import(
        pathToFileURL(resolve(companion, "transport.ts")).href
      );
      const { createTelegramInteractionService } = await import(
        pathToFileURL(resolve(companion, "service.ts")).href
      );
      const calls: { method: string; body: any }[] = [];
      let next = 100;
      let transport: any;
      const api = {
        async call(method: string, body: any) {
          calls.push({ method, body });
          if (method === "sendMessage") {
            if (scenario === "failure" && next === 101)
              throw new Error("Synthetic part delivery failure");
            const message_id = next++;
            if (body.reply_markup)
              setTimeout(() => {
                const update = {
                  update_id: 1,
                  callback_query: {
                    id: "synthetic",
                    from: { id: 123 },
                    message: { message_id, chat: { id: 123, type: "private" } },
                    data: body.reply_markup.inline_keyboard[0][0].callback_data,
                  },
                };
                void transport
                  .dispatch(update)
                  .then(() => transport.dispatch(update));
              }, 30);
            return { message_id };
          }
          return true;
        },
      };
      const telegramConfig = {
        token: "synthetic",
        user: "123",
        chat: "123",
        timeout: 0,
        pollTimeout: 1,
      };
      transport = new Transport(telegramConfig, api);
      const service = createTelegramInteractionService(
        { state: "RUNNING", transport },
        () => telegramConfig,
      );
      const off = pi.events.on(
        "pi-ask-user-telegram:interaction-service:v1",
        (event: any) => event.accept(service),
      );
      const interaction = new UserInteractionService(pi, ctx, () => state);
      const content =
        scenario === "short"
          ? "fixture.js"
          : "const value = '日本🙂';\n".repeat(700);
      const compact = {
        kind: "runtimeCommand" as const,
        title: "Synthetic Implementor approval",
        prompt:
          "Workflow: synthetic-workflow\nAgent: Implementor\nMutation risk: UNKNOWN\nCommand: node -e [preview]",
        options: [
          {
            value: "allow_once",
            label: "Allow once",
            description: "Synthetic only",
          },
          {
            value: "allow_workflow",
            label: "Allow for workflow",
            description: "Synthetic scope",
          },
          { value: "deny", label: "Deny", description: "No execution" },
        ],
      };
      const full =
        compact.prompt +
        `\nPurpose: Synthetic TUI verification\nExecutable: node\nArgv: ${JSON.stringify(["-e", content])}\nEND_OF_COMMAND`;
      const request =
        scenario === "unsafe"
          ? withTerminalPrompt(compact, full + "\n--token=synthetic-secret")
          : withApprovalPrompt(withTerminalPrompt(compact, full), full);
      setTimeout(() => {
        void (async () => {
          try {
            const values = await interaction.approve(request);
            await writeFile(
              `/tmp/pi-team-long-ui-${scenario}.json`,
              JSON.stringify(
                {
                  sdk: "1.4.0",
                  mode: ctx.mode,
                  scenario,
                  values,
                  syntheticTransport: true,
                  realTelegram: false,
                  noProjectCommandExecuted: true,
                  pendingCount: transport.count,
                  messages: calls
                    .filter((call) => call.method === "sendMessage")
                    .map((call) => ({
                      length: call.body.text.length,
                      controls: Boolean(call.body.reply_markup),
                    })),
                  cleanupCalls: calls.filter(
                    (call) => call.method === "deleteMessage",
                  ).length,
                },
                null,
                2,
              ),
            );
          } catch (error) {
            await writeFile(
              `/tmp/pi-team-long-ui-${scenario}.json`,
              JSON.stringify({ error: String(error) }),
            );
          } finally {
            off();
            await transport.dispose();
            ctx.shutdown();
          }
        })();
      }, 50);
    },
  });
}
