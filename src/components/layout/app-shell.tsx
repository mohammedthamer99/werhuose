"use client";

import { useState, type ReactNode } from "react";
import { RealtimeRefresh } from "@/components/ui/realtime-refresh";
import type { SessionUser } from "@/types/domain";
import { BottomNav } from "./bottom-nav";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-page">
      <Sidebar user={user} open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pr-64">
        <Header user={user} onOpenMenu={() => setMenuOpen(true)} />
        <main className="mx-auto w-full max-w-[1440px] px-3 pb-24 pt-5 sm:px-5 lg:px-7 lg:pb-7 lg:pt-7">
          {children}
        </main>
      </div>
      <BottomNav user={user} onOpenMenu={() => setMenuOpen(true)} />
      <RealtimeRefresh />
    </div>
  );
}
