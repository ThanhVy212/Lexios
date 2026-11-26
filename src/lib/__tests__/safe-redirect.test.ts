import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath", () => {
  it("keeps local paths, queries, and fragments", () => {
    expect(safeNextPath("/add")).toBe("/add");
    expect(safeNextPath("/decks/123?tab=words#top")).toBe("/decks/123?tab=words#top");
    expect(safeNextPath("/search?q=%2F%2Fexample.com")).toBe(
      "/search?q=%2F%2Fexample.com"
    );
  });

  it("falls back for absolute and protocol-relative URLs", () => {
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example/path")).toBe("/");
    expect(safeNextPath("///evil.example")).toBe("/");
    expect(safeNextPath("javascript:alert(1)")).toBe("/");
    expect(safeNextPath("data:text/html,hi")).toBe("/");
  });

  it("rejects browser-normalized separators", () => {
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("\\evil.example")).toBe("/");
    expect(safeNextPath("/\t/evil.example")).toBe("/");
    expect(safeNextPath("/\n/evil.example")).toBe("/");
  });

  it("rejects relative paths and empty input", () => {
    expect(safeNextPath("add")).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });

  it("bounds the target length", () => {
    expect(safeNextPath(`/${"a".repeat(3_000)}`)).toBe("/");
  });

  it("accepts a custom fallback", () => {
    expect(safeNextPath("https://evil.example", "/home")).toBe("/home");
  });
});
