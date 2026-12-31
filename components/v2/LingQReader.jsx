"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  Volume2,
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { hapticTap } from "@/lib/haptics";
import { TappableText, speakJapanese } from "./TappableText";
import styles from "./Kotonoha.module.css";

const TARGET_PAGE_CHARS = 520;

function paginateParagraphs(paragraphs = []) {
  const clean = (Array.isArray(paragraphs) ? paragraphs : [])
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  if (!clean.length) return [];

  const pages = [];
  let current = [];
  let currentChars = 0;

  for (const para of clean) {
    const len = para.replace(/\s+/g, "").length;
    if (current.length > 0 && currentChars + len > TARGET_PAGE_CHARS && currentChars >= 220) {
      pages.push(current);
      current = [para];
      currentChars = len;
    } else {
      current.push(para);
      currentChars += len;
    }
  }
  if (current.length) pages.push(current);
  return pages;
}

export default function LingQReader({
  userId,
  savedWordsSet,
  activeWord,
  onTapWord,
  onComplete,
  onNotify,
  onSwitchToAi,
}) {
  const bookmarkKey = `kotonoha_lingq_reader_pos_v1:${userId || "local"}`;
  const [lesson, setLesson] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [readSlow, setReadSlow] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const visitedPagesRef = useRef(new Set([0]));
  const cardTopRef = useRef(null);

  const pages = useMemo(() => paginateParagraphs(lesson?.paragraphs), [lesson?.paragraphs]);
  const safePageIndex = pages.length ? Math.min(pageIndex, pages.length - 1) : 0;
  const currentParagraphs = useMemo(() => pages[safePageIndex] || [], [pages, safePageIndex]);

  const saveBookmark = useCallback(
    (nextLessonId, nextCollectionId, nextPage) => {
      if (!nextLessonId) return;
      writeLocalJson(bookmarkKey, {
        lessonId: nextLessonId,
        collectionId: nextCollectionId || null,
        pageIndex: Math.max(0, Number(nextPage) || 0),
        updatedAt: Date.now(),
      });
    },
    [bookmarkKey],
  );

  const fetchLesson = useCallback(
    async ({ lessonId = 0, collectionId = 0, initialPage = 0, fresh = false } = {}) => {
      setLoading(true);
      setError("");
      setImgFailed(false);
      try {
        const params = new URLSearchParams();
        if (lessonId) params.set("lessonId", String(lessonId));
        if (collectionId) params.set("collectionId", String(collectionId));
        if (fresh) params.set("fresh", "1");
        const query = params.toString();
        const res = await fetch(`/api/lingq/lesson${query ? `?${query}` : ""}`, {
          method: "GET",
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.paragraphs?.length) {
          throw new Error(data?.error || "Could not load your LingQ lesson right now.");
        }
        setLesson(data);
        const totalPages = paginateParagraphs(data.paragraphs).length;
        const clampedPage = totalPages ? Math.min(Math.max(0, initialPage), totalPages - 1) : 0;
        setPageIndex(clampedPage);
        visitedPagesRef.current = new Set([clampedPage]);
        saveBookmark(data.lessonId, data.collectionId, clampedPage);
      } catch (err) {
        setError(err?.message || "Could not load your LingQ lesson.");
      } finally {
        setLoading(false);
      }
    },
    [saveBookmark],
  );

  useEffect(() => {
    const saved = readLocalJson(bookmarkKey, null);
    if (saved?.lessonId) {
      void fetchLesson({
        lessonId: saved.lessonId,
        collectionId: saved.collectionId || 0,
        initialPage: saved.pageIndex || 0,
      });
    } else {
      void fetchLesson();
    }
  }, [bookmarkKey, fetchLesson]);

  const goToPage = useCallback(
    (nextPage) => {
      if (!pages.length) return;
      const clamped = Math.min(Math.max(0, nextPage), pages.length - 1);
      hapticTap();
      setPageIndex(clamped);
      visitedPagesRef.current.add(clamped);
      if (lesson?.lessonId) {
        saveBookmark(lesson.lessonId, lesson.collectionId, clamped);
      }
      cardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    [lesson?.collectionId, lesson?.lessonId, pages.length, saveBookmark],
  );

  const handleSyncLatest = useCallback(() => {
    hapticTap();
    void fetchLesson({ fresh: true, initialPage: 0 }).then(() => {
      onNotify?.("Synced latest LingQ chapter");
    });
  }, [fetchLesson, onNotify]);

  const handleCompleteReading = useCallback(() => {
    const visited = visitedPagesRef.current.size ? [...visitedPagesRef.current] : [safePageIndex];
    const readText = visited
      .map((idx) => (pages[idx] || []).join(""))
      .join("")
      .replace(/\s+/g, "");
    const words = Math.max(40, Math.round(readText.length / 2.2));
    const title = lesson?.bookTitle
      ? `${lesson.bookTitle}${lesson.chapterTitle ? ` · ${lesson.chapterTitle}` : ""}`
      : "LingQ Reading";
    onComplete?.(words, title);
  }, [lesson?.bookTitle, lesson?.chapterTitle, onComplete, pages, safePageIndex]);

  if (loading && !lesson) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "32px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
        <Loader2 size={16} className="animate-spin" /> Loading your LingQ book…
      </div>
    );
  }

  if (error && !lesson) {
    return (
      <div style={{ display: "grid", gap: "12px", padding: "12px 0" }}>
        <div role="alert" style={{ fontSize: "13.5px", color: "var(--k-text-muted)", lineHeight: 1.5 }}>
          {error}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className={styles.secondaryBtn} onClick={() => void fetchLesson({ fresh: true })}>
            <RefreshCw size={14} /> Try again
          </button>
          {onSwitchToAi && (
            <button type="button" className={styles.primaryBtn} onClick={onSwitchToAi}>
              Use AI Story instead
            </button>
          )}
        </div>
      </div>
    );
  }

  const isLastPage = pages.length > 0 && safePageIndex >= pages.length - 1;

  return (
    <div ref={cardTopRef} style={{ display: "grid", gap: "14px" }}>
      {/* Book & Chapter Header */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
        {lesson?.bookImage && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={lesson.bookImage}
            alt={lesson.bookTitle || "LingQ Book"}
            onError={() => setImgFailed(true)}
            style={{
              width: "48px",
              height: "66px",
              borderRadius: "10px",
              objectFit: "cover",
              border: "1px solid var(--k-border)",
              flexShrink: 0,
              background: "var(--k-surface-soft)",
            }}
          />
        ) : (
          <div
            style={{
              width: "48px",
              height: "66px",
              borderRadius: "10px",
              background: "var(--k-accent-soft)",
              color: "var(--k-accent)",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <BookOpen size={20} />
          </div>
        )}

        <div style={{ minWidth: 0, flex: 1, display: "grid", gap: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>LingQ</span>
            {lesson?.chapterNumber && lesson?.totalChapters ? (
              <span className={styles.badge}>
                Ch {lesson.chapterNumber}/{lesson.totalChapters}
              </span>
            ) : null}
            {pages.length > 0 ? (
              <span className={styles.badge}>
                Page {safePageIndex + 1}/{pages.length}
              </span>
            ) : null}
          </div>
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 800, lineHeight: 1.3 }}>
            {lesson?.bookTitle || "LingQ Book"}
          </h2>
          {lesson?.chapterTitle ? (
            <div className={styles.cardSub} style={{ fontSize: "12.5px" }}>
              {lesson.chapterTitle}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "36px", height: "36px" }}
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
            <Volume2 size={17} />
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "36px", height: "36px" }}
            onClick={handleSyncLatest}
            disabled={loading}
            aria-label="Sync latest from LingQ"
            title="Sync latest chapter from LingQ"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : undefined} />
          </button>
          {lesson?.lessonUrl ? (
            <a
              href={lesson.lessonUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.iconBtn}
              style={{ width: "36px", height: "36px" }}
              aria-label="Open in LingQ"
              title="Open chapter in LingQ"
            >
              <ExternalLink size={15} />
            </a>
          ) : null}
        </div>
      </div>

      {/* Optional Chapter Picker when the book has multiple chapters */}
      {Array.isArray(lesson?.chapters) && lesson.chapters.length > 1 ? (
        <select
          className={styles.secondaryBtn}
          style={{ width: "100%", textAlign: "left", padding: "8px 12px", fontSize: "12.5px" }}
          aria-label="Select chapter"
          disabled={loading}
          value={lesson.lessonId}
          onChange={(e) => {
            const nextId = Number(e.target.value);
            if (nextId && nextId !== lesson.lessonId) {
              void fetchLesson({ lessonId: nextId, collectionId: lesson.collectionId || 0, initialPage: 0 });
            }
          }}
        >
          {lesson.chapters.map((ch, idx) => (
            <option key={ch.id} value={ch.id}>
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

      {/* Tappable Japanese Book Page */}
      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "30px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
          <Loader2 size={16} className="animate-spin" /> Loading chapter…
        </div>
      ) : (
        <div style={{ display: "grid", gap: "16px" }}>
          {currentParagraphs.map((para, idx) => (
            <TappableText
              key={`${lesson?.lessonId}-${safePageIndex}-${idx}`}
              text={para}
              savedWordsSet={savedWordsSet}
              activeWord={activeWord}
              onTapWord={onTapWord}
            />
          ))}
        </div>
      )}

      {/* Page & Chapter Navigation */}
      {pages.length > 1 || lesson?.prevLessonId || lesson?.nextLessonId ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "4px" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ padding: "8px 12px", fontSize: "12.5px" }}
            disabled={loading || (safePageIndex === 0 && !lesson?.prevLessonId)}
            onClick={() => {
              if (safePageIndex > 0) {
                goToPage(safePageIndex - 1);
              } else if (lesson?.prevLessonId) {
                void fetchLesson({ lessonId: lesson.prevLessonId, collectionId: lesson.collectionId || 0, initialPage: 0 });
              }
            }}
          >
            <ChevronLeft size={15} /> {safePageIndex === 0 && lesson?.prevLessonId ? "Prev ch" : "Prev"}
          </button>

          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-text-muted)", fontVariantNumeric: "tabular-nums" }}>
            {pages.length ? `${safePageIndex + 1} / ${pages.length}` : "1 / 1"}
          </span>

          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ padding: "8px 12px", fontSize: "12.5px" }}
            disabled={loading || (isLastPage && !lesson?.nextLessonId)}
            onClick={() => {
              if (!isLastPage) {
                goToPage(safePageIndex + 1);
              } else if (lesson?.nextLessonId) {
                void fetchLesson({ lessonId: lesson.nextLessonId, collectionId: lesson.collectionId || 0, initialPage: 0 });
              }
            }}
          >
            {isLastPage && lesson?.nextLessonId ? "Next ch" : "Next"} <ChevronRight size={15} />
          </button>
        </div>
      ) : null}

      {/* Complete Reading Stage */}
      <button
        type="button"
        className={styles.primaryBtn}
        style={{ width: "100%", padding: "13px", marginTop: "4px" }}
        onClick={handleCompleteReading}
        disabled={loading}
      >
        <Check size={16} /> Bank &amp; Next
        <ArrowRight size={16} />
      </button>
    </div>
  );
}
