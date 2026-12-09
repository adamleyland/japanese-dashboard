"use client";

import { useState } from "react";
import { Mail, Moon, Sun } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { signInWithGoogle } from "@/lib/auth";
import { useTheme } from "@/components/providers/ThemeProvider";

function GoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.56 2.68-3.86 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.46-.8 5.95-2.18l-2.92-2.26c-.81.54-1.85.86-3.03.86-2.33 0-4.3-1.57-5-3.68H1.98V13c1.48 2.94 4.52 5 7.02 5Z"
      />
      <path
        fill="#FBBC05"
        d="M4 10.74A5.4 5.4 0 0 1 3.72 9c0-.6.1-1.18.28-1.74V4.98H1.98A9 9 0 0 0 1 9c0 1.45.35 2.82.98 4l2.02-2.26Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.33l2.58-2.58C13.45.9 11.42 0 9 0 5.5 0 2.46 2.06.98 4.98L4 7.26c.7-2.11 2.67-3.68 5-3.68Z"
      />
    </svg>
  );
}

export default function AuthGate({ isLoading = false }) {
  const { isDarkMode, toggleTheme } = useTheme();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusTone, setStatusTone] = useState("neutral");

  const palette = isDarkMode
    ? {
        bg: "#0e0f14",
        card: "rgba(22, 24, 32, 0.92)",
        surface: "#1c1f2b",
        border: "rgba(255, 255, 255, 0.1)",
        text: "#f5f4f0",
        muted: "#9ca3af",
        accent: "#fb7185",
        accentSolid: "#e11d48",
        orbTop: "rgba(225, 29, 72, 0.18)",
        orbBottom: "rgba(79, 70, 229, 0.16)",
        googleBg: "#ffffff",
        googleText: "#111827",
      }
    : {
        bg: "#f7f4ee",
        card: "rgba(255, 253, 249, 0.94)",
        surface: "#f1ece2",
        border: "rgba(28, 25, 23, 0.1)",
        text: "#18171c",
        muted: "#6b6875",
        accent: "#e11d48",
        accentSolid: "#e11d48",
        orbTop: "rgba(225, 29, 72, 0.12)",
        orbBottom: "rgba(79, 70, 229, 0.1)",
        googleBg: "#18171c",
        googleText: "#ffffff",
      };

  async function handleGoogleSignIn() {
    setIsSubmitting(true);
    setStatusMessage("");
    setStatusTone("neutral");
    try {
      const { error } = await signInWithGoogle();
      if (error) throw error;
    } catch (error) {
      setStatusTone("error");
      setStatusMessage(error?.message || "Unable to continue with Google.");
      setIsSubmitting(false);
    }
  }

  async function handleEmailSignIn(e) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setStatusTone("error");
      setStatusMessage("Enter your email address.");
      return;
    }
    setIsSubmitting(true);
    setStatusMessage("");
    setStatusTone("neutral");
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: false,
        },
      });
      if (error) throw error;
      setStatusTone("success");
      setStatusMessage("Magic sign-in link sent — check your inbox.");
    } catch (error) {
      setStatusTone("error");
      setStatusMessage(error?.message || "Could not send sign-in link.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        padding: "24px 18px",
        display: "grid",
        placeItems: "center",
        position: "relative",
        overflow: "hidden",
        background: palette.bg,
        color: palette.text,
      }}
    >
      {/* Subtle Washi Ambient Glow */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          width: "420px",
          height: "420px",
          top: "-180px",
          left: "-140px",
          borderRadius: "999px",
          background: palette.orbTop,
          filter: "blur(90px)",
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          width: "400px",
          height: "400px",
          bottom: "-180px",
          right: "-140px",
          borderRadius: "999px",
          background: palette.orbBottom,
          filter: "blur(90px)",
          pointerEvents: "none",
        }}
      />

      {/* Top-right discrete theme toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
        style={{
          position: "absolute",
          top: "max(16px, env(safe-area-inset-top))",
          right: "18px",
          width: "38px",
          height: "38px",
          borderRadius: "999px",
          border: `1px solid ${palette.border}`,
          background: palette.card,
          color: palette.text,
          display: "grid",
          placeItems: "center",
          cursor: "pointer",
          zIndex: 2,
        }}
      >
        {isDarkMode ? <Sun size={17} /> : <Moon size={17} />}
      </button>

      <section
        aria-label="Sign in to Kotonoha"
        style={{
          width: "min(100%, 392px)",
          position: "relative",
          zIndex: 1,
          padding: "32px 26px 28px",
          borderRadius: "28px",
          border: `1px solid ${palette.border}`,
          background: palette.card,
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
          boxShadow: isDarkMode
            ? "0 28px 80px rgba(0,0,0,0.48)"
            : "0 24px 64px rgba(24,23,28,0.09)",
          display: "grid",
          gap: "22px",
        }}
      >
        {/* Editorial Brush Calligraphy Wordmark + Vermilion Hanko Seal */}
        <div style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: "10px" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "10px", userSelect: "none" }}>
            <span
              style={{
                fontFamily: 'var(--font-kotonoha-jp), "Yuji Boku", "Hiragino Mincho ProN", serif',
                fontSize: "42px",
                fontWeight: 400,
                lineHeight: 0.95,
                letterSpacing: "-0.02em",
                color: palette.text,
                display: "inline-flex",
                alignItems: "baseline",
              }}
            >
              <span>言</span>
              <span style={{ fontSize: "32px", margin: "0 -1px", opacity: 0.85 }}>の</span>
              <span>葉</span>
            </span>
            <span
              aria-hidden="true"
              style={{
                width: "26px",
                height: "26px",
                borderRadius: "6px",
                border: `1.8px solid ${palette.accent}`,
                color: palette.accent,
                display: "inline-grid",
                placeItems: "center",
                fontFamily: 'var(--font-kotonoha-jp), "Hiragino Mincho ProN", serif',
                fontSize: "14px",
                lineHeight: 1,
                transform: "rotate(-4deg)",
              }}
            >
              葉
            </span>
          </div>

          <div style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: palette.accent }}>
              Kotonoha
            </div>
            <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.5, color: palette.muted }}>
              Daily Japanese immersion — synced across your devices.
            </p>
          </div>
        </div>

        {/* Primary Google Sign-in */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSubmitting || isLoading}
          style={{
            width: "100%",
            padding: "13px 16px",
            borderRadius: "14px",
            border: `1px solid ${palette.border}`,
            background: palette.googleBg,
            color: palette.googleText,
            fontSize: "14px",
            fontWeight: 700,
            cursor: isSubmitting || isLoading ? "not-allowed" : "pointer",
            opacity: isSubmitting || isLoading ? 0.65 : 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "10px",
            boxShadow: "0 8px 24px rgba(15,23,42,0.12)",
          }}
        >
          <span
            style={{
              width: "22px",
              height: "22px",
              borderRadius: "999px",
              background: "#ffffff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <GoogleMark />
          </span>
          {isSubmitting ? "Redirecting…" : "Continue with Google"}
        </button>

        {/* Minimal Divider */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px", color: palette.muted, fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
          <span style={{ flex: 1, height: "1px", background: palette.border }} />
          <span>or email</span>
          <span style={{ flex: 1, height: "1px", background: palette.border }} />
        </div>

        {/* Clean Magic Link Form */}
        <form onSubmit={handleEmailSignIn} style={{ display: "grid", gap: "10px" }}>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "12px 14px",
              borderRadius: "14px",
              border: `1px solid ${palette.border}`,
              background: palette.surface,
              color: palette.muted,
            }}
          >
            <Mail size={16} />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              style={{
                width: "100%",
                border: "none",
                outline: "none",
                background: "transparent",
                fontSize: "14px",
                color: palette.text,
              }}
            />
          </label>
          <button
            type="submit"
            disabled={isSubmitting || isLoading}
            style={{
              width: "100%",
              padding: "12px 16px",
              borderRadius: "14px",
              border: `1px solid ${palette.border}`,
              background: "transparent",
              color: palette.text,
              fontSize: "13.5px",
              fontWeight: 700,
              cursor: isSubmitting || isLoading ? "not-allowed" : "pointer",
              opacity: isSubmitting || isLoading ? 0.6 : 1,
            }}
          >
            {isSubmitting ? "Sending link…" : "Send magic link"}
          </button>
        </form>

        {statusMessage && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "12px",
              fontSize: "12.5px",
              fontWeight: 600,
              textAlign: "center",
              background:
                statusTone === "error"
                  ? "rgba(225,29,72,0.12)"
                  : statusTone === "success"
                    ? "rgba(16,185,129,0.14)"
                    : palette.surface,
              color:
                statusTone === "error"
                  ? palette.accent
                  : statusTone === "success"
                    ? "#10b981"
                    : palette.muted,
            }}
          >
            {statusMessage}
          </div>
        )}

        <div style={{ textAlign: "center", fontSize: "11.5px", color: palette.muted, paddingTop: "2px" }}>
          Japanese immersion tracker &amp; Kanji practice ·{" "}
          <a
            href="/privacy"
            style={{ color: palette.muted, textDecoration: "underline", fontWeight: 600 }}
          >
            Privacy Policy
          </a>
        </div>
      </section>
    </main>
  );
}
