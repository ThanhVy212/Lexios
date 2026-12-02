import type { NextRequest } from "next/server";
import { requestIdentifier } from "@/lib/rate-limit";
import {
  consumeWindow,
  positiveIntFromEnv,
  quotaRejected,
  reserveDaily,
} from "@/lib/usage-limit";
import { voiceOption } from "@/lib/voices";

export const runtime = "nodejs";

type CachedClip = {
  bytes: ArrayBuffer;
  contentType: string;
};

/**
 * Generated clips are small (a few tens of KB), so a bounded in-memory cache
 * removes the ElevenLabs round-trip for repeated words, replays and multiple
 * tabs. The browser also caches the response itself.
 */
const CACHE_LIMIT = 128;
const clipCache = new Map<string, CachedClip>();
const inFlight = new Map<string, Promise<CachedClip | null>>();

function remember(key: string, clip: CachedClip) {
  if (clipCache.size >= CACHE_LIMIT && !clipCache.has(key)) {
    const oldest = clipCache.keys().next().value;
    if (oldest !== undefined) clipCache.delete(oldest);
  }
  clipCache.set(key, clip);
}

function audioResponse(clip: CachedClip, hit: boolean) {
  return new Response(clip.bytes, {
    headers: {
      "Content-Type": clip.contentType,
      "Content-Length": String(clip.bytes.byteLength),
      "Cache-Control": "public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400",
      "X-Lexio-TTS-Cache": hit ? "hit" : "miss",
    },
  });
}

/** Produces one clip, preferring ElevenLabs and falling back to Google TTS. */
async function synthesize(
  text: string,
  accent: "us" | "uk",
  voiceId: string
): Promise<CachedClip | null> {
  const elevenKey = process.env.ELEVENLABS_API_KEY;
  if (elevenKey) {
    try {
      // Flash v2.5 is the low-latency model; the 64 kbps MP3 keeps the clip
      // small so it arrives sooner. Both can be overridden from `.env.local`.
      const model = process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
      const format = process.env.ELEVENLABS_OUTPUT_FORMAT || "mp3_44100_64";
      const languageHint = /flash|turbo/i.test(model) ? { language_code: "en" } : {};
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=${encodeURIComponent(
          format
        )}`,
        {
          method: "POST",
          headers: {
            "xi-api-key": elevenKey,
            "Content-Type": "application/json",
            Accept: "audio/mpeg",
          },
          body: JSON.stringify({
            text,
            model_id: model,
            ...languageHint,
            voice_settings: { stability: 0.5, similarity_boost: 0.75 },
          }),
        }
      );
      if (response.ok) {
        return {
          bytes: await response.arrayBuffer(),
          contentType: response.headers.get("content-type") || "audio/mpeg",
        };
      }
      console.warn(`[lexio] ElevenLabs TTS ${response.status}; using fallback voice.`);
    } catch (error) {
      console.error("[lexio] ElevenLabs TTS failed, falling back:", error);
    }
  }

  try {
    // The fallback is pinned to English too.
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en-${accent}&q=${encodeURIComponent(
      text
    )}`;
    const response = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Referer: "https://translate.google.com/",
      },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return {
      bytes: await response.arrayBuffer(),
      contentType: response.headers.get("content-type") || "audio/mpeg",
    };
  } catch (error) {
    console.error("[lexio] TTS fallback failed:", error);
    return null;
  }
}

export async function GET(request: NextRequest) {
  const text = request.nextUrl.searchParams.get("text")?.trim();
  const accent = request.nextUrl.searchParams.get("accent") === "uk" ? "uk" : "us";
  if (!text) return Response.json({ error: "text is required" }, { status: 400 });

  const ipQuota = await consumeWindow(
    "tts:ip",
    requestIdentifier(request.headers),
    positiveIntFromEnv("TTS_IP_PER_MINUTE", 30),
    60
  );
  if (!ipQuota.allowed) return quotaRejected("tts_rate_limited", ipQuota);

  const clipped = text.slice(0, 220);

  // The voice key is the only thing the client sends; the actual ElevenLabs
  // id is read here so it never ships in the bundle.
  const selected = voiceOption(request.nextUrl.searchParams.get("voice"));
  const voiceId =
    process.env[selected.envKey] || process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
  const key = `${voiceId}|${accent}|${clipped}`;

  const cached = clipCache.get(key);
  if (cached) {
    // Refresh LRU order.
    clipCache.delete(key);
    clipCache.set(key, cached);
    return audioResponse(cached, true);
  }

  // Join an identical request instead of generating the same clip twice (for
  // example when a prefetch and a tap race each other).
  let task = inFlight.get(key);
  if (!task) {
    // Only unique, uncached clips spend the daily character budget.
    const budget = await reserveDaily(
      "tts:chars",
      clipped.length,
      positiveIntFromEnv("TTS_DAILY_CHAR_BUDGET", 200_000)
    );
    if (!budget.allowed) return quotaRejected("tts_daily_budget_exceeded", budget);

    task = synthesize(clipped, accent, voiceId)
      .then((clip) => {
        if (clip) remember(key, clip);
        return clip;
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, task);
  }

  const clip = await task;
  if (!clip) return Response.json({ error: "TTS unavailable" }, { status: 502 });
  return audioResponse(clip, false);
}
