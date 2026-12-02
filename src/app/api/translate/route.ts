import type { NextRequest } from "next/server";
import {
  TranslationBudgetError,
  normalizeTranslationTarget,
  translateText,
  type TranslationBudget,
} from "@/lib/translate";
import { positiveIntFromEnv, quotaRejected } from "@/lib/usage-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public lookups are for a word or a sentence, not a whole document. */
const MAX_TEXT_LENGTH = 500;
const NO_STORE = { "Cache-Control": "no-store" };

function readText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function tooLong(text: string) {
  return text.length > MAX_TEXT_LENGTH;
}

function rejectLongText() {
  return Response.json(
    { error: "text_too_long", maxLength: MAX_TEXT_LENGTH },
    { status: 400, headers: NO_STORE }
  );
}

function budget(): TranslationBudget {
  return {
    scope: "translate:chars",
    limit: positiveIntFromEnv("TRANSLATE_DAILY_CHAR_BUDGET", 500_000),
  };
}

async function translateResponse(text: string, target: string) {
  try {
    const translation = await translateText(text, target, "en", budget());
    return Response.json({ translation }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof TranslationBudgetError) {
      return quotaRejected("translate_daily_budget_exceeded", error.decision);
    }
    console.error("[lexio] translate request failed:", error);
    return Response.json(
      { error: "translation_failed" },
      { status: 502, headers: NO_STORE }
    );
  }
}

export async function GET(request: NextRequest) {
  const text = readText(request.nextUrl.searchParams.get("text"));
  if (!text) {
    return Response.json({ error: "text_required" }, { status: 400, headers: NO_STORE });
  }
  if (tooLong(text)) return rejectLongText();

  const target = normalizeTranslationTarget(request.nextUrl.searchParams.get("target"));
  return translateResponse(text, target);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
    target?: unknown;
  } | null;
  if (!body) {
    return Response.json({ error: "invalid_json" }, { status: 400, headers: NO_STORE });
  }

  const text = readText(body.text);
  if (!text) {
    return Response.json({ error: "text_required" }, { status: 400, headers: NO_STORE });
  }
  if (tooLong(text)) return rejectLongText();

  const target = normalizeTranslationTarget(
    typeof body.target === "string" ? body.target : null
  );
  return translateResponse(text, target);
}
