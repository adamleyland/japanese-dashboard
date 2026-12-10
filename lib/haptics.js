"use client";

// Cross-platform physical haptic feedback:
// - Android: native navigator.vibrate() patterns
// - iOS 17.4+ / 18+ Safari & Home Screen PWA: genuine Apple Taptic Engine via an in-viewport
//   `<label><input type="checkbox" switch /></label>` triggered synchronously inside user gestures!
//   (Note: off-screen `left:-9999px; opacity:0` elements are skipped by WebKit's Taptic Engine,
//   so we keep a 1x1 `opacity:0.001` switch anchored at bottom-right inside the viewport.)

let iosSwitchLabel = null;
let iosSwitchInput = null;
let pendingTimers = [];

function isIosTouchDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function ensureIosSwitch() {
  if (typeof document === "undefined" || !document.body) return null;
  if (iosSwitchLabel && document.body.contains(iosSwitchLabel)) {
    return iosSwitchLabel;
  }
  try {
    const id = "kotonoha-ios-haptic-switch";
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.htmlFor = id;
    label.tabIndex = -1;
    label.style.cssText =
      "position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.01;overflow:hidden;clip-path:inset(50%);z-index:0;";
    const input = document.createElement("input");
    input.id = id;
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    input.style.cssText = "width:2px;height:2px;margin:0;padding:0;";
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitchLabel = label;
    iosSwitchInput = input;
    return label;
  } catch {
    return null;
  }
}

function pulseIosSwitchOnce() {
  const label = ensureIosSwitch();
  if (!label) return false;
  try {
    label.click();
    return true;
  } catch {
    try {
      if (iosSwitchInput) {
        iosSwitchInput.checked = !iosSwitchInput.checked;
      }
    } catch {}
    return false;
  }
}

function fireIosPattern(pulses = 1, gapMs = 70) {
  for (const id of pendingTimers) window.clearTimeout(id);
  pendingTimers = [];
  // Always fire the first pulse synchronously inside the user gesture tick!
  pulseIosSwitchOnce();
  for (let i = 1; i < pulses; i += 1) {
    const t = window.setTimeout(() => {
      pulseIosSwitchOnce();
    }, i * gapMs);
    pendingTimers.push(t);
  }
}

function fire(vibratePattern, iosPulses = 1, iosGapMs = 70) {
  if (typeof window === "undefined") return;

  // 1. Android / Chromium native Vibration API
  let vibrated = false;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      vibrated = Boolean(navigator.vibrate(vibratePattern));
    }
  } catch {}

  // 2. iOS Safari & Home Screen PWA native Taptic switch pulse
  if (!vibrated && isIosTouchDevice()) {
    fireIosPattern(iosPulses, iosGapMs);
  }
}

export function hapticTap() {
  fire(12, 1, 60);
}

export function hapticSuccess() {
  fire([16, 42, 26], 2, 75);
}

export function hapticCombo() {
  fire([20, 36, 28, 36, 40], 3, 68);
}

export function hapticBoss() {
  fire([36, 48, 52, 48, 72], 3, 82);
}

export function hapticError() {
  fire([34, 48, 34], 2, 95);
}

export function hapticBank() {
  fire([18, 38, 30], 2, 72);
}
