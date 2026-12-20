"use client";

import { Download, Share, Smartphone, X } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const DISMISS_KEY = "mustawadi-install-dismissed";
const DISMISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android|iphone|ipad|ipod|mobile|windows phone/i.test(
    navigator.userAgent,
  );
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function wasRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

const subscribeNoop = () => () => {};

function useIsMobileBrowser(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => isMobileDevice() && !isStandalone() && !wasRecentlyDismissed(),
    () => false,
  );
}

function useIsIOSBrowser(): boolean {
  return useSyncExternalStore(subscribeNoop, () => isIOS(), () => false);
}

export function InstallPrompt() {
  const { toast } = useToast();
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const eligible = useIsMobileBrowser();
  const iosDevice = useIsIOSBrowser();
  const ios = iosDevice && !promptEvent;
  const visible = eligible && !dismissed && !installed && (Boolean(promptEvent) || iosDevice);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setPromptEvent(null);
      setInstalled(true);
      setHelpOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
    setHelpOpen(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const handleInstall = async () => {
    if (!promptEvent) {
      setHelpOpen(true);
      return;
    }
    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
        toast({ title: "تم تثبيت التطبيق على الشاشة الرئيسية", variant: "success" });
      } else {
        dismiss();
      }
    } catch {
      setHelpOpen(true);
    } finally {
      setInstalling(false);
      setPromptEvent(null);
    }
  };

  if (!visible) return null;

  return (
    <>
      <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+74px)] z-[60] lg:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-line bg-card p-3 shadow-xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon-192.png"
            alt="أيقونة تطبيق مستودعي"
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-xl border border-line bg-white object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-ink">
              ثبّت التطبيق على شاشتك الرئيسية
            </p>
            <p className="mt-0.5 text-[10px] leading-4 text-muted">
              {ios
                ? "اضغط تثبيت لعرض خطوات الإضافة إلى الشاشة الرئيسية."
                : "افتح مستودعي مباشرة من هاتفك بملء الشاشة."}
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => void handleInstall()}
            disabled={installing}
            className="shrink-0"
          >
            <Download className="size-3.5" />
            تثبيت
          </Button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="إخفاء تنبيه التثبيت"
            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-elevated hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      <Dialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="تثبيت التطبيق على الهاتف"
        description="أضف مستودعي إلى الشاشة الرئيسية لتفتحه كتطبيق مستقل."
        size="sm"
        footer={<Button onClick={() => setHelpOpen(false)}>فهمت</Button>}
      >
        <ol className="space-y-3 text-xs leading-6 text-muted">
          <li className="flex items-start gap-2">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
              <Share className="size-3.5" />
            </span>
            <span>
              في متصفح <strong className="text-ink">Safari</strong> اضغط زر
              المشاركة في أسفل الشاشة.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
              <Smartphone className="size-3.5" />
            </span>
            <span>
              اختر <strong className="text-ink">«إضافة إلى الشاشة الرئيسية»</strong>{" "}
              ثم اضغط «إضافة».
            </span>
          </li>
        </ol>
      </Dialog>
    </>
  );
}
