"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookmarkPlus, Check, Loader2, Volume2, X } from "lucide-react";
import { segmentJapaneseText } from "@/lib/kotonohaSrs";
import styles from "./Kotonoha.module.css";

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

export function TappableText({ text, savedWordsSet, activeWord, onTapWord }) {
  const tokens = useMemo(() => segmentJapaneseText(text), [text]);

  return (
    <div className={styles.jpPassage}>
      {tokens.map((token) => {
        if (!token.tappable) {
          return <span key={token.id}>{token.text}</span>;
        }
        const isSaved =
          savedWordsSet?.has(token.text) ||
          (Array.isArray(token.lemmas) && token.lemmas.some((lemma) => savedWordsSet?.has(lemma)));
        const isActive = activeWord === token.text;
        return (
          <span
            key={token.id}
            role="button"
            tabIndex={0}
            className={`${styles.jpToken} ${isSaved ? styles.jpTokenSaved : ""} ${isActive ? styles.jpTokenActive : ""}`}
            onClick={() => onTapWord(token.text, text)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onTapWord(token.text, text);
              }
            }}
          >
            {token.text}
          </span>
        );
      })}
    </div>
  );
}

export function WordLookupSheet({
  word,
  contextSentence = "",
  savedWordsSet,
  onSaveWord,
  onClose,
}) {
  const lookupKey = word ? `${word}::${contextSentence.slice(0, 60)}` : "";
  const [lookupState, setLookupState] = useState({ key: "", result: null, error: "" });
  const [savedForWord, setSavedForWord] = useState("");

  useEffect(() => {
    if (!word) return undefined;
    const controller = new AbortController();

    const params = new URLSearchParams({ word });
    if (contextSentence) params.set("context", contextSentence.slice(0, 220));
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
  }, [contextSentence, lookupKey, word]);

  const loading = Boolean(word) && lookupState.key !== lookupKey;
  const result = lookupState.key === lookupKey ? lookupState.result : null;
  const error = lookupState.key === lookupKey ? lookupState.error : "";
  const savedNow = savedForWord === lookupKey;
  const primary = result?.primary || null;
  const displayWord = primary?.word || word;
  const displayReading = primary?.reading || "";
  const primaryMeaning = primary?.senses?.[0]?.definitions?.join("; ") || "";
  const alreadySaved = savedNow || savedWordsSet?.has(displayWord) || savedWordsSet?.has(word);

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
          aria-label={`Definition for ${word}`}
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

            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
              <div style={{ minWidth: 0 }}>
                {displayReading && displayReading !== displayWord ? (
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--k-accent)", marginBottom: "2px" }}>
                    {displayReading}
                  </div>
                ) : null}
                <div style={{ fontSize: "30px", fontWeight: 800, letterSpacing: "0.01em", lineHeight: 1.15 }}>
                  {displayWord}
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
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

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => speakJapanese(displayReading || displayWord)}
                  aria-label="Pronounce word"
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
                Looking up reading &amp; meaning…
              </div>
            )}

            {!loading && error && <p className={styles.cardSub}>{error}</p>}

            {!loading && !error && !primary && (
              <p className={styles.cardSub}>No exact dictionary entry found for &ldquo;{word}&rdquo;.</p>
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
                    <div style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.45 }}>
                      {idx + 1}. {sense.definitions.join("; ")}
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

            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "13px 16px" }}
              onClick={handleSave}
              disabled={loading}
            >
              {alreadySaved ? <Check size={17} /> : <BookmarkPlus size={17} />}
              {alreadySaved ? "Mined to Vocab Deck (単語帳)" : "Mine Word with Sentence"}
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
