"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import {
  flushProgressMutations,
  queuedProgressCount,
  setOfflineUser,
} from "@/lib/api";

interface OfflineContextValue {
  online: boolean;
  /** Answers waiting in IndexedDB for the next connection. */
  pending: number;
  syncing: boolean;
  syncNow: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

/**
 * Tracks connectivity, registers the service worker in production builds and
 * flushes queued progress answers when the connection returns.
 *
 * Registered only for production: a dev server rewrites chunks on every edit,
 * and a cache-first worker would then serve yesterday's HMR runtime.
 */
export function OfflineProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

  const refreshPending = useCallback(async () => {
    if (!userId) {
      setPending(0);
      return;
    }
    const count = await queuedProgressCount(userId);
    setPending(count);
  }, [userId]);

  const syncNow = useCallback(async () => {
    if (!userId || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await flushProgressMutations(userId);
      setPending(result.remaining);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [userId]);

  // Keep the module-level cache scope in step with the account even when the
  // auth provider restored a cached session.
  useEffect(() => {
    setOfflineUser(user?.id ?? null);
  }, [user?.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshPending();
  }, [refreshPending]);

  // Once per connection, drain a queue restored from a previous offline
  // session. The ref prevents an endless retry if the first flush fails.
  const autoFlushRef = useRef(false);
  useEffect(() => {
    if (!online) {
      autoFlushRef.current = false;
      return;
    }
    if (pending > 0 && !autoFlushRef.current) {
      autoFlushRef.current = true;
      void syncNow();
    }
  }, [online, pending, syncNow]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnline(navigator.onLine);

    const handleOffline = () => {
      setOnline(false);
      void refreshPending();
    };
    const handleOnline = () => {
      setOnline(true);
      void syncNow();
    };
    const handleQueued = () => {
      void refreshPending();
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("lexio:progress-queued", handleQueued);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("lexio:progress-queued", handleQueued);
    };
  }, [refreshPending, syncNow]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "FLUSH_PROGRESS") void syncNow();
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Registration fails on unsupported browsers and insecure origins; the
      // app still works online.
    });
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [syncNow]);

  const value = useMemo(
    () => ({ online, pending, syncing, syncNow }),
    [online, pending, syncing, syncNow]
  );

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline() {
  const context = useContext(OfflineContext);
  if (!context) throw new Error("useOffline must be used inside OfflineProvider");
  return context;
}

/** Slim status pill; sits above the mobile bottom nav and the desktop gutter. */
export function OfflineBanner() {
  const { online, pending, syncing, syncNow } = useOffline();
  const { t } = useSettings();

  if (online && pending === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.6rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-3 lg:bottom-5 lg:justify-end">
      <div
        role="status"
        className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl border border-line bg-paper/95 px-3.5 py-2.5 text-xs font-bold text-ink shadow-[0_18px_40px_-20px_rgba(57,38,112,0.55)] backdrop-blur-xl"
      >
        {online ? (
          <RefreshCw size={16} className={syncing ? "animate-spin text-sky-600" : "text-mint"} />
        ) : (
          <CloudOff size={16} className="text-coral" />
        )}
        <span>
          {!online
            ? pending > 0
              ? t("offline.offlinePending", { count: pending })
              : t("offline.offline")
            : syncing
              ? t("offline.syncing", { count: pending })
              : t("offline.pending", { count: pending })}
        </span>
        {online && pending > 0 && !syncing && (
          <button
            type="button"
            onClick={() => void syncNow()}
            className="ml-1 inline-flex items-center gap-1 rounded-xl bg-primary-soft px-2.5 py-1.5 text-2xs font-extrabold text-primary transition hover:bg-[#e3dbff]"
          >
            <Wifi size={13} />
            {t("offline.syncNow")}
          </button>
        )}
      </div>
    </div>
  );
}
