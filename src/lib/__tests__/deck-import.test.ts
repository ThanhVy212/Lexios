import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseExcelRows, parseTextRows } from "@/lib/deck-store";

describe("parseTextRows", () => {
  it("maps a quoted forum CSV by header instead of importing the header row", () => {
    const csv = [
      '"Term","Definition","Part of speech","Pattern","Examples","Topic","Phonetic"',
      '"private tuition","việc học thêm, dạy kèm","Cụm danh từ","danh từ không đếm được; pay for + private tuition","Wealthier parents pay for private tuition. | Private tuition gives an unfair advantage.","Education & Learning","ˌpraɪvət tjuˈɪʃn"',
      '"boarding school","trường nội trú","Cụm danh từ","danh từ đếm được; send sb to + a boarding school","His parents sent him to a boarding school.","Education & Learning","ˈbɔːdɪŋ skuːl"',
    ].join("\r\n");

    const rows = parseTextRows(csv);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      word: "private tuition",
      meaning: "việc học thêm, dạy kèm",
      partOfSpeech: "Cụm danh từ",
      type: "phrase",
      posClass: "noun",
      definition: "danh từ không đếm được; pay for + private tuition",
      topic: "Education & Learning",
      phoneticUs: "ˌpraɪvət tjuˈɪʃn",
      level: "B1",
    });
    expect(rows[0].example).toContain("Wealthier parents pay for private tuition.");
    expect(rows.map((row) => row.word)).not.toContain("Term");
  });

  it("keeps a standard Word/Meaning header and quoted commas intact", () => {
    const csv = [
      '"Word","Meaning","PhoneticUs","Definition","Example"',
      '"workload","khối lượng học tập, công việc","ˈwɜːkləʊd","the amount of work","Final-year students face a heavy workload."',
    ].join("\n");

    const [row] = parseTextRows(csv);

    expect(row.word).toBe("workload");
    expect(row.meaning).toBe("khối lượng học tập, công việc");
    expect(row.phoneticUs).toBe("ˈwɜːkləʊd");
    expect(row.definition).toBe("the amount of work");
  });

  it("still supports headerless positional TSV and CSV", () => {
    const tsv = "hello\txin chào\thəˈləʊ\tgreeting\tHello there";
    const csv = "hello,xin chào";

    expect(parseTextRows(tsv)[0]).toMatchObject({
      word: "hello",
      meaning: "xin chào",
      phoneticUs: "həˈləʊ",
      definition: "greeting",
      example: "Hello there",
    });
    expect(parseTextRows(csv)[0]).toMatchObject({ word: "hello", meaning: "xin chào" });
  });

  it("ignores Anki metadata lines and skips rows without a meaning", () => {
    const text = [
      "#separator:tab",
      "#html:true",
      "#columns:Word\tMeaning",
      "hello\txin chào",
      "orphan\t",
    ].join("\n");

    const rows = parseTextRows(text);
    expect(rows).toHaveLength(1);
    expect(rows[0].word).toBe("hello");
  });

  it("maps the same forum columns when the file is an Excel workbook", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("words");
    sheet.addRow(["Term", "Definition", "Part of speech", "Pattern", "Examples", "Topic", "Phonetic"]);
    sheet.addRow([
      "boarding school",
      "trường nội trú",
      "Cụm danh từ",
      "danh từ đếm được; send sb to + a boarding school",
      "His parents sent him to a boarding school.",
      "Education & Learning",
      "ˈbɔːdɪŋ skuːl",
    ]);

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const rows = await parseExcelRows(buffer);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      word: "boarding school",
      meaning: "trường nội trú",
      partOfSpeech: "Cụm danh từ",
      type: "phrase",
      posClass: "noun",
      definition: "danh từ đếm được; send sb to + a boarding school",
      topic: "Education & Learning",
      phoneticUs: "ˈbɔːdɪŋ skuːl",
    });
  });
});

describe("import classification", () => {
  it("maps Vietnamese part-of-speech labels to the app's type and posClass", () => {
    const csv = [
      '"Term","Definition","Part of speech"',
      '"higher education","giáo dục đại học","Cụm danh từ"',
      '"curriculum","chương trình học","Danh từ"',
      '"major in","chuyên ngành","Cụm động từ"',
      '"hit the books","học hành chăm chỉ","Thành ngữ"',
      '"access to","quyền tiếp cận","Cụm giới từ"',
    ].join("\n");

    const rows = parseTextRows(csv);

    expect(rows.map((row) => ({ word: row.word, type: row.type, posClass: row.posClass }))).toEqual([
      { word: "higher education", type: "phrase", posClass: "noun" },
      { word: "curriculum", type: "word", posClass: "noun" },
      { word: "major in", type: "phrasal-verb", posClass: "verb" },
      { word: "hit the books", type: "idiom", posClass: "other" },
      { word: "access to", type: "phrase", posClass: "other" },
    ]);
  });

  it("honours an explicit Type column in English or Vietnamese", () => {
    const csv = [
      '"Word","Meaning","Part of speech","Type"',
      '"give up","từ bỏ","Động từ","phrasal verb"',
      '"look after","chăm sóc","Cụm động từ","Cụm động từ"',
      '"all ears","chăm chú lắng nghe","Tính từ","thành ngữ"',
    ].join("\n");

    const rows = parseTextRows(csv);

    expect(rows.map((row) => row.type)).toEqual(["phrasal-verb", "phrasal-verb", "idiom"]);
  });

  it("infers a multi-word phrase when no part-of-speech column exists", () => {
    const rows = parseTextRows('"Word","Meaning"\n"higher education","giáo dục đại học"\n"give up","từ bỏ"');

    expect(rows[0]).toMatchObject({ type: "phrase", posClass: "other" });
    expect(rows[1]).toMatchObject({ type: "phrasal-verb", posClass: "other" });
  });
});
