import type { NextRequest } from "next/server";
import { translateText } from "@/lib/translate";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const text = request.nextUrl.searchParams.get("text")?.trim();
  const target = request.nextUrl.searchParams.get("target") ?? "vi";
  if (!text) return Response.json({ error: "text is required" }, { status: 400 });
  try {
    const translation = await translateText(text, target);
    return Response.json({ translation });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Translation failed" },
      { status: 502 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { text?: string; target?: string };
    if (!body.text?.trim()) return Response.json({ error: "text is required" }, { status: 400 });
    const translation = await translateText(body.text.trim(), body.target ?? "vi");
    return Response.json({ translation });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Translation failed" },
      { status: 502 }
    );
  }
}
