/**
 * Alias for the Google callback.
 *
 * Google Cloud console projects are usually created with the NextAuth-style
 * URI `/api/auth/callback/google`, while this app's own route lives at
 * `/api/auth/google/callback`. Both paths run the exact same handler, so the
 * OAuth round-trip works regardless of which URI was registered.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Route segment config cannot be re-exported, so `runtime`/`dynamic` are
// declared here and only the handler is shared.
export { GET } from "../../google/callback/route";
