"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Clock,
  Ear,
  Gamepad2,
  Loader2,
  Mic2,
  PenLine,
  Plus,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getPendingTrackingEventsForMetric } from "@/lib/trackingEvents";
import styles from "./Kotonoha.module.css";

const METRIC_META = {
  listening: { label: "Listening", color: "#eab308", bg: "rgba(234,179,8,0.16)", icon: Ear, unit: "hours" },
  reading: { label: "Reading", color: "#3b82f6", bg: "rgba(59,130,246,0.16)", icon: BookOpen, unit: "words" },
  shadowing: { label: "Shadowing", color: "#ef4444", bg: "rgba(239,68,68,0.16)", icon: Mic2, unit: "hours" },
  writing: { label: "Writing", color: "#10b981", bg: "rgba(16,185,129,0.16)", icon: PenLine, unit: "words" },
  gaming: { label: "Gaming", color: "#8b5cf6", bg: "rgba(139,92,246,0.16)", icon: Gamepad2, unit: "hours" },
};

const SOURCE_LABELS = {
  youtube_v2: "YouTube",
  youtube: "YouTube",
  "youtube-shorts": "Shorts",
  shorts: "Shorts",
  sushi_game: "KaitenKotoba",
  sushi_recall: "KaitenKotoba",
  kotonoha_shadowing: "Shadowing",
  kotonoha_reader: "Daily Read",
  kotonoha_journal: "Journal",
  kotonoha_quick_log: "Quick Log",
  stopwatch: "Stopwatch",
  audiobook: "Audiobook",
  reading: "Reading",
  manual: "Manual",
  adjustment: "Adjustment",
};

function formatAmount(metric, amount, { showSign = true } = {}) {
  const numeric = Number(amount || 0);
  const sign = showSign ? (numeric >= 0 ? "+" : "-") : numeric < 0 ? "-" : "";
  const abs = Math.abs(numeric);
  if (metric === "reading" || metric === "writing") {
    return `${sign}${Math.round(abs).toLocaleString()}w`;
  }
  const totalMinutes = Math.round(abs * 60);
  if (totalMinutes < 1) {
    const secs = Math.max(1, Math.round(abs * 3600));
    return `${sign}${secs}s`;
  }
  if (totalMinutes < 60) {
    return `${sign}${totalMinutes}m`;
  }
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${sign}${hrs}h ${mins}m` : `${sign}${hrs}h`;
}

function getDayGroupLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Recent";
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, today)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function formatTimeOfDay(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export default function MetricHistorySheet({
  metric,
  totalDisplay,
  userId,
  refreshToken = 0,
  onQuickLog,
  onClose,
}) {
  const requestKey = metric ? `${metric}:${userId || "local"}:${refreshToken}` : "";
  const [fetchState, setFetchState] = useState({ key: "", events: [], error: "" });

  useEffect(() => {
    if (!requestKey || !metric) return undefined;
    let active = true;

    const pending = getPendingTrackingEventsForMetric(metric, userId).map((ev) => ({
      id: ev.client_event_id,
      client_event_id: ev.client_event_id,
      metric: ev.metric,
      amount: ev.amount,
      unit: ev.unit,
      kind: ev.kind,
      source: ev.source,
      note: ev.note,
      created_at: ev.created_at,
    }));

    if (!userId) {
      setFetchState({
        key: requestKey,
        events: pending.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
        error: "",
      });
      return undefined;
    }

    supabase
      .from("tracking_events")
      .select("id, client_event_id, metric, amount, unit, kind, source, note, created_at")
      .eq("user_id", userId)
      .eq("metric", metric)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) {
          setFetchState({
            key: requestKey,
            events: pending,
            error: pending.length ? "" : "Could not load session history.",
          });
        } else {
          const remote = Array.isArray(data) ? data : [];
          const seenClientIds = new Set(remote.map((r) => r.client_event_id).filter(Boolean));
          const merged = [
            ...remote,
            ...pending.filter((p) => !seenClientIds.has(p.client_event_id)),
          ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
          setFetchState({ key: requestKey, events: merged, error: "" });
        }
      })
      .catch(() => {
        if (active) {
          setFetchState({
            key: requestKey,
            events: pending,
            error: pending.length ? "" : "Could not load session history.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [metric, requestKey, userId]);

  const loading = Boolean(requestKey) && fetchState.key !== requestKey;
  const events = useMemo(
    () => (fetchState.key === requestKey ? fetchState.events : []),
    [fetchState.events, fetchState.key, requestKey],
  );
  const error = fetchState.key === requestKey ? fetchState.error : "";

  const grouped = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      const label = getDayGroupLabel(ev.created_at);
      if (!map.has(label)) map.set(label, { label, subtotal: 0, items: [] });
      const group = map.get(label);
      group.subtotal += Number(ev.amount || 0);
      group.items.push(ev);
    }
    return [...map.values()];
  }, [events]);

  const meta = metric ? METRIC_META[metric] || METRIC_META.listening : null;
  const Icon = meta?.icon || Ear;

  return (
    <AnimatePresence>
      {metric && meta ? (
        <motion.div
          key="metric-history-backdrop"
          className={styles.sheetBackdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            key="metric-history-sheet"
            className={styles.sheet}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.sheetHandle} />

            {/* Clean Sheet Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span className={styles.bentoIcon} style={{ background: meta.bg, color: meta.color, width: "36px", height: "36px" }}>
                  <Icon size={18} />
                </span>
                <div>
                  <div className={styles.eyebrow}>{meta.label}</div>
                  <div style={{ fontSize: "20px", fontWeight: 800, fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>
                    {totalDisplay}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ padding: "8px 12px", fontSize: "12px" }}
                  onClick={() => onQuickLog?.(metric)}
                >
                  <Plus size={14} /> Log
                </button>
                <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
            </div>

            {loading ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "28px 0", color: "var(--k-text-muted)", fontSize: "13px" }}>
                <Loader2 size={16} className="animate-spin" /> Loading {meta.label.toLowerCase()} logs…
              </div>
            ) : error ? (
              <p className={styles.cardSub} style={{ padding: "12px 0" }}>{error}</p>
            ) : !grouped.length ? (
              <div style={{ textAlign: "center", padding: "24px 8px", display: "grid", gap: "8px" }}>
                <Clock size={22} color="var(--k-text-muted)" style={{ margin: "0 auto" }} />
                <div style={{ fontSize: "14px", fontWeight: 700 }}>No {meta.label.toLowerCase()} logs yet</div>
                <p className={styles.cardSub}>Sessions you bank or quick-log will appear here with timestamps.</p>
              </div>
            ) : (
              <div style={{ display: "grid", gap: "16px" }}>
                {grouped.map((group) => (
                  <div key={group.label} style={{ display: "grid", gap: "7px" }}>
                    {/* Quiet Day Header with Understated Daily Total */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        padding: "0 4px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 800,
                          color: "var(--k-text-soft)",
                          letterSpacing: "0.01em",
                        }}
                      >
                        {group.label}
                      </span>
                      <span
                        style={{
                          fontSize: "11.5px",
                          fontWeight: 700,
                          color: "var(--k-text-muted)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {group.items.length > 1
                          ? `${formatAmount(metric, group.subtotal, { showSign: false })} total`
                          : formatAmount(metric, group.subtotal, { showSign: false })}
                      </span>
                    </div>

                    {/* Unified Hairline Ledger Card for the Day's Sessions */}
                    <div
                      style={{
                        borderRadius: "16px",
                        background: "var(--k-surface-soft)",
                        border: "1px solid var(--k-border)",
                        overflow: "hidden",
                      }}
                    >
                      {group.items.map((ev, idx) => {
                        const sourceLabel = SOURCE_LABELS[ev.source] || ev.source || "Session";
                        const isNegative = Number(ev.amount || 0) < 0;
                        return (
                          <div
                            key={ev.id || `${ev.created_at}-${idx}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "12px",
                              padding: "11px 14px",
                              borderTop: idx > 0 ? "1px solid var(--k-border)" : "none",
                            }}
                          >
                            <div style={{ minWidth: 0, display: "grid", gap: "2px" }}>
                              <div style={{ display: "flex", alignItems: "baseline", gap: "7px", minWidth: 0 }}>
                                <span
                                  style={{
                                    fontSize: "13.5px",
                                    fontWeight: 700,
                                    color: "var(--k-text)",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {sourceLabel}
                                </span>
                                <span
                                  style={{
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    color: "var(--k-text-muted)",
                                    fontVariantNumeric: "tabular-nums",
                                    flexShrink: 0,
                                  }}
                                >
                                  {formatTimeOfDay(ev.created_at)}
                                </span>
                              </div>
                              {ev.note ? (
                                <div
                                  style={{
                                    fontSize: "11.5px",
                                    color: "var(--k-text-muted)",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {ev.note}
                                </div>
                              ) : null}
                            </div>
                            <span
                              style={{
                                fontSize: "13.5px",
                                fontWeight: 800,
                                fontVariantNumeric: "tabular-nums",
                                color: isNegative ? "var(--k-accent)" : "var(--k-emerald)",
                                flexShrink: 0,
                              }}
                            >
                              {formatAmount(metric, ev.amount)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
