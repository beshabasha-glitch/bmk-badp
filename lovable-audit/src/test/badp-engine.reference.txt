import { describe, expect, it } from "vitest";

import { digestFailure, estimateTokens } from "@/lib/engine/digest";
import { applyEdits, isSafePath, parsePatch } from "@/lib/engine/patch";
import { complete, resolveProviders, type Provider } from "@/lib/engine/router.server";

const block = (path: string, search: string, replace: string) =>
  [`*** File: ${path}`, "<<<<<<< SEARCH", search, "=======", replace, ">>>>>>> REPLACE"].join("\n");

describe("micro-patch engine", () => {
  const files = new Map([["src/a.ts", "const a = 1;\nconst b = 2;\nconst c = 1;\n"]]);

  it("changes only the matched text", () => {
    const parsed = parsePatch(`Here is the fix.\n${block("src/a.ts", "const b = 2;", "const b = 3;")}\n`);
    if (!parsed.ok) throw new Error(parsed.reason);
    const result = applyEdits(files, parsed.edits);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed.get("src/a.ts")).toBe("const a = 1;\nconst b = 3;\nconst c = 1;\n");
  });

  it("refuses a search text that is missing or occurs more than once", () => {
    const missing = applyEdits(files, [{ path: "src/a.ts", search: "const z = 9;", replace: "x" }]);
    expect(missing).toMatchObject({ ok: false, reason: "search_not_found" });
    const twice = applyEdits(files, [{ path: "src/a.ts", search: " = 1;", replace: " = 5;" }]);
    expect(twice).toMatchObject({ ok: false, reason: "search_ambiguous" });
  });

  it("applies nothing when one edit of several fails", () => {
    const result = applyEdits(files, [
      { path: "src/a.ts", search: "const b = 2;", replace: "const b = 3;" },
      { path: "src/missing.ts", search: "x", replace: "y" },
    ]);
    expect(result).toMatchObject({ ok: false, reason: "file_missing", editIndex: 1 });
    expect(files.get("src/a.ts")).toContain("const b = 2;");
  });

  it("creates a new file from an empty search and refuses to overwrite an existing one", () => {
    const created = applyEdits(files, [{ path: "src/new.ts", search: "", replace: "export {};" }]);
    expect(created.ok && created.changed.get("src/new.ts")).toBe("export {};");
    const clash = applyEdits(files, [{ path: "src/a.ts", search: "", replace: "export {};" }]);
    expect(clash).toMatchObject({ ok: false, reason: "file_exists" });
  });

  it("refuses paths outside the project, secrets and managed folders", () => {
    for (const path of [
      "../x.ts",
      "/etc/passwd",
      ".env",
      "app/.env.local",
      ".git/config",
      "drizzle/migrations/0001.sql",
      "src/integrations/supabase/client.ts",
      "src//a.ts",
    ]) {
      expect(isSafePath(path), path).toBe(false);
    }
    expect(isSafePath("src/lib/engine/patch.ts")).toBe(true);
    const result = applyEdits(files, [{ path: ".env", search: "", replace: "KEY=1" }]);
    expect(result).toMatchObject({ ok: false, reason: "unsafe_path" });
  });

  it("rejects an unfinished block and a reply with no blocks", () => {
    expect(parsePatch("*** File: src/a.ts\n<<<<<<< SEARCH\na\n=======\nb")).toMatchObject({
      ok: false,
      reason: "malformed",
    });
    expect(parsePatch("I could not find anything to change.")).toMatchObject({ ok: false, reason: "empty" });
  });
});

describe("failure digest", () => {
  it("keeps the failing lines and drops the noise", () => {
    const noise = Array.from({ length: 200 }, (_, i) => `✓ passing test ${i}`).join("\n");
    const output = `${noise}\nsrc/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n  const c: number = "x";\n${noise}`;
    const digest = digestFailure(output);
    expect(digest).toContain("TS2322");
    expect(digest).toContain('const c: number = "x";');
    expect(digest).not.toContain("passing test 150");
    expect(estimateTokens(digest)).toBeLessThan(estimateTokens(output) / 10);
  });

  it("never exceeds the size limit", () => {
    const output = Array.from({ length: 500 }, (_, i) => `Error: failure number ${i}`).join("\n");
    expect(digestFailure(output, 400).length).toBeLessThanOrEqual(400);
  });
});

describe("free-model router", () => {
  const groq: Provider = { name: "groq", url: "https://groq.test/v1", model: "m-groq", key: "k1" };
  const openRouterFree: Provider = { name: "openrouter", url: "https://or.test/v1", model: "x/y:free", key: "k2" };
  const openRouterPaid: Provider = { name: "openrouter", url: "https://or.test/v1", model: "x/y", key: "k2" };
  const request = { system: "You write patches.", user: "Fix the bug.", maxOutputTokens: 200 };
  const reply = (text: string) =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: text } }],
        usage: { prompt_tokens: 11, completion_tokens: 7 },
      }),
      { status: 200 },
    );

  function fakeFetch(handler: (url: string) => Response) {
    const calls: string[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return handler(url);
    }) as typeof fetch;
    return { calls, fetchFn };
  }

  it("uses Groq first and reports the tokens used", async () => {
    const { calls, fetchFn } = fakeFetch(() => reply("patch"));
    const result = await complete(request, { providers: [groq, openRouterFree], maxInputTokens: 1000, fetchFn });
    expect(result).toMatchObject({ ok: true, provider: "groq", text: "patch", inputTokens: 11, outputTokens: 7 });
    expect(calls).toEqual(["https://groq.test/v1"]);
  });

  it("falls back to the free OpenRouter model when Groq is rate limited, without retrying Groq", async () => {
    const { calls, fetchFn } = fakeFetch((url) =>
      url.includes("groq") ? new Response("slow down", { status: 429 }) : reply("fallback"),
    );
    const result = await complete(request, { providers: [groq, openRouterFree], maxInputTokens: 1000, fetchFn });
    expect(result).toMatchObject({ ok: true, provider: "openrouter", text: "fallback" });
    expect(calls).toEqual(["https://groq.test/v1", "https://or.test/v1"]);
    expect(result.attempts[0]).toEqual({ provider: "groq", outcome: "rate_limited", status: 429 });
  });

  it("never calls a paid OpenRouter model", async () => {
    const { calls, fetchFn } = fakeFetch(() => reply("should not happen"));
    const result = await complete(request, { providers: [openRouterPaid], maxInputTokens: 1000, fetchFn });
    expect(result).toMatchObject({ ok: false, reason: "all_failed" });
    expect(result.attempts).toEqual([{ provider: "openrouter", outcome: "not_free", status: null }]);
    expect(calls).toEqual([]);
  });

  it("refuses a request over the input budget before calling anyone", async () => {
    const { calls, fetchFn } = fakeFetch(() => reply("should not happen"));
    const big = { ...request, user: "x".repeat(9000) };
    const result = await complete(big, { providers: [groq], maxInputTokens: 1000, fetchFn });
    expect(result).toMatchObject({ ok: false, reason: "over_budget" });
    expect(calls).toEqual([]);
  });

  it("offers no provider when no key is set, and Groq before OpenRouter when both are", () => {
    expect(resolveProviders({})).toEqual([]);
    const names = resolveProviders({ OPENROUTER_API_KEY: "b", GROQ_API_KEY: "a" }).map((p) => p.name);
    expect(names).toEqual(["groq", "openrouter"]);
  });
});