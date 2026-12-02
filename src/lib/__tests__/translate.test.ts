import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TranslationBudgetError,
  normalizeTranslationSource,
  normalizeTranslationTarget,
  translateText,
} from "@/lib/translate";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockUpstream(translation: string) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify([[[translation, "original"]]]), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

describe("normalizeTranslationTarget", () => {
  it("keeps the supported languages", () => {
    expect(normalizeTranslationTarget("vi")).toBe("vi");
    expect(normalizeTranslationTarget("en")).toBe("en");
    expect(normalizeTranslationTarget("zh")).toBe("zh");
  });

  it("falls back to Vietnamese for unknown or injected values", () => {
    expect(normalizeTranslationTarget("fr")).toBe("vi");
    expect(normalizeTranslationTarget("en&q=evil")).toBe("vi");
    expect(normalizeTranslationTarget(null)).toBe("vi");
  });
});

describe("normalizeTranslationSource", () => {
  it("only accepts a known source language", () => {
    expect(normalizeTranslationSource("vi")).toBe("vi");
    expect(normalizeTranslationSource("vi&x=1")).toBe("en");
  });
});

describe("translateText", () => {
  it("encodes the target instead of pasting it into the URL", async () => {
    const calls = mockUpstream("xin chào");

    const result = await translateText("injection probe", "en&q=evil");

    expect(result).toBe("xin chào");
    const url = new URL(calls[0]);
    expect(url.searchParams.get("sl")).toBe("en");
    expect(url.searchParams.get("tl")).toBe("vi");
    expect(url.searchParams.get("q")).toBe("injection probe");
    expect(url.searchParams.get("q")).not.toContain("evil");
  });

  it("keeps the requested target when it is allow-listed", async () => {
    const calls = mockUpstream("hello");

    await translateText("allow listed probe", "en");

    expect(new URL(calls[0]).searchParams.get("tl")).toBe("en");
  });

  it("does not spend the daily budget on a cached translation", async () => {
    const calls = mockUpstream("đã lưu");
    const text = `cache budget probe ${Math.random()}`;

    await translateText(text, "vi");
    const before = calls.length;
    const cached = await translateText(text, "vi", "en", {
      scope: `cache-${Math.random()}`,
      limit: 0,
    });

    expect(cached).toBe("đã lưu");
    expect(calls.length).toBe(before);
  });

  it("rejects before calling upstream when the daily budget is too small", async () => {
    const calls = mockUpstream("không gọi");

    await expect(
      translateText(`budget reject ${Math.random()}`, "vi", "en", {
        scope: `reject-${Math.random()}`,
        limit: 1,
      })
    ).rejects.toBeInstanceOf(TranslationBudgetError);

    expect(calls.length).toBe(0);
  });
});
