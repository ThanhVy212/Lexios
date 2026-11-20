/**
 * Session sizing lives here so every entry point (learning path, topic
 * explorer, home page) starts the same kind of round without asking the
 * learner to configure anything: one narrow topic, 15–20 words.
 */
export const DEFAULT_SESSION = 16;

/** Builds the "/learn" deep link that starts a session for one topic and optional level. */
export function sessionHref(topic: string, level?: string, count = DEFAULT_SESSION) {
  const params = new URLSearchParams();
  params.set("topic", topic || "all");
  params.set("count", String(count));
  if (level && level !== "all") params.set("level", level);
  return `/learn?${params.toString()}`;
}
