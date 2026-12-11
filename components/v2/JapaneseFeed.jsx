"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  BookmarkCheck,
  BookmarkPlus,
  ExternalLink,
  Heart,
  Languages,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { DEFAULT_FEED_ACCOUNTS, FEED_TABS } from "@/data/japaneseFeedDefaults";
import { hapticBank, hapticSuccess, hapticTap } from "@/lib/haptics";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

function getLocalDayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatRelativeTime(iso) {
  const ts = Date.parse(iso || "");
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function formatCompactCount(n) {
  const num = Number(n || 0);
  if (!num) return "";
  if (num >= 10000) return `${(num / 1000).toFixed(0)}k`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
  return String(num);
}

function getDomain(uri = "") {
  try {
    return new URL(uri).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function supportsNativeHls() {
  if (typeof document === "undefined") return false;
  try {
    const v = document.createElement("video");
    return Boolean(v.canPlayType("application/vnd.apple.mpegurl"));
  } catch {
    return false;
  }
}

function PostAvatar({ author }) {
  const [failed, setFailed] = useState(false);
  const initial = String(author?.name || author?.handle || "日").trim().slice(0, 1);

  if (author?.avatar && !failed) {
    return (
      <img
        src={author.avatar}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        style={{
          width: "38px",
          height: "38px",
          borderRadius: "999px",
          objectFit: "cover",
          background: "var(--k-surface-soft)",
          border: "1px solid var(--k-border)",
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: "38px",
        height: "38px",
        borderRadius: "999px",
        background: "var(--k-accent-soft)",
        color: "var(--k-accent)",
        fontWeight: 900,
        fontSize: "15px",
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      {initial}
    </div>
  );
}

function PostMediaGrid({ media = [], postUrl = "", canPlayHls = false, onZoomImage }) {
  if (!media.length) return null;

  const images = media.filter((m) => m.type === "image");
  const videos = media.filter((m) => m.type === "video" || m.type === "gifv");

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "6px", marginTop: "6px", minWidth: 0 }}>
      {videos.map((vid, idx) => {
        if (vid.type === "gifv") {
          return (
            <div
              key={`gif_${idx}`}
              style={{
                borderRadius: "14px",
                overflow: "hidden",
                border: "1px solid var(--k-border)",
                background: "#000",
                position: "relative",
              }}
            >
              <video
                src={vid.url}
                poster={vid.thumb || undefined}
                autoPlay
                loop
                muted
                playsInline
                style={{ width: "100%", maxHeight: "340px", objectFit: "cover", display: "block" }}
              />
              <span
                style={{
                  position: "absolute",
                  bottom: "8px",
                  left: "8px",
                  padding: "2px 6px",
                  borderRadius: "6px",
                  background: "rgba(0,0,0,0.68)",
                  color: "#fff",
                  fontSize: "10px",
                  fontWeight: 900,
                }}
              >
                GIF
              </span>
            </div>
          );
        }

        const playableInline = !vid.isHls || canPlayHls;
        if (playableInline && vid.url) {
          return (
            <div
              key={`vid_${idx}`}
              style={{
                borderRadius: "14px",
                overflow: "hidden",
                border: "1px solid var(--k-border)",
                background: "#000",
              }}
            >
              <video
                src={vid.url}
                poster={vid.thumb || undefined}
                controls
                playsInline
                preload="metadata"
                style={{ width: "100%", maxHeight: "360px", display: "block", background: "#000" }}
              />
            </div>
          );
        }

        // Fallback for HLS video on desktop browsers without native HLS support
        return (
          <a
            key={`vid_fallback_${idx}`}
            href={postUrl || vid.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              position: "relative",
              display: "block",
              borderRadius: "14px",
              overflow: "hidden",
              border: "1px solid var(--k-border)",
              background: "#0f172a",
              textDecoration: "none",
            }}
          >
            {vid.thumb ? (
              <img
                src={vid.thumb}
                alt={vid.alt || "Video preview"}
                loading="lazy"
                style={{ width: "100%", maxHeight: "300px", objectFit: "cover", display: "block", opacity: 0.88 }}
              />
            ) : (
              <div style={{ height: "180px", background: "#111827" }} />
            )}
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                background: "rgba(15, 23, 42, 0.28)",
              }}
            >
              <div
                style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "999px",
                  background: "rgba(15, 23, 42, 0.82)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                }}
              >
                <Play size={20} fill="#ffffff" style={{ marginLeft: "2px" }} />
              </div>
            </div>
            <span
              style={{
                position: "absolute",
                bottom: "8px",
                right: "8px",
                padding: "3px 8px",
                borderRadius: "999px",
                background: "rgba(0,0,0,0.72)",
                color: "#fff",
                fontSize: "10px",
                fontWeight: 800,
              }}
            >
              Watch video ↗
            </span>
          </a>
        );
      })}

      {images.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: images.length === 1 ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))",
            gap: "4px",
            borderRadius: "14px",
            overflow: "hidden",
            border: "1px solid var(--k-border)",
          }}
        >
          {images.map((img, idx) => (
            <button
              key={`img_${idx}`}
              type="button"
              onClick={() => onZoomImage?.(img.url, img.alt)}
              style={{
                border: "none",
                padding: 0,
                background: "var(--k-surface-soft)",
                cursor: "zoom-in",
                display: "block",
                width: "100%",
                gridColumn: images.length === 3 && idx === 0 ? "1 / -1" : undefined,
              }}
            >
              <img
                src={img.thumb || img.url}
                alt={img.alt || ""}
                loading="lazy"
                style={{
                  width: "100%",
                  height: images.length === 1 ? "auto" : "152px",
                  maxHeight: images.length === 1 ? "320px" : "160px",
                  objectFit: "cover",
                  display: "block",
                }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function JapaneseFeed({
  userId,
  feedAccounts,
  includeLiveJp = true,
  onUpdateAccounts,
  onToggleIncludeLiveJp,
  savedWordsSet,
  activeWord,
  onTapWord,
  onLogReadingWords,
  onNotify,
}) {
  const accounts = useMemo(
    () => (Array.isArray(feedAccounts) && feedAccounts.length > 0 ? feedAccounts : DEFAULT_FEED_ACCOUNTS),
    [feedAccounts],
  );

  const [tab, setTab] = useState("for_you");
  const [posts, setPosts] = useState([]);
  const [cursors, setCursors] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [newHandle, setNewHandle] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);
  const [addError, setAddError] = useState("");
  const [zoomedImage, setZoomedImage] = useState(null);

  // Subtle per-post manual Bank tracking (persisted for today so you never double-bank)
  const bankedStorageKey = `kotonoha_feed_banked_v1:${userId || "local"}:${getLocalDayKey()}`;
  const [bankedIds, setBankedIds] = useState(() => {
    const saved = readLocalJson(bankedStorageKey, []);
    return new Set(Array.isArray(saved) ? saved : []);
  });

  // Per-post optional 1-tap natural translation cache
  const [translations, setTranslations] = useState({});
  const [translatingId, setTranslatingId] = useState("");

  // Native Pull-to-Refresh touch gesture state
  const [pullPx, setPullPx] = useState(0);
  const touchStartYRef = useRef(null);
  const pullingRef = useRef(false);
  const loadMoreSentinelRef = useRef(null);
  const canPlayHls = useMemo(() => supportsNativeHls(), []);

  useEffect(() => {
    const saved = readLocalJson(bankedStorageKey, []);
    setBankedIds(new Set(Array.isArray(saved) ? saved : []));
  }, [bankedStorageKey]);

  const fetchFeed = useCallback(
    async ({ nextTab = tab, append = false, explicitCursors = null, silentRefresh = false } = {}) => {
      if (append) setLoadingMore(true);
      else if (silentRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg("");

      try {
        const res = await fetch("/api/japanese/feed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab: nextTab,
            accounts: accounts.map((a) => a.handle),
            includeLiveJp,
            cursors: append ? explicitCursors || cursors : {},
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || "Could not load Japanese feed.");

        const incoming = Array.isArray(data?.posts) ? data.posts : [];
        if (append) {
          setPosts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const fresh = incoming.filter((p) => !seen.has(p.id));
            return [...prev, ...fresh];
          });
        } else {
          setPosts(incoming);
        }
        if (data?.cursors) setCursors(data.cursors);
      } catch (err) {
        setErrorMsg(err?.message || "Connection hiccup loading posts.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [accounts, cursors, includeLiveJp, tab],
  );

  // Initial load & reload when tab / accounts / live toggle changes
  const accountsSignature = useMemo(() => accounts.map((a) => a.handle).join(","), [accounts]);
  useEffect(() => {
    void fetchFeed({ nextTab: tab, append: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, accountsSignature, includeLiveJp]);

  // Smooth infinite scroll near bottom
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMore && posts.length >= 6) {
          void fetchFeed({ nextTab: tab, append: true, explicitCursors: cursors });
        }
      },
      { rootMargin: "260px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [cursors, fetchFeed, loading, loadingMore, posts.length, tab]);

  // Native iOS/Android Pull-to-Refresh gesture handlers
  const handleTouchStart = (e) => {
    if (typeof window !== "undefined" && window.scrollY <= 3 && !refreshing && !loading) {
      touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
      pullingRef.current = false;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handleTouchMove = (e) => {
    if (touchStartYRef.current === null) return;
    const currentY = e.touches?.[0]?.clientY ?? 0;
    const dy = currentY - touchStartYRef.current;
    if (dy > 8 && window.scrollY <= 3) {
      pullingRef.current = true;
      setPullPx(Math.min(72, Math.round(dy * 0.45)));
    } else if (dy <= 0) {
      pullingRef.current = false;
      setPullPx(0);
    }
  };

  const handleTouchEnd = () => {
    if (pullingRef.current && pullPx >= 52) {
      hapticTap();
      void fetchFeed({ nextTab: tab, append: false, silentRefresh: true });
    }
    touchStartYRef.current = null;
    pullingRef.current = false;
    setPullPx(0);
  };

  const handleBankPost = useCallback(
    (post) => {
      if (!post?.id || bankedIds.has(post.id)) return;
      hapticBank();
      const words = Math.max(4, Number(post.wordCount || 12));
      setBankedIds((prev) => {
        const next = new Set(prev);
        next.add(post.id);
        writeLocalJson(bankedStorageKey, [...next].slice(-250));
        return next;
      });
      onLogReadingWords?.(words, `${post.author?.name || "Feed"}: ${post.text.slice(0, 32)}`);
      onNotify?.(`Banked +${words}w read`);
    },
    [bankedIds, bankedStorageKey, onLogReadingWords, onNotify],
  );

  const handleTranslatePost = useCallback(
    async (post) => {
      if (!post?.id || !post?.text) return;
      hapticTap();
      if (translations[post.id]) {
        setTranslations((prev) => ({
          ...prev,
          [post.id]: { ...prev[post.id], open: !prev[post.id].open },
        }));
        return;
      }
      setTranslatingId(post.id);
      try {
        const res = await fetch("/api/japanese/feed/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: post.text }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.translation) throw new Error(data?.error || "Translation failed");
        setTranslations((prev) => ({
          ...prev,
          [post.id]: {
            translation: data.translation,
            note: data.note || "",
            open: true,
          },
        }));
      } catch {
        onNotify?.("Could not translate right now");
      } finally {
        setTranslatingId("");
      }
    },
    [onNotify, translations],
  );

  const handleAddAccount = async (e) => {
    e.preventDefault();
    const cleaned = newHandle.trim();
    if (!cleaned || addingAccount) return;
    setAddingAccount(true);
    setAddError("");
    try {
      const res = await fetch("/api/japanese/feed/resolve-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: cleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.account?.handle) {
        throw new Error(data?.error || "Account not found");
      }
      const nextAcc = data.account;
      if (accounts.some((a) => a.handle.toLowerCase() === nextAcc.handle.toLowerCase())) {
        setAddError("Already in your feed!");
        return;
      }
      const updated = [nextAcc, ...accounts].slice(0, 14);
      onUpdateAccounts?.(updated);
      setNewHandle("");
      hapticSuccess();
      onNotify?.(`Added @${nextAcc.handle}`);
    } catch (err) {
      setAddError(err?.message || "Could not add account");
    } finally {
      setAddingAccount(false);
    }
  };

  const handleRemoveAccount = (handle) => {
    hapticTap();
    const next = accounts.filter((a) => a.handle !== handle);
    onUpdateAccounts?.(next);
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        gap: "10px",
        width: "100%",
        maxWidth: "100%",
        minWidth: 0,
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Native Pull-to-Refresh Indicator */}
      <AnimatePresence>
        {(pullPx > 8 || refreshing) && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: refreshing ? 40 : Math.max(24, pullPx * 0.72) }}
            exit={{ opacity: 0, height: 0 }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "7px",
              fontSize: "11.5px",
              fontWeight: 800,
              color: pullPx >= 52 || refreshing ? "var(--k-accent)" : "var(--k-text-muted)",
              overflow: "hidden",
            }}
          >
            {refreshing ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Refreshing real Japanese posts…</span>
              </>
            ) : (
              <>
                <ArrowDown
                  size={14}
                  style={{
                    transform: pullPx >= 52 ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 160ms ease",
                  }}
                />
                <span>{pullPx >= 52 ? "Release to refresh" : "Pull to refresh"}</span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Topic Pills + Accounts & Refresh Controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "5px",
            overflowX: "auto",
            scrollbarWidth: "none",
            minWidth: 0,
            flex: 1,
            paddingBottom: "2px",
          }}
        >
          {FEED_TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  hapticTap();
                  setTab(t.key);
                }}
                style={{
                  padding: "7px 12px",
                  borderRadius: "999px",
                  border: active ? "1px solid var(--k-accent)" : "1px solid var(--k-border)",
                  background: active ? "var(--k-accent)" : "var(--k-surface)",
                  color: active ? "#ffffff" : "var(--k-text-soft)",
                  fontSize: "12px",
                  fontWeight: 800,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  transition: "background 150ms ease, color 150ms ease",
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ height: "33px", padding: "0 10px", borderRadius: "999px", fontSize: "11.5px", gap: "5px" }}
            onClick={() => {
              hapticTap();
              setAccountsOpen(true);
            }}
            aria-label="Customize feed accounts"
          >
            <Users size={13} />
            <span>{accounts.length}</span>
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "33px", height: "33px", borderRadius: "999px" }}
            onClick={() => {
              hapticTap();
              void fetchFeed({ nextTab: tab, append: false, silentRefresh: true });
            }}
            aria-label="Refresh feed"
            title="Refresh timeline"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : undefined} />
          </button>
        </div>
      </div>

      {/* Main Twitter/X-Style Continuous Timeline Shell */}
      <div
        className={styles.card}
        style={{
          padding: 0,
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          width: "100%",
          maxWidth: "100%",
          minWidth: 0,
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        {loading && posts.length === 0 ? (
          <div
            style={{
              padding: "42px 18px",
              display: "grid",
              justifyItems: "center",
              gap: "10px",
              color: "var(--k-text-muted)",
              fontSize: "13px",
              fontWeight: 700,
            }}
          >
            <Loader2 size={22} className="animate-spin" style={{ color: "var(--k-accent)" }} />
            <span>Loading live Japanese timeline…</span>
          </div>
        ) : errorMsg && posts.length === 0 ? (
          <div
            style={{
              padding: "32px 18px",
              display: "grid",
              justifyItems: "center",
              gap: "10px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--k-text-soft)" }}>{errorMsg}</div>
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ padding: "9px 16px", fontSize: "12.5px" }}
              onClick={() => void fetchFeed({ nextTab: tab, append: false })}
            >
              Try Again
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div
            style={{
              padding: "36px 18px",
              textAlign: "center",
              fontSize: "13px",
              fontWeight: 700,
              color: "var(--k-text-muted)",
            }}
          >
            No posts in this view right now — try switching tabs or adding more accounts.
          </div>
        ) : (
          posts.map((post, idx) => {
            const isBanked = bankedIds.has(post.id);
            const tr = translations[post.id];
            const isTranslating = translatingId === post.id;
            const paragraphs = String(post.text || "").split(/\n+/).filter(Boolean);

            return (
              <article
                key={post.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "38px minmax(0, 1fr)",
                  gap: "10px",
                  padding: "14px 14px 12px",
                  borderBottom: idx < posts.length - 1 ? "1px solid var(--k-border)" : "none",
                  minWidth: 0,
                  boxSizing: "border-box",
                }}
              >
                {/* Left Avatar Column */}
                <a
                  href={post.author?.url || post.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: "block", width: "38px", height: "38px" }}
                >
                  <PostAvatar author={post.author} />
                </a>

                {/* Right Content Column */}
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "5px", minWidth: 0 }}>
                  {/* Author + Handle + Relative Timestamp */}
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: "13.5px",
                        fontWeight: 900,
                        color: "var(--k-text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        maxWidth: "52%",
                      }}
                    >
                      {post.author?.name}
                    </span>
                    <span
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 600,
                        color: "var(--k-text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      @{post.author?.handle}
                    </span>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--k-text-muted)", flexShrink: 0 }}>
                      · {formatRelativeTime(post.createdAt)}
                    </span>
                  </div>

                  {/* Interactive Tappable Japanese Post Text (Tap any word to lookup & mine!) */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr)",
                      gap: "5px",
                      fontSize: "14.5px",
                      lineHeight: 1.62,
                      color: "var(--k-text)",
                      wordBreak: "break-word",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {paragraphs.map((para, pIdx) => (
                      <div key={pIdx}>
                        <TappableText
                          text={para}
                          savedWordsSet={savedWordsSet}
                          activeWord={activeWord}
                          onTapWord={onTapWord}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Optional 1-Tap Natural Translation Reveal */}
                  <AnimatePresence>
                    {tr?.open && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        style={{ overflow: "hidden" }}
                      >
                        <div
                          style={{
                            marginTop: "4px",
                            padding: "9px 11px",
                            borderRadius: "12px",
                            background: "var(--k-indigo-soft)",
                            border: "1px solid rgba(79,70,229,0.22)",
                            display: "grid",
                            gap: "4px",
                          }}
                        >
                          <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--k-text)", lineHeight: 1.45 }}>
                            {tr.translation}
                          </div>
                          {tr.note && (
                            <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--k-indigo)", lineHeight: 1.38 }}>
                              💡 {tr.note}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Inline Photos & Videos */}
                  <PostMediaGrid
                    media={post.media}
                    postUrl={post.url}
                    canPlayHls={canPlayHls}
                    onZoomImage={(url, alt) => setZoomedImage({ url, alt })}
                  />

                  {/* External Link Preview Card (Bluesky articles) */}
                  {post.linkCard && post.media.length === 0 && (
                    <a
                      href={post.linkCard.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        marginTop: "5px",
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr)",
                        borderRadius: "13px",
                        overflow: "hidden",
                        border: "1px solid var(--k-border)",
                        background: "var(--k-surface-soft)",
                        textDecoration: "none",
                        color: "inherit",
                      }}
                    >
                      {post.linkCard.thumb && (
                        <img
                          src={post.linkCard.thumb}
                          alt=""
                          loading="lazy"
                          style={{ width: "100%", height: "152px", objectFit: "cover", display: "block" }}
                        />
                      )}
                      <div style={{ padding: "9px 11px", display: "grid", gap: "2px", minWidth: 0 }}>
                        <div style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--k-text-muted)" }}>
                          {getDomain(post.linkCard.uri)}
                        </div>
                        {post.linkCard.title && (
                          <div
                            style={{
                              fontSize: "12.5px",
                              fontWeight: 800,
                              color: "var(--k-text)",
                              lineHeight: 1.35,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {post.linkCard.title}
                          </div>
                        )}
                      </div>
                    </a>
                  )}

                  {/* Quoted Post Preview */}
                  {post.quote?.text && (
                    <div
                      style={{
                        marginTop: "5px",
                        padding: "9px 11px",
                        borderRadius: "13px",
                        border: "1px solid var(--k-border)",
                        background: "var(--k-surface-soft)",
                        display: "grid",
                        gap: "3px",
                        minWidth: 0,
                      }}
                    >
                      <div style={{ fontSize: "11px", fontWeight: 800, color: "var(--k-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {post.quote.authorName} · @{post.quote.handle}
                      </div>
                      <div style={{ fontSize: "12.5px", lineHeight: 1.5, color: "var(--k-text-soft)" }}>
                        <TappableText
                          text={post.quote.text}
                          savedWordsSet={savedWordsSet}
                          activeWord={activeWord}
                          onTapWord={onTapWord}
                        />
                      </div>
                    </div>
                  )}

                  {/* Subtle Twitter Action Row + Manual Per-Post Bank Pill */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      marginTop: "5px",
                      color: "var(--k-text-muted)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "11px", fontWeight: 700 }}>
                      {post.metrics?.replies > 0 && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                          <MessageCircle size={12} /> {formatCompactCount(post.metrics.replies)}
                        </span>
                      )}
                      {post.metrics?.reposts > 0 && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                          <Repeat2 size={13} /> {formatCompactCount(post.metrics.reposts)}
                        </span>
                      )}
                      {post.metrics?.likes > 0 && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                          <Heart size={12} /> {formatCompactCount(post.metrics.likes)}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleTranslatePost(post)}
                        disabled={isTranslating}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: tr?.open ? "var(--k-indigo)" : "var(--k-text-muted)",
                          padding: "3px 4px",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          fontSize: "11px",
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                        title="Translate post"
                        aria-label="Translate post"
                      >
                        {isTranslating ? <Loader2 size={12} className="animate-spin" /> : <Languages size={13} />}
                        <span>{tr?.open ? "Hide" : "EN"}</span>
                      </button>

                      <a
                        href={post.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          color: "var(--k-text-muted)",
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "3px 2px",
                        }}
                        title={`Open on ${post.sourceLabel}`}
                        aria-label={`Open post on ${post.sourceLabel}`}
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>

                    {/* Subtle Manual Bank Button (Only logs when Adam actually reads the post!) */}
                    <button
                      type="button"
                      onClick={() => handleBankPost(post)}
                      disabled={isBanked}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "4px 9px",
                        borderRadius: "999px",
                        border: isBanked ? "1px solid rgba(5,150,105,0.32)" : "1px solid var(--k-border)",
                        background: isBanked ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
                        color: isBanked ? "var(--k-emerald)" : "var(--k-text-muted)",
                        fontSize: "11px",
                        fontWeight: 800,
                        fontVariantNumeric: "tabular-nums",
                        cursor: isBanked ? "default" : "pointer",
                        flexShrink: 0,
                        transition: "all 150ms ease",
                      }}
                      title={isBanked ? "Banked to Reading" : `Bank +${post.wordCount} words to Reading`}
                    >
                      {isBanked ? <BookmarkCheck size={12} /> : <BookmarkPlus size={12} />}
                      <span>{isBanked ? `Banked` : `+${post.wordCount}w`}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Infinite Scroll Sentinel + Manual Load More */}
      {posts.length > 0 && (
        <div ref={loadMoreSentinelRef} style={{ display: "grid", justifyItems: "center", padding: "6px 0 8px" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ padding: "9px 18px", fontSize: "12.5px", borderRadius: "999px" }}
            disabled={loadingMore}
            onClick={() => {
              hapticTap();
              void fetchFeed({ nextTab: tab, append: true, explicitCursors: cursors });
            }}
          >
            {loadingMore ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Loading older posts…
              </>
            ) : (
              <span>Load older posts</span>
            )}
          </button>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      <AnimatePresence>
        {zoomedImage && (
          <motion.div
            key="feed-image-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setZoomedImage(null)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 90,
              background: "rgba(0, 0, 0, 0.88)",
              display: "grid",
              placeItems: "center",
              padding: "16px",
              cursor: "zoom-out",
            }}
          >
            <img
              src={zoomedImage.url}
              alt={zoomedImage.alt || ""}
              style={{
                maxWidth: "100%",
                maxHeight: "88dvh",
                borderRadius: "14px",
                objectFit: "contain",
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Customize Feed Accounts Bottom Sheet (Synced across Desktop & Mobile!) */}
      <AnimatePresence>
        {accountsOpen && (
          <motion.div
            key="feed-accounts-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setAccountsOpen(false)}
          >
            <motion.div
              key="feed-accounts-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "82dvh" }}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexShrink: 0 }}>
                <div>
                  <div className={styles.eyebrow}>Customize Japanese Feed</div>
                  <h3 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                    <SlidersHorizontal size={15} /> Accounts &amp; Sources
                  </h3>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setAccountsOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              {/* Add any Bluesky @handle */}
              <form onSubmit={handleAddAccount} style={{ display: "flex", gap: "7px", flexShrink: 0 }}>
                <input
                  type="text"
                  className={styles.input}
                  style={{ flex: 1, fontSize: "13px", padding: "10px 12px" }}
                  placeholder="Add Bluesky @handle (e.g. famitsu.com)"
                  value={newHandle}
                  onChange={(e) => {
                    setNewHandle(e.target.value);
                    if (addError) setAddError("");
                  }}
                />
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  style={{ padding: "0 14px", fontSize: "12.5px", flexShrink: 0 }}
                  disabled={!newHandle.trim() || addingAccount}
                >
                  {addingAccount ? <Loader2 size={14} className="animate-spin" /> : <Plus size={15} />}
                  <span>Add</span>
                </button>
              </form>
              {addError && (
                <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--k-accent)", flexShrink: 0 }}>
                  {addError}
                </div>
              )}

              {/* Toggle live Japanese mstdn.jp + Misskey.io blend */}
              <button
                type="button"
                className={styles.listRow}
                style={{ flexShrink: 0 }}
                onClick={() => {
                  hapticTap();
                  onToggleIncludeLiveJp?.(!includeLiveJp);
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div style={{ fontSize: "13px", fontWeight: 800 }}>Blend Everyday Japanese Timeline</div>
                  <div style={{ fontSize: "11px", color: "var(--k-text-muted)", fontWeight: 600 }}>
                    Live casual posts from mstdn.jp &amp; Misskey.io
                  </div>
                </div>
                <span className={`${styles.badge} ${includeLiveJp ? styles.badgeEmerald : ""}`}>
                  {includeLiveJp ? "ON" : "OFF"}
                </span>
              </button>

              {/* Current Followed Accounts List */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "7px",
                  overflowY: "auto",
                  minHeight: 0,
                  paddingRight: "2px",
                }}
              >
                {accounts.map((acc) => (
                  <div
                    key={acc.handle}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      padding: "9px 11px",
                      borderRadius: "13px",
                      background: "var(--k-surface-soft)",
                      border: "1px solid var(--k-border)",
                      flexShrink: 0,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: "13px", fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {acc.label || acc.handle}
                      </div>
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--k-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        @{acc.handle} {acc.tag ? `· ${acc.tag}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "30px", height: "30px", flexShrink: 0, color: "var(--k-text-muted)" }}
                      onClick={() => handleRemoveAccount(acc.handle)}
                      aria-label={`Remove ${acc.handle}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexShrink: 0, paddingTop: "2px" }}>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    onUpdateAccounts?.(DEFAULT_FEED_ACCOUNTS);
                    onNotify?.("Restored starter Japanese accounts");
                  }}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--k-text-muted)",
                    fontSize: "11.5px",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Sparkles size={12} /> Restore Starter Pack
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ padding: "9px 18px", fontSize: "12.5px" }}
                  onClick={() => setAccountsOpen(false)}
                >
                  Done
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
