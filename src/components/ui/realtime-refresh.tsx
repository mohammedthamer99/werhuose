"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { tablesForPath } from "@/lib/realtime-tables";

const POLL_INTERVAL_MS = 15_000;

export function RealtimeRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const enabled = tablesForPath(pathname).length > 0;

  useEffect(() => {
    if (!enabled) return;

    let timeout: number | undefined;
    let disposed = false;

    const runRefresh = () => {
      if (disposed) return;
      if (document.visibilityState !== "visible") return;
      router.refresh();
    };

    const scheduleRefresh = () => {
      if (disposed) return;
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(runRefresh, 500);
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      scheduleRefresh();
    };

    const handleFocus = () => {
      scheduleRefresh();
    };

    const interval = window.setInterval(scheduleRefresh, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [router, enabled]);

  return null;
}
