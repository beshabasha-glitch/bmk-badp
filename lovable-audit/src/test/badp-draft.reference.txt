import { describe, expect, it } from "vitest";

import { failureFromMessage, pullRequestNumber, refusalReason } from "@/lib/badp";
import { mergeDecision } from "@/lib/badp-github.server";
import { draftPatch, type DraftDeps, type ModelReply } from "@/lib/engine/draft";
import { parsePatch } from "@/lib/engine/patch";
import { planSteps } from "@/lib/engine/plan";

const source: Record<string, string> = {
  "src/greet.ts": 'export const greeting = "hello";\n',
  "README.md": "# Demo\n",
  "drizzle/schema.ts": "export {};\n",
};

const good = [
  "*** File: src/greet.ts",
  "<<<<<<< SEARCH",
  'export const greeting = "hello";',
  "=======",
  'export const greeting = "hi";',
  ">>>>>>> REPLACE",
].join("\n");
const bad = good.replace('"hello";', '"missing";');

function deps(answers: string[], overrides: Partial<DraftDeps> = {}) {
  const requests: string[] = [];
  const reply = (text: string): ModelReply => ({
    ok: true,
    text,
    provider: "groq",
    model: "test-model",
    inputTokens: 10,
    outputTokens: 5,
  });
  const base: DraftDeps = {
    complete: async (request) => {
      requests.push(request.user);
      return reply(answers.shift() ?? "");
    },
    listPaths: async () => Object.keys(source),
    readFile: async (path) => source[path] ?? null,
    ...overrides,
  };
  return { base, requests };
}

describe("draft step", () => {
  it("accepts a patch that applies to the real file, in two model calls", async () => {
    const { base, requests } = deps(["src/greet.ts", good]);
    const result = await draftPatch("Change the greeting to hi", base);
    expect(result.outcome).toBe("applies");
    expect(result.files).toEqual(["src/greet.ts"]);
    expect(result.modelCalls).toBe(2);
    expect(result.inputTokens).toBe(20);
    expect(parsePatch(result.patch).ok).toBe(true);
    // The model is never shown protected paths.
    expect(requests[0]).not.toContain("drizzle/schema.ts");
  });

  it("accepts a file marker the model closed with a second ***", async () => {
    const { base } = deps([good.replace("*** File: src/greet.ts", "*** File: src/greet.ts ***")]);
    const result = await draftPatch("src/greet.ts: change the greeting to hi", base);
    expect(result).toMatchObject({ outcome: "applies", files: ["src/greet.ts"] });
  });

  it("skips the file-choice call when the objective names an existing file", async () => {
    const { base, requests } = deps([good]);
    const result = await draftPatch("src/greet.ts: change the greeting to hi", base);
    expect(result.outcome).toBe("applies");
    expect(result.modelCalls).toBe(1);
    expect(requests[0]).toContain("--- src/greet.ts ---");
  });

  it("drafts a task that only adds a new file", async () => {
    const create = ["*** File: public/chat.html", "<<<<<<< SEARCH", "=======", "<!DOCTYPE html>", ">>>>>>> REPLACE"].join("\n");
    const { base } = deps(["public/chat.html", create]);
    const result = await draftPatch("Create the chat page", base);
    expect(result).toMatchObject({ outcome: "applies", files: ["public/chat.html"] });
  });

  it("gives a refused patch exactly one repair attempt", async () => {
    const repaired = deps(["src/greet.ts", bad, good]);
    const fixed = await draftPatch("Change the greeting", repaired.base);
    expect(fixed.outcome).toBe("applies");
    expect(fixed.modelCalls).toBe(3);
    expect(repaired.requests[2]).toContain("search_not_found");

    const failing = deps(["src/greet.ts", bad, bad, good]);
    const refused = await draftPatch("Change the greeting", failing.base);
    expect(refused.outcome).toBe("refused");
    expect(refused.reason).toBe("search_not_found");
    expect(refused.modelCalls).toBe(3);
  });

  it("refuses an edit to a protected path even when the model insists", async () => {
    const edit = ["*** File: drizzle/schema.ts", "<<<<<<< SEARCH", "export {};", "=======", "export const x = 1;", ">>>>>>> REPLACE"].join("\n");
    const { base } = deps(["src/greet.ts", edit, edit]);
    const result = await draftPatch("Change the schema", base);
    expect(result.outcome).toBe("refused");
    expect(result.reason).toBe("unsafe_path");
  });

  it("makes no model call when the source cannot be read", async () => {
    const { base, requests } = deps([], { listPaths: async () => null });
    const result = await draftPatch("Anything", base);
    expect(result).toMatchObject({ outcome: "refused", reason: "source_unavailable", modelCalls: 0 });
    expect(requests).toHaveLength(0);
  });

  it("stops after the first call when no free model answers", async () => {
    const { base } = deps([], { complete: async () => ({ ok: false, reason: "all_failed" }) });
    const result = await draftPatch("Anything", base);
    expect(result).toMatchObject({ outcome: "refused", reason: "model_unavailable", modelCalls: 1 });
  });
});

describe("plan step", () => {
  it("splits a broad goal into at most 5 steps with one model call", async () => {
    const answer = ["Plan:", ...[1, 2, 3, 4, 5, 6, 7].map((n) => `${n}. Edit src/greet.ts to add greeting number ${n}`)].join("\n");
    const { base, requests } = deps([answer]);
    const result = await planSteps("Develop the website", base);
    expect(result.outcome).toBe("planned");
    expect(result.steps).toHaveLength(5);
    expect(result.steps[0]).toBe("Edit src/greet.ts to add greeting number 1");
    expect(result.modelCalls).toBe(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain("# Demo");
    expect(requests[0]).not.toContain("drizzle/schema.ts");
  });

  it("refuses a plan with no usable steps, and makes no call when the source cannot be read", async () => {
    const empty = await planSteps("Anything", deps(["I cannot help with that."]).base);
    expect(empty).toMatchObject({ outcome: "refused", reason: "no_steps", steps: [] });
    const unread = deps([], { listPaths: async () => null });
    const result = await planSteps("Anything", unread.base);
    expect(result).toMatchObject({ outcome: "refused", reason: "source_unavailable", modelCalls: 0 });
    expect(unread.requests).toHaveLength(0);
    expect(refusalReason("reason:no_steps;model:-/-;calls:1;tokens:0/0")).toBe("no_steps");
    expect(refusalReason("steps:3")).toBeNull();
  });
});

describe("pull request rules", () => {
  it("merges only when no check failed or is still running", () => {
    expect(mergeDecision([])).toBe("merge");
    expect(mergeDecision([{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "skipped" }])).toBe("merge");
    expect(mergeDecision([{ status: "completed", conclusion: "failure" }])).toBe("checks_failed");
    expect(mergeDecision([{ status: "in_progress", conclusion: null }, { status: "completed", conclusion: "failure" }])).toBe("checks_pending");
  });

  it("reads pull request numbers and maps the new refusals", () => {
    expect(pullRequestNumber("pr:12")).toBe(12);
    expect(pullRequestNumber("patch:12")).toBeNull();
    expect(pullRequestNumber(null)).toBeNull();
    expect(failureFromMessage("badp_project_paused")).toBe("paused");
    expect(failureFromMessage("badp_budget_exhausted")).toBe("budget");
    expect(failureFromMessage("badp_task_busy")).toBe("busy");
    expect(failureFromMessage("badp_stale_revision")).toBe("stale");
  });
});