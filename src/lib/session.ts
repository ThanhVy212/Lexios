/**
 * Session sizing lives here so every entry point (learning path, topic
 * explorer, home page) starts the same kind of round without asking the
 * learner to configure anything: one narrow topic, 15–20 words.
 */
export const DEFAULT_SESSION = 16;

/** Builds the "/learn" deep link that starts a session for one topic. */
export function sessionHref(topic: string) {
  const params = new URLSearchParams();
  params.set("topic", topic || "all");
  params.set("count", String(DEFAULT_SESSION));
  return `/learn?${params.toString()}`;
}
