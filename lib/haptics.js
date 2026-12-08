"use client";

// Cross-platform tactile haptic feedback for iOS Safari (17.4+ switch-haptic) & Android (navigator.vibrate)
// Uses a lightweight singleton backed by web-haptics with native vibration fallback.

let hapticInstance = null;
let initAttempted = false;

async function getHaptics() {
  if (typeof window === "undefined") return null;
  if (hapticInstance) return hapticInstance;
  if (initAttempted) return null;
  initAttempted = true;
  try {
    const mod = await import("web-haptics");
    if (mod?.WebHaptics) {
      hapticInstance = new mod.WebHaptics();
      return hapticInstance;
    }
  } catch {}
  return null;
}

// Fallback iOS 17.4+ native switch haptic pulse (works synchronously inside user gestures!)
let iosSwitchLabel = null;
function triggerIosSwitchPulse() {
  if (typeof document === "undefined") return false;
  try {
    if (!iosSwitchLabel) {
      const label = document.createElement("label");
      label.setAttribute("aria-hidden", "true");
      label.style.cssText =
        "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:-9999px;";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      label.appendChild(input);
      document.body.appendChild(label);
      iosSwitchLabel = label;
    }
    iosSwitchLabel.click();
    return true;
  } catch {
    return false;
  }
}

function fire(preset, vibratePattern) {
  if (typeof window === "undefined") return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(vibratePattern);
    }
  } catch {}

  if (hapticInstance) {
    try {
      void hapticInstance.trigger(preset);
      return;
    } catch {}
  }

  // Synchronous iOS fallback for immediate gesture feel while WebHaptics warms up
  triggerIosSwitchPulse();
  void getHaptics().then((inst) => {
    try {
      void inst?.trigger?.(preset);
    } catch {}
  });
}

export function hapticTap() {
  fire("selection", 10);
}

export function hapticSuccess() {
  fire("success", [14, 42, 22]);
}

export function hapticCombo() {
  fire("medium", [18, 36, 26, 36, 36]);
}

export function hapticBoss() {
  fire("heavy", [34, 48, 48, 48, 68]);
}

export function hapticError() {
  fire("error", [32, 48, 32]);
}

export function hapticBank() {
  fire("success", [16, 40, 28]);
}
