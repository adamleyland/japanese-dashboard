"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Calendar,
  Check,
  Clapperboard,
  Clock,
  Film,
  Heart,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [filterText, setFilterText] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState("recent"); // "recent" | "rating" | "year" | "title"

  const [activeMovie, setActiveMovie] = useState(null); // movie being viewed or logged
  const [detailLoading, setDetailLoading] = useState(false);
  const [descLang, setDescLang] = useState("both"); // "both" | "ja" | "en"
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  // Editable diary fields inside the modal
  const [draftRating, setDraftRating] = useState(0);
  const [draftFavorite, setDraftFavorite] = useState(false);
  const [draftWatchedDate, setDraftWatchedDate] = useState(getTodayIso);
  const [draftNotes, setDraftNotes] = useState("");

  const searchInputRef = useRef(null);
  const searchAbortRef = useRef(null);
  const detailAbortRef = useRef(null);

  const watchedById = useMemo(() => {
    const map = new Map();
    for (const m of movies) {
      if (m?.id) map.set(String(m.id), m);
    }
    return map;
  }, [movies]);

  const stats = useMemo(() => {
    const count = movies.length;
    const rated = movies.filter((m) => Number(m?.rating || 0) > 0);
    const avg = rated.length
      ? rated.reduce((sum, m) => sum + Number(m.rating || 0), 0) / rated.length
      : 0;
    const favs = movies.filter((m) => Boolean(m?.favorite)).length;
    return { count, avg, favs };
  }, [movies]);

  const filteredMovies = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = movies.filter((m) => {
      if (favoritesOnly && !m.favorite) return false;
      if (!q) return true;
      const hay = [m.titleEn, m.titleJa, m.director, m.directorJa, m.notes, String(m.year || "")]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === "rating") {
        const diff = Number(b.rating || 0) - Number(a.rating || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "year") {
        const diff = Number(b.year || 0) - Number(a.year || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "title") {
        return String(a.titleEn || a.titleJa || "").localeCompare(String(b.titleEn || b.titleJa || ""));
      }
      // Default: most recently watched
      const dateA = String(a.watchedDate || "");
      const dateB = String(b.watchedDate || "");
      if (dateB !== dateA) return dateB.localeCompare(dateA);
      return Number(b.updatedAt || b.loggedAt || 0) - Number(a.updatedAt || a.loggedAt || 0);
    });
  }, [favoritesOnly, filterText, movies, sortBy]);

  // Debounced movie search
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
    return () => {
      searchAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const openSearchWithQuery = useCallback(
    (initialQuery = "") => {
      haptic?.();
      setSearchQuery(initialQuery);
      setSearchOpen(true);
    },
    [haptic],
  );

  const fetchAndEnrichMovie = useCallback(
    async (baseMovie, { autoPersistIfWatched = false } = {}) => {
      if (!baseMovie?.imdbId && !baseMovie?.id) return;
      const imdbId = String(baseMovie.imdbId || baseMovie.id);
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      setDetailLoading(true);

      try {
        const params = new URLSearchParams({
          imdbId,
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
          if (autoPersistIfWatched && watchedById.has(imdbId)) {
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
    [movies, onChangeMovies, watchedById],
  );

  const openSavedMovie = useCallback(
    (movie) => {
      haptic?.();
      setBackdropFailed(false);
      setLogoFailed(false);
      setActiveMovie(movie);
      setDraftRating(Number(movie.rating || 0));
      setDraftFavorite(Boolean(movie.favorite));
      setDraftWatchedDate(movie.watchedDate || getTodayIso());
      setDraftNotes(movie.notes || "");

      // Auto-upgrade older entries so they get the Netflix backdrop, title logo, and real Japanese plot synopsis
      const needsUpgrade = Number(movie.metadataVersion || 0) < 2 || !movie.backdropUrl || !movie.descriptionJa;
      if (needsUpgrade && (movie.imdbId || movie.id)) {
        void fetchAndEnrichMovie(movie, { autoPersistIfWatched: true });
      } else {
        setDetailLoading(false);
      }
    },
    [fetchAndEnrichMovie, haptic],
  );

  const openSearchResult = useCallback(
    async (candidate) => {
      haptic?.();
      const existing = watchedById.get(String(candidate.imdbId));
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
      };

      setBackdropFailed(false);
      setLogoFailed(false);
      setSearchOpen(false);
      setActiveMovie(initialMovie);
      setDraftRating(Number(existing?.rating || 0));
      setDraftFavorite(Boolean(existing?.favorite));
      setDraftWatchedDate(existing?.watchedDate || getTodayIso());
      setDraftNotes(existing?.notes || "");

      // If we already have v2 metadata saved, no need to refetch
      if (Number(existing?.metadataVersion || 0) >= 2 && existing?.titleJa && existing?.descriptionJa && existing?.backdropUrl) {
        setDetailLoading(false);
        return;
      }

      await fetchAndEnrichMovie(initialMovie, { autoPersistIfWatched: Boolean(existing) });
    },
    [fetchAndEnrichMovie, haptic, watchedById],
  );

  const handleSaveMovie = useCallback(() => {
    if (!activeMovie) return;
    haptic?.();
    const now = Date.now();
    const existing = watchedById.get(String(activeMovie.id));
    const entry = {
      ...activeMovie,
      rating: draftRating,
      favorite: draftFavorite,
      watchedDate: draftWatchedDate || getTodayIso(),
      notes: draftNotes.trim(),
      loggedAt: existing?.loggedAt || now,
      updatedAt: now,
    };

    const next = existing
      ? movies.map((m) => (String(m.id) === String(entry.id) ? entry : m))
      : [entry, ...movies];

    onChangeMovies?.(next);
    setActiveMovie(null);
    onNotify?.(existing ? "Updated film diary entry" : `Added "${entry.titleJa || entry.titleEn}"`);
  }, [activeMovie, draftFavorite, draftNotes, draftRating, draftWatchedDate, haptic, movies, onChangeMovies, onNotify, watchedById]);

  const handleRemoveMovie = useCallback(() => {
    if (!activeMovie) return;
    haptic?.();
    const next = movies.filter((m) => String(m.id) !== String(activeMovie.id));
    onChangeMovies?.(next);
    setActiveMovie(null);
    onNotify?.("Removed from watched list");
  }, [activeMovie, haptic, movies, onChangeMovies, onNotify]);

  const isEditingExisting = Boolean(activeMovie && watchedById.has(String(activeMovie.id)));

  return (
    <div style={{ display: "grid", gap: "14px", width: "100%", minWidth: 0 }}>
      {/* Mobile Back-to-Progress Bar + Hero Summary */}
      <section className={styles.card} style={{ display: "grid", gap: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            {onBackToProgress && (
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.mobileOnlyInlineFlex}`}
                style={{ width: "36px", height: "36px", flexShrink: 0 }}
                onClick={() => {
                  haptic?.();
                  onBackToProgress();
                }}
                aria-label="Back to Progress"
                title="Back to Progress"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div style={{ minWidth: 0 }}>
              <div className={styles.eyebrow}>Japanese Cinema Diary</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap", marginTop: "2px" }}>
                <span style={{ fontSize: "22px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  {stats.count} {stats.count === 1 ? "Film" : "Films"}
                </span>
                {stats.avg > 0 && (
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "#f59e0b", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <Star size={13} fill="#f59e0b" strokeWidth={2} /> {stats.avg.toFixed(1)} avg
                  </span>
                )}
                {stats.favs > 0 && (
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--k-accent)", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <Heart size={13} fill="var(--k-accent)" strokeWidth={2} /> {stats.favs}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className={styles.primaryBtn}
            style={{ padding: "10px 14px", fontSize: "13px" }}
            onClick={() => openSearchWithQuery("")}
          >
            <Plus size={15} strokeWidth={2.5} /> Log Movie
          </button>
        </div>

        {/* Filter & Sort Controls (only when library has movies) */}
        {movies.length > 0 && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 180px", minWidth: 0 }}>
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
                style={{ padding: "8px 10px 8px 32px", fontSize: "13px", borderRadius: "12px" }}
                placeholder="Filter your films (EN / 日本語)…"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>

            <button
              type="button"
              className={favoritesOnly ? styles.primaryBtn : styles.secondaryBtn}
              style={{ padding: "8px 12px", fontSize: "12px" }}
              onClick={() => {
                haptic?.();
                setFavoritesOnly((v) => !v);
              }}
            >
              <Heart size={13} fill={favoritesOnly ? "currentColor" : "none"} /> Favorites
            </button>

            <select
              className={styles.secondaryBtn}
              style={{ padding: "8px 10px", fontSize: "12px" }}
              aria-label="Sort watched movies"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="recent">Recently Watched</option>
              <option value="rating">Highest Rated</option>
              <option value="year">Release Year</option>
              <option value="title">Title A–Z</option>
            </select>
          </div>
        )}
      </section>

      {/* Letterboxd Poster Wall or Empty State */}
      {movies.length === 0 ? (
        <section
          className={styles.card}
          style={{
            display: "grid",
            gap: "14px",
            textAlign: "center",
            padding: "30px 20px",
            justifyItems: "center",
          }}
        >
          <div
            style={{
              width: "54px",
              height: "54px",
              borderRadius: "18px",
              background: "var(--k-accent-soft)",
              color: "var(--k-accent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Clapperboard size={26} />
          </div>
          <div style={{ display: "grid", gap: "5px", maxWidth: "360px" }}>
            <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 800 }}>Your Japanese Film Wall</h2>
            <p style={{ margin: 0, fontSize: "13.5px", color: "var(--k-text-muted)", lineHeight: 1.5 }}>
              Keep a Letterboxd-style diary of every Japanese movie you watch — with posters, Japanese titles, and bilingual synopses.
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", justifyContent: "center", maxWidth: "460px" }}>
            {QUICK_PICKS.map((pick) => (
              <button
                key={pick}
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "7px 11px", fontSize: "12px", borderRadius: "999px" }}
                onClick={() => openSearchWithQuery(pick)}
              >
                <Sparkles size={12} color="var(--k-accent)" /> {pick}
              </button>
            ))}
          </div>
        </section>
      ) : filteredMovies.length === 0 ? (
        <section className={styles.card} style={{ textAlign: "center", padding: "26px 16px", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
          No watched movies match your filter.
        </section>
      ) : (
        <section className={styles.moviePosterGrid} aria-label="Watched Japanese movies">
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
                    <Film size={26} />
                    <span>{movie.titleJa || movie.titleEn}</span>
                  </div>
                )}

                {movie.favorite && (
                  <span className={styles.movieFavBadge} aria-label="Favorite">
                    <Heart size={11} fill="currentColor" strokeWidth={2.5} />
                  </span>
                )}

                <div className={styles.moviePosterVignette}>
                  <div className={styles.moviePosterJaTitle}>
                    {movie.titleJa || movie.titleEn}
                  </div>
                  <div className={styles.moviePosterMetaRow}>
                    <span className={styles.moviePosterStars}>
                      {movie.rating > 0
                        ? "★".repeat(Math.round(movie.rating))
                        : movie.year || ""}
                    </span>
                    {movie.rating > 0 && movie.year ? (
                      <span style={{ opacity: 0.78 }}>{movie.year}</span>
                    ) : null}
                  </div>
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
              className={styles.sheet}
              style={{ maxWidth: "520px", maxHeight: "86dvh", display: "grid", gridTemplateRows: "auto auto minmax(0, 1fr)", gap: "12px" }}
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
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

              <div style={{ position: "relative" }}>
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
                  placeholder="Search English or Japanese title (e.g. 千と千尋, Shoplifters)…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div style={{ overflowY: "auto", display: "grid", gap: "8px", alignContent: "start", paddingRight: "2px" }}>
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
                    const alreadyWatched = watchedById.has(String(item.imdbId));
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
                        {alreadyWatched ? (
                          <span className={`${styles.badge} ${styles.badgeEmerald}`} style={{ flexShrink: 0 }}>
                            <Check size={11} /> Watched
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

      {/* LETTERBOXD-STYLE MOVIE DETAIL & LOG SHEET */}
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
              className={styles.sheet}
              style={{
                maxWidth: "560px",
                maxHeight: "90dvh",
                padding: 0,
                overflow: "hidden",
                display: "grid",
                gridTemplateRows: "minmax(0, 1fr)",
              }}
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ overflowY: "auto", display: "grid" }}>
                {/* Netflix-Style Widescreen Hero Backdrop + Title Logo */}
                <div className={styles.netflixHero}>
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
                    className={styles.iconBtn}
                    style={{
                      position: "absolute",
                      top: "12px",
                      right: "12px",
                      width: "34px",
                      height: "34px",
                      background: "rgba(10,12,18,0.72)",
                      borderColor: "rgba(255,255,255,0.22)",
                      color: "#fff",
                      zIndex: 3,
                    }}
                    onClick={() => setActiveMovie(null)}
                    aria-label="Close movie details"
                  >
                    <X size={16} />
                  </button>

                  <div className={styles.netflixHeroOverlay}>
                    {activeMovie.logoUrl && !logoFailed ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={activeMovie.logoUrl}
                        alt={activeMovie.titleEn || activeMovie.titleJa}
                        referrerPolicy="no-referrer"
                        onError={() => setLogoFailed(true)}
                        className={styles.netflixTitleLogo}
                      />
                    ) : (
                      <h2 className={styles.netflixFallbackTitle}>
                        {activeMovie.titleEn || activeMovie.titleJa}
                      </h2>
                    )}

                    <div style={{ display: "grid", gap: "5px" }}>
                      {activeMovie.titleJa ? (
                        <div className={styles.netflixJaSubtitle}>
                          {activeMovie.titleJa}
                          {activeMovie.titleEn && !logoFailed ? (
                            <span style={{ opacity: 0.72, fontWeight: 600, fontSize: "12.5px", marginLeft: "8px" }}>
                              {activeMovie.titleEn}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "12px", color: "rgba(255,255,255,0.88)", fontWeight: 700 }}>
                        {activeMovie.year ? <span>{activeMovie.year}</span> : null}
                        {activeMovie.runtimeMinutes ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                            <Clock size={11} /> {activeMovie.runtimeMinutes}m
                          </span>
                        ) : null}
                        {activeMovie.imdbRating ? (
                          <span style={{ color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                            ★ {activeMovie.imdbRating}
                          </span>
                        ) : null}
                        {(activeMovie.directorJa || activeMovie.director) ? (
                          <span style={{ opacity: 0.9 }}>
                            {activeMovie.directorJa && activeMovie.director
                              ? `${activeMovie.directorJa} (${activeMovie.director})`
                              : activeMovie.directorJa || activeMovie.director}
                          </span>
                        ) : null}
                      </div>

                      {Array.isArray(activeMovie.genres) && activeMovie.genres.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "2px" }}>
                          {activeMovie.genres.slice(0, 4).map((g) => (
                            <span
                              key={g}
                              style={{
                                fontSize: "10.5px",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: "999px",
                                background: "rgba(255,255,255,0.14)",
                                backdropFilter: "blur(6px)",
                                color: "#fff",
                              }}
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Body: Bilingual Synopses + Personal Diary Controls */}
                <div style={{ padding: "16px 18px 20px", display: "grid", gap: "14px" }}>
                  {detailLoading ? (
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 0", color: "var(--k-text-muted)", fontSize: "13px" }}>
                      <Loader2 size={15} className="animate-spin" /> Loading Japanese title & synopses…
                    </div>
                  ) : (activeMovie.descriptionJa || activeMovie.descriptionEn) ? (
                    <div style={{ display: "grid", gap: "10px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <span className={styles.eyebrow}>Synopsis</span>
                        <div style={{ display: "flex", gap: "4px" }}>
                          {[
                            { key: "both", label: "Both" },
                            { key: "ja", label: "日本語" },
                            { key: "en", label: "EN" },
                          ].map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              className={descLang === opt.key ? styles.primaryBtn : styles.secondaryBtn}
                              style={{ padding: "4px 9px", fontSize: "11px", borderRadius: "999px" }}
                              onClick={() => setDescLang(opt.key)}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {(descLang === "both" || descLang === "ja") && activeMovie.descriptionJa ? (
                        <div
                          style={{
                            padding: "12px 14px",
                            borderRadius: "14px",
                            background: "var(--k-surface-soft)",
                            border: "1px solid var(--k-border)",
                            fontSize: "14px",
                            lineHeight: 1.75,
                          }}
                        >
                          <div style={{ fontSize: "10.5px", fontWeight: 800, color: "var(--k-accent)", marginBottom: "4px", letterSpacing: "0.06em" }}>
                            日本語あらすじ
                          </div>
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

                      {(descLang === "both" || descLang === "en") && activeMovie.descriptionEn ? (
                        <div
                          style={{
                            padding: "12px 14px",
                            borderRadius: "14px",
                            background: "var(--k-surface-soft)",
                            border: "1px solid var(--k-border)",
                            fontSize: "13px",
                            lineHeight: 1.55,
                            color: "var(--k-text-soft)",
                          }}
                        >
                          <div style={{ fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", marginBottom: "4px", letterSpacing: "0.06em" }}>
                            ENGLISH DESCRIPTION
                          </div>
                          {activeMovie.descriptionEn}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Letterboxd-Style Rating + Favorite + Watched Date + Notes */}
                  <div
                    style={{
                      padding: "14px",
                      borderRadius: "16px",
                      background: "var(--k-surface-soft)",
                      border: "1px solid var(--k-border)",
                      display: "grid",
                      gap: "12px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }} role="group" aria-label="Star rating">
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
                                padding: "3px",
                                cursor: "pointer",
                                color: filled ? "#f59e0b" : "var(--k-border-strong)",
                                display: "grid",
                                placeItems: "center",
                              }}
                            >
                              <Star size={24} fill={filled ? "#f59e0b" : "none"} strokeWidth={1.8} />
                            </button>
                          );
                        })}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <button
                          type="button"
                          className={draftFavorite ? styles.primaryBtn : styles.secondaryBtn}
                          style={{ padding: "7px 11px", fontSize: "12px" }}
                          onClick={() => {
                            haptic?.();
                            setDraftFavorite((v) => !v);
                          }}
                        >
                          <Heart size={13} fill={draftFavorite ? "currentColor" : "none"} />
                          {draftFavorite ? "Favorite" : "Like"}
                        </button>

                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "6px 9px",
                            borderRadius: "11px",
                            border: "1px solid var(--k-border-strong)",
                            background: "var(--k-surface)",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: "var(--k-text-soft)",
                          }}
                        >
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
                              width: "112px",
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <textarea
                      className={styles.textarea}
                      style={{ minHeight: "74px", fontSize: "13px", background: "var(--k-surface)" }}
                      placeholder="Short review or thoughts (optional)…"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                    />

                    {isEditingExisting && activeMovie.watchedDate && (
                      <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)" }}>
                        Logged {formatWatchedDate(activeMovie.watchedDate)}
                      </div>
                    )}
                  </div>

                  {/* Save / Remove Actions */}
                  <div style={{ display: "flex", gap: "8px" }}>
                    {isEditingExisting && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ padding: "12px 14px", color: "var(--k-accent)" }}
                        onClick={handleRemoveMovie}
                        title="Remove from watched list"
                      >
                        <Trash2 size={15} /> Remove
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ flex: 1, padding: "12px 16px", fontSize: "14px" }}
                      onClick={handleSaveMovie}
                    >
                      <Check size={16} /> {isEditingExisting ? "Save Changes" : "Add to Watched"}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
