"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Clock,
  Gamepad2,
  History,
  Library,
  Loader2,
  Lock,
  LockOpen,
  Plus,
  RefreshCw,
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

function getAchievementKey(game) {
  if (!game?.source || !game?.sourceGameId) return "";
  return `${game.source}:${game.sourceGameId}`;
}

function KotonohaGameDetailSheet({ game, onClose }) {
  const data = useAchievements(game);
  const art = useGameArtwork(game);
  const metadata = game?.raw?.metadata || {};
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

            <div style={{ position: "absolute", left: "16px", right: "16px", bottom: "14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                <span className={styles.badge} style={{ background: "rgba(139,92,246,0.3)", color: "#e9d5ff" }}>
                  {getPlatformLabel(game.platform || game.source)}
                </span>
                {game.minutesPlayedRecent > 0 && (
                  <span className={styles.badge} style={{ background: "rgba(16,185,129,0.28)", color: "#a7f3d0" }}>
                    {formatPlaytimeCompact(game.minutesPlayedRecent)} recent
                  </span>
                )}
              </div>
              <h3 style={{ margin: 0, fontSize: "19px", fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>
                {game.title}
              </h3>
            </div>
          </div>

          {/* Stats & Achievements Body */}
          <div style={{ padding: "16px", display: "grid", gap: "14px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
              <div style={{ padding: "10px", borderRadius: "14px", background: "var(--k-surface-soft)", display: "grid", gap: "2px" }}>
                <span className={styles.eyebrow}>Playtime</span>
                <strong style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  {formatPlaytimeCompact(game.minutesPlayedTotal)}
                </strong>
              </div>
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

function GameCoverCard({ game, summary, onSelect }) {
  const hours = Number(game.minutesPlayedTotal || 0) / 60;
  const achUnlocked = Number(summary?.unlockedCount ?? summary?.unlocked ?? 0);
  const achTotal = Number(summary?.totalCount ?? summary?.total ?? 0);

  return (
    <button
      type="button"
      onClick={() => onSelect(game)}
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: "2 / 3",
        borderRadius: "16px",
        overflow: "hidden",
        border: "1px solid var(--k-border-strong)",
        background: "#0f172a",
        padding: 0,
        cursor: "pointer",
        textAlign: "left",
        boxShadow: "0 8px 20px rgba(15,23,42,0.16)",
      }}
    >
      <GameArtworkImage
        game={game}
        alt={game.title}
        variant="portrait"
        imageStyle={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        placeholder={
          <div
            style={{
              width: "100%",
              height: "100%",
              background: "linear-gradient(145deg, #1e1b4b, #0f172a)",
              display: "grid",
              placeItems: "center",
              padding: "10px",
              textAlign: "center",
              color: "#c4b5fd",
              fontSize: "11px",
              fontWeight: 800,
            }}
          >
            <Gamepad2 size={24} />
          </div>
        }
      />

      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(to top, rgba(2,6,23,0.92) 0%, rgba(2,6,23,0.35) 38%, rgba(2,6,23,0) 68%)",
          pointerEvents: "none",
        }}
      />

      {/* Top playtime pill */}
      <span
        style={{
          position: "absolute",
          top: "7px",
          right: "7px",
          padding: "3px 6px",
          borderRadius: "8px",
          background: "rgba(2,6,23,0.74)",
          backdropFilter: "blur(6px)",
          color: "#f8fafc",
          fontSize: "10px",
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          display: "inline-flex",
          alignItems: "center",
          gap: "3px",
        }}
      >
        <Clock size={9} /> {hours >= 1 ? `${hours.toFixed(1)}h` : `${Math.round(game.minutesPlayedTotal || 0)}m`}
      </span>

      {/* Bottom title & trophies */}
      <div style={{ position: "absolute", left: "8px", right: "8px", bottom: "8px", display: "grid", gap: "3px" }}>
        <div
          style={{
            fontSize: "11.5px",
            fontWeight: 800,
            color: "#ffffff",
            lineHeight: 1.2,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            textShadow: "0 1px 4px rgba(0,0,0,0.8)",
          }}
        >
          {game.title}
        </div>
        {achTotal > 0 && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "10px", fontWeight: 700, color: "#fde047" }}>
            <Trophy size={9} /> {achUnlocked}/{achTotal}
          </div>
        )}
      </div>
    </button>
  );
}

export default function KotonohaGaming({
  gamingHrs,
  gamingData,
  gamingTotals,
  onOpenLogs,
  onQuickLog,
  haptic,
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [selectedGame, setSelectedGame] = useState(null);
  const [query, setQuery] = useState("");

  const allGames = useMemo(() => {
    const sourceList = gamingTotals.trackableGames?.length
      ? gamingTotals.trackableGames
      : gamingData.games || [];
    return [...sourceList].sort(
      (a, b) => Number(b.minutesPlayedTotal || 0) - Number(a.minutesPlayedTotal || 0),
    );
  }, [gamingData.games, gamingTotals.trackableGames]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allGames;
    return allGames.filter((g) => String(g.title || "").toLowerCase().includes(q));
  }, [allGames, query]);

  const summaries = gamingData.achievementSummaries || {};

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
                {allGames.length} games · Tap cover for achievements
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
                onOpenLogs?.();
              }}
              aria-label="Gaming logs"
              title="View gaming logs"
            >
              <History size={15} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={() => {
                haptic?.();
                setLibraryOpen(true);
              }}
              aria-label="All games"
              title="Browse full library"
            >
              <Library size={15} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={() => onQuickLog?.()}
              aria-label="Log gaming time"
            >
              <Plus size={15} />
            </button>
          </div>
        </div>

        {gamingData.loading && !allGames.length ? (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px 2px", color: "var(--k-text-muted)", fontSize: "12.5px" }}>
            <Loader2 size={14} className="animate-spin" /> Loading game library…
          </div>
        ) : allGames.length > 0 ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
            {allGames.slice(0, 6).map((game) => (
              <GameCoverCard
                key={getGameStorageKey(game)}
                game={game}
                summary={summaries[getAchievementKey(game)]}
                onSelect={(g) => {
                  haptic?.();
                  setSelectedGame(g);
                }}
              />
            ))}
          </div>
        ) : (
          <p className={styles.cardSub}>No synced games yet. Tap + to log gaming hours.</p>
        )}

        {allGames.length > 6 && (
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ width: "100%", padding: "9px", fontSize: "12.5px" }}
            onClick={() => {
              haptic?.();
              setLibraryOpen(true);
            }}
          >
            <Library size={14} /> View all {allGames.length} games
          </button>
        )}
      </section>

      {/* Full Cover-Art Library Sheet */}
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

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                {filteredGames.slice(0, 48).map((game) => (
                  <GameCoverCard
                    key={getGameStorageKey(game)}
                    game={game}
                    summary={summaries[getAchievementKey(game)]}
                    onSelect={(g) => {
                      haptic?.();
                      setSelectedGame(g);
                    }}
                  />
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clicked Game Detail & Achievements Sheet */}
      <AnimatePresence>
        {selectedGame && (
          <KotonohaGameDetailSheet
            game={selectedGame}
            onClose={() => setSelectedGame(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
