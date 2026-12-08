import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

describe("next.config webpack", () => {
  it("stubs the optional S3 reader pulled in by unzipper", () => {
    const webpack = nextConfig.webpack!;
    const config = webpack(
      { resolve: { alias: {} } } as Parameters<typeof webpack>[0],
      {} as Parameters<typeof webpack>[1]
    ) as { resolve: { alias: Record<string, unknown> } };

    // exceljs only unzips local buffers; `@aws-sdk/client-s3` is not installed,
    // so webpack must resolve it to an empty module instead of failing.
    expect(config.resolve.alias["@aws-sdk/client-s3"]).toBe(false);
  });
});
