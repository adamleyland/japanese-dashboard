"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Library,
  Loader2,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { lookupFallbackBookCover, parseEpubBook, parseTextBook } from "@/lib/epubParser";
import {
  computeBookProgressPct,
  createUserBook,
  deleteUserBook,
  estimateWordsForParagraphs,
  fetchLatestUserBook,
  fetchUserBookById,
  listUserBooks,
  paginateBookParagraphs,
  updateUserBookHeroArt,
  updateUserBookProgress,
} from "@/lib/userBooks";
import { hapticBank, hapticTap } from "@/lib/haptics";
import { TappableText, speakJapanese } from "./TappableText";
import styles from "./Kotonoha.module.css";

function formatShortNumber(n) {
  const num = Number(n) || 0;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(num);
}

export default function BookLibraryReader({
  userId,
  circuitMode = false,
  savedWordsSet,
  activeWord,
  onTapWord,
  onLogReadingWords,
  onCompleteStage,
  onNotify,
}) {
  const [books, setBooks] = useState([]);
  const [activeBook, setActiveBook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [readSlow, setReadSlow] = useState(false);
  const [phraseMode, setPhraseMode] = useState(false);
  const [sessionWordsBanked, setSessionWordsBanked] = useState(0);
  const [failedLogoIds, setFailedLogoIds] = useState({});
  const checkedHeroIdsRef = useRef(new Set());
  const fileInputRef = useRef(null);
  const readerTopRef = useRef(null);

  const fetchTmdbHeroArt = useCallback(async (title) => {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return { backdropUrl: null, logoUrl: null };
    try {
      const res = await fetch(`/api/books/hero-art?title=${encodeURIComponent(cleanTitle)}`, {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return { backdropUrl: null, logoUrl: null };
      const data = await res.json().catch(() => null);
      return {
        backdropUrl: data?.backdropUrl || null,
        logoUrl: data?.logoUrl || null,
      };
    } catch {
      return { backdropUrl: null, logoUrl: null };
    }
  }, []);

  const enrichBookHeroIfNeeded = useCallback(
    async (book) => {
      if (!book?.id || !book?.title || !userId) return;
      if (book.hero_backdrop_url || checkedHeroIdsRef.current.has(book.id)) return;
      checkedHeroIdsRef.current.add(book.id);

      const art = await fetchTmdbHeroArt(book.title);
      if (!art.backdropUrl && !art.logoUrl) return;

      setActiveBook((prev) =>
        prev?.id === book.id
          ? { ...prev, hero_backdrop_url: art.backdropUrl, hero_logo_url: art.logoUrl }
          : prev,
      );
      setBooks((prev) =>
        prev.map((b) =>
          b.id === book.id
            ? { ...b, hero_backdrop_url: art.backdropUrl, hero_logo_url: art.logoUrl }
            : b,
        ),
      );
      try {
        await updateUserBookHeroArt(userId, book.id, {
          heroBackdropUrl: art.backdropUrl,
          heroLogoUrl: art.logoUrl,
        });
      } catch {
        // Non-blocking
      }
    },
    [fetchTmdbHeroArt, userId],
  );

  const loadLibrary = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [bookList, latest] = await Promise.all([
        listUserBooks(userId),
        circuitMode ? fetchLatestUserBook(userId) : Promise.resolve(null),
      ]);
      setBooks(bookList);
      if (circuitMode && latest) {
        setActiveBook(latest);
      }
    } catch (err) {
      setError(err?.message || "Could not load your book library.");
    } finally {
      setLoading(false);
    }
  }, [circuitMode, userId]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  // Automatically check TMDB for the active or featured book if it doesn't have hero artwork yet
  useEffect(() => {
    const heroTarget = activeBook || books[0];
    if (heroTarget?.id && !heroTarget.hero_backdrop_url) {
      void enrichBookHeroIfNeeded(heroTarget);
    }
  }, [activeBook, books, enrichBookHeroIfNeeded]);

  const openBook = useCallback(
    async (bookId) => {
      if (!userId || !bookId) return;
      hapticTap();
      setLoading(true);
      setError("");
      try {
        const fullBook = await fetchUserBookById(userId, bookId);
        if (fullBook) {
          setActiveBook(fullBook);
          setSessionWordsBanked(0);
        }
      } catch (err) {
        setError(err?.message || "Could not open this book.");
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  const handleUploadFile = useCallback(
    async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file || !userId) return;

      const name = file.name || "Uploaded Book";
      const isEpub = /\.epub$/i.test(name);
      const isTxt = /\.txt$/i.test(name);
      if (!isEpub && !isTxt) {
        setError("Please upload an .epub or .txt Japanese book.");
        return;
      }

      setUploading(true);
      setError("");
      try {
        const parsed = isEpub
          ? await parseEpubBook(await file.arrayBuffer(), name)
          : parseTextBook(await file.text(), name);

        const [fallbackCover, tmdbArt] = await Promise.all([
          parsed.coverDataUrl ? Promise.resolve(parsed.coverDataUrl) : lookupFallbackBookCover(parsed.title, parsed.author),
          fetchTmdbHeroArt(parsed.title),
        ]);
        parsed.coverDataUrl = fallbackCover;
        parsed.heroBackdropUrl = tmdbArt.backdropUrl;
        parsed.heroLogoUrl = tmdbArt.logoUrl;

        const created = await createUserBook(userId, parsed);
        setBooks((prev) => [created, ...prev.filter((b) => b.id !== created.id)]);
        setActiveBook(created);
        setSessionWordsBanked(0);
        hapticBank();
        onNotify?.(`Added "${created.title}" (${created.chapters?.length || 1} chapters)`);
      } catch (err) {
        setError(err?.message || "Could not parse this book file.");
      } finally {
        setUploading(false);
      }
    },
    [onNotify, userId],
  );

  const handleDeleteBook = useCallback(
    async (book, e) => {
      e?.stopPropagation?.();
      if (!userId || !book?.id) return;
      if (typeof window !== "undefined" && !window.confirm(`Remove "${book.title}" from your library?`)) {
        return;
      }
      try {
        await deleteUserBook(userId, book.id);
        setBooks((prev) => prev.filter((b) => b.id !== book.id));
        if (activeBook?.id === book.id) {
          setActiveBook(null);
        }
        onNotify?.("Book removed");
      } catch {
        setError("Could not delete this book.");
      }
    },
    [activeBook?.id, onNotify, userId],
  );

  const chapters = useMemo(
    () => (Array.isArray(activeBook?.chapters) ? activeBook.chapters : []),
    [activeBook?.chapters],
  );
  const safeChapterIdx = chapters.length
    ? Math.min(Math.max(0, Number(activeBook?.current_chapter) || 0), chapters.length - 1)
    : 0;
  const currentChapter = chapters[safeChapterIdx] || null;
  const pages = useMemo(
    () => paginateBookParagraphs(currentChapter?.paragraphs),
    [currentChapter?.paragraphs],
  );
  const safePageIdx = pages.length
    ? Math.min(Math.max(0, Number(activeBook?.current_page) || 0), pages.length - 1)
    : 0;
  const currentParagraphs = useMemo(() => pages[safePageIdx] || [], [pages, safePageIdx]);

  const persistPositionAndBank = useCallback(
    async ({
      nextChapterIdx,
      nextPageIdx,
      bankCurrentPage = false,
    }) => {
      if (!activeBook || !userId) return 0;

      const prevReadPages =
        activeBook.read_pages && typeof activeBook.read_pages === "object"
          ? { ...activeBook.read_pages }
          : {};
      const pageKey = `${safeChapterIdx}:${safePageIdx}`;
      let newlyBanked = 0;

      if (bankCurrentPage && currentParagraphs.length > 0 && !prevReadPages[pageKey]) {
        newlyBanked = estimateWordsForParagraphs(currentParagraphs);
        prevReadPages[pageKey] = true;
      }

      const nextWordsBanked = (Number(activeBook.words_banked) || 0) + newlyBanked;

      const updatedBook = {
        ...activeBook,
        current_chapter: nextChapterIdx,
        current_page: nextPageIdx,
        read_pages: prevReadPages,
        words_banked: nextWordsBanked,
        last_read_at: new Date().toISOString(),
      };

      setActiveBook(updatedBook);
      setBooks((prev) =>
        prev.map((b) =>
          b.id === updatedBook.id
            ? {
                ...b,
                current_chapter: nextChapterIdx,
                current_page: nextPageIdx,
                read_pages: prevReadPages,
                words_banked: nextWordsBanked,
                last_read_at: updatedBook.last_read_at,
              }
            : b,
        ),
      );

      if (newlyBanked > 0) {
        setSessionWordsBanked((prev) => prev + newlyBanked);
        onLogReadingWords?.(newlyBanked, activeBook.title);
      }

      try {
        await updateUserBookProgress(userId, activeBook.id, {
          currentChapter: nextChapterIdx,
          currentPage: nextPageIdx,
          readPages: prevReadPages,
          wordsBanked: nextWordsBanked,
        });
      } catch {
        // Non-blocking; state is already updated locally
      }

      return newlyBanked;
    },
    [activeBook, currentParagraphs, onLogReadingWords, safeChapterIdx, safePageIdx, userId],
  );

  const handleNextPage = useCallback(async () => {
    if (!activeBook) return;
    hapticTap();
    const isLastPage = safePageIdx >= pages.length - 1;
    const hasNextChapter = safeChapterIdx < chapters.length - 1;

    if (!isLastPage) {
      const banked = await persistPositionAndBank({
        nextChapterIdx: safeChapterIdx,
        nextPageIdx: safePageIdx + 1,
        bankCurrentPage: true,
      });
      if (banked > 0) onNotify?.(`+${banked}w auto-banked`);
      readerTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else if (hasNextChapter) {
      const banked = await persistPositionAndBank({
        nextChapterIdx: safeChapterIdx + 1,
        nextPageIdx: 0,
        bankCurrentPage: true,
      });
      hapticBank();
      onNotify?.(banked > 0 ? `Chapter finished · +${banked}w banked` : "Next chapter");
      readerTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      const banked = await persistPositionAndBank({
        nextChapterIdx: safeChapterIdx,
        nextPageIdx: safePageIdx,
        bankCurrentPage: true,
      });
      hapticBank();
      onNotify?.(banked > 0 ? `Book finished! +${banked}w banked` : "Book finished!");
    }
  }, [activeBook, chapters.length, onNotify, pages.length, persistPositionAndBank, safeChapterIdx, safePageIdx]);

  const handlePrevPage = useCallback(async () => {
    if (!activeBook) return;
    hapticTap();
    if (safePageIdx > 0) {
      await persistPositionAndBank({
        nextChapterIdx: safeChapterIdx,
        nextPageIdx: safePageIdx - 1,
        bankCurrentPage: false,
      });
      readerTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else if (safeChapterIdx > 0) {
      await persistPositionAndBank({
        nextChapterIdx: safeChapterIdx - 1,
        nextPageIdx: 0,
        bankCurrentPage: false,
      });
      readerTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeBook, persistPositionAndBank, safeChapterIdx, safePageIdx]);

  const handleCompleteCircuitStage = useCallback(async () => {
    hapticBank();
    const isLastPage = safePageIdx >= pages.length - 1;
    const hasNextChapter = safeChapterIdx < chapters.length - 1;
    const nextChapterIdx = !isLastPage
      ? safeChapterIdx
      : hasNextChapter
        ? safeChapterIdx + 1
        : safeChapterIdx;
    const nextPageIdx = !isLastPage
      ? safePageIdx + 1
      : hasNextChapter
        ? 0
        : safePageIdx;

    const banked = await persistPositionAndBank({
      nextChapterIdx,
      nextPageIdx,
      bankCurrentPage: true,
    });
    const total = sessionWordsBanked + banked;
    if (total > 0) {
      onNotify?.(`Reading complete · +${total} words banked`);
    }
    onCompleteStage?.();
  }, [chapters.length, onCompleteStage, onNotify, pages.length, persistPositionAndBank, safeChapterIdx, safePageIdx, sessionWordsBanked]);

  const hiddenUploadInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".epub,.txt,application/epub+zip,text/plain"
      style={{ display: "none" }}
      onChange={handleUploadFile}
    />
  );

  // ---------------- READER VIEW ----------------
  if (activeBook) {
    const isLastPage = pages.length > 0 && safePageIdx >= pages.length - 1;
    const hasNextChapter = safeChapterIdx < chapters.length - 1;
    const pageAlreadyRead = Boolean(activeBook.read_pages?.[`${safeChapterIdx}:${safePageIdx}`]);
    const progressPct = computeBookProgressPct(activeBook);

    return (
      <div
        ref={readerTopRef}
        className={circuitMode ? undefined : styles.card}
        style={{ display: "grid", gap: "14px" }}
      >
        {hiddenUploadInput}

        {/* Cinematic Book Hero Banner (TMDB 16:9 backdrop + PNG logo if adapted, else book cover + blurred backdrop) */}
        <div className={styles.bookHero}>
          {activeBook.hero_backdrop_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeBook.hero_backdrop_url}
              alt=""
              aria-hidden="true"
              className={styles.bookHeroBackdropClear}
            />
          ) : activeBook.cover_data_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeBook.cover_data_url}
              alt=""
              aria-hidden="true"
              className={styles.bookHeroBackdrop}
            />
          ) : null}
          <div className={styles.bookHeroScrim} />

          <div className={styles.bookHeroTopBar}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {!circuitMode ? (
                <button
                  type="button"
                  className={styles.bookHeroGlassBtn}
                  onClick={() => {
                    hapticTap();
                    setActiveBook(null);
                  }}
                  aria-label="Back to library"
                  title="Back to book library"
                >
                  <ArrowLeft size={16} />
                </button>
              ) : null}
              <span className={`${styles.bookHeroPill} ${styles.bookHeroPillAccent}`}>
                Reading
              </span>
              {progressPct > 0 ? (
                <span className={styles.bookHeroPill}>{progressPct}%</span>
              ) : null}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                className={styles.bookHeroGlassBtn}
                style={
                  phraseMode
                    ? { background: "rgba(225, 29, 72, 0.9)", borderColor: "rgba(251, 113, 133, 0.8)" }
                    : undefined
                }
                onClick={() => {
                  hapticTap();
                  setPhraseMode((prev) => !prev);
                }}
                aria-label={phraseMode ? "Exit phrase select mode" : "Phrase select mode"}
                aria-pressed={phraseMode}
                title="Phrase mode: tap start & end word to look up any phrase or grammar"
              >
                <Highlighter size={15} />
              </button>
              <button
                type="button"
                className={styles.bookHeroGlassBtn}
                onClick={() => {
                  const nextSlow = !readSlow;
                  setReadSlow(nextSlow);
                  if (currentParagraphs.length) {
                    speakJapanese(currentParagraphs.join(" "), nextSlow ? 0.82 : 0.98);
                  }
                }}
                aria-label="Read page aloud"
                title="Read current page aloud"
              >
                <Volume2 size={16} />
              </button>
              {circuitMode && books.length > 1 ? (
                <button
                  type="button"
                  className={styles.bookHeroGlassBtn}
                  onClick={() => setActiveBook(null)}
                  aria-label="Switch book"
                  title="Switch book"
                >
                  <Library size={15} />
                </button>
              ) : null}
            </div>
          </div>

          <div className={styles.bookHeroContent}>
            {!activeBook.hero_backdrop_url ? (
              activeBook.cover_data_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeBook.cover_data_url}
                  alt={activeBook.title}
                  className={styles.bookHeroCover}
                />
              ) : (
                <div className={styles.bookHeroCoverFallback}>
                  <BookOpen size={24} />
                </div>
              )
            ) : null}

            <div className={styles.bookHeroMeta}>
              {activeBook.hero_logo_url && !failedLogoIds[activeBook.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeBook.hero_logo_url}
                  alt={activeBook.title}
                  className={styles.bookHeroLogo}
                  onError={() => setFailedLogoIds((prev) => ({ ...prev, [activeBook.id]: true }))}
                />
              ) : (
                <h2 className={styles.bookHeroTitle}>{activeBook.title}</h2>
              )}
              {activeBook.author || currentChapter?.title ? (
                <div className={styles.bookHeroSub}>
                  {activeBook.author ? `${activeBook.author} · ` : ""}
                  {currentChapter?.title || `Chapter ${safeChapterIdx + 1}`}
                </div>
              ) : null}
              <div className={styles.bookHeroPills}>
                <span className={styles.bookHeroPill}>
                  Ch {safeChapterIdx + 1}/{Math.max(1, chapters.length)}
                </span>
                <span className={styles.bookHeroPill}>
                  p.{safePageIdx + 1}/{Math.max(1, pages.length)}
                </span>
                {pageAlreadyRead ? (
                  <span className={styles.bookHeroPill} style={{ background: "rgba(16, 185, 129, 0.35)", borderColor: "rgba(52, 211, 153, 0.55)" }}>
                    Read
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.bookHeroProgressTrack}>
            <div
              className={styles.bookHeroProgressFill}
              style={{ width: `${Math.max(progressPct, pages.length ? Math.round(((safePageIdx + 1) / pages.length) * 100) : 0)}%` }}
            />
          </div>
        </div>

        {/* Chapter Picker */}
        {chapters.length > 1 ? (
          <select
            className={styles.secondaryBtn}
            style={{ width: "100%", textAlign: "left", padding: "8px 12px", fontSize: "12.5px" }}
            aria-label="Select chapter"
            value={safeChapterIdx}
            onChange={(e) => {
              const nextCh = Number(e.target.value);
              if (Number.isInteger(nextCh) && nextCh !== safeChapterIdx) {
                void persistPositionAndBank({
                  nextChapterIdx: nextCh,
                  nextPageIdx: 0,
                  bankCurrentPage: false,
                });
              }
            }}
          >
            {chapters.map((ch, idx) => (
              <option key={idx} value={idx}>
                {idx + 1}. {ch.title || `Chapter ${idx + 1}`}
              </option>
            ))}
          </select>
        ) : null}

        {error ? (
          <div role="alert" style={{ fontSize: "12.5px", color: "var(--k-text-muted)" }}>
            {error}
          </div>
        ) : null}

        {phraseMode ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              padding: "8px 12px",
              borderRadius: "12px",
              background: "var(--k-accent-soft)",
              color: "var(--k-accent)",
              fontSize: "12.5px",
              fontWeight: 700,
            }}
          >
            <span>Phrase mode: tap the first &amp; last word of any phrase or grammar pattern</span>
            <button
              type="button"
              onClick={() => setPhraseMode(false)}
              style={{
                border: "none",
                background: "transparent",
                color: "inherit",
                fontWeight: 800,
                cursor: "pointer",
                fontSize: "12px",
              }}
            >
              Done
            </button>
          </div>
        ) : null}

        {/* Tappable Japanese Book Page (with conjugated word deinflection!) */}
        <div style={{ display: "grid", gap: "16px" }}>
          {currentParagraphs.map((para, idx) => (
            <TappableText
              key={`${activeBook.id}-${safeChapterIdx}-${safePageIdx}-${idx}`}
              text={para}
              savedWordsSet={savedWordsSet}
              activeWord={activeWord}
              onTapWord={onTapWord}
              phraseMode={phraseMode}
              onSelectPhrase={(phrase, ctx) => {
                hapticTap();
                onTapWord?.(phrase, ctx, "phrase");
              }}
            />
          ))}
        </div>

        {/* Page Turn Controls — auto-banks unread pages on Next! */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "6px" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ padding: "9px 12px", fontSize: "12.5px" }}
            disabled={safePageIdx === 0 && safeChapterIdx === 0}
            onClick={() => void handlePrevPage()}
          >
            <ChevronLeft size={15} /> {safePageIdx === 0 && safeChapterIdx > 0 ? "Prev ch" : "Prev"}
          </button>

          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-text-muted)", fontVariantNumeric: "tabular-nums" }}>
            {safePageIdx + 1} / {Math.max(1, pages.length)}
            {activeBook.words_banked > 0 ? ` · ${formatShortNumber(activeBook.words_banked)}w` : ""}
          </span>

          <button
            type="button"
            className={circuitMode ? styles.secondaryBtn : styles.primaryBtn}
            style={{ padding: "9px 14px", fontSize: "12.5px" }}
            onClick={() => void handleNextPage()}
          >
            {!isLastPage ? "Next page" : hasNextChapter ? "Next chapter" : "Finish book"}
            <ChevronRight size={15} />
          </button>
        </div>

        {circuitMode ? (
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ width: "100%", padding: "13px", marginTop: "2px" }}
            onClick={() => void handleCompleteCircuitStage()}
          >
            <Check size={16} /> Bank &amp; Next Stage
            <ArrowRight size={16} />
          </button>
        ) : null}
      </div>
    );
  }

  // ---------------- LIBRARY SHELF VIEW ----------------
  return (
    <div className={circuitMode ? undefined : styles.card} style={{ display: "grid", gap: "14px" }}>
      {hiddenUploadInput}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
        <div>
          <h2 className={styles.cardTitle} style={{ margin: 0 }}>
            <BookOpen size={17} color="var(--k-accent)" /> My Books
          </h2>
          <div className={styles.cardSub} style={{ marginTop: "2px" }}>
            Synced across devices · auto-banks words on each page turn
          </div>
        </div>
        <button
          type="button"
          className={styles.primaryBtn}
          style={{ padding: "9px 13px", fontSize: "12.5px" }}
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
          {uploading ? "Uploading…" : "Upload EPUB / TXT"}
        </button>
      </div>

      {error ? (
        <div role="alert" style={{ fontSize: "13px", color: "var(--k-text-muted)" }}>
          {error}
        </div>
      ) : null}

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "24px 0", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
          <Loader2 size={16} className="animate-spin" /> Loading your library…
        </div>
      ) : books.length === 0 ? (
        <div
          style={{
            padding: "22px 16px",
            borderRadius: "16px",
            background: "var(--k-surface-soft)",
            border: "1px dashed var(--k-border-strong)",
            display: "grid",
            gap: "10px",
            textAlign: "center",
            justifyItems: "center",
          }}
        >
          <BookOpen size={26} color="var(--k-accent)" />
          <div style={{ fontSize: "14.5px", fontWeight: 800 }}>Upload a Japanese book to start reading</div>
          <div className={styles.cardSub} style={{ maxWidth: "320px", lineHeight: 1.5 }}>
            Drop in any short Japanese <strong>.epub</strong> or <strong>.txt</strong> book (separate from your LingQ novel). Tap any word—even conjugated verbs—to look it up and mine to SRS.
          </div>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ marginTop: "4px" }}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> Choose .epub or .txt
          </button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {/* Featured Hero Card for Currently Reading Book */}
          {books[0] ? (
            <div
              className={styles.bookHero}
              style={{ cursor: "pointer" }}
              onClick={() => void openBook(books[0].id)}
            >
              {books[0].hero_backdrop_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={books[0].hero_backdrop_url}
                  alt=""
                  aria-hidden="true"
                  className={styles.bookHeroBackdropClear}
                />
              ) : books[0].cover_data_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={books[0].cover_data_url}
                  alt=""
                  aria-hidden="true"
                  className={styles.bookHeroBackdrop}
                />
              ) : null}
              <div className={styles.bookHeroScrim} />

              <div className={styles.bookHeroTopBar}>
                <span className={`${styles.bookHeroPill} ${styles.bookHeroPillAccent}`}>
                  Currently Reading
                </span>
                <button
                  type="button"
                  className={styles.bookHeroGlassBtn}
                  onClick={(e) => void handleDeleteBook(books[0], e)}
                  aria-label={`Delete ${books[0].title}`}
                  title="Delete book"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className={styles.bookHeroContent}>
                {!books[0].hero_backdrop_url ? (
                  books[0].cover_data_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={books[0].cover_data_url}
                      alt={books[0].title}
                      className={styles.bookHeroCover}
                    />
                  ) : (
                    <div className={styles.bookHeroCoverFallback}>
                      <BookOpen size={24} />
                    </div>
                  )
                ) : null}

                <div className={styles.bookHeroMeta}>
                  {books[0].hero_logo_url && !failedLogoIds[books[0].id] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={books[0].hero_logo_url}
                      alt={books[0].title}
                      className={styles.bookHeroLogo}
                      onError={() => setFailedLogoIds((prev) => ({ ...prev, [books[0].id]: true }))}
                    />
                  ) : (
                    <h3 className={styles.bookHeroTitle}>{books[0].title}</h3>
                  )}
                  {books[0].author ? (
                    <div className={styles.bookHeroSub}>{books[0].author}</div>
                  ) : null}
                  <div className={styles.bookHeroPills}>
                    <span className={styles.bookHeroPill}>
                      Ch {(Number(books[0].current_chapter) || 0) + 1} · p.{(Number(books[0].current_page) || 0) + 1}
                    </span>
                    {books[0].words_banked > 0 ? (
                      <span className={styles.bookHeroPill}>
                        {formatShortNumber(books[0].words_banked)}w read
                      </span>
                    ) : null}
                    <span className={`${styles.bookHeroPill} ${styles.bookHeroPillAccent}`}>
                      Continue →
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {books.length > 1 ? (
            <div className={styles.list}>
              {books.slice(1).map((book) => {
                const readCount = book.read_pages && typeof book.read_pages === "object"
                  ? Object.keys(book.read_pages).length
                  : 0;
                return (
                  <div
                    key={book.id}
                    className={styles.listRow}
                    style={{ cursor: "pointer", padding: "10px 12px" }}
                    onClick={() => void openBook(book.id)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, flex: 1 }}>
                      {book.cover_data_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={book.cover_data_url}
                          alt={book.title}
                          style={{
                            width: "40px",
                            height: "56px",
                            borderRadius: "8px",
                            objectFit: "cover",
                            border: "1px solid var(--k-border)",
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: "40px",
                            height: "56px",
                            borderRadius: "8px",
                            background: "var(--k-accent-soft)",
                            color: "var(--k-accent)",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          <BookOpen size={18} />
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: "14px",
                            fontWeight: 800,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {book.title}
                        </div>
                        <div className={styles.cardSub} style={{ marginTop: "2px" }}>
                          {book.author ? `${book.author} · ` : ""}
                          Ch {(Number(book.current_chapter) || 0) + 1} · p.{(Number(book.current_page) || 0) + 1}
                          {readCount > 0 ? ` · ${formatShortNumber(book.words_banked)}w read` : ""}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "32px", height: "32px", flexShrink: 0 }}
                      onClick={(e) => void handleDeleteBook(book, e)}
                      aria-label={`Delete ${book.title}`}
                      title="Delete book"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
