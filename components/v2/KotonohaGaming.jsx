"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Clock,
  EyeOff,
  Gamepad2,
  Library,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trophy,
  X,
} from "lucide-react";
import GameArtworkImage from "@/components/features/gaming/components/GameArtworkImage";
import { useAchievements } from "@/hooks/useAchievements";
import { useGameArtwork } from "@/hooks/useGameArtwork";
import {
  formatBritishOrdinalDate,
  formatPlaytimeCompact,
  getGameStorageKey,
  getPlatformLabel,
} from "@/lib/gaming/gaming-utils";
import styles from "./Kotonoha.module.css";

function formatSignedHours(minutes) {
  const hrs = Math.round(((Number(minutes) || 0) / 60) * 10) / 10;
  if (hrs === 0) return "0h";
  return `${hrs > 0 ? "+" : ""}${hrs}h`;
}

function KotonohaGameDetailSheet({ game, onToggleIncluded, onAdjustPlaytime, onClose }) {
  const data = useAchievements(game);
  const art = useGameArtwork(game);
  const metadata = game?.raw?.metadata || {};
  const isIncluded = game?.includeInOverallTotal !== false;
  const rawMinutes = Number(
    game?.rawMinutesPlayedTotal !== undefined ? game.rawMinutesPlayedTotal : game?.minutesPlayedTotal || 0,
  );
  const adjustmentMinutes = Math.round(Number(game?.playtimeAdjustmentMinutes || 0));
  const [editingTime, setEditingTime] = useState(false);
  const [adjustMode, setAdjustMode] = useState("delta"); // "delta" | "exact"
  const [hoursInput, setHoursInput] = useState("");
  const achievements = data.game?.achievements || [];
  const unlocked = achievements.filter((item) => item.unlocked).length;
  const pct = achievements.length ? Math.round((unlocked / achievements.length) * 100) : 0;
  const isCompanion = game?.source === "local" || game?.source === "steam-deck";
  const hero =
    (isCompanion && metadata.heroArtworkUrl) ||
    art.heroArtworkUrl ||
    game?.headerArtworkUrl ||
    game?.artworkUrl ||
    "";
  const logo = (isCompanion && metadata.logoArtworkUrl) || art.logoArtworkUrl || "";

  return (
    <motion.div
      key="kotonoha-game-detail-backdrop"
      className={styles.sheetBackdrop}
      style={{ zIndex: 230 }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <motion.div
        key="kotonoha-game-detail-sheet"
        className={styles.sheet}
        style={{ padding: 0, overflow: "hidden", maxHeight: "88dvh" }}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ overflowY: "auto", maxHeight: "88dvh", paddingBottom: "calc(26px + env(safe-area-inset-bottom))" }}>
          {/* Hero Cover Banner */}
          <div style={{ position: "relative", width: "100%", height: "172px", background: "#0f172a", overflow: "hidden" }}>
            {hero ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={hero}
                alt={game.title}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            ) : (
              <GameArtworkImage
                game={game}
                alt={game.title}
                variant="header"
                imageStyle={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                placeholder={
                  <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#8b5cf6" }}>
                    <Gamepad2 size={36} />
                  </div>
                }
              />
            )}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(to top, rgba(15,23,42,0.92) 0%, rgba(15,23,42,0.22) 60%, rgba(15,23,42,0.35) 100%)",
              }}
            />

            <div style={{ position: "absolute", top: "12px", right: "12px", display: "flex", gap: "6px" }}>
              <button
                type="button"
                className={styles.iconBtn}
                style={{ background: "rgba(15,23,42,0.68)", borderColor: "rgba(255,255,255,0.2)", color: "#fff" }}
                disabled={data.loading}
                onClick={data.refresh}
                aria-label="Sync achievements"
              >
                <RefreshCw size={15} className={data.loading ? "animate-spin" : undefined} />
              </button>
              <button
                type="button"
                className={styles.iconBtn}
                style={{ background: "rgba(15,23,42,0.68)", borderColor: "rgba(255,255,255,0.2)", color: "#fff" }}
                onClick={onClose}
                aria-label="Close"
              >
                <X size={17} />
              </button>
            </div>

            <div style={{ position: "absolute", left: "16px", right: "16px", bottom: "14px", display: "grid", gap: "6px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span className={styles.badge} style={{ background: "rgba(139,92,246,0.3)", color: "#e9d5ff" }}>
                  {getPlatformLabel(game.platform || game.source)}
                </span>
                {game.minutesPlayedRecent > 0 && (
                  <span className={styles.badge} style={{ background: "rgba(16,185,129,0.28)", color: "#a7f3d0" }}>
                    {formatPlaytimeCompact(game.minutesPlayedRecent)} recent
                  </span>
                )}
                {!isIncluded && (
                  <span className={styles.badge} style={{ background: "rgba(225,29,72,0.34)", color: "#fecdd3" }}>
                    Excluded
                  </span>
                )}
              </div>
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logo}
                  alt={game.title}
                  style={{
                    maxHeight: "62px",
                    maxWidth: "85%",
                    objectFit: "contain",
                    objectPosition: "left bottom",
                    display: "block",
                    filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.55))",
                  }}
                />
              ) : (
                <h3 style={{ margin: 0, fontSize: "19px", fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>
                  {game.title}
                </h3>
              )}
            </div>
          </div>

          {/* Stats & Achievements Body */}
          <div style={{ padding: "16px", display: "grid", gap: "14px" }}>
            {/* Count in Gaming Total Toggle (synced to Supabase excluded_games) */}
            {onToggleIncluded && (
              <button
                type="button"
                onClick={() => onToggleIncluded(game)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  width: "100%",
                  padding: "11px 13px",
                  borderRadius: "14px",
                  border: isIncluded
                    ? "1px solid rgba(16,185,129,0.32)"
                    : "1px solid var(--k-border-strong)",
                  background: isIncluded ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
                  color: "var(--k-text)",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  {isIncluded ? (
                    <CheckCircle2 size={18} color="var(--k-emerald)" style={{ flexShrink: 0 }} />
                  ) : (
                    <EyeOff size={18} color="var(--k-text-muted)" style={{ flexShrink: 0 }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "13.5px", fontWeight: 800, lineHeight: 1.25 }}>
                      {isIncluded ? "Counted in Gaming Total" : "Excluded from Gaming Total"}
                    </div>
                    <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)", marginTop: "1px" }}>
                      {isIncluded
                        ? "Playtime counts toward your immersion hours"
                        : "Hidden from total hours · tap to include"}
                    </div>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  style={{
                    width: "40px",
                    height: "23px",
                    borderRadius: "999px",
                    background: isIncluded ? "var(--k-emerald)" : "var(--k-border-strong)",
                    padding: "2px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: isIncluded ? "flex-end" : "flex-start",
                    flexShrink: 0,
                    transition: "background 160ms ease",
                  }}
                >
                  <span
                    style={{
                      width: "19px",
                      height: "19px",
                      borderRadius: "999px",
                      background: "#ffffff",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
                    }}
                  />
                </span>
              </button>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
              <button
                type="button"
                onClick={() => {
                  setEditingTime((prev) => !prev);
                  setHoursInput("");
                }}
                title="Adjust playtime"
                style={{
                  padding: "10px",
                  borderRadius: "14px",
                  border: editingTime || adjustmentMinutes !== 0
                    ? "1px solid rgba(139,92,246,0.45)"
                    : "1px solid transparent",
                  background: "var(--k-surface-soft)",
                  color: "var(--k-text)",
                  display: "grid",
                  gap: "2px",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span className={styles.eyebrow} style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                  <span>Playtime</span>
                  <Pencil size={10} style={{ opacity: 0.7 }} />
                </span>
                <strong style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  {formatPlaytimeCompact(game.minutesPlayedTotal)}
                </strong>
                {adjustmentMinutes !== 0 && (
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#8b5cf6", fontVariantNumeric: "tabular-nums" }}>
                    {formatSignedHours(adjustmentMinutes)} adj
                  </span>
                )}
              </button>
              <div style={{ padding: "10px", borderRadius: "14px", background: "var(--k-surface-soft)", display: "grid", gap: "2px" }}>
                <span className={styles.eyebrow}>Trophies</span>
                <strong style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  {achievements.length ? `${unlocked}/${achievements.length}` : "—"}
                </strong>
              </div>
              <div style={{ padding: "10px", borderRadius: "14px", background: "var(--k-surface-soft)", display: "grid", gap: "2px" }}>
                <span className={styles.eyebrow}>Done</span>
                <strong style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums", color: pct === 100 ? "var(--k-emerald)" : undefined }}>
                  {achievements.length ? `${pct}%` : "—"}
                </strong>
              </div>
            </div>

            {/* Inline Playtime Adjustment Panel (stores signed offset so future Steam/Xbox play keeps auto-tracking!) */}
            {editingTime && onAdjustPlaytime && (
              <div
                style={{
                  padding: "12px",
                  borderRadius: "14px",
                  background: "var(--k-surface-soft)",
                  border: "1px solid rgba(139,92,246,0.35)",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Clock size={14} color="#8b5cf6" />
                    <span style={{ fontSize: "12.5px", fontWeight: 800 }}>Adjust Playtime</span>
                  </div>
                  {adjustmentMinutes !== 0 && (
                    <button
                      type="button"
                      onClick={() => onAdjustPlaytime(game, 0)}
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "var(--k-accent)",
                        fontSize: "11.5px",
                        fontWeight: 800,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        cursor: "pointer",
                        padding: "2px 4px",
                      }}
                    >
                      <RotateCcw size={11} /> Reset ({formatPlaytimeCompact(rawMinutes)})
                    </button>
                  )}
                </div>

                <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)", lineHeight: 1.4 }}>
                  Synced: <strong>{formatPlaytimeCompact(rawMinutes)}</strong>
                  {adjustmentMinutes !== 0 ? (
                    <>
                      {" "}· Offset: <strong>{formatSignedHours(adjustmentMinutes)}</strong>
                      {" "}· Counted: <strong>{formatPlaytimeCompact(game.minutesPlayedTotal)}</strong>
                    </>
                  ) : (
                    " · Offsets keep future Steam/Xbox sessions tracking automatically."
                  )}
                </div>

                {/* Quick 1-Tap Hour Offset Pills */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "5px" }}>
                  {[-20, -10, -5, -1, 1].map((deltaHrs) => (
                    <button
                      key={deltaHrs}
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ padding: "7px 4px", fontSize: "11.5px", fontWeight: 800 }}
                      onClick={() => {
                        const nextAdj = Math.max(-rawMinutes, adjustmentMinutes + deltaHrs * 60);
                        onAdjustPlaytime(game, nextAdj);
                      }}
                    >
                      {deltaHrs > 0 ? `+${deltaHrs}h` : `${deltaHrs}h`}
                    </button>
                  ))}
                </div>

                {/* Mode Switch + Custom Hours Input */}
                <div style={{ display: "flex", gap: "5px" }}>
                  {[
                    { key: "delta", label: "Add / Subtract hrs" },
                    { key: "exact", label: "Set Exact hrs" },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => {
                        setAdjustMode(m.key);
                        setHoursInput(
                          m.key === "exact"
                            ? String(Math.round((Number(game.minutesPlayedTotal || 0) / 60) * 10) / 10)
                            : "",
                        );
                      }}
                      style={{
                        flex: 1,
                        padding: "5px 8px",
                        borderRadius: "8px",
                        border: "1px solid var(--k-border)",
                        background: adjustMode === m.key ? "rgba(139,92,246,0.18)" : "transparent",
                        color: adjustMode === m.key ? "#8b5cf6" : "var(--k-text-muted)",
                        fontSize: "11px",
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(hoursInput);
                    if (!Number.isFinite(parsed)) return;
                    if (adjustMode === "exact") {
                      const targetMins = Math.max(0, Math.round(parsed * 60));
                      onAdjustPlaytime(game, targetMins - rawMinutes);
                    } else {
                      if (parsed === 0) return;
                      const nextAdj = Math.max(-rawMinutes, adjustmentMinutes + Math.round(parsed * 60));
                      onAdjustPlaytime(game, nextAdj);
                    }
                    setHoursInput("");
                  }}
                  style={{ display: "flex", gap: "6px" }}
                >
                  <input
                    type="number"
                    step="0.5"
                    className={styles.input}
                    style={{ flex: 1, fontSize: "13.5px", padding: "8px 10px" }}
                    placeholder={adjustMode === "exact" ? "Exact hours (e.g. 25)" : "Hours (e.g. -20 or 2.5)"}
                    value={hoursInput}
                    onChange={(e) => setHoursInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className={styles.primaryBtn}
                    style={{ padding: "8px 14px", fontSize: "12.5px", flexShrink: 0 }}
                  >
                    Apply
                  </button>
                </form>
              </div>
            )}

            {achievements.length > 0 && (
              <div style={{ height: "6px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${pct}%`,
                    background: "linear-gradient(90deg, #8b5cf6, #10b981)",
                    borderRadius: "999px",
                    transition: "width 300ms ease",
                  }}
                />
              </div>
            )}

            {data.error && (
              <div style={{ padding: "10px 12px", borderRadius: "12px", background: "var(--k-accent-soft)", color: "var(--k-accent)", fontSize: "12.5px", fontWeight: 700 }}>
                {data.error}
              </div>
            )}

            {data.loading && !achievements.length ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "24px 0", color: "var(--k-text-muted)", fontSize: "13px" }}>
                <Loader2 size={15} className="animate-spin" /> Syncing achievements…
              </div>
            ) : !achievements.length ? (
              <div style={{ textAlign: "center", padding: "18px 8px", color: "var(--k-text-muted)", fontSize: "13px" }}>
                No achievements synced for this title yet.
              </div>
            ) : (
              <div style={{ display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className={styles.eyebrow}>Achievements</span>
                  <span className={styles.badge}>
                    <Trophy size={11} /> {unlocked} / {achievements.length}
                  </span>
                </div>
                {achievements.map((item) => {
                  const unlockedDate = formatBritishOrdinalDate(item.unlocked_at);
                  const iconSrc = (item.unlocked ? item.icon_url : item.icon_locked_url) || item.icon_url || "";
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "11px",
                        padding: "10px 11px",
                        borderRadius: "14px",
                        background: "var(--k-surface-soft)",
                        border: item.unlocked ? "1px solid rgba(139,92,246,0.28)" : "1px solid var(--k-border)",
                        opacity: item.unlocked ? 1 : 0.62,
                      }}
                    >
                      {iconSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={iconSrc}
                          alt=""
                          style={{
                            width: "40px",
                            height: "40px",
                            borderRadius: "10px",
                            objectFit: "cover",
                            flexShrink: 0,
                            filter: item.unlocked ? "none" : "grayscale(1)",
                          }}
                        />
                      ) : (
                        <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: "var(--k-surface)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                          <Trophy size={16} color={item.unlocked ? "#8b5cf6" : "var(--k-text-muted)"} />
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1, display: "grid", gap: "2px" }}>
                        <div style={{ fontSize: "13px", fontWeight: 800, lineHeight: 1.25 }}>{item.name}</div>
                        <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)", lineHeight: 1.35 }}>
                          {item.description || (item.metadata?.hidden ? "Hidden achievement" : "—")}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "10.5px", color: "var(--k-text-muted)", marginTop: "2px" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", color: item.unlocked ? "var(--k-emerald)" : undefined }}>
                            {item.unlocked ? <LockOpen size={11} /> : <Lock size={11} />}
                            {unlockedDate || (item.unlocked ? "Unlocked" : "Locked")}
                          </span>
                          {item.rarity_percentage != null && (
                            <span>{Number(item.rarity_percentage).toFixed(1)}%</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function GameCoverCard({ game, onSelect, showStatusPill = false }) {
  const storageKey = getGameStorageKey(game);
  const isIncluded = game?.includeInOverallTotal !== false;
  const minutes = Number(game.minutesPlayedTotal || 0);
  const timeLabel = minutes >= 60 ? formatPlaytimeCompact(minutes) : `${Math.round(minutes)}m`;

  return (
    <button
      type="button"
      onClick={() => onSelect(game)}
      aria-label={`${game.title} — ${timeLabel}${isIncluded ? "" : " (excluded)"}`}
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: "2 / 3",
        borderRadius: "16px",
        overflow: "hidden",
        border: isIncluded
          ? "1px solid var(--k-border-strong)"
          : "1px dashed rgba(225,29,72,0.5)",
        background: "#0f172a",
        padding: 0,
        cursor: "pointer",
        textAlign: "left",
        boxShadow: "0 8px 20px rgba(15,23,42,0.16)",
        opacity: isIncluded ? 1 : 0.62,
      }}
    >
      <GameArtworkImage
        key={storageKey}
        game={game}
        alt={game.title}
        variant="portrait"
        imageStyle={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          filter: isIncluded ? "none" : "grayscale(0.65)",
        }}
        placeholder={
          <div
            style={{
              width: "100%",
              height: "100%",
              background: "linear-gradient(145deg, #1e1b4b, #0f172a)",
              display: "grid",
              placeItems: "center",
              padding: "12px",
              textAlign: "center",
              color: "#e2e8f0",
            }}
          >
            <div style={{ display: "grid", gap: "6px", justifyItems: "center" }}>
              <Gamepad2 size={22} color="#a78bfa" />
              <span style={{ fontSize: "11px", fontWeight: 800, lineHeight: 1.2 }}>{game.title}</span>
            </div>
          </div>
        }
      />

      {showStatusPill && !isIncluded && (
        <span
          style={{
            position: "absolute",
            top: "8px",
            right: "8px",
            padding: "3px 7px",
            borderRadius: "999px",
            background: "rgba(225,29,72,0.88)",
            color: "#ffffff",
            fontSize: "9.5px",
            fontWeight: 800,
            letterSpacing: "0.02em",
            pointerEvents: "none",
          }}
        >
          Excluded
        </span>
      )}

      {/* Clean bottom playtime pill only */}
      <span
        style={{
          position: "absolute",
          left: "8px",
          bottom: "8px",
          padding: "4px 8px",
          borderRadius: "999px",
          border: "1px solid rgba(255,255,255,0.2)",
          background: "rgba(15,23,42,0.68)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          color: "#ffffff",
          fontSize: "10.5px",
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          lineHeight: 1.1,
          pointerEvents: "none",
        }}
      >
        {timeLabel}
      </span>
    </button>
  );
}

export default function KotonohaGaming({
  gamingHrs,
  gamingData,
  gamingTotals,
  onNotify,
  haptic,
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState("included"); // "included" | "excluded" | "all"
  const [selectedGameKey, setSelectedGameKey] = useState("");
  const [query, setQuery] = useState("");

  // Full visible library (Steam + Xbox + Steam Deck, excluding hidden desktop local records)
  const allLibraryGames = useMemo(() => {
    const raw = (gamingData.games || []).filter((g) => g?.source !== "local");
    return [...raw].sort(
      (a, b) => Number(b.minutesPlayedTotal || 0) - Number(a.minutesPlayedTotal || 0),
    );
  }, [gamingData.games]);

  const includedGames = useMemo(
    () => allLibraryGames.filter((g) => g.includeInOverallTotal !== false),
    [allLibraryGames],
  );

  const excludedGames = useMemo(
    () => allLibraryGames.filter((g) => g.includeInOverallTotal === false),
    [allLibraryGames],
  );

  // Main Progress card shows counted games with tracked playtime first (or all included games)
  const showcaseGames = useMemo(() => {
    const trackable = gamingTotals.trackableGames?.length
      ? [...gamingTotals.trackableGames].sort(
          (a, b) => Number(b.minutesPlayedTotal || 0) - Number(a.minutesPlayedTotal || 0),
        )
      : includedGames;
    return trackable;
  }, [gamingTotals.trackableGames, includedGames]);

  const filteredLibraryGames = useMemo(() => {
    const base =
      libraryFilter === "included"
        ? includedGames
        : libraryFilter === "excluded"
          ? excludedGames
          : allLibraryGames;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((g) => String(g.title || "").toLowerCase().includes(q));
  }, [allLibraryGames, excludedGames, includedGames, libraryFilter, query]);

  const selectedGame = useMemo(() => {
    if (!selectedGameKey) return null;
    return allLibraryGames.find((g) => getGameStorageKey(g) === selectedGameKey) || null;
  }, [allLibraryGames, selectedGameKey]);

  const handleToggleGameIncluded = (game) => {
    if (!game || !gamingData?.toggleGameIncluded) return;
    haptic?.();
    const willInclude = game.includeInOverallTotal === false;
    gamingData.toggleGameIncluded(game);
    onNotify?.(willInclude ? `Included ${game.title} in total` : `Excluded ${game.title} from total`);
  };

  const handleAdjustPlaytime = (game, nextAdjustmentMinutes) => {
    if (!game || !gamingData?.setGamePlaytimeAdjustment) return;
    haptic?.();
    gamingData.setGamePlaytimeAdjustment(game, nextAdjustmentMinutes);
    if (nextAdjustmentMinutes === 0) {
      onNotify?.(`Reset ${game.title} playtime to synced total`);
    } else {
      onNotify?.(`Adjusted ${game.title} (${formatSignedHours(nextAdjustmentMinutes)})`);
    }
  };

  return (
    <>
      <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span className={styles.bentoIcon} style={{ background: "rgba(139,92,246,0.16)", color: "#8b5cf6" }}>
              <Gamepad2 size={17} />
            </span>
            <div>
              <div style={{ fontSize: "14px", fontWeight: 800 }}>Gaming · {gamingHrs.toFixed(1)}h</div>
              <div className={styles.cardSub}>
                {includedGames.length} included
                {excludedGames.length > 0 ? ` · ${excludedGames.length} excluded` : ""}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "5px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={() => {
                haptic?.();
                setLibraryOpen(true);
              }}
              aria-label="All games"
              title="Browse included & excluded games"
            >
              <Library size={15} />
            </button>
          </div>
        </div>

        {gamingData.loading && !allLibraryGames.length ? (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px 2px", color: "var(--k-text-muted)", fontSize: "12.5px" }}>
            <Loader2 size={14} className="animate-spin" /> Loading game library…
          </div>
        ) : showcaseGames.length > 0 ? (
          <div className={styles.gamingPosterGrid}>
            {showcaseGames.slice(0, 8).map((game) => (
              <GameCoverCard
                key={getGameStorageKey(game)}
                game={game}
                onSelect={(g) => {
                  haptic?.();
                  setSelectedGameKey(getGameStorageKey(g));
                }}
              />
            ))}
          </div>
        ) : excludedGames.length > 0 ? (
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ width: "100%", padding: "10px", fontSize: "12.5px" }}
            onClick={() => {
              haptic?.();
              setLibraryFilter("excluded");
              setLibraryOpen(true);
            }}
          >
            <EyeOff size={14} /> All {excludedGames.length} games excluded — tap to manage
          </button>
        ) : (
          <p className={styles.cardSub}>No synced games yet.</p>
        )}

        {(allLibraryGames.length > 8 || excludedGames.length > 0) && showcaseGames.length > 0 && (
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ width: "100%", padding: "9px", fontSize: "12.5px" }}
            onClick={() => {
              haptic?.();
              setLibraryOpen(true);
            }}
          >
            <Library size={14} /> Manage all {allLibraryGames.length} games
            {excludedGames.length > 0 ? ` (${excludedGames.length} excluded)` : ""}
          </button>
        )}
      </section>

      {/* Full Cover-Art Library Sheet with Included / Excluded / All Filters */}
      <AnimatePresence>
        {libraryOpen && (
          <motion.div
            key="kotonoha-gaming-lib-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setLibraryOpen(false)}
          >
            <motion.div
              key="kotonoha-gaming-lib-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 className={styles.cardTitle}>
                  <Gamepad2 size={17} color="#8b5cf6" /> Game Library ({gamingHrs.toFixed(1)}h)
                </h3>
                <button type="button" className={styles.iconBtn} onClick={() => setLibraryOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              {/* Included / Excluded / All Filter Tabs */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "5px",
                  padding: "4px",
                  borderRadius: "13px",
                  background: "var(--k-surface-soft)",
                  border: "1px solid var(--k-border)",
                }}
              >
                {[
                  { key: "included", label: `Included (${includedGames.length})` },
                  { key: "excluded", label: `Excluded (${excludedGames.length})` },
                  { key: "all", label: `All (${allLibraryGames.length})` },
                ].map((tab) => {
                  const activeTab = libraryFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        haptic?.();
                        setLibraryFilter(tab.key);
                      }}
                      style={{
                        padding: "7px 6px",
                        borderRadius: "9px",
                        border: "none",
                        background: activeTab ? "var(--k-accent)" : "transparent",
                        color: activeTab ? "#ffffff" : "var(--k-text-soft)",
                        fontSize: "11.5px",
                        fontWeight: 800,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div style={{ position: "relative" }}>
                <Search
                  size={15}
                  style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--k-text-muted)" }}
                />
                <input
                  type="text"
                  className={styles.input}
                  style={{ paddingLeft: "36px", fontSize: "14px" }}
                  placeholder="Search games…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              {filteredLibraryGames.length > 0 ? (
                <div className={styles.gamingPosterGrid}>
                  {filteredLibraryGames.slice(0, 200).map((game) => (
                    <GameCoverCard
                      key={getGameStorageKey(game)}
                      game={game}
                      showStatusPill={libraryFilter !== "included"}
                      onSelect={(g) => {
                        haptic?.();
                        setSelectedGameKey(getGameStorageKey(g));
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "26px 10px", color: "var(--k-text-muted)", fontSize: "13px" }}>
                  {libraryFilter === "excluded"
                    ? "No excluded games yet. Tap any game to exclude it from your total."
                    : "No matching games found."}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clicked Game Detail, Count Toggle, Playtime Adjuster & Achievements Sheet */}
      <AnimatePresence>
        {selectedGame && (
          <KotonohaGameDetailSheet
            game={selectedGame}
            onToggleIncluded={handleToggleGameIncluded}
            onAdjustPlaytime={handleAdjustPlaytime}
            onClose={() => setSelectedGameKey("")}
          />
        )}
      </AnimatePresence>
    </>
  );
}
