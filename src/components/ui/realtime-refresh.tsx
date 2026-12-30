"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId } from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";

const ALL_TABLES = ["pallets", "pieces", "companies"] as const;
let channelSequence = 0;

function tablesForPath(pathname: string): string[] {
  if (pathname === "/" || pathname.startsWith("/dashboard")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/activity-log")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/companies") || pathname.startsWith("/search")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/pieces")) {
    return ["pieces", "companies"];
  }
  if (
    pathname.startsWith("/inventory") ||
    pathname.startsWith("/pallets") ||
    pathname.startsWith("/warehouse-map")
  ) {
    return ["pallets", "companies"];
  }
  return [];
}

export function RealtimeRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const instanceId = useId();
  const tablesKey = tablesForPath(pathname).join(",");

  useEffect(() => {
    const tables = tablesKey ? tablesKey.split(",") : [];
    if (tables.length === 0) return;

    let timeout: number | undefined;
    let pending = false;
    let disposed = false;
    let channel: ReturnType<
      ReturnType<typeof createBrowserSupabase>["channel"]
    > | null = null;
    let supabase: ReturnType<typeof createBrowserSupabase> | null = null;

    const runRefresh = () => {
      if (disposed) return;
      if (document.visibilityState === "hidden") {
        pending = true;
        return;
      }
      pending = false;
      router.refresh();
    };

    const scheduleRefresh = () => {
      if (disposed) return;
      if (document.visibilityState === "hidden") {
        pending = true;
        return;
      }
      window.clearTimeout(timeout);
      timeout = window.setTimeout(runRefresh, 700);
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible" || !pending) return;
      pending = false;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(runRefresh, 150);
    };

    try {
      supabase = createBrowserSupabase();
      channelSequence += 1;
      channel = supabase.channel(
        `warehouse-live-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}-${channelSequence}`,
      );
      for (const table of tables) {
        channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          scheduleRefresh,
        );
      }
      channel.subscribe();
      document.addEventListener("visibilitychange", handleVisibility);
    } catch {
      // Realtime is optional; the app still works with regular navigation.
    }

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (supabase && channel) {
        try {
          Promise.resolve(supabase.removeChannel(channel)).catch(() => {});
        } catch {
          // ignore
        }
      }
    };
  }, [router, tablesKey, instanceId]);

  return null;
}
