import type { WordReportReason, WordReportStatus } from "@/lib/types";
import {
  ID_PATTERN,
  InputError,
  asRecord,
  readEnum,
  readRequiredString,
  readString,
} from "@/lib/validation";

export const REPORT_REASONS: readonly WordReportReason[] = [
  "wrong_meaning",
  "broken_audio",
  "typo",
  "bad_example",
  "wrong_topic",
  "wrong_level",
  "wrong_pos",
  "wrong_image",
  "wrong_level_topic",
  "other",
];

export const REPORT_STATUSES: readonly WordReportStatus[] = [
  "pending",
  "resolved",
  "dismissed",
];

export interface ParsedReportCreate {
  wordId: string;
  word: string;
  reason: WordReportReason;
  description?: string;
  suggestedCorrection?: string;
}

export function parseReportCreate(raw: unknown): ParsedReportCreate {
  const body = asRecord(raw);
  const clean: ParsedReportCreate = {
    wordId: readRequiredString(body.wordId, "wordId", {
      maxLength: 80,
      pattern: ID_PATTERN,
      patternMessage: "wordId has an invalid format",
    }),
    word: readRequiredString(body.word, "word", { maxLength: 200 }),
    reason: readEnum(body.reason, "reason", REPORT_REASONS)!,
  };

  if (!clean.reason) throw new InputError("reason is required");

  const description = readString(body.description, "description", { maxLength: 1000 });
  if (description !== undefined) clean.description = description;

  const suggestedCorrection = readString(body.suggestedCorrection, "suggestedCorrection", {
    maxLength: 500,
  });
  if (suggestedCorrection !== undefined) clean.suggestedCorrection = suggestedCorrection;

  return clean;
}

export interface ParsedReportPatch {
  status?: WordReportStatus;
  adminNote?: string;
}

export function parseReportPatch(raw: unknown): ParsedReportPatch {
  const body = asRecord(raw);
  const clean: ParsedReportPatch = {};

  const status = readEnum(body.status, "status", REPORT_STATUSES);
  if (status !== undefined) clean.status = status;

  const adminNote = readString(body.adminNote, "adminNote", { maxLength: 2000 });
  if (adminNote !== undefined) clean.adminNote = adminNote;

  if (!Object.keys(clean).length) throw new InputError("No editable report fields provided");
  return clean;
}
