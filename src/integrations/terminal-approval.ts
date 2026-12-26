import { matchesKey, Text, SelectList } from "@earendil-works/pi-tui";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ApprovalRequest } from "../workflow/state.ts";

// Escape terminal controls in the display only; authorization still uses the
// original request and argv. Newlines remain available for multiline review.
const displayText = (text: string) =>
  text.replace(
    /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

export function longApproval(request: ApprovalRequest) {
  return (
    request.kind === "runtimeCommand" &&
    (request.prompt.length > 800 || request.prompt.split("\n").length > 14)
  );
}

/** Native text wrapping and selector, with a bounded read-only review viewport. */
export function terminalApprovalComponent(
  request: ApprovalRequest,
  rows: () => number,
  theme: { fg(color: any, text: string): string },
  done: (value: string[] | undefined) => void,
) {
  let reviewing = false;
  let offset = 0;
  let pageSize = 1;
  let lineCount = 0;
  const full = new Text(displayText(request.prompt), 0, 0);
  const risk =
    request.prompt.match(/^Mutation risk: .*/m)?.[0] ??
    "Risk: review full details";
  const heading = new Text(displayText(request.title), 0, 0);
  const preview = new Text(displayText(request.prompt), 0, 0);
  const controls = new SelectList(
    [
      { value: "review", label: "Inspect full command and risk details" },
      ...request.options.map((option, index) => ({
        value: String(index),
        label: displayText(option.label).replace(/\n/g, " "),
      })),
      { value: "cancel", label: "Cancel (no authorization)" },
    ],
    6,
    {
      selectedPrefix: (text) => theme.fg("accent", text),
      selectedText: (text) => theme.fg("accent", text),
      description: (text) => text,
      scrollInfo: (text) => text,
      noMatch: (text) => text,
    },
  );
  controls.onSelect = (item) => {
    if (item.value === "review") {
      reviewing = true;
      offset = 0;
    } else
      done(
        item.value === "cancel"
          ? undefined
          : [request.options[Number(item.value)].value],
      );
  };
  controls.onCancel = () => done(undefined);
  return {
    invalidate() {
      full.invalidate();
      preview.invalidate();
      heading.invalidate();
      controls.invalidate();
    },
    render(width: number) {
      const height = Math.max(6, rows() - 4);
      const title = heading.render(width).slice(0, 1);
      if (reviewing) {
        const lines = full.render(width);
        lineCount = lines.length;
        pageSize = Math.max(1, height - 3);
        offset = Math.max(0, Math.min(offset, lineCount - pageSize));
        return [
          ...title,
          ...lines.slice(offset, offset + pageSize),
          ...new Text(
            `Full review ${offset + 1}-${Math.min(offset + pageSize, lineCount)}/${lineCount}\n↑/↓ PgUp/PgDn Home/End · Esc: decisions`,
            0,
            0,
          )
            .render(width)
            .slice(0, 2),
        ];
      }
      const choices = controls.render(width);
      const budget = Math.max(0, height - title.length - choices.length - 3);
      return [
        ...title,
        ...new Text(displayText(risk), 0, 0).render(width).slice(0, 1),
        ...preview.render(width).slice(0, Math.min(3, budget)),
        ...new Text("[Preview shortened — inspect full command]", 0, 0)
          .render(width)
          .slice(0, 1),
        ...choices,
        ...new Text("↑/↓ Enter: select · Esc: cancel", 0, 0)
          .render(width)
          .slice(0, 1),
      ];
    },
    handleInput(data: string) {
      if (!reviewing) {
        controls.handleInput(data);
        return;
      }
      if (matchesKey(data, "escape")) reviewing = false;
      else if (matchesKey(data, "up")) offset--;
      else if (matchesKey(data, "down")) offset++;
      else if (matchesKey(data, "pageUp")) offset -= pageSize;
      else if (matchesKey(data, "pageDown")) offset += pageSize;
      else if (matchesKey(data, "home")) offset = 0;
      else if (matchesKey(data, "end"))
        offset = Math.max(0, lineCount - pageSize);
    },
  };
}

export async function askLongApproval(
  ctx: ExtensionContext,
  request: ApprovalRequest,
  signal?: AbortSignal,
) {
  let cleanup = () => {};
  try {
    const result = await ctx.ui.custom<string[] | undefined>(
      (tui, theme, _keys, done) => {
        const abort = () => done(undefined);
        signal?.addEventListener("abort", abort, { once: true });
        cleanup = () => signal?.removeEventListener("abort", abort);
        if (signal?.aborted) abort();
        const component = terminalApprovalComponent(
          request,
          () => tui.terminal.rows,
          theme,
          (value) => {
            cleanup();
            done(value);
          },
        );
        return {
          ...component,
          handleInput(data: string) {
            component.handleInput(data);
            tui.requestRender();
          },
        };
      },
    );
    return signal?.aborted ? undefined : result;
  } finally {
    cleanup();
  }
}
