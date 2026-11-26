import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

/**
 * ExcelJS 4.4.0 asks for `uuid ^8`, which carries GHSA-w5hq-g745-h8pq. The
 * package.json override pins `uuid ^11.1.1` under exceljs; this round-trip
 * exercises the conditional-formatting path that actually calls uuid.
 */
describe("exceljs", () => {
  it("writes and reads a workbook with the patched uuid dependency", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("smoke");
    sheet.addRow(["word", "meaning"]);
    sheet.addRow(["hello", "xin chào"]);
    sheet.addConditionalFormatting({
      ref: "A1:B2",
      rules: [
        {
          type: "colorScale",
          priority: 1,
          cfvo: [{ type: "min" }, { type: "max" }],
          color: [{ argb: "FFFF0000" }, { argb: "FF00FF00" }],
        },
      ],
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(buffer);

    expect(reopened.worksheets).toHaveLength(1);
    expect(reopened.getWorksheet("smoke")?.getCell("A2").value).toBe("hello");
  });
});
