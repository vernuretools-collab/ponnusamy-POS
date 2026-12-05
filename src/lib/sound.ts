// Zero-dependency Web Audio API chimes for Ponnusami POS (works offline on Android & desktop)

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

/** Call on any button tap to unlock audio playback on Android Chrome / iOS Safari. */
export function unlockAudio(): void {
  getAudioContext();
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = "triangle"
) {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/** Loud, clear two-tone restaurant kitchen bell for incoming KOTs (Dine-in, Takeaway, Swiggy, Zomato). */
export function playKitchenKotBell(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // Double ring: bright bell fundamental + harmonic shimmer
    playTone(ctx, 1318.5, 0.0, 0.35, 0.28, "triangle"); // E6
    playTone(ctx, 2637.0, 0.0, 0.22, 0.1, "sine");      // E7 overtone
    playTone(ctx, 1760.0, 0.18, 0.55, 0.32, "triangle"); // A6
    playTone(ctx, 3520.0, 0.18, 0.32, 0.1, "sine");      // A7 overtone
  } catch {
    /* ignore audio errors on restricted devices */
  }
}

/** Soft ascending 3-note chime for waiters when a Kitchen KOT is marked Ready to Serve. */
export function playOrderReadyChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0.0, 0.22, 0.2, "sine");  // C5
    playTone(ctx, 659.25, 0.11, 0.24, 0.22, "sine"); // E5
    playTone(ctx, 783.99, 0.22, 0.38, 0.25, "sine"); // G5
  } catch {
    /* ignore audio errors */
  }
}

/** Distinct double service-bell chime when a dine-in customer taps "Call Waiter" on a table tablet. */
export function playWaiterCallBell(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // First ding-dong
    playTone(ctx, 987.77, 0.0, 0.24, 0.26, "triangle");  // B5
    playTone(ctx, 1318.51, 0.14, 0.32, 0.28, "triangle"); // E6
    // Second gentle ding-dong
    playTone(ctx, 987.77, 0.42, 0.24, 0.22, "triangle");  // B5
    playTone(ctx, 1318.51, 0.56, 0.42, 0.26, "triangle"); // E6
  } catch {
    /* ignore audio errors */
  }
}
