"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ExternalLink,
  Heart,
  Languages,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { DEFAULT_FEED_ACCOUNTS, FEED_TABS } from "@/data/japaneseFeedDefaults";
import { hapticBank, hapticSuccess, hapticTap } from "@/lib/haptics";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

const DISCOVER_TOPICS = [
  { key: "gaming", emoji: "🎮", label: "Gaming" },
  { key: "food", emoji: "🍜", label: "Food" },
  { key: "tokyo", emoji: "📷", label: "Japan Photos" },
  { key: "art", emoji: "🎨", label: "Art & Manga" },
  { key: "tech", emoji: "💻", label: "Tech & Dev" },
  { key: "news", emoji: "📰", label: "News" },
  { key: "daily", emoji: "☕", label: "Daily Life" },
];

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

function PostAvatar({ author, size = 38 }) {
  const [failed, setFailed] = useState(false);
  const initial = String(author?.name || author?.label || author?.handle || "日").trim().slice(0, 1);

  if (author?.avatar && !failed) {
    return (
      <img
        src={author.avatar}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        style={{
          width: `${size}px`,
          height: `${size}px`,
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
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "999px",
        background: "var(--k-accent-soft)",
        color: "var(--k-accent)",
        fontWeight: 900,
        fontSize: `${Math.round(size * 0.4)}px`,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      {initial}
    </div>
  );
}

function SkeletonPostRow({ last = false }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "38px minmax(0, 1fr)",
        gap: "10px",
        padding: "14px",
        borderBottom: last ? "none" : "1px solid var(--k-border)",
      }}
    >
      <div className={styles.feedShimmer} style={{ width: "38px", height: "38px", borderRadius: "999px" }} />
      <div style={{ display: "grid", gap: "8px" }}>
        <div style={{ display: "flex", gap: "8px" }}>
          <div className={styles.feedShimmer} style={{ width: "92px", height: "13px" }} />
          <div className={styles.feedShimmer} style={{ width: "70px", height: "13px" }} />
        </div>
        <div className={styles.feedShimmer} style={{ width: "96%", height: "14px" }} />
        <div className={styles.feedShimmer} style={{ width: "78%", height: "14px" }} />
        <div className={styles.feedShimmer} style={{ width: "44%", height: "12px", marginTop: "2px" }} />
      </div>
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
                style={{ width: "100%", maxHeight: "320px", objectFit: "cover", display: "block" }}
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
                style={{ width: "100%", maxHeight: "340px", display: "block", background: "#000" }}
              />
            </div>
          );
        }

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
                style={{ width: "100%", maxHeight: "290px", objectFit: "cover", display: "block", opacity: 0.88 }}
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
                  height: images.length === 1 ? "auto" : "150px",
                  maxHeight: images.length === 1 ? "310px" : "156px",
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
  const followedHandleSet = useMemo(
    () => new Set(accounts.map((a) => String(a.handle || "").toLowerCase())),
    [accounts],
  );

  const [tab, setTab] = useState("for_you");
  const cacheKeyFor = useCallback(
    (tabKey) => `kotonoha_feed_cache_v2:${userId || "local"}:${tabKey}`,
    [userId],
  );

  const [posts, setPosts] = useState(() => {
    const cached = readLocalJson(`kotonoha_feed_cache_v2:${userId || "local"}:for_you`, null);
    return Array.isArray(cached?.posts) ? cached.posts : [];
  });
  const [cursors, setCursors] = useState(() => {
    const cached = readLocalJson(`kotonoha_feed_cache_v2:${userId || "local"}:for_you`, null);
    return cached?.cursors || {};
  });
  const [pendingNewPosts, setPendingNewPosts] = useState([]);
  const [loading, setLoading] = useState(posts.length === 0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [zoomedImage, setZoomedImage] = useState(null);

  // Account Discovery & Management Sheet
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState("discover"); // "discover" | "following"
  const [discoverTopic, setDiscoverTopic] = useState("gaming");
  const [discoverQuery, setDiscoverQuery] = useState("");
  const [discoverResults, setDiscoverResults] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState("");
  const [addingHandle, setAddingHandle] = useState("");

  // Per-post manual Bank tracking (persisted for today)
  const bankedStorageKey = `kotonoha_feed_banked_v1:${userId || "local"}:${getLocalDayKey()}`;
  const [bankedIds, setBankedIds] = useState(() => {
    const saved = readLocalJson(bankedStorageKey, []);
    return new Set(Array.isArray(saved) ? saved : []);
  });

  // Per-post optional 1-tap natural translation cache
  const [translations, setTranslations] = useState({});
  const [translatingId, setTranslatingId] = useState("");

  // Isolated Native Pull-to-Refresh inside .feedScrollArea (NEVER drags the top logo bar!)
  const scrollAreaRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);
  const [pullPx, setPullPx] = useState(0);
  const pullPxRef = useRef(0);
  const touchStartYRef = useRef(null);
  const thresholdCrossedRef = useRef(false);
  const refreshingRef = useRef(false);
  const loadingRef = useRef(loading);
  const postsRef = useRef(posts);
  const fetchSeqRef = useRef(0);
  const canPlayHls = useMemo(() => supportsNativeHls(), []);

  useEffect(() => {
    refreshingRef.current = refreshing;
  }, [refreshing]);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);
  useEffect(() => {
    const saved = readLocalJson(bankedStorageKey, []);
    setBankedIds(new Set(Array.isArray(saved) ? saved : []));
  }, [bankedStorageKey]);

  const fetchFeed = useCallback(
    async ({ nextTab = tab, append = false, explicitCursors = null, silentRefresh = false, userPull = false } = {}) => {
      const seq = ++fetchSeqRef.current;
      if (append) setLoadingMore(true);
      else if (silentRefresh || userPull) setRefreshing(true);
      else if (postsRef.current.length === 0) setLoading(true);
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
        if (seq !== fetchSeqRef.current) return;
        if (!res.ok) throw new Error(data?.error || "Could not load Japanese feed.");

        const incoming = Array.isArray(data?.posts) ? data.posts : [];
        const nextCursors = data?.cursors || {};

        if (append) {
          setPosts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const fresh = incoming.filter((p) => !seen.has(p.id));
            return [...prev, ...fresh];
          });
          setCursors(nextCursors);
        } else {
          const isScrolledDown = (scrollAreaRef.current?.scrollTop || 0) > 120;
          if (silentRefresh && !userPull && isScrolledDown && postsRef.current.length > 0) {
            const existingIds = new Set(postsRef.current.map((p) => p.id));
            const brandNew = incoming.filter((p) => !existingIds.has(p.id));
            if (brandNew.length > 0) {
              setPendingNewPosts(brandNew);
            }
          } else {
            setPosts(incoming);
            setPendingNewPosts([]);
            setCursors(nextCursors);
            writeLocalJson(cacheKeyFor(nextTab), {
              posts: incoming.slice(0, 24),
              cursors: nextCursors,
              savedAt: Date.now(),
            });
          }
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (postsRef.current.length === 0) {
          setErrorMsg(err?.message || "Connection hiccup loading posts.");
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [accounts, cacheKeyFor, cursors, includeLiveJp, tab],
  );

  const fetchFeedRef = useRef(fetchFeed);
  useEffect(() => {
    fetchFeedRef.current = fetchFeed;
  }, [fetchFeed]);

  // Instant 0ms Stale-While-Revalidate tab switch!
  const accountsSignature = useMemo(() => accounts.map((a) => a.handle).join(","), [accounts]);
  useEffect(() => {
    const cached = readLocalJson(cacheKeyFor(tab), null);
    const cachedPosts = Array.isArray(cached?.posts) ? cached.posts : [];
    setPendingNewPosts([]);
    if (cachedPosts.length > 0) {
      setPosts(cachedPosts);
      setCursors(cached?.cursors || {});
      setLoading(false);
      void fetchFeed({ nextTab: tab, append: false, silentRefresh: true });
    } else {
      setPosts([]);
      setCursors({});
      setLoading(true);
      void fetchFeed({ nextTab: tab, append: false });
    }
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, accountsSignature, includeLiveJp]);

  // Isolated non-passive Pull-to-Refresh inside .feedScrollArea so iOS Safari NEVER drags the top logo bar!
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el) return undefined;

    const onTouchStart = (e) => {
      if (el.scrollTop <= 1 && !refreshingRef.current && !loadingRef.current) {
        touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
        thresholdCrossedRef.current = false;
      } else {
        touchStartYRef.current = null;
      }
    };

    const onTouchMove = (e) => {
      if (touchStartYRef.current === null) return;
      const currentY = e.touches?.[0]?.clientY ?? 0;
      const dy = currentY - touchStartYRef.current;

      if (dy > 4 && el.scrollTop <= 0) {
        // Prevent iOS viewport rubber-banding so the top logo & header stay 100% solid!
        if (e.cancelable) e.preventDefault();
        // Smooth native rubber-band resistance curve
        const damped = Math.min(76, Math.round(Math.pow(dy, 0.84) * 1.15));
        pullPxRef.current = damped;
        setPullPx(damped);
        if (damped >= 52 && !thresholdCrossedRef.current) {
          thresholdCrossedRef.current = true;
          hapticTap();
        } else if (damped < 52 && thresholdCrossedRef.current) {
          thresholdCrossedRef.current = false;
        }
      } else if (dy <= 0 && pullPxRef.current > 0) {
        pullPxRef.current = 0;
        setPullPx(0);
      }
    };

    const onTouchEnd = () => {
      const finalPull = pullPxRef.current;
      touchStartYRef.current = null;
      thresholdCrossedRef.current = false;
      pullPxRef.current = 0;
      setPullPx(0);
      if (finalPull >= 52 && !refreshingRef.current) {
        void fetchFeedRef.current?.({ nextTab: tab, append: false, userPull: true });
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [tab]);

  // Smooth infinite scroll scoped inside .feedScrollArea
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    const root = scrollAreaRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === "undefined") return undefined;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMore && posts.length >= 6) {
          void fetchFeed({ nextTab: tab, append: true, explicitCursors: cursors });
        }
      },
      { root, rootMargin: "260px" },
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [cursors, fetchFeed, loading, loadingMore, posts.length, tab]);

  const applyPendingNewPosts = () => {
    if (!pendingNewPosts.length) return;
    hapticTap();
    setPosts((prev) => {
      const seen = new Set(pendingNewPosts.map((p) => p.id));
      const merged = [...pendingNewPosts, ...prev.filter((p) => !seen.has(p.id))];
      writeLocalJson(cacheKeyFor(tab), { posts: merged.slice(0, 24), cursors, savedAt: Date.now() });
      return merged;
    });
    setPendingNewPosts([]);
    scrollAreaRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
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

  // Discover real Japanese Bluesky accounts by topic or keyword!
  const runDiscover = useCallback(async ({ topic = discoverTopic, query = "" } = {}) => {
    setDiscoverLoading(true);
    setDiscoverError("");
    try {
      const res = await fetch("/api/japanese/feed/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, query }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not load suggestions");
      setDiscoverResults(Array.isArray(data?.accounts) ? data.accounts : []);
    } catch (err) {
      setDiscoverError(err?.message || "Could not search right now.");
    } finally {
      setDiscoverLoading(false);
    }
  }, [discoverTopic]);

  // Auto-load discovery suggestions when opening the Discover tab
  useEffect(() => {
    if (accountsOpen && sheetTab === "discover" && discoverResults.length === 0 && !discoverLoading) {
      void runDiscover({ topic: discoverTopic, query: "" });
    }
  }, [accountsOpen, discoverLoading, discoverResults.length, discoverTopic, runDiscover, sheetTab]);

  const handleToggleFollowAccount = useCallback(
    (acc) => {
      if (!acc?.handle) return;
      const lower = acc.handle.toLowerCase();
      if (followedHandleSet.has(lower)) {
        hapticTap();
        const next = accounts.filter((a) => a.handle.toLowerCase() !== lower);
        onUpdateAccounts?.(next);
        onNotify?.(`Unfollowed @${acc.handle}`);
      } else {
        hapticSuccess();
        const cleanAcc = {
          handle: acc.handle,
          label: acc.label || acc.handle,
          avatar: acc.avatar || "",
          tag: acc.tag || "Discover",
        };
        const next = [cleanAcc, ...accounts].slice(0, 14);
        onUpdateAccounts?.(next);
        onNotify?.(`Following @${acc.handle}`);
      }
    },
    [accounts, followedHandleSet, onNotify, onUpdateAccounts],
  );

  const handleSearchOrAddSubmit = async (e) => {
    e.preventDefault();
    const raw = discoverQuery.trim();
    if (!raw) return;

    // If user pasted a direct Bluesky handle or bsky.app profile URL, resolve & follow directly!
    const looksLikeHandle =
      raw.includes("bsky.app/profile/") || (raw.includes(".") && !raw.includes(" "));
    if (looksLikeHandle) {
      setAddingHandle(raw);
      setDiscoverError("");
      try {
        const res = await fetch("/api/japanese/feed/resolve-account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handle: raw }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.account?.handle) {
          throw new Error(data?.error || "Account not found");
        }
        handleToggleFollowAccount(data.account);
        setDiscoverQuery("");
      } catch (err) {
        setDiscoverError(err?.message || "Account not found");
      } finally {
        setAddingHandle("");
      }
      return;
    }

    // Otherwise run live Japanese Bluesky creator search!
    hapticTap();
    void runDiscover({ topic: "", query: raw });
  };

  const ptrHeight = refreshing ? 46 : pullPx;

  return (
    <div className={styles.feedViewport}>
      {/* SOLID PINNED TIMELINE HEADER (Never moves or bounces when pulling down!) */}
      <div className={styles.feedPinnedBar} data-no-feed-swipe="true">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "5px",
            overflowX: "auto",
            scrollbarWidth: "none",
            minWidth: 0,
            flex: 1,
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
                  padding: "6px 11px",
                  borderRadius: "999px",
                  border: active ? "1px solid var(--k-accent)" : "1px solid var(--k-border)",
                  background: active ? "var(--k-accent)" : "var(--k-surface-soft)",
                  color: active ? "#ffffff" : "var(--k-text-soft)",
                  fontSize: "11.5px",
                  fontWeight: 800,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  transition: "background 140ms ease, color 140ms ease",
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
            style={{ height: "31px", padding: "0 9px", borderRadius: "999px", fontSize: "11px", gap: "4px" }}
            onClick={() => {
              hapticTap();
              setSheetTab("discover");
              setAccountsOpen(true);
            }}
            aria-label="Discover Japanese accounts"
            title="Discover & manage Japanese accounts"
          >
            <UserPlus size={12.5} />
            <span>Discover</span>
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "31px", height: "31px", borderRadius: "999px" }}
            onClick={() => {
              hapticTap();
              scrollAreaRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
              void fetchFeed({ nextTab: tab, append: false, userPull: true });
            }}
            aria-label="Refresh feed"
            title="Refresh timeline"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
          </button>
        </div>
      </div>

      {/* Floating "New posts" pill when scrolled down */}
      <AnimatePresence>
        {pendingNewPosts.length > 0 && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: -14, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: -14, x: "-50%" }}
            onClick={applyPendingNewPosts}
            style={{
              position: "absolute",
              top: "60px",
              left: "50%",
              zIndex: 10,
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "6px 13px",
              borderRadius: "999px",
              border: "none",
              background: "var(--k-accent)",
              color: "#ffffff",
              fontSize: "11.5px",
              fontWeight: 800,
              boxShadow: "0 8px 22px rgba(225, 29, 72, 0.34)",
              cursor: "pointer",
            }}
          >
            <ArrowUp size={13} />
            <span>{pendingNewPosts.length} new posts</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* ISOLATED NATIVE SCROLLABLE TIMELINE (Pull-to-Refresh stays cleanly tucked under the solid top bar!) */}
      <div ref={scrollAreaRef} className={styles.feedScrollArea}>
        {/* Tucked Native PTR Spinner Slot */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: `${Math.max(46, ptrHeight)}px`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            fontSize: "11.5px",
            fontWeight: 800,
            color: pullPx >= 52 || refreshing ? "var(--k-accent)" : "var(--k-text-muted)",
            opacity: ptrHeight > 6 ? Math.min(1, ptrHeight / 40) : 0,
            pointerEvents: "none",
          }}
        >
          {refreshing ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Refreshing…</span>
            </>
          ) : (
            <>
              <ArrowDown
                size={14}
                style={{
                  transform: pullPx >= 52 ? "rotate(180deg)" : "rotate(0deg)",
                  transition: "transform 150ms ease",
                }}
              />
              <span>{pullPx >= 52 ? "Release to refresh" : "Pull to refresh"}</span>
            </>
          )}
        </div>

        {/* GPU-Translated Post List */}
        <div
          style={{
            transform: `translate3d(0, ${ptrHeight}px, 0)`,
            transition: pullPx > 0 ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
            background: "var(--k-surface)",
            minHeight: "100%",
          }}
        >
          {loading && posts.length === 0 ? (
            <div>
              <SkeletonPostRow />
              <SkeletonPostRow />
              <SkeletonPostRow />
              <SkeletonPostRow last />
            </div>
          ) : errorMsg && posts.length === 0 ? (
            <div
              style={{
                padding: "36px 18px",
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
                padding: "40px 18px",
                display: "grid",
                justifyItems: "center",
                gap: "10px",
                textAlign: "center",
                fontSize: "13px",
                fontWeight: 700,
                color: "var(--k-text-muted)",
              }}
            >
              <span>No posts in this view right now.</span>
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "8px 14px", fontSize: "12px" }}
                onClick={() => {
                  setSheetTab("discover");
                  setAccountsOpen(true);
                }}
              >
                <UserPlus size={13} /> Discover Japanese Accounts
              </button>
            </div>
          ) : (
            posts.map((post, idx) => {
              const isBanked = bankedIds.has(post.id);
              const tr = translations[post.id];
              const isTranslating = translatingId === post.id;
              const paragraphs = String(post.text || "").split(/\n+/).filter(Boolean);
              const quoteHandle = post.quote?.handle || "";
              const quoteFollowable = Boolean(quoteHandle && post.source === "bluesky" && !followedHandleSet.has(quoteHandle.toLowerCase()));

              return (
                <article
                  key={post.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "38px minmax(0, 1fr)",
                    gap: "10px",
                    padding: "13px 14px 11px",
                    borderBottom: idx < posts.length - 1 ? "1px solid var(--k-border)" : "none",
                    minWidth: 0,
                    boxSizing: "border-box",
                  }}
                >
                  <a
                    href={post.author?.url || post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: "block", width: "38px", height: "38px" }}
                  >
                    <PostAvatar author={post.author} />
                  </a>

                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "5px", minWidth: 0 }}>
                    {/* Author Row */}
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

                    {/* Interactive Tappable Japanese Body */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr)",
                        gap: "5px",
                        fontSize: "14.5px",
                        lineHeight: 1.6,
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

                    {/* Optional Inline EN Translation */}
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

                    {/* Photos & Videos */}
                    <PostMediaGrid
                      media={post.media}
                      postUrl={post.url}
                      canPlayHls={canPlayHls}
                      onZoomImage={(url, alt) => setZoomedImage({ url, alt })}
                    />

                    {/* Link Preview Card */}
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
                            style={{ width: "100%", height: "148px", objectFit: "cover", display: "block" }}
                          />
                        )}
                        <div style={{ padding: "8px 11px", display: "grid", gap: "2px", minWidth: 0 }}>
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

                    {/* Quoted Post (with 1-tap Follow if you discover a cool author!) */}
                    {post.quote?.text && (
                      <div
                        style={{
                          marginTop: "5px",
                          padding: "9px 11px",
                          borderRadius: "13px",
                          border: "1px solid var(--k-border)",
                          background: "var(--k-surface-soft)",
                          display: "grid",
                          gap: "4px",
                          minWidth: 0,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", minWidth: 0 }}>
                          <span style={{ fontSize: "11px", fontWeight: 800, color: "var(--k-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {post.quote.authorName} · @{post.quote.handle}
                          </span>
                          {quoteFollowable && (
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleFollowAccount({
                                  handle: quoteHandle,
                                  label: post.quote.authorName || quoteHandle,
                                  tag: "Discover",
                                })
                              }
                              style={{
                                border: "1px solid var(--k-border-strong)",
                                background: "var(--k-surface)",
                                color: "var(--k-accent)",
                                borderRadius: "999px",
                                padding: "2px 8px",
                                fontSize: "10px",
                                fontWeight: 800,
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                            >
                              + Follow
                            </button>
                          )}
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

                    {/* Action Bar + Subtle Manual Bank Pill */}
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
                        <span>{isBanked ? "Banked" : `+${post.wordCount}w`}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}

          {/* Infinite Scroll Sentinel inside .feedScrollArea */}
          {posts.length > 0 && (
            <div ref={loadMoreSentinelRef} style={{ display: "grid", justifyItems: "center", padding: "14px 12px 18px" }}>
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "8px 16px", fontSize: "12px", borderRadius: "999px" }}
                disabled={loadingMore}
                onClick={() => {
                  hapticTap();
                  void fetchFeed({ nextTab: tab, append: true, explicitCursors: cursors });
                }}
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Loading more…
                  </>
                ) : (
                  <span>Load older posts</span>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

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

      {/* Discover & Manage Japanese Accounts Sheet */}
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
              style={{ display: "flex", flexDirection: "column", gap: "11px", maxHeight: "84dvh" }}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexShrink: 0 }}>
                <div>
                  <div className={styles.eyebrow}>Japanese Accounts</div>
                  <h3 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                    Discover &amp; Customize Feed
                  </h3>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setAccountsOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              {/* 2-Tab Sheet Switcher: Discover New Accounts vs Following */}
              <div className={styles.pillTrack} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", flexShrink: 0 }}>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${sheetTab === "discover" ? styles.pillBtnActive : ""}`}
                  onClick={() => {
                    hapticTap();
                    setSheetTab("discover");
                  }}
                >
                  <Search size={13} /> Discover
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${sheetTab === "following" ? styles.pillBtnActive : ""}`}
                  onClick={() => {
                    hapticTap();
                    setSheetTab("following");
                  }}
                >
                  <Users size={13} /> Following ({accounts.length})
                </button>
              </div>

              {sheetTab === "discover" ? (
                <>
                  {/* Search Japanese Creators OR Paste Any @handle */}
                  <form onSubmit={handleSearchOrAddSubmit} style={{ display: "flex", gap: "7px", flexShrink: 0 }}>
                    <input
                      type="text"
                      className={styles.input}
                      style={{ flex: 1, fontSize: "13px", padding: "10px 12px" }}
                      placeholder="Search topic (ラーメン, ゲーム) or @handle"
                      value={discoverQuery}
                      onChange={(e) => {
                        setDiscoverQuery(e.target.value);
                        if (discoverError) setDiscoverError("");
                      }}
                    />
                    <button
                      type="submit"
                      className={styles.primaryBtn}
                      style={{ padding: "0 14px", fontSize: "12.5px", flexShrink: 0 }}
                      disabled={!discoverQuery.trim() || discoverLoading || Boolean(addingHandle)}
                    >
                      {discoverLoading || addingHandle ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                      <span>Go</span>
                    </button>
                  </form>

                  {/* 1-Tap Japanese Discovery Topic Chips */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", flexShrink: 0 }}>
                    {DISCOVER_TOPICS.map((tp) => {
                      const activeTp = discoverTopic === tp.key && !discoverQuery.trim();
                      return (
                        <button
                          key={tp.key}
                          type="button"
                          onClick={() => {
                            hapticTap();
                            setDiscoverQuery("");
                            setDiscoverTopic(tp.key);
                            void runDiscover({ topic: tp.key, query: "" });
                          }}
                          style={{
                            padding: "5px 9px",
                            borderRadius: "999px",
                            border: activeTp ? "1px solid var(--k-accent)" : "1px solid var(--k-border)",
                            background: activeTp ? "var(--k-accent)" : "var(--k-surface-soft)",
                            color: activeTp ? "#ffffff" : "var(--k-text-soft)",
                            fontSize: "11px",
                            fontWeight: 800,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          <span>{tp.emoji}</span>
                          <span>{tp.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {discoverError && (
                    <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--k-accent)", flexShrink: 0 }}>
                      {discoverError}
                    </div>
                  )}

                  {/* Scrollable Real Japanese Account Suggestions */}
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
                    {discoverLoading ? (
                      <div style={{ padding: "24px 0", display: "grid", justifyItems: "center", gap: "8px", color: "var(--k-text-muted)", fontSize: "12px", fontWeight: 700 }}>
                        <Loader2 size={18} className="animate-spin" style={{ color: "var(--k-accent)" }} />
                        <span>Finding real Japanese accounts…</span>
                      </div>
                    ) : discoverResults.length === 0 ? (
                      <div style={{ padding: "20px 8px", textAlign: "center", fontSize: "12px", color: "var(--k-text-muted)", fontWeight: 600 }}>
                        Try another Japanese keyword like ラーメン, 写真, 漫画, or 映画.
                      </div>
                    ) : (
                      discoverResults.map((acc) => {
                        const isFollowed = followedHandleSet.has(acc.handle.toLowerCase());
                        return (
                          <div
                            key={acc.handle}
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              justifyContent: "space-between",
                              gap: "10px",
                              padding: "10px 11px",
                              borderRadius: "14px",
                              background: "var(--k-surface-soft)",
                              border: isFollowed ? "1px solid rgba(5,150,105,0.3)" : "1px solid var(--k-border)",
                              flexShrink: 0,
                            }}
                          >
                            <PostAvatar author={acc} size={36} />
                            <div style={{ minWidth: 0, flex: 1, display: "grid", gap: "2px" }}>
                              <div style={{ fontSize: "13px", fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {acc.label}
                              </div>
                              <div style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--k-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                @{acc.handle}
                              </div>
                              {acc.description && (
                                <div
                                  style={{
                                    fontSize: "11px",
                                    color: "var(--k-text-soft)",
                                    lineHeight: 1.38,
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                  }}
                                >
                                  {acc.description}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleToggleFollowAccount(acc)}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                padding: "6px 10px",
                                borderRadius: "999px",
                                border: isFollowed ? "1px solid rgba(5,150,105,0.35)" : "none",
                                background: isFollowed ? "var(--k-emerald-soft)" : "var(--k-accent)",
                                color: isFollowed ? "var(--k-emerald)" : "#ffffff",
                                fontSize: "11px",
                                fontWeight: 800,
                                cursor: "pointer",
                                flexShrink: 0,
                                marginTop: "2px",
                              }}
                            >
                              {isFollowed ? <Check size={12} /> : <Plus size={12} />}
                              <span>{isFollowed ? "Added" : "Follow"}</span>
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* Toggle Everyday Japanese Blend */}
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
                      <div style={{ fontSize: "13px", fontWeight: 800 }}>Blend Everyday Japanese</div>
                      <div style={{ fontSize: "11px", color: "var(--k-text-muted)", fontWeight: 600 }}>
                        Live casual posts from mstdn.jp &amp; Misskey.io
                      </div>
                    </div>
                    <span className={`${styles.badge} ${includeLiveJp ? styles.badgeEmerald : ""}`}>
                      {includeLiveJp ? "ON" : "OFF"}
                    </span>
                  </button>

                  {/* Followed Accounts List */}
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
                        <PostAvatar author={acc} size={32} />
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
                          onClick={() => handleToggleFollowAccount(acc)}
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
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
