"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";

export function RealtimeRefresh() {
  const router = useRouter();

  useEffect(() => {
    let timeout: number | undefined;
    let channel: ReturnType<ReturnType<typeof createBrowserSupabase>["channel"]> | null =
      null;

    try {
      const supabase = createBrowserSupabase();
      channel = supabase
        .channel("warehouse-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "pallets" },
          () => {
            window.clearTimeout(timeout);
            timeout = window.setTimeout(() => router.refresh(), 700);
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "pieces" },
          () => {
            window.clearTimeout(timeout);
            timeout = window.setTimeout(() => router.refresh(), 700);
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "companies" },
          () => {
            window.clearTimeout(timeout);
            timeout = window.setTimeout(() => router.refresh(), 700);
          },
        )
        .subscribe();
    } catch {
      // Realtime is optional; the app still works with regular navigation.
    }

    return () => {
      window.clearTimeout(timeout);
      if (channel) {
        try {
          channel.unsubscribe();
        } catch {
          // ignore
        }
      }
    };
  }, [router]);

  return null;
}
