"use client";

import { useEffect, useState } from "react";
import { Check, Mic2, Pause, PenLine, Play, RotateCcw, TrendingUp } from "lucide-react";
import { addJournalEntry, readJournalEntries } from "@/lib/kotonohaSrs";
import styles from "./Kotonoha.module.css";

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function StudioTab({
  userId,
  totals,
  onBankShadowingSeconds,
  onBankWritingWords,
  onNotify,
}) {
  const [shadowRunning, setShadowRunning] = useState(false);
  const [shadowSec, setShadowSec] = useState(0);
  const [journalDraft, setJournalDraft] = useState("");
  const [entries, setEntries] = useState(() => readJournalEntries(userId));

  useEffect(() => {
    setEntries(readJournalEntries(userId));
  }, [userId]);

  useEffect(() => {
    if (!shadowRunning) return undefined;
    const id = window.setInterval(() => setShadowSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [shadowRunning]);

  function handleBankShadowing() {
    if (shadowSec < 10) return;
    setShadowRunning(false);
    onBankShadowingSeconds?.(shadowSec);
    onNotify?.(`Banked ${Math.max(1, Math.round(shadowSec / 60))}m shadowing`);
    setShadowSec(0);
  }

  function handleSaveJournal() {
    const trimmed = journalDraft.trim();
    if (!trimmed) return;
    const next = addJournalEntry(userId, trimmed);
    setEntries(next);
    setJournalDraft("");
    const charCount = trimmed.replace(/\s+/g, "").length;
    const words = Math.max(5, Math.round(charCount / 2));
    onBankWritingWords?.(words);
    onNotify?.(`Saved journal (+${words} words)`);
  }

  const listeningHrs = Number(totals?.listening || 0);
  const readingHrs = Number(totals?.reading || 0) / 10000;
  const shadowingHrs = Number(totals?.shadowing || 0);
  const gamingHrs = Number(totals?.gaming || 0);
  const writingHrs = Number(totals?.writing || 0) / 1500;
  const totalHrs = Math.max(0.1, listeningHrs + readingHrs + shadowingHrs + gamingHrs + writingHrs);

  const breakdown = [
    { label: "Listening", value: `${listeningHrs.toFixed(1)}h`, pct: (listeningHrs / totalHrs) * 100, color: "#eab308" },
    { label: "Reading", value: `${Math.round(Number(totals?.reading || 0)).toLocaleString()}w`, pct: (readingHrs / totalHrs) * 100, color: "#3b82f6" },
    { label: "Gaming", value: `${gamingHrs.toFixed(1)}h`, pct: (gamingHrs / totalHrs) * 100, color: "#8b5cf6" },
    { label: "Shadowing", value: `${shadowingHrs.toFixed(1)}h`, pct: (shadowingHrs / totalHrs) * 100, color: "#ef4444" },
    { label: "Writing", value: `${Math.round(Number(totals?.writing || 0)).toLocaleString()}w`, pct: (writingHrs / totalHrs) * 100, color: "#10b981" },
  ];

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {/* Daily 1-Line Japanese Micro-Journal */}
      <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
        <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
          <div>
            <h3 className={styles.cardTitle}>
              <PenLine size={16} color="var(--k-emerald)" /> 一行日記 · Daily Micro-Journal
            </h3>
            <p className={styles.cardSub} style={{ marginTop: "2px" }}>
              Write 1–3 sentences in Japanese today. Low friction builds fluency.
            </p>
          </div>
        </div>

        <textarea
          className={styles.textarea}
          placeholder="今日はどんな一日だった？ (e.g. 今日はカフェで日本語の動画を30分観た。)"
          value={journalDraft}
          onChange={(e) => setJournalDraft(e.target.value)}
        />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
          <span className={styles.cardSub}>
            {journalDraft.replace(/\s+/g, "").length} chars
          </span>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleSaveJournal}
            disabled={!journalDraft.trim()}
          >
            <Check size={15} /> Save &amp; Log Writing
          </button>
        </div>

        {entries.length > 0 && (
          <div style={{ display: "grid", gap: "8px", paddingTop: "8px", borderTop: "1px solid var(--k-border)" }}>
            <div className={styles.eyebrow}>Recent entries</div>
            {entries.slice(0, 4).map((entry) => (
              <div
                key={entry.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: "14px",
                  background: "var(--k-surface-soft)",
                  display: "grid",
                  gap: "4px",
                }}
              >
                <div style={{ fontSize: "14px", lineHeight: 1.6 }}>{entry.text}</div>
                <div className={styles.cardSub}>
                  {new Date(entry.createdAt).toLocaleDateString("ja-JP", { month: "short", day: "numeric" })} · {entry.chars}文字
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Shadowing Session Timer */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h3 className={styles.cardTitle}>
            <Mic2 size={16} color="var(--k-accent)" /> Shadowing Timer
          </h3>
          <span className={styles.badge}>{shadowingHrs.toFixed(1)}h total</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ fontSize: "32px", fontWeight: 800, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.03em" }}>
            {formatClock(shadowSec)}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className={shadowRunning ? styles.secondaryBtn : styles.primaryBtn}
              onClick={() => setShadowRunning((r) => !r)}
            >
              {shadowRunning ? <Pause size={16} /> : <Play size={16} />}
              {shadowRunning ? "Pause" : "Start"}
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => {
                setShadowRunning(false);
                setShadowSec(0);
              }}
              disabled={!shadowSec}
              aria-label="Reset shadowing timer"
            >
              <RotateCcw size={16} />
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleBankShadowing}
              disabled={shadowSec < 10}
            >
              <Check size={15} /> Bank
            </button>
          </div>
        </div>
      </section>

      {/* Immersion Breakdown */}
      <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
        <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
          <h3 className={styles.cardTitle}>
            <TrendingUp size={16} color="var(--k-indigo)" /> Immersion Breakdown
          </h3>
          <span className={styles.badge}>{totalHrs.toFixed(0)}h est.</span>
        </div>

        <div style={{ display: "grid", gap: "10px" }}>
          {breakdown.map((item) => (
            <div key={item.label} style={{ display: "grid", gap: "5px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 700 }}>
                <span>{item.label}</span>
                <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--k-text-muted)" }}>{item.value}</span>
              </div>
              <div style={{ height: "7px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${Math.max(3, Math.min(100, item.pct))}%`,
                    background: item.color,
                    borderRadius: "999px",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
