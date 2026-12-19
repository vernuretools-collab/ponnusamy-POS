"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BackspaceIcon, BookOpenIcon, CloseIcon } from "@/components/Icons";
import { homeFor } from "@/lib/permissions";
import { useStore } from "@/lib/store";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

export default function PinLoginPage() {
  const { ready, currentStaff, tables, settings, loginWithPin } = useStore();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const verifyingRef = useRef(false);
  const [showTablePicker, setShowTablePicker] = useState(false);
  useEscapeKey(showTablePicker, () => setShowTablePicker(false));

  useEffect(() => {
    const isDark = window.localStorage.getItem("ponnusami_theme") === "dark";
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  useEffect(() => {
    if (ready && currentStaff) {
      router.replace(homeFor(currentStaff.role));
    }
  }, [ready, currentStaff, router]);

  // Reset PIN state whenever the Lock screen is entered/reactivated (Next.js cacheComponents / Activity or bfcache)
  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const resetLockState = () => {
      verifyingRef.current = false;
      setVerifying(false);
      setPin("");
      setError("");
      setShowTablePicker(false);
    };

    if (!currentStaff) {
      timerId = setTimeout(resetLockState, 0);
    }

    const handlePageShow = () => {
      resetLockState();
    };
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      if (timerId !== null) clearTimeout(timerId);
      window.removeEventListener("pageshow", handlePageShow);
      verifyingRef.current = false;
    };
  }, [currentStaff]);

  async function submitPin(nextPin: string) {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    setVerifying(true);
    try {
      const res = await loginWithPin(nextPin);
      if (res.ok && res.staff) {
        setError("");
        setPin("");
        router.replace(homeFor(res.staff.role));
      } else {
        setError(res.error ?? "Invalid PIN. Try again.");
        setPin("");
      }
    } finally {
      verifyingRef.current = false;
      setVerifying(false);
    }
  }

  function pressDigit(digit: string) {
    if (verifyingRef.current || verifying) return;
    setError("");
    const base = pin.length >= 4 ? "" : pin;
    const next = base + digit;
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  }

  function pressBackspace() {
    setError("");
    setPin((p) => p.slice(0, -1));
  }

  function pressClear() {
    setError("");
    setPin("");
  }

  return (
    <div className="min-h-screen bg-[#f6f5f1] dark:bg-[#0f1115] bg-[radial-gradient(ellipse_at_top,_rgba(185,28,28,0.08),_transparent_55%)] dark:bg-[radial-gradient(ellipse_at_top,_rgba(185,28,28,0.18),_transparent_55%)] flex flex-col items-center justify-center p-4 transition-colors duration-200">
      <div className="w-full max-w-[390px] bg-white dark:bg-[#181a20] rounded-[28px] shadow-[0_20px_50px_rgba(24,24,27,0.09)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)] border border-zinc-200/80 dark:border-white/10 overflow-hidden">
        {/* Brand Header */}
        <div className="relative bg-gradient-to-br from-red-700 via-red-700 to-red-900 text-white px-6 pt-7 pb-6 text-center overflow-hidden">
          <div className="absolute -top-12 -right-12 w-36 h-36 rounded-full bg-amber-400/15 blur-2xl pointer-events-none" />
          <div className="relative w-14 h-14 mx-auto rounded-2xl bg-white/15 backdrop-blur-xs border border-white/20 flex items-center justify-center font-extrabold text-3xl text-amber-200 shadow-inner">
            P
          </div>
          <h1 className="relative mt-3.5 text-xl font-extrabold tracking-tight">{settings.name}</h1>
          <p className="relative text-xs text-red-100/90 mt-1 font-medium">Enter your 4-digit staff PIN to unlock</p>
        </div>

        {/* PIN Dots */}
        <div className="px-6 pt-6 pb-5">
          <div className="flex justify-center gap-4 mb-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                  i < pin.length
                    ? "bg-red-600 border-red-600 scale-115 shadow-xs shadow-red-600/30"
                    : "border-zinc-300 dark:border-white/20 bg-zinc-50 dark:bg-white/5"
                }`}
              />
            ))}
          </div>
          <div className="h-5 text-center text-xs font-semibold text-red-600 dark:text-red-400">{error}</div>

          {/* Touch Keypad */}
          <div className="grid grid-cols-3 gap-2.5 mt-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => pressDigit(d)}
                className="h-14 rounded-2xl bg-zinc-50 dark:bg-[#22252d] hover:bg-zinc-100 dark:hover:bg-white/15 active:scale-[0.96] active:bg-red-50 dark:active:bg-red-500/20 active:border-red-200 dark:active:border-red-500/40 border border-zinc-200/80 dark:border-white/10 text-2xl font-bold text-zinc-900 dark:text-zinc-50 tabular-nums transition-all shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={pressClear}
              className="h-14 rounded-2xl bg-white dark:bg-white/5 hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-[0.96] border border-zinc-200/80 dark:border-white/10 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 transition-all"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => pressDigit("0")}
              className="h-14 rounded-2xl bg-zinc-50 dark:bg-[#22252d] hover:bg-zinc-100 dark:hover:bg-white/15 active:scale-[0.96] active:bg-red-50 dark:active:bg-red-500/20 active:border-red-200 dark:active:border-red-500/40 border border-zinc-200/80 dark:border-white/10 text-2xl font-bold text-zinc-900 dark:text-zinc-50 tabular-nums transition-all shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
            >
              0
            </button>
            <button
              type="button"
              onClick={pressBackspace}
              className="h-14 rounded-2xl bg-white dark:bg-white/5 hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-[0.96] border border-zinc-200/80 dark:border-white/10 text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-all"
              aria-label="Backspace"
            >
              <BackspaceIcon size={21} />
            </button>
          </div>
        </div>

        {/* Footer — Customer Table Menu Launcher (Staff PINs are never exposed on-screen) */}
        <div className="bg-zinc-50/90 dark:bg-[#14161b] border-t border-zinc-200/70 dark:border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={() => setShowTablePicker(true)}
            className="w-full min-h-11 py-2.5 px-3 rounded-xl bg-white dark:bg-white/5 border border-zinc-200/90 dark:border-white/10 hover:border-red-300 dark:hover:border-red-500/40 hover:bg-red-50/50 dark:hover:bg-red-500/10 active:scale-[0.98] text-xs font-extrabold text-zinc-800 dark:text-zinc-100 flex items-center justify-center gap-2 shadow-2xs transition-all"
          >
            <BookOpenIcon size={15} className="text-red-700 dark:text-red-400" />
            <span>Open Customer Table Menu (No PIN)</span>
          </button>
        </div>
      </div>

      {/* Customer Table Tablet Picker Modal */}
      {showTablePicker && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label="Launch Customer Table Menu"
          onClick={() => setShowTablePicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200 dark:border-white/10 overflow-hidden pos-modal-in"
          >
            <div className="px-5 py-4 bg-red-700 text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold">Launch Customer Table Menu</h2>
                <p className="text-xs text-red-100">Pick which dining table this tablet belongs to</p>
              </div>
              <button
                type="button"
                onClick={() => setShowTablePicker(false)}
                className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="p-4 max-h-[60vh] overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-2">
              {[...tables]
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
                .map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => router.push(`/table-menu/${t.id}`)}
                    className="py-3 px-2 rounded-xl bg-zinc-50 dark:bg-white/5 hover:bg-red-50 dark:hover:bg-red-500/15 border border-zinc-200 dark:border-white/10 hover:border-red-300 dark:hover:border-red-500/40 text-center transition-colors"
                  >
                    <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50">{t.name}</div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.seats} seats</div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
