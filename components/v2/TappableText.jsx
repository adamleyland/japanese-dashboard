"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, BookmarkPlus, Check, Loader2, Sparkles, Volume2, X } from "lucide-react";
import { segmentJapaneseText } from "@/lib/kotonohaSrs";
import styles from "./Kotonoha.module.css";

const HAS_JP_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/;

export function speakJapanese(textToSpeak, rate = 0.92) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = "ja-JP";
    utterance.rate = rate;
    window.speechSynthesis.speak(utterance);
  } catch {}
}

export function TappableText({
  text,
  savedWordsSet,
  activeWord,
  onTapWord,
  phraseMode = false,
  onSelectPhrase,
}) {
  const tokens = useMemo(() => segmentJapaneseText(text), [text]);
  const pointerDownRef = useRef(null);
  const [rangeStart, setRangeStart] = useState(null);

  const effectiveRangeStart = phraseMode ? rangeStart : null;

  return (
    <div
      className={styles.jpPassage}
      data-tappable-jp="true"
      data-no-feed-swipe="true"
      onPointerDown={(e) => {
        const existingSel =
          typeof window !== "undefined" ? window.getSelection?.()?.toString?.().trim() || "" : "";
        pointerDownRef.current = { x: e.clientX, y: e.clientY, hadSelection: existingSel.length >= 2 };
      }}
    >
      {tokens.map((token, idx) => {
        if (!token.tappable) {
          return <span key={token.id}>{token.text}</span>;
        }
        const isSaved =
          savedWordsSet?.has(token.text) ||
          (Array.isArray(token.lemmas) && token.lemmas.some((lemma) => savedWordsSet?.has(lemma)));
        const isRangeAnchor = effectiveRangeStart === idx;
        const isActive = isRangeAnchor || (!phraseMode && activeWord === token.text);
        return (
          <span
            key={token.id}
            className={`${styles.jpToken} ${isSaved ? styles.jpTokenSaved : ""} ${isActive ? styles.jpTokenActive : ""}`}
            onClick={(e) => {
              // Suppress click if user dragged (> 4px), has an active text selection, or just clicked to clear one
              const start = pointerDownRef.current;
              if (start) {
                const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
                if (dist > 4 || start.hadSelection) return;
              }
              if (typeof window !== "undefined") {
                const selected = window.getSelection?.()?.toString?.().trim() || "";
                if (selected.length >= 1) return;
              }

              if (phraseMode) {
                if (effectiveRangeStart === null) {
                  setRangeStart(idx);
                  return;
                }
                if (effectiveRangeStart === idx) {
                  setRangeStart(null);
                  return;
                }
                const from = Math.min(effectiveRangeStart, idx);
                const to = Math.max(effectiveRangeStart, idx);
                const phrase = tokens
                  .slice(from, to + 1)
                  .map((t) => t.text)
                  .join("")
                  .trim();
                setRangeStart(null);
                if (phrase.length >= 2) {
                  onSelectPhrase?.(phrase, text);
                }
                return;
              }

              onTapWord(token.text, text);
            }}
          >
            {token.text}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Floating "Look up highlighted phrase" pill — works smoothly on both desktop (mouse drag)
 * and mobile/iOS (long-press highlight), anchored cleanly near the bottom so it never fights iOS's native Copy menu.
 */
export function SelectionLookupPill({ onLookupPhrase, disabled = false }) {
  const [selection, setSelection] = useState(null);

  useEffect(() => {
    if (disabled || typeof document === "undefined") return undefined;

    let timer = null;

    const readSelection = () => {
      const sel = window.getSelection?.();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        setSelection(null);
        return;
      }

      const text = sel.toString().replace(/\s+/g, " ").trim();
      if (text.length < 2 || text.length > 140 || !HAS_JP_RE.test(text)) {
        setSelection(null);
        return;
      }

      const anchorEl =
        sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
      const focusEl =
        sel.focusNode?.nodeType === 1 ? sel.focusNode : sel.focusNode?.parentElement;
      const jpContainer = anchorEl?.closest?.('[data-tappable-jp="true"]') || focusEl?.closest?.('[data-tappable-jp="true"]');
      if (!jpContainer) {
        setSelection(null);
        return;
      }

      // Skip selections inside inputs or textareas
      if (anchorEl?.closest?.("input, textarea, [contenteditable='true']")) {
        setSelection(null);
        return;
      }

      const context = String(jpContainer.textContent || "").replace(/\s+/g, " ").trim().slice(0, 320);
      setSelection({ text, context });
    };

    const scheduleRead = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(readSelection, 110);
    };

    const readImmediate = () => {
      window.clearTimeout(timer);
      // Let the browser finalize the selection range on the next frame
      window.requestAnimationFrame(readSelection);
    };

    document.addEventListener("selectionchange", scheduleRead);
    document.addEventListener("mouseup", readImmediate);
    document.addEventListener("touchend", scheduleRead);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", scheduleRead);
      document.removeEventListener("mouseup", readImmediate);
      document.removeEventListener("touchend", scheduleRead);
    };
  }, [disabled]);

  const activeSelection = disabled ? null : selection;
  const preview = activeSelection?.text
    ? activeSelection.text.length > 16
      ? `${activeSelection.text.slice(0, 16)}…`
      : activeSelection.text
    : "";

  const clearSelection = () => {
    setSelection(null);
    try {
      window.getSelection?.()?.removeAllRanges?.();
    } catch {}
  };

  return (
    <div className={styles.selectionLookupWrap}>
      <AnimatePresence>
        {activeSelection ? (
          <motion.div
            key="selection-lookup-pill"
            className={styles.selectionLookupPill}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 460, damping: 32 }}
          >
            <button
              type="button"
              className={styles.selectionLookupBtn}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                const target = activeSelection;
                clearSelection();
                onLookupPhrase?.(target.text, target.context);
              }}
            >
              <Sparkles size={15} />
              <span>Look up &ldquo;{preview}&rdquo;</span>
            </button>
            <button
              type="button"
              className={styles.selectionDismissBtn}
              onPointerDown={(e) => e.preventDefault()}
              onClick={clearSelection}
              aria-label="Clear selection"
            >
              <X size={14} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function WordLookupSheet({
  word,
  contextSentence = "",
  mode = "word",
  savedWordsSet,
  onSaveWord,
  onClose,
}) {
  const baseKey = word ? `${mode}::${word}::${contextSentence.slice(0, 60)}` : "";
  const [sentenceModeForKey, setSentenceModeForKey] = useState("");
  const explainingSentence = Boolean(baseKey && sentenceModeForKey === baseKey && contextSentence);

  const activeWord = explainingSentence ? contextSentence.slice(0, 140) : word;
  const activeMode = explainingSentence ? "phrase" : mode;
  const lookupKey = activeWord ? `${activeMode}::${activeWord}::${contextSentence.slice(0, 60)}` : "";

  const [lookupState, setLookupState] = useState({ key: "", result: null, error: "" });
  const [savedForWord, setSavedForWord] = useState("");

  useEffect(() => {
    if (!activeWord) return undefined;
    const controller = new AbortController();

    const params = new URLSearchParams({ word: activeWord });
    if (contextSentence) params.set("context", contextSentence.slice(0, 320));
    if (activeMode === "phrase") params.set("mode", "phrase");

    fetch(`/api/japanese/lookup?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (controller.signal.aborted) return;
        if (!ok) {
          setLookupState({ key: lookupKey, result: null, error: data?.error || "Could not look up this word." });
        } else {
          setLookupState({ key: lookupKey, result: data, error: "" });
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setLookupState({ key: lookupKey, result: null, error: "Dictionary lookup failed." });
        }
      });

    return () => controller.abort();
  }, [activeMode, activeWord, contextSentence, lookupKey]);

  const loading = Boolean(activeWord) && lookupState.key !== lookupKey;
  const result = lookupState.key === lookupKey ? lookupState.result : null;
  const error = lookupState.key === lookupKey ? lookupState.error : "";
  const savedNow = savedForWord === lookupKey;
  const primary = result?.primary || null;
  const displayWord = primary?.word || activeWord;
  const displayReading = primary?.reading || "";
  const primaryMeaning = primary?.senses?.[0]?.definitions?.join("; ") || "";
  const isPhraseResult = Boolean(activeMode === "phrase" || primary?.isPhrase || result?.isPhrase);
  const alreadySaved = savedNow || savedWordsSet?.has(displayWord) || savedWordsSet?.has(activeWord);
  const canExplainFullSentence =
    !explainingSentence &&
    Boolean(contextSentence) &&
    contextSentence.trim().length > (word?.trim().length || 0) + 2;

  const headingFontSize =
    displayWord.length > 22 ? "17px" : displayWord.length > 10 ? "21px" : "30px";

  function handleSave() {
    onSaveWord({
      word: displayWord,
      reading: displayReading || displayWord,
      meaning: primaryMeaning || "Saved from reader",
      jlpt: primary?.jlpt?.[0] || "",
      contextSentence,
    });
    setSavedForWord(lookupKey);
  }

  return (
    <AnimatePresence>
      {word ? (
        <motion.div
          key="word-lookup-backdrop"
          className={styles.sheetBackdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={`Definition for ${activeWord}`}
        >
          <motion.div
            key="word-lookup-sheet"
            className={styles.sheet}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.85 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.45 }}
            onDragEnd={(_e, info) => {
              if (info.offset.y > 90 || info.velocity.y > 420) {
                onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.sheetHandle} />

            {explainingSentence ? (
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ alignSelf: "flex-start", padding: "6px 10px", fontSize: "12px", marginBottom: "2px" }}
                onClick={() => setSentenceModeForKey("")}
              >
                <ArrowLeft size={13} /> Back to &ldquo;{word}&rdquo;
              </button>
            ) : null}

            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
              <div style={{ minWidth: 0 }}>
                {displayReading && displayReading !== displayWord ? (
                  <div style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--k-accent)", marginBottom: "3px", lineHeight: 1.4 }}>
                    {displayReading}
                  </div>
                ) : null}
                <div style={{ fontSize: headingFontSize, fontWeight: 800, letterSpacing: "0.01em", lineHeight: 1.25, overflowWrap: "anywhere" }}>
                  {displayWord}
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                  {isPhraseResult ? (
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>
                      {explainingSentence ? "Sentence" : "Phrase / Grammar"}
                    </span>
                  ) : null}
                  {result?.deinflectedFrom && result.deinflectedFrom !== displayWord ? (
                    <span className={styles.badge}>
                      {result.deinflectedFrom}
                      {result.inflectionReasons?.length ? ` · ${result.inflectionReasons.join(" · ")}` : ""}
                    </span>
                  ) : null}
                  {primary?.jlpt?.map((level) => (
                    <span key={level} className={`${styles.badge} ${styles.badgeIndigo}`}>{level}</span>
                  ))}
                  {primary?.isCommon ? (
                    <span className={`${styles.badge} ${styles.badgeEmerald}`}>Common</span>
                  ) : null}
                  {primary?.isName ? (
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>Name</span>
                  ) : null}
                </div>
              </div>

              <div style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => speakJapanese(displayReading || displayWord)}
                  aria-label="Pronounce"
                >
                  <Volume2 size={18} />
                </button>
                <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Close definition">
                  <X size={18} />
                </button>
              </div>
            </div>

            {loading && (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
                <Loader2 size={16} className="animate-spin" />
                {isPhraseResult ? "Analyzing phrase & grammar…" : "Looking up reading & meaning…"}
              </div>
            )}

            {!loading && error && <p className={styles.cardSub}>{error}</p>}

            {!loading && !error && !primary && (
              <p className={styles.cardSub}>No exact dictionary entry found for &ldquo;{activeWord}&rdquo;.</p>
            )}

            {!loading && primary && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                style={{ display: "grid", gap: "9px" }}
              >
                {primary.senses.map((sense, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "11px 13px",
                      borderRadius: "14px",
                      background: "var(--k-surface-soft)",
                      display: "grid",
                      gap: "4px",
                    }}
                  >
                    {sense.partsOfSpeech?.length ? (
                      <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--k-text-muted)" }}>
                        {sense.partsOfSpeech.join(" · ")}
                      </div>
                    ) : null}
                    <div style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.5 }}>
                      {isPhraseResult ? sense.definitions.join("; ") : `${idx + 1}. ${sense.definitions.join("; ")}`}
                    </div>
                  </div>
                ))}

                {result?.entries?.length > 1 && (
                  <div style={{ display: "grid", gap: "6px", marginTop: "4px" }}>
                    <div className={styles.eyebrow}>Also matches</div>
                    {result.entries.slice(1, 3).map((alt) => (
                      <div
                        key={alt.slug}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: "10px",
                          fontSize: "13px",
                          color: "var(--k-text-soft)",
                          padding: "6px 2px",
                          borderTop: "1px solid var(--k-border)",
                        }}
                      >
                        <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                          {alt.word} {alt.reading && alt.reading !== alt.word ? `(${alt.reading})` : ""}
                        </span>
                        <span style={{ textAlign: "right", color: "var(--k-text-muted)" }}>
                          {alt.senses?.[0]?.definitions?.slice(0, 2).join(", ")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            <div style={{ display: "grid", gap: "8px" }}>
              {canExplainFullSentence ? (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ width: "100%", padding: "10px 14px", fontSize: "13px" }}
                  onClick={() => setSentenceModeForKey(baseKey)}
                  disabled={loading}
                >
                  <Sparkles size={14} /> Explain full sentence in context
                </button>
              ) : null}

              {!explainingSentence ? (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ width: "100%", padding: "13px 16px" }}
                  onClick={handleSave}
                  disabled={loading}
                >
                  {alreadySaved ? <Check size={17} /> : <BookmarkPlus size={17} />}
                  {alreadySaved
                    ? "Mined to Vocab Deck (単語帳)"
                    : isPhraseResult
                      ? "Mine Phrase to Vocab Deck"
                      : "Mine Word with Sentence"}
                </button>
              ) : null}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
