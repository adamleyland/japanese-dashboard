"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue } from "framer-motion";
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Eye,
  Film,
  Heart,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

const MOVIE_DETAIL_CACHE_KEY = "kotonoha_movie_detail_cache_v4";
const MOVIE_DETAIL_CACHE_MAX = 150;
const MOVIE_RECS_CACHE_KEY = "kotonoha_movie_recs_v4";

function readClientMovieCache(imdbId) {
  if (!imdbId) return null;
  const cache = readLocalJson(MOVIE_DETAIL_CACHE_KEY, {});
  const entry = cache && typeof cache === "object" ? cache[String(imdbId)] : null;
  return entry && Number(entry.metadataVersion || 0) >= 4 && entry.descriptionJa ? entry : null;
}

function writeClientMovieCache(movie) {
  if (!movie?.id || !movie?.descriptionJa) return;
  const cache = readLocalJson(MOVIE_DETAIL_CACHE_KEY, {});
  const next = cache && typeof cache === "object" ? { ...cache } : {};
  next[String(movie.id)] = { ...movie, _cachedAt: Date.now() };
  const keys = Object.keys(next);
  if (keys.length > MOVIE_DETAIL_CACHE_MAX) {
    keys
      .sort((a, b) => Number(next[a]?._cachedAt || 0) - Number(next[b]?._cachedAt || 0))
      .slice(0, keys.length - MOVIE_DETAIL_CACHE_MAX)
      .forEach((k) => delete next[k]);
  }
  writeLocalJson(MOVIE_DETAIL_CACHE_KEY, next);
}

const QUICK_PICKS = [
  "千と千尋の神隠し",
  "万引き家族",
  "ゴジラ-1.0",
  "ドライブ・マイ・カー",
  "君の名は。",
  "七人の侍",
  "Perfect Days",
  "Monster",
];

function getTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getMovieStatus(movie) {
  return movie?.status === "watchlist" ? "watchlist" : "watched";
}

function formatWatchedDate(iso) {
  if (!iso) return "";
  try {
    const [y, m, d] = String(iso).split("-").map(Number);
    if (!y || !m || !d) return iso;
    return new Date(y, m - 1, d).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export default function MovieTracker({
  movies = [],
  onChangeMovies,
  onBackToProgress,
  savedWordsSet,
  activeWord,
  onTapWord,
  onNotify,
  haptic,
}) {
  const [listTab, setListTab] = useState("watched"); // "watched" | "watchlist" | "discover"
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [recs, setRecs] = useState([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [recsError, setRecsError] = useState("");
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState({});
  const [heroLogoFailed, setHeroLogoFailed] = useState({});

  const [filterText, setFilterText] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState("recent"); // "recent" | "rating" | "year" | "title"

  const [activeMovie, setActiveMovie] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [descLang, setDescLang] = useState("ja"); // "ja" | "en" | "both"
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  // Editable diary fields inside the popup
  const [draftStatus, setDraftStatus] = useState("watched");
  const [draftRating, setDraftRating] = useState(0);
  const [draftFavorite, setDraftFavorite] = useState(false);
  const [draftWatchedDate, setDraftWatchedDate] = useState(getTodayIso);
  const [draftNotes, setDraftNotes] = useState("");

  const searchInputRef = useRef(null);
  const searchAbortRef = useRef(null);
  const detailAbortRef = useRef(null);

  // Smooth pull-down-to-dismiss gesture on the locked hero header (mobile)
  const sheetY = useMotionValue(0);
  const pullStartRef = useRef(null);

  const savedById = useMemo(() => {
    const map = new Map();
    for (const m of movies) {
      if (m?.id) map.set(String(m.id), m);
    }
    return map;
  }, [movies]);

  const watchedMovies = useMemo(() => movies.filter((m) => getMovieStatus(m) === "watched"), [movies]);
  const watchlistMovies = useMemo(() => movies.filter((m) => getMovieStatus(m) === "watchlist"), [movies]);

  const tasteSignature = useMemo(
    () =>
      movies
        .map((m) => `${m.id}:${getMovieStatus(m)}:${m.rating || 0}:${m.favorite ? 1 : 0}`)
        .sort()
        .join("|"),
    [movies],
  );

  const loadRecommendations = useCallback(
    async ({ forceRefresh = false } = {}) => {
      if (!forceRefresh) {
        const cached = readLocalJson(MOVIE_RECS_CACHE_KEY, null);
        if (cached && cached.signature === tasteSignature && Array.isArray(cached.items) && cached.items.length > 0) {
          setRecs(cached.items);
          setRecsError("");
          return;
        }
      }

      setRecsLoading(true);
      setRecsError("");
      try {
        const excludeIds = forceRefresh ? recs.map((r) => r.id) : [];
        const res = await fetch("/api/japanese/movies/recommend", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            watched: watchedMovies.map((m) => ({
              id: m.id,
              titleEn: m.titleEn,
              titleJa: m.titleJa,
              director: m.director,
              rating: m.rating,
              favorite: m.favorite,
            })),
            watchlist: watchlistMovies.map((m) => ({
              id: m.id,
              titleEn: m.titleEn,
              titleJa: m.titleJa,
            })),
            excludeIds,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data?.recommendations)) {
          setRecsError(data?.error || "Could not load recommendations.");
          return;
        }
        const items = data.recommendations;
        items.forEach((item) => writeClientMovieCache(item));
        setRecs(items);
        setHeroIdx(0);
        setHeroImgFailed({});
        setHeroLogoFailed({});
        writeLocalJson(MOVIE_RECS_CACHE_KEY, {
          signature: tasteSignature,
          items,
          updatedAt: Date.now(),
        });
      } catch {
        setRecsError("Could not load recommendations right now.");
      } finally {
        setRecsLoading(false);
      }
    },
    [recs, tasteSignature, watchlistMovies, watchedMovies],
  );

  useEffect(() => {
    if (listTab === "discover" && recs.length === 0 && !recsLoading) {
      void loadRecommendations({ forceRefresh: false });
    }
  }, [listTab, loadRecommendations, recs.length, recsLoading]);

  const spotlightRecs = useMemo(() => recs.slice(0, 5), [recs]);

  // Auto-advance the Netflix-style hero carousel every 7s
  useEffect(() => {
    if (listTab !== "discover" || spotlightRecs.length <= 1 || heroPaused || activeMovie || searchOpen) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % spotlightRecs.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [activeMovie, heroPaused, listTab, searchOpen, spotlightRecs.length]);

  const handleQuickAddToWatchlist = useCallback(
    (rec, e) => {
      e?.stopPropagation?.();
      if (!rec?.id) return;
      haptic?.();
      const existing = savedById.get(String(rec.id));
      if (existing) {
        onNotify?.(
          getMovieStatus(existing) === "watched"
            ? `"${rec.titleJa || rec.titleEn}" is already in Watched`
            : `"${rec.titleJa || rec.titleEn}" is already in Watchlist`,
        );
        return;
      }
      const now = Date.now();
      const entry = {
        ...rec,
        status: "watchlist",
        rating: 0,
        favorite: false,
        watchedDate: "",
        notes: "",
        loggedAt: now,
        updatedAt: now,
      };
      onChangeMovies?.([entry, ...movies]);
      onNotify?.(`Added "${entry.titleJa || entry.titleEn}" to Want to Watch`);
    },
    [haptic, movies, onChangeMovies, onNotify, savedById],
  );

  const openRecommendedMovie = useCallback(
    (rec) => {
      haptic?.();
      const existing = savedById.get(String(rec.id));
      const movieToOpen = existing ? { ...rec, ...existing } : { ...rec, status: "watchlist" };
      setBackdropFailed(false);
      setLogoFailed(false);
      setActiveMovie(movieToOpen);
      setDraftStatus(existing ? getMovieStatus(existing) : "watchlist");
      setDraftRating(Number(existing?.rating || 0));
      setDraftFavorite(Boolean(existing?.favorite));
      setDraftWatchedDate(existing?.watchedDate || getTodayIso());
      setDraftNotes(existing?.notes || "");
      setDetailLoading(false);
    },
    [haptic, savedById],
  );

  const stats = useMemo(() => {
    const rated = watchedMovies.filter((m) => Number(m?.rating || 0) > 0);
    const avg = rated.length
      ? rated.reduce((sum, m) => sum + Number(m.rating || 0), 0) / rated.length
      : 0;
    const favs = watchedMovies.filter((m) => Boolean(m?.favorite)).length;
    return {
      watchedCount: watchedMovies.length,
      watchlistCount: watchlistMovies.length,
      avg,
      favs,
    };
  }, [watchedMovies, watchlistMovies]);

  const currentTabMovies = listTab === "watchlist" ? watchlistMovies : watchedMovies;

  const filteredMovies = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = currentTabMovies.filter((m) => {
      if (listTab === "watched" && favoritesOnly && !m.favorite) return false;
      if (!q) return true;
      const hay = [m.titleEn, m.titleJa, m.director, m.directorJa, m.notes, String(m.year || "")]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === "rating" && listTab === "watched") {
        const diff = Number(b.rating || 0) - Number(a.rating || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "year") {
        const diff = Number(b.year || 0) - Number(a.year || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "title") {
        return String(a.titleEn || a.titleJa || "").localeCompare(String(b.titleEn || b.titleJa || ""));
      }
      if (listTab === "watched") {
        const dateA = String(a.watchedDate || "");
        const dateB = String(b.watchedDate || "");
        if (dateB !== dateA) return dateB.localeCompare(dateA);
      }
      return Number(b.updatedAt || b.loggedAt || 0) - Number(a.updatedAt || a.loggedAt || 0);
    });
  }, [currentTabMovies, favoritesOnly, filterText, listTab, sortBy]);

  // Debounced search
  useEffect(() => {
    if (!searchOpen) return undefined;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchError("");
      setSearching(false);
      return undefined;
    }

    const timer = window.setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearching(true);
      setSearchError("");
      try {
        const res = await fetch(`/api/japanese/movies?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setSearchError(data?.error || "Could not search movies.");
          setSearchResults([]);
        } else {
          setSearchResults(Array.isArray(data?.results) ? data.results : []);
        }
      } catch (err) {
        if (err?.name !== "AbortError") {
          setSearchError("Search failed. Please try again.");
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 80);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (activeMovie) {
      sheetY.set(0);
    }
  }, [activeMovie, sheetY]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const fetchAndEnrichMovie = useCallback(
    async (baseMovie, { autoPersistIfSaved = false } = {}) => {
      if (!baseMovie?.imdbId && !baseMovie?.id) return;
      const imdbId = String(baseMovie.imdbId || baseMovie.id);

      // Instant 0ms hit from localStorage cache if already fetched before
      const cached = readClientMovieCache(imdbId);
      if (cached) {
        setBackdropFailed(false);
        setLogoFailed(false);
        setActiveMovie((prev) =>
          prev && String(prev.id) === imdbId
            ? {
                ...prev,
                ...cached,
                posterUrl: cached.posterUrl || prev.posterUrl,
              }
            : prev,
        );
        if (autoPersistIfSaved && savedById.has(imdbId)) {
          const nextList = movies.map((m) =>
            String(m.id) === imdbId
              ? {
                  ...m,
                  ...cached,
                  posterUrl: cached.posterUrl || m.posterUrl,
                  updatedAt: Date.now(),
                }
              : m,
          );
          onChangeMovies?.(nextList);
        }
        setDetailLoading(false);
        return;
      }

      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      setDetailLoading(true);

      try {
        const params = new URLSearchParams({
          imdbId,
          v: "4",
          title: baseMovie.titleEn || baseMovie.title || "",
          year: baseMovie.year ? String(baseMovie.year) : "",
          posterUrl: baseMovie.posterUrl || "",
          cast: baseMovie.cast || "",
        });
        const res = await fetch(`/api/japanese/movies?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (res.ok && data?.movie) {
          writeClientMovieCache(data.movie);
          setBackdropFailed(false);
          setLogoFailed(false);
          setActiveMovie((prev) =>
            prev && String(prev.id) === imdbId
              ? {
                  ...prev,
                  ...data.movie,
                  posterUrl: data.movie.posterUrl || prev.posterUrl,
                }
              : prev,
          );
          if (autoPersistIfSaved && savedById.has(imdbId)) {
            const nextList = movies.map((m) =>
              String(m.id) === imdbId
                ? {
                    ...m,
                    ...data.movie,
                    posterUrl: data.movie.posterUrl || m.posterUrl,
                    updatedAt: Date.now(),
                  }
                : m,
            );
            onChangeMovies?.(nextList);
          }
        }
      } catch {
        // Keep existing metadata if enrichment fails
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    },
    [movies, onChangeMovies, savedById],
  );

  // Silently pre-warm & cache any saved movies that are missing v2 あらすじ/backdrop so clicking them is instant (0ms)!
  const prewarmAttemptedRef = useRef(new Set());
  useEffect(() => {
    const stale = movies.find(
      (m) =>
        m?.id &&
        !prewarmAttemptedRef.current.has(String(m.id)) &&
        (Number(m.metadataVersion || 0) < 4 || !m.backdropUrl || !m.descriptionJa),
    );
    if (!stale) return undefined;

    const imdbId = String(stale.imdbId || stale.id);
    prewarmAttemptedRef.current.add(imdbId);
    let cancelled = false;

    const cached = readClientMovieCache(imdbId);
    if (cached) {
      const nextList = movies.map((m) =>
        String(m.id) === imdbId
          ? { ...m, ...cached, posterUrl: cached.posterUrl || m.posterUrl, updatedAt: Date.now() }
          : m,
      );
      onChangeMovies?.(nextList);
      return undefined;
    }

    const params = new URLSearchParams({
      imdbId,
      v: "4",
      title: stale.titleEn || "",
      year: stale.year ? String(stale.year) : "",
      posterUrl: stale.posterUrl || "",
      cast: stale.cast || "",
    });
    fetch(`/api/japanese/movies?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.movie) return;
        writeClientMovieCache(data.movie);
        const nextList = movies.map((m) =>
          String(m.id) === imdbId
            ? { ...m, ...data.movie, posterUrl: data.movie.posterUrl || m.posterUrl, updatedAt: Date.now() }
            : m,
        );
        onChangeMovies?.(nextList);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [movies, onChangeMovies]);

  const openSearchWithQuery = useCallback(
    (initialQuery = "") => {
      haptic?.();
      setSearchQuery(initialQuery);
      setSearchOpen(true);
    },
    [haptic],
  );

  const openSavedMovie = useCallback(
    (movie) => {
      haptic?.();
      setBackdropFailed(false);
      setLogoFailed(false);
      setActiveMovie(movie);
      setDraftStatus(getMovieStatus(movie));
      setDraftRating(Number(movie.rating || 0));
      setDraftFavorite(Boolean(movie.favorite));
      setDraftWatchedDate(movie.watchedDate || getTodayIso());
      setDraftNotes(movie.notes || "");

      const needsUpgrade = Number(movie.metadataVersion || 0) < 4 || !movie.backdropUrl || !movie.descriptionJa;
      if (needsUpgrade && (movie.imdbId || movie.id)) {
        void fetchAndEnrichMovie(movie, { autoPersistIfSaved: true });
      } else {
        setDetailLoading(false);
      }
    },
    [fetchAndEnrichMovie, haptic],
  );

  const openSearchResult = useCallback(
    async (candidate) => {
      haptic?.();
      const existing = savedById.get(String(candidate.imdbId));
      const defaultStatus = existing ? getMovieStatus(existing) : listTab;
      const initialMovie = existing || {
        id: candidate.imdbId,
        imdbId: candidate.imdbId,
        titleEn: candidate.title,
        titleJa: "",
        year: candidate.year,
        director: "",
        directorJa: "",
        runtimeMinutes: null,
        genres: [],
        cast: candidate.cast || "",
        posterUrl: candidate.posterUrl || "",
        backdropUrl: `https://images.metahub.space/background/medium/${candidate.imdbId}/img`,
        logoUrl: `https://images.metahub.space/logo/medium/${candidate.imdbId}/img`,
        descriptionJa: "",
        descriptionEn: "",
        status: defaultStatus,
      };

      setBackdropFailed(false);
      setLogoFailed(false);
      setSearchOpen(false);
      setActiveMovie(initialMovie);
      setDraftStatus(defaultStatus);
      setDraftRating(Number(existing?.rating || 0));
      setDraftFavorite(Boolean(existing?.favorite));
      setDraftWatchedDate(existing?.watchedDate || getTodayIso());
      setDraftNotes(existing?.notes || "");

      if (Number(existing?.metadataVersion || 0) >= 4 && existing?.titleJa && existing?.descriptionJa && existing?.backdropUrl) {
        setDetailLoading(false);
        return;
      }

      await fetchAndEnrichMovie(initialMovie, { autoPersistIfSaved: Boolean(existing) });
    },
    [fetchAndEnrichMovie, haptic, listTab, savedById],
  );

  const handleSaveMovie = useCallback(() => {
    if (!activeMovie) return;
    haptic?.();
    const now = Date.now();
    const existing = savedById.get(String(activeMovie.id));
    const entry = {
      ...activeMovie,
      status: draftStatus,
      rating: draftStatus === "watched" ? draftRating : 0,
      favorite: draftStatus === "watched" ? draftFavorite : false,
      watchedDate: draftStatus === "watched" ? draftWatchedDate || getTodayIso() : "",
      notes: draftNotes.trim(),
      loggedAt: existing?.loggedAt || now,
      updatedAt: now,
    };

    const next = existing
      ? movies.map((m) => (String(m.id) === String(entry.id) ? entry : m))
      : [entry, ...movies];

    onChangeMovies?.(next);
    setListTab(draftStatus);
    setActiveMovie(null);
    const label = entry.titleJa || entry.titleEn;
    if (existing) {
      onNotify?.(
        getMovieStatus(existing) !== draftStatus
          ? draftStatus === "watched"
            ? `Moved "${label}" to Watched`
            : `Moved "${label}" to Watchlist`
          : "Saved changes",
      );
    } else {
      onNotify?.(draftStatus === "watched" ? `Added "${label}" to Watched` : `Added "${label}" to Watchlist`);
    }
  }, [activeMovie, draftFavorite, draftNotes, draftRating, draftStatus, draftWatchedDate, haptic, movies, onChangeMovies, onNotify, savedById]);

  const handleRemoveMovie = useCallback(() => {
    if (!activeMovie) return;
    haptic?.();
    const next = movies.filter((m) => String(m.id) !== String(activeMovie.id));
    onChangeMovies?.(next);
    setActiveMovie(null);
    onNotify?.("Removed from library");
  }, [activeMovie, haptic, movies, onChangeMovies, onNotify]);

  // Mobile pull-down handlers attached to the locked hero header
  const handleHeroTouchStart = useCallback(
    (e) => {
      if (e.touches.length !== 1) return;
      pullStartRef.current = { y: e.touches[0].clientY, time: performance.now() };
    },
    [],
  );

  const handleHeroTouchMove = useCallback(
    (e) => {
      const start = pullStartRef.current;
      if (!start || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - start.y;
      if (dy > 0) {
        sheetY.set(dy);
      } else {
        sheetY.set(0);
      }
    },
    [sheetY],
  );

  const handleHeroTouchEnd = useCallback(
    (e) => {
      const start = pullStartRef.current;
      pullStartRef.current = null;
      if (!start || !e.changedTouches.length) return;
      const dy = e.changedTouches[0].clientY - start.y;
      const dt = Math.max(1, performance.now() - start.time);
      const velocity = dy / dt;
      if (dy > 95 || (dy > 45 && velocity > 0.45)) {
        animate(sheetY, 640, { duration: 0.18, ease: "easeIn" });
        window.setTimeout(() => setActiveMovie(null), 150);
      } else {
        animate(sheetY, 0, { type: "spring", stiffness: 460, damping: 34 });
      }
    },
    [sheetY],
  );

  const isEditingExisting = Boolean(activeMovie && savedById.has(String(activeMovie.id)));

  return (
    <div style={{ display: "grid", gap: "16px", width: "100%", minWidth: 0 }}>
      {/* Clean Header + Watched / Watchlist / For You Switcher */}
      <div className={styles.movieTopBar}>
        <div className={styles.movieHeaderActions}>
          <div className={styles.movieHeaderLeft}>
            {onBackToProgress && (
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.mobileOnlyInlineFlex}`}
                style={{ width: "38px", height: "38px", flexShrink: 0 }}
                onClick={() => {
                  haptic?.();
                  onBackToProgress();
                }}
                aria-label="Back to Progress"
              >
                <ArrowLeft size={16} />
              </button>
            )}

            <div className={styles.movieSegmented} role="tablist" aria-label="Movie sections">
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "watched"}
                aria-label={`Watched (${stats.watchedCount})`}
                title={`Watched (${stats.watchedCount})`}
                className={`${styles.movieSegBtn} ${listTab === "watched" ? styles.movieSegBtnActive : ""}`}
                onClick={() => {
                  haptic?.();
                  setListTab("watched");
                }}
              >
                <Eye size={17} />
                <span className={styles.movieSegLabel}>Watched</span>
                <span className={styles.movieSegCount}>{stats.watchedCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "watchlist"}
                aria-label={`Want to Watch (${stats.watchlistCount})`}
                title={`Want to Watch (${stats.watchlistCount})`}
                className={`${styles.movieSegBtn} ${listTab === "watchlist" ? styles.movieSegBtnActive : ""}`}
                onClick={() => {
                  haptic?.();
                  setListTab("watchlist");
                }}
              >
                <Bookmark size={17} />
                <span className={styles.movieSegLabel}>Want to Watch</span>
                <span className={styles.movieSegCount}>{stats.watchlistCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "discover"}
                aria-label="For You"
                title="For You"
                className={`${styles.movieSegBtn} ${listTab === "discover" ? styles.movieSegBtnActive : ""}`}
                onClick={() => {
                  haptic?.();
                  setListTab("discover");
                }}
              >
                <Sparkles size={17} />
                <span className={styles.movieSegLabel}>For You</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            className={`${styles.primaryBtn} ${styles.movieAddBtn}`}
            onClick={() => openSearchWithQuery("")}
          >
            <Plus size={15} strokeWidth={2.5} /> Add Film
          </button>
        </div>

        {/* Single-Row Search, Favorites, and Sort Strip */}
        {listTab !== "discover" && currentTabMovies.length > 0 && (
          <div className={styles.movieFilterRow}>
            <div style={{ position: "relative", flex: "1 1 0", minWidth: 0 }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: "11px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--k-text-muted)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                className={styles.input}
                style={{ padding: "8px 10px 8px 32px", fontSize: "13px", borderRadius: "12px", background: "var(--k-surface)" }}
                placeholder={listTab === "watchlist" ? "Search watchlist…" : "Search films…"}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>

            {listTab === "watched" && (
              <button
                type="button"
                className={`${favoritesOnly ? styles.primaryBtn : styles.secondaryBtn} ${styles.movieFavFilterBtn}`}
                aria-label="Filter favorites"
                aria-pressed={favoritesOnly}
                title="Favorites"
                onClick={() => {
                  haptic?.();
                  setFavoritesOnly((v) => !v);
                }}
              >
                <Heart size={14} fill={favoritesOnly ? "currentColor" : "none"} />
                <span className={styles.movieFavFilterLabel}>Favorites</span>
              </button>
            )}

            <select
              className={`${styles.secondaryBtn} ${styles.movieSortSelect}`}
              aria-label="Sort movies"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="recent">{listTab === "watchlist" ? "Added" : "Recent"}</option>
              {listTab === "watched" && <option value="rating">Rated</option>}
              <option value="year">Year</option>
              <option value="title">A–Z</option>
            </select>
          </div>
        )}
      </div>

      {/* FOR YOU TAB: NETFLIX-STYLE HERO CAROUSEL + CURATED GRID */}
      {listTab === "discover" ? (
        <div style={{ display: "grid", gap: "18px" }}>
          {recsLoading && recs.length === 0 ? (
            <section className={styles.card} style={{ padding: "48px 20px", textAlign: "center", display: "grid", gap: "10px", justifyItems: "center" }}>
              <Loader2 size={24} className="animate-spin" color="var(--k-accent)" />
              <div style={{ fontSize: "15px", fontWeight: 800 }}>Curating Japanese films for your taste…</div>
              <div style={{ fontSize: "13px", color: "var(--k-text-muted)" }}>
                Analyzing your watched films, ratings, and watchlist
              </div>
            </section>
          ) : recsError && recs.length === 0 ? (
            <section className={styles.card} style={{ padding: "32px 20px", textAlign: "center", display: "grid", gap: "12px", justifyItems: "center" }}>
              <div style={{ fontSize: "14px", color: "var(--k-text-muted)" }}>{recsError}</div>
              <button type="button" className={styles.primaryBtn} onClick={() => void loadRecommendations({ forceRefresh: true })}>
                <RefreshCw size={14} /> Try Again
              </button>
            </section>
          ) : (
            <>
              {/* Netflix-Style Spotlight Hero Carousel */}
              {spotlightRecs.length > 0 && (() => {
                const safeIdx = heroIdx % spotlightRecs.length;
                const hero = spotlightRecs[safeIdx];
                const savedHero = savedById.get(String(hero.id));
                const heroStatus = savedHero ? getMovieStatus(savedHero) : null;
                return (
                  <div
                    className={styles.recHeroCarousel}
                    onMouseEnter={() => setHeroPaused(true)}
                    onMouseLeave={() => setHeroPaused(false)}
                    onTouchStart={() => setHeroPaused(true)}
                    onTouchEnd={() => setHeroPaused(false)}
                  >
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={hero.id}
                        className={styles.recHeroSlide}
                        initial={{ opacity: 0.25 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0.25 }}
                        transition={{ duration: 0.35 }}
                        onClick={() => openRecommendedMovie(hero)}
                      >
                        {hero.backdropUrl && !heroImgFailed[hero.id] ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={hero.backdropUrl}
                            alt={hero.titleEn || hero.titleJa}
                            referrerPolicy="no-referrer"
                            onError={() => setHeroImgFailed((p) => ({ ...p, [hero.id]: true }))}
                            className={styles.netflixBackdropImg}
                          />
                        ) : hero.posterUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={hero.posterUrl}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            className={styles.movieDetailBackdropImg}
                          />
                        ) : null}
                        <div className={styles.recHeroScrim} />

                        <div className={styles.recHeroContent}>
                          {hero.reason ? (
                            <span className={styles.recReasonPill}>
                              <Sparkles size={11} /> {hero.reason}
                            </span>
                          ) : null}

                          {(hero.logoUrlJa || hero.logoUrl) && !heroLogoFailed[hero.id] ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={hero.logoUrlJa || hero.logoUrl}
                              alt={hero.titleJa || hero.titleEn}
                              referrerPolicy="no-referrer"
                              onError={() => setHeroLogoFailed((p) => ({ ...p, [hero.id]: true }))}
                              className={styles.recHeroLogo}
                            />
                          ) : (
                            <h2 className={styles.netflixJaHeroTitle}>{hero.titleJa || hero.titleEn}</h2>
                          )}

                          {hero.logoUrlJa && !heroLogoFailed[hero.id] ? (
                            hero.titleEn && hero.titleEn !== hero.titleJa ? (
                              <div className={styles.netflixEnSubtitle}>{hero.titleEn}</div>
                            ) : null
                          ) : hero.titleJa ? (
                            <div className={styles.netflixJaSubtitle}>
                              {hero.titleJa}
                              {hero.titleEn && hero.titleEn !== hero.titleJa ? (
                                <span className={styles.netflixEnInline}>{hero.titleEn}</span>
                              ) : null}
                            </div>
                          ) : null}

                          <div className={styles.netflixMetaLine}>
                            {hero.year ? <span>{hero.year}</span> : null}
                            {hero.runtimeMinutes ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                                <Clock size={11} /> {hero.runtimeMinutes}m
                              </span>
                            ) : null}
                            {hero.imdbRating ? <span style={{ color: "#fbbf24" }}>★ {hero.imdbRating}</span> : null}
                            {(hero.directorJa || hero.director) ? (
                              <span>{hero.directorJa || hero.director}</span>
                            ) : null}
                          </div>

                          {hero.descriptionJa ? (
                            <p className={styles.recHeroSynopsis}>{hero.descriptionJa}</p>
                          ) : null}

                          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className={heroStatus ? styles.recHeroBtnAdded : styles.recHeroBtnPrimary}
                              onClick={(e) => handleQuickAddToWatchlist(hero, e)}
                            >
                              {heroStatus === "watched" ? (
                                <>
                                  <Check size={15} /> Watched
                                </>
                              ) : heroStatus === "watchlist" ? (
                                <>
                                  <Check size={15} /> In Watchlist
                                </>
                              ) : (
                                <>
                                  <Plus size={16} strokeWidth={2.5} /> Want to Watch
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className={styles.recHeroBtnGlass}
                              onClick={(e) => {
                                e.stopPropagation();
                                openRecommendedMovie(hero);
                              }}
                            >
                              <Info size={15} /> Details
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    </AnimatePresence>

                    {/* Clean Bottom-Right Controls (Arrows + Progress Bars — never overlaps title/synopsis!) */}
                    {spotlightRecs.length > 1 && (
                      <div className={styles.recCarouselControls}>
                        <div className={styles.recCarouselDots}>
                          {spotlightRecs.map((item, idx) => (
                            <button
                              key={item.id}
                              type="button"
                              aria-label={`Show spotlight ${idx + 1}`}
                              className={`${styles.recCarouselDot} ${idx === safeIdx ? styles.recCarouselDotActive : ""}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setHeroIdx(idx);
                              }}
                            />
                          ))}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <button
                            type="button"
                            className={styles.recCarouselArrow}
                            aria-label="Previous recommendation"
                            onClick={(e) => {
                              e.stopPropagation();
                              haptic?.();
                              setHeroIdx((prev) => (prev - 1 + spotlightRecs.length) % spotlightRecs.length);
                            }}
                          >
                            <ChevronLeft size={16} />
                          </button>
                          <button
                            type="button"
                            className={styles.recCarouselArrow}
                            aria-label="Next recommendation"
                            onClick={(e) => {
                              e.stopPropagation();
                              haptic?.();
                              setHeroIdx((prev) => (prev + 1) % spotlightRecs.length);
                            }}
                          >
                            <ChevronRight size={16} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Section Header + Refresh Picks */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                <div>
                  <div className={styles.eyebrow}>Recommended For You</div>
                  <div style={{ fontSize: "13px", color: "var(--k-text-muted)", marginTop: "2px" }}>
                    Tap + to save to Want to Watch, or tap any poster for あらすじ
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ padding: "8px 12px", fontSize: "12px", flexShrink: 0 }}
                  disabled={recsLoading}
                  onClick={() => {
                    haptic?.();
                    void loadRecommendations({ forceRefresh: true });
                  }}
                >
                  <RefreshCw size={13} className={recsLoading ? "animate-spin" : undefined} />
                  {recsLoading ? "Refreshing…" : "Refresh Picks"}
                </button>
              </div>

              {/* Clean Curated Poster Grid with 1-Tap Quick Add */}
              <section className={styles.moviePosterGrid} aria-label="Recommended Japanese movies">
                {recs.map((rec) => {
                  const saved = savedById.get(String(rec.id));
                  const status = saved ? getMovieStatus(saved) : null;
                  return (
                    <div key={rec.id} className={styles.moviePosterCard} onClick={() => openRecommendedMovie(rec)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRecommendedMovie(rec); } }}>
                      <div className={styles.moviePosterFrame}>
                        {rec.posterUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={rec.posterUrl}
                            alt={rec.titleEn || rec.titleJa}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className={styles.moviePosterImg}
                          />
                        ) : (
                          <div className={styles.moviePosterFallback}>
                            <Film size={24} />
                            <span>{rec.titleJa || rec.titleEn}</span>
                          </div>
                        )}

                        <button
                          type="button"
                          className={`${styles.recQuickAddBtn} ${status ? styles.recQuickAddBtnDone : ""}`}
                          aria-label={status ? "In your list" : `Add ${rec.titleEn || rec.titleJa} to Want to Watch`}
                          title={status ? "Already in your list" : "Add to Want to Watch"}
                          onClick={(e) => handleQuickAddToWatchlist(rec, e)}
                        >
                          {status ? <Check size={13} strokeWidth={2.8} /> : <Plus size={14} strokeWidth={2.8} />}
                        </button>
                      </div>

                      <div className={styles.moviePosterCaption}>
                        <div className={styles.movieCaptionTitle}>{rec.titleJa || rec.titleEn}</div>
                        {rec.titleEn && rec.titleJa && rec.titleEn !== rec.titleJa ? (
                          <div className={styles.movieCaptionEn}>{rec.titleEn}</div>
                        ) : null}
                        <div className={styles.movieCaptionMeta}>
                          <span>{rec.year || ""}</span>
                          {rec.imdbRating ? <span className={styles.moviePosterStars}>★ {rec.imdbRating}</span> : null}
                        </div>
                        {rec.reason ? <div className={styles.recCardReason}>{rec.reason}</div> : null}
                      </div>
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </div>
      ) : currentTabMovies.length === 0 ? (
        <section
          className={styles.card}
          style={{
            display: "grid",
            gap: "14px",
            textAlign: "center",
            padding: "36px 20px",
            justifyItems: "center",
          }}
        >
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "16px",
              background: "var(--k-accent-soft)",
              color: "var(--k-accent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            {listTab === "watchlist" ? <Bookmark size={24} /> : <Clapperboard size={24} />}
          </div>
          <div style={{ display: "grid", gap: "5px", maxWidth: "360px" }}>
            <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 800 }}>
              {listTab === "watchlist" ? "Your Watchlist is Empty" : "Your Japanese Film Wall"}
            </h2>
            <p style={{ margin: 0, fontSize: "13.5px", color: "var(--k-text-muted)", lineHeight: 1.55 }}>
              {listTab === "watchlist"
                ? "Save Japanese films you want to watch next — move them to Watched in one tap when you finish."
                : "Search in English or Japanese to build a clean diary of every Japanese film you've watched."}
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", justifyContent: "center", maxWidth: "460px" }}>
            {QUICK_PICKS.map((pick) => (
              <button
                key={pick}
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "7px 12px", fontSize: "12px", borderRadius: "999px" }}
                onClick={() => openSearchWithQuery(pick)}
              >
                <Sparkles size={12} color="var(--k-accent)" /> {pick}
              </button>
            ))}
          </div>
        </section>
      ) : filteredMovies.length === 0 ? (
        <section className={styles.card} style={{ textAlign: "center", padding: "28px 16px", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
          No films match your filter.
        </section>
      ) : (
        <section className={styles.moviePosterGrid} aria-label={listTab === "watchlist" ? "Want to watch movies" : "Watched movies"}>
          {filteredMovies.map((movie) => (
            <button
              key={movie.id}
              type="button"
              className={styles.moviePosterCard}
              onClick={() => openSavedMovie(movie)}
              title={`${movie.titleJa || movie.titleEn}${movie.year ? ` (${movie.year})` : ""}`}
            >
              <div className={styles.moviePosterFrame}>
                {movie.posterUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={movie.posterUrl}
                    alt={movie.titleEn || movie.titleJa}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className={styles.moviePosterImg}
                  />
                ) : (
                  <div className={styles.moviePosterFallback}>
                    <Film size={24} />
                    <span>{movie.titleJa || movie.titleEn}</span>
                  </div>
                )}

                {movie.favorite && getMovieStatus(movie) === "watched" && (
                  <span className={styles.movieFavBadge} aria-label="Favorite">
                    <Heart size={10} fill="currentColor" strokeWidth={2.5} />
                  </span>
                )}
              </div>

              {/* Clean Letterboxd-style caption below the poster: prominent Japanese title + smaller English subtitle */}
              <div className={styles.moviePosterCaption}>
                <div className={styles.movieCaptionTitle}>{movie.titleJa || movie.titleEn}</div>
                {movie.titleEn && movie.titleJa && movie.titleEn !== movie.titleJa ? (
                  <div className={styles.movieCaptionEn}>{movie.titleEn}</div>
                ) : null}
                <div className={styles.movieCaptionMeta}>
                  {getMovieStatus(movie) === "watched" && movie.rating > 0 ? (
                    <span className={styles.moviePosterStars}>{"★".repeat(Math.round(movie.rating))}</span>
                  ) : (
                    <span>{movie.year || ""}</span>
                  )}
                  {getMovieStatus(movie) === "watched" && movie.rating > 0 && movie.year ? (
                    <span>{movie.year}</span>
                  ) : null}
                </div>
              </div>
            </button>
          ))}
        </section>
      )}

      {/* SEARCH MOVIES MODAL */}
      <AnimatePresence>
        {searchOpen ? (
          <motion.div
            key="movie-search-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSearchOpen(false)}
          >
            <motion.div
              key="movie-search-sheet"
              className={styles.movieSearchSheet}
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexShrink: 0 }}>
                <h2 className={styles.cardTitle} style={{ fontSize: "17px" }}>
                  <Clapperboard size={17} color="var(--k-accent)" /> Search Movies
                </h2>
                <button
                  type="button"
                  className={styles.iconBtn}
                  style={{ width: "32px", height: "32px" }}
                  onClick={() => setSearchOpen(false)}
                  aria-label="Close search"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ position: "relative", flexShrink: 0 }}>
                <Search
                  size={15}
                  style={{
                    position: "absolute",
                    left: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--k-text-muted)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  className={styles.input}
                  style={{ paddingLeft: "36px" }}
                  placeholder="English or Japanese title (e.g. 千と千尋, Shoplifters)…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
                {!searchQuery.trim() ? (
                  <div style={{ display: "grid", gap: "10px", padding: "6px 0" }}>
                    <div className={styles.eyebrow}>Popular Japanese Films</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {QUICK_PICKS.map((pick) => (
                        <button
                          key={pick}
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ padding: "7px 11px", fontSize: "12px", borderRadius: "999px" }}
                          onClick={() => setSearchQuery(pick)}
                        >
                          {pick}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : searching ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "28px 0", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
                    <Loader2 size={16} className="animate-spin" /> Searching films…
                  </div>
                ) : searchError ? (
                  <div style={{ padding: "18px 0", textAlign: "center", color: "var(--k-accent)", fontSize: "13px" }}>
                    {searchError}
                  </div>
                ) : searchResults.length === 0 ? (
                  <div style={{ padding: "24px 0", textAlign: "center", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
                    No matching films found. Try the Japanese or English title.
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const saved = savedById.get(String(item.imdbId));
                    const savedStatus = saved ? getMovieStatus(saved) : null;
                    return (
                      <button
                        key={item.imdbId}
                        type="button"
                        className={styles.movieSearchRow}
                        onClick={() => void openSearchResult(item)}
                      >
                        <div className={styles.movieSearchThumb}>
                          {item.posterUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={item.posterUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                            />
                          ) : (
                            <Film size={18} color="var(--k-text-muted)" />
                          )}
                        </div>
                        <div style={{ minWidth: 0, textAlign: "left", display: "grid", gap: "2px", flex: 1 }}>
                          <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--k-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.title}
                          </div>
                          <div style={{ fontSize: "12px", color: "var(--k-text-muted)", display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {item.year ? <span>{item.year}</span> : null}
                            {item.cast ? <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {item.cast}</span> : null}
                          </div>
                        </div>
                        {savedStatus === "watched" ? (
                          <span className={`${styles.badge} ${styles.badgeEmerald}`} style={{ flexShrink: 0 }}>
                            <Check size={11} /> Watched
                          </span>
                        ) : savedStatus === "watchlist" ? (
                          <span className={`${styles.badge} ${styles.badgeIndigo}`} style={{ flexShrink: 0 }}>
                            <Bookmark size={11} /> Watchlist
                          </span>
                        ) : (
                          <Plus size={16} color="var(--k-accent)" style={{ flexShrink: 0 }} />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* NETFLIX-STYLE MOVIE DETAIL POPUP (LOCKED HERO + SMOOTH SCROLLABLE BODY + PULL-DOWN ON MOBILE) */}
      <AnimatePresence>
        {activeMovie ? (
          <motion.div
            key="movie-detail-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveMovie(null)}
          >
            <motion.div
              key="movie-detail-sheet"
              className={styles.movieModalSheet}
              style={{ y: sheetY }}
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* LOCKED WIDESCREEN HERO ARTWORK (PULL DOWN ON MOBILE TO DISMISS ENTIRE POPUP) */}
              <div
                className={styles.netflixHero}
                onTouchStart={handleHeroTouchStart}
                onTouchMove={handleHeroTouchMove}
                onTouchEnd={handleHeroTouchEnd}
              >
                <div className={styles.netflixGrabHandle} aria-hidden="true" />

                {activeMovie.backdropUrl && !backdropFailed ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={activeMovie.backdropUrl}
                    alt={activeMovie.titleEn || activeMovie.titleJa}
                    referrerPolicy="no-referrer"
                    onError={() => setBackdropFailed(true)}
                    className={styles.netflixBackdropImg}
                  />
                ) : activeMovie.posterUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={activeMovie.posterUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className={styles.movieDetailBackdropImg}
                  />
                ) : null}
                <div className={styles.netflixHeroScrim} />

                <button
                  type="button"
                  className={styles.netflixCloseBtn}
                  onClick={() => setActiveMovie(null)}
                  aria-label="Close movie details"
                >
                  <X size={16} />
                </button>

                <div className={styles.netflixHeroOverlay}>
                  {(activeMovie.logoUrlJa || activeMovie.logoUrl) && !logoFailed ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={activeMovie.logoUrlJa || activeMovie.logoUrl}
                      alt={activeMovie.titleJa || activeMovie.titleEn}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className={styles.netflixTitleLogo}
                    />
                  ) : (
                    <h2 className={styles.netflixJaHeroTitle}>
                      {activeMovie.titleJa || activeMovie.titleEn}
                    </h2>
                  )}

                  {activeMovie.logoUrlJa && !logoFailed ? (
                    activeMovie.titleEn && activeMovie.titleEn !== activeMovie.titleJa ? (
                      <div className={styles.netflixEnSubtitle}>{activeMovie.titleEn}</div>
                    ) : null
                  ) : activeMovie.titleJa ? (
                    <div className={styles.netflixJaSubtitle}>
                      {activeMovie.titleJa}
                      {activeMovie.titleEn && activeMovie.titleEn !== activeMovie.titleJa ? (
                        <span className={styles.netflixEnInline}>{activeMovie.titleEn}</span>
                      ) : null}
                    </div>
                  ) : null}

                  <div className={styles.netflixMetaLine}>
                    {activeMovie.year ? <span>{activeMovie.year}</span> : null}
                    {activeMovie.runtimeMinutes ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                        <Clock size={11} /> {activeMovie.runtimeMinutes}m
                      </span>
                    ) : null}
                    {activeMovie.imdbRating ? (
                      <span style={{ color: "#fbbf24" }}>★ {activeMovie.imdbRating}</span>
                    ) : null}
                    {(activeMovie.directorJa || activeMovie.director) ? (
                      <span style={{ opacity: 0.9 }}>
                        {activeMovie.directorJa || activeMovie.director}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* SCROLLABLE BODY (NEVER CUT OFF ON DESKTOP OR MOBILE) */}
              <div className={styles.movieModalBody}>
                {/* Status Switcher: Watched vs Want to Watch */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                  <div className={styles.movieSegmented}>
                    <button
                      type="button"
                      className={`${styles.movieSegBtn} ${draftStatus === "watched" ? styles.movieSegBtnActive : ""}`}
                      onClick={() => {
                        haptic?.();
                        setDraftStatus("watched");
                      }}
                    >
                      <Check size={14} /> Watched
                    </button>
                    <button
                      type="button"
                      className={`${styles.movieSegBtn} ${draftStatus === "watchlist" ? styles.movieSegBtnActive : ""}`}
                      onClick={() => {
                        haptic?.();
                        setDraftStatus("watchlist");
                      }}
                    >
                      <Bookmark size={14} /> Want to Watch
                    </button>
                  </div>

                  {draftStatus === "watched" && (
                    <button
                      type="button"
                      className={draftFavorite ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "7px 12px", fontSize: "12px", borderRadius: "999px" }}
                      onClick={() => {
                        haptic?.();
                        setDraftFavorite((v) => !v);
                      }}
                    >
                      <Heart size={13} fill={draftFavorite ? "currentColor" : "none"} />
                      {draftFavorite ? "Favorite" : "Like"}
                    </button>
                  )}
                </div>

                {/* Clean Synopsis Section (日本語 / English / Both) */}
                {detailLoading ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 0", color: "var(--k-text-muted)", fontSize: "13px" }}>
                    <Loader2 size={15} className="animate-spin" /> Loading Japanese title & あらすじ…
                  </div>
                ) : (activeMovie.descriptionJa || activeMovie.descriptionEn) ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                      <span className={styles.eyebrow}>あらすじ · Synopsis</span>
                      <div style={{ display: "flex", gap: "4px" }}>
                        {[
                          { key: "ja", label: "日本語" },
                          { key: "en", label: "EN" },
                          { key: "both", label: "Both" },
                        ].map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            className={descLang === opt.key ? styles.primaryBtn : styles.secondaryBtn}
                            style={{ padding: "4px 10px", fontSize: "11px", borderRadius: "999px" }}
                            onClick={() => setDescLang(opt.key)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(descLang === "ja" || descLang === "both") && activeMovie.descriptionJa ? (
                      <div className={styles.movieSynopsisJa}>
                        {onTapWord ? (
                          <TappableText
                            text={activeMovie.descriptionJa}
                            savedWordsSet={savedWordsSet}
                            activeWord={activeWord}
                            onTapWord={onTapWord}
                          />
                        ) : (
                          activeMovie.descriptionJa
                        )}
                      </div>
                    ) : null}

                    {(descLang === "en" || descLang === "both") && activeMovie.descriptionEn ? (
                      <p className={styles.movieSynopsisEn}>{activeMovie.descriptionEn}</p>
                    ) : null}
                  </div>
                ) : null}

                {/* Genres */}
                {Array.isArray(activeMovie.genres) && activeMovie.genres.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {activeMovie.genres.slice(0, 4).map((g) => (
                      <span key={g} className={styles.badge}>
                        {g}
                      </span>
                    ))}
                  </div>
                )}

                {/* Watched Diary Controls (Rating + Date + Optional Notes) */}
                <div className={styles.movieDiaryBox}>
                  {draftStatus === "watched" && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "3px" }} role="group" aria-label="Star rating">
                        {[1, 2, 3, 4, 5].map((starVal) => {
                          const filled = draftRating >= starVal;
                          return (
                            <button
                              key={starVal}
                              type="button"
                              onClick={() => {
                                haptic?.();
                                setDraftRating((prev) => (prev === starVal ? 0 : starVal));
                              }}
                              aria-label={`Rate ${starVal} star${starVal > 1 ? "s" : ""}`}
                              style={{
                                border: "none",
                                background: "transparent",
                                padding: "2px",
                                cursor: "pointer",
                                color: filled ? "#f59e0b" : "var(--k-border-strong)",
                                display: "grid",
                                placeItems: "center",
                              }}
                            >
                              <Star size={23} fill={filled ? "#f59e0b" : "none"} strokeWidth={1.8} />
                            </button>
                          );
                        })}
                      </div>

                      <label className={styles.movieDatePill}>
                        <Calendar size={13} />
                        <input
                          type="date"
                          value={draftWatchedDate}
                          onChange={(e) => setDraftWatchedDate(e.target.value)}
                          style={{
                            border: "none",
                            background: "transparent",
                            color: "inherit",
                            font: "inherit",
                            outline: "none",
                            width: "110px",
                          }}
                        />
                      </label>
                    </div>
                  )}

                  <textarea
                    className={styles.textarea}
                    style={{ minHeight: "68px", fontSize: "13px", background: "var(--k-surface)" }}
                    placeholder={
                      draftStatus === "watchlist"
                        ? "Why do you want to watch this? (optional)…"
                        : "Short review or thoughts (optional)…"
                    }
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                  />

                  {isEditingExisting && draftStatus === "watched" && activeMovie.watchedDate && (
                    <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)" }}>
                      Logged {formatWatchedDate(activeMovie.watchedDate)}
                    </div>
                  )}
                </div>
              </div>

              {/* LOCKED ACTION FOOTER */}
              <div className={styles.movieModalFooter}>
                {isEditingExisting && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ padding: "11px 14px", color: "var(--k-accent)" }}
                    onClick={handleRemoveMovie}
                    title="Remove from library"
                  >
                    <Trash2 size={15} /> Remove
                  </button>
                )}
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ flex: 1, padding: "11px 16px", fontSize: "14px" }}
                  onClick={handleSaveMovie}
                >
                  {draftStatus === "watchlist" ? <Bookmark size={15} /> : <Check size={16} />}
                  {isEditingExisting
                    ? "Save Changes"
                    : draftStatus === "watchlist"
                      ? "Add to Watchlist"
                      : "Add to Watched"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
