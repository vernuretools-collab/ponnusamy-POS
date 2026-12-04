"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BackspaceIcon } from "@/components/Icons";
import { homeFor } from "@/lib/permissions";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

export default function PinLoginPage() {
  const { ready, currentStaff, staff, settings, login } = useStore();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (ready && currentStaff) {
      router.replace(homeFor(currentStaff.role));
    }
  }, [ready, currentStaff, router]);

  function submitPin(nextPin: string) {
    const matched = login(nextPin);
    if (matched) {
      setError("");
      router.replace(homeFor(matched.role));
    } else {
      setError("Invalid PIN. Try again.");
      setPin("");
    }
  }

  function pressDigit(digit: string) {
    if (pin.length >= 4) return;
    setError("");
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      submitPin(next);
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
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Brand Header */}
        <div className="bg-red-700 text-white px-6 py-6 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-white/15 flex items-center justify-center font-black text-3xl text-amber-200 shadow-inner">
            P
          </div>
          <h1 className="mt-3 text-xl font-extrabold tracking-tight">{settings.name}</h1>
          <p className="text-xs text-red-100 mt-0.5">Enter your 4-digit staff PIN</p>
        </div>

        {/* PIN Dots */}
        <div className="px-6 pt-6 pb-4">
          <div className="flex justify-center gap-4 mb-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={`w-4 h-4 rounded-full border-2 transition-all ${
                  i < pin.length ? "bg-red-700 border-red-700 scale-110" : "border-slate-300 bg-slate-50"
                }`}
              />
            ))}
          </div>
          <div className="h-5 text-center text-xs font-semibold text-red-600">{error}</div>

          {/* Touch Keypad */}
          <div className="grid grid-cols-3 gap-3 mt-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => pressDigit(d)}
                className="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 active:bg-red-100 text-2xl font-bold text-slate-900 transition-colors"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={pressClear}
              className="h-14 rounded-2xl bg-slate-50 hover:bg-slate-200 text-sm font-bold text-slate-600"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => pressDigit("0")}
              className="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 active:bg-red-100 text-2xl font-bold text-slate-900 transition-colors"
            >
              0
            </button>
            <button
              type="button"
              onClick={pressBackspace}
              className="h-14 rounded-2xl bg-slate-50 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              aria-label="Backspace"
            >
              <BackspaceIcon size={22} />
            </button>
          </div>
        </div>

        {/* Quick Demo PINs */}
        <div className="bg-slate-50 border-t border-slate-200 px-5 py-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Demo Staff PINs (tap to login)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {staff
              .filter((s) => s.active)
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => submitPin(s.pin)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-red-400 text-xs text-slate-700 font-medium shadow-xs"
                >
                  <span className="font-bold text-red-700">{s.pin}</span> {ROLE_LABEL[s.role].split(" ")[0]}
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
