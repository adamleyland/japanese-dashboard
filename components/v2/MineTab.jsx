"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  Layers,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { MICRO_READINGS } from "@/data/kotonohaContent";
import { getDueVocabCards } from "@/lib/kotonohaSrs";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

export default function MineTab({
  vocabDeck,
  savedWordsSet,
  activeWord,
  onTapWord,
  onReviewCard,
  onDeleteCard,
  onLogReadingWords,
  onNotify,
}) {
  const [mode, setMode] = useState("read"); // "read" | "deck"
  const [selectedStoryId, setSelectedStoryId] = useState(MICRO_READINGS[0].id);
  const [customMode, setCustomMode] = useState(false);
  const [customText, setCustomText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [flipped, setFlipped] = useState(false);

  const dueCards = useMemo(() => getDueVocabCards(vocabDeck), [vocabDeck]);
  const activeCard = dueCards[0] || null;
  const selectedStory = useMemo(
    () => MICRO_READINGS.find((s) => s.id === selectedStoryId) || MICRO_READINGS[0],
    [selectedStoryId],
  );

  function handleDictionarySearch(e) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    onTapWord(q, "");
  }

  function handleRate(rating) {
    if (!activeCard) return;
    onReviewCard(activeCard.id, rating);
    setFlipped(false);
  }

  function handleCompleteStory() {
    const text = customMode
      ? customText
      : selectedStory.paragraphs.join("");
    const charCount = text.replace(/\s+/g, "").length;
    if (charCount < 10) return;
    const estimatedWords = Math.max(20, Math.round(charCount / 2.2));
    onLogReadingWords?.(estimatedWords, customMode ? "Custom reader passage" : selectedStory.title);
    onNotify?.(`Logged +${estimatedWords} words read`);
  }

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {/* Quick Dictionary Lookup Bar */}
      <form onSubmit={handleDictionarySearch} style={{ display: "flex", gap: "8px" }}>
        <div style={{ position: "relative", flex: 1 }}>
          <Search
            size={16}
            style={{
              position: "absolute",
              left: "13px",
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--k-text-muted)",
            }}
          />
          <input
            type="text"
            className={styles.input}
            style={{ paddingLeft: "38px" }}
            placeholder="Look up any Japanese or English word…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <button type="submit" className={styles.primaryBtn}>
          Define
        </button>
      </form>

      {/* Mode Switcher */}
      <div className={styles.pillTrack}>
        <button
          type="button"
          className={`${styles.pillBtn} ${mode === "read" ? styles.pillBtnActive : ""}`}
          onClick={() => setMode("read")}
        >
          <BookOpen size={15} /> Tap Reader
        </button>
        <button
          type="button"
          className={`${styles.pillBtn} ${mode === "deck" ? styles.pillBtnActive : ""}`}
          onClick={() => setMode("deck")}
        >
          <Layers size={15} /> Vocab Deck ({dueCards.length})
        </button>
      </div>

      {mode === "read" ? (
        <div style={{ display: "grid", gap: "12px" }}>
          {/* Story Picker Pills */}
          <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "2px", scrollbarWidth: "none" }}>
            {MICRO_READINGS.map((story) => {
              const active = !customMode && selectedStoryId === story.id;
              return (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => {
                    setCustomMode(false);
                    setSelectedStoryId(story.id);
                  }}
                  className={active ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ whiteSpace: "nowrap", padding: "8px 12px", fontSize: "12px" }}
                >
                  {story.title} · {story.level}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setCustomMode(true)}
              className={customMode ? styles.primaryBtn : styles.secondaryBtn}
              style={{ whiteSpace: "nowrap", padding: "8px 12px", fontSize: "12px" }}
            >
              <Sparkles size={13} /> Paste Text
            </button>
          </div>

          <article className={styles.card} style={{ display: "grid", gap: "14px" }}>
            {customMode ? (
              <>
                <div>
                  <h3 className={styles.cardTitle}>Paste Any Japanese Text</h3>
                  <p className={styles.cardSub} style={{ marginTop: "3px" }}>
                    Lyrics, manga lines, articles, tweets — tap any word below for Hiragana &amp; English.
                  </p>
                </div>
                <textarea
                  className={styles.textarea}
                  placeholder="ここに日本語の文章を貼り付けてください…"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                />
                {customText.trim() ? (
                  <div style={{ paddingTop: "8px", borderTop: "1px solid var(--k-border)" }}>
                    <TappableText
                      text={customText}
                      savedWordsSet={savedWordsSet}
                      activeWord={activeWord}
                      onTapWord={onTapWord}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                      <span className={`${styles.badge} ${styles.badgeIndigo}`}>{selectedStory.level}</span>
                      <span className={styles.cardSub}>{selectedStory.readMinutes} min read · Tap any word</span>
                    </div>
                    <h3 style={{ margin: 0, fontSize: "20px", fontWeight: 800 }}>{selectedStory.title}</h3>
                    <div className={styles.cardSub}>{selectedStory.subtitle}</div>
                  </div>
                </div>

                <div style={{ display: "grid", gap: "16px" }}>
                  {selectedStory.paragraphs.map((para, idx) => (
                    <TappableText
                      key={idx}
                      text={para}
                      savedWordsSet={savedWordsSet}
                      activeWord={activeWord}
                      onTapWord={onTapWord}
                    />
                  ))}
                </div>
              </>
            )}

            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ width: "100%", marginTop: "4px" }}
              onClick={handleCompleteStory}
            >
              <Check size={15} /> Finish &amp; Log Words Read
            </button>
          </article>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "14px" }}>
          {activeCard ? (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", padding: "0 4px" }}>
                <span className={styles.eyebrow}>Due for review: {dueCards.length}</span>
                <span className={styles.eyebrow}>Total mined: {vocabDeck.length}</span>
              </div>

              <div
                className={styles.flashcard}
                role="button"
                tabIndex={0}
                onClick={() => setFlipped((f) => !f)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFlipped((f) => !f);
                  }
                }}
              >
                {activeCard.jlpt ? (
                  <span className={`${styles.badge} ${styles.badgeIndigo}`}>{activeCard.jlpt}</span>
                ) : null}
                <div className={styles.flashcardWord}>{activeCard.word}</div>

                {flipped ? (
                  <>
                    {activeCard.reading && activeCard.reading !== activeCard.word ? (
                      <div className={styles.flashcardReading}>{activeCard.reading}</div>
                    ) : null}
                    <div className={styles.flashcardMeaning}>{activeCard.meaning}</div>
                  </>
                ) : (
                  <div className={styles.cardSub}>Tap card to reveal reading &amp; meaning</div>
                )}

                {activeCard.contextSentence ? (
                  <div className={styles.flashcardContext}>{activeCard.contextSentence}</div>
                ) : null}
              </div>

              {flipped && (
                <div className={styles.srsRow}>
                  <button type="button" className={styles.srsBtn} onClick={() => handleRate("again")}>
                    <span style={{ color: "var(--k-accent)" }}>Again</span>
                    <span className={styles.srsSub}>10m</span>
                  </button>
                  <button type="button" className={styles.srsBtn} onClick={() => handleRate("hard")}>
                    <span style={{ color: "var(--k-amber)" }}>Hard</span>
                    <span className={styles.srsSub}>1d</span>
                  </button>
                  <button type="button" className={styles.srsBtn} onClick={() => handleRate("good")}>
                    <span style={{ color: "var(--k-emerald)" }}>Good</span>
                    <span className={styles.srsSub}>{activeCard.reps ? `${Math.max(3, Math.round((activeCard.intervalDays || 1) * (activeCard.ease || 2.5)))}d` : "1d"}</span>
                  </button>
                  <button type="button" className={styles.srsBtn} onClick={() => handleRate("easy")}>
                    <span style={{ color: "var(--k-indigo)" }}>Easy</span>
                    <span className={styles.srsSub}>4d+</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className={styles.card} style={{ textAlign: "center", padding: "28px 18px", display: "grid", gap: "8px" }}>
              <div style={{ fontSize: "24px" }}>✨</div>
              <div style={{ fontSize: "16px", fontWeight: 800 }}>
                {vocabDeck.length ? "All caught up!" : "Your Vocab Deck is empty"}
              </div>
              <p className={styles.cardSub}>
                {vocabDeck.length
                  ? `You have ${vocabDeck.length} mined words scheduled in your deck.`
                  : "Tap any Japanese word in Today or the Tap Reader to mine it with its context sentence."}
              </p>
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ justifySelf: "center", marginTop: "6px" }}
                onClick={() => setMode("read")}
              >
                <ChevronLeft size={15} /> Back to Reader
              </button>
            </div>
          )}

          {/* Mined Words List */}
          {vocabDeck.length > 0 && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>Mined Words ({vocabDeck.length})</h3>
              </div>
              <div className={styles.list}>
                {vocabDeck.slice(0, 30).map((card) => (
                  <div key={card.id} className={styles.listRow} style={{ cursor: "default" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "15px", fontWeight: 800 }}>
                        {card.word}{" "}
                        {card.reading && card.reading !== card.word ? (
                          <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--k-accent)" }}>
                            {card.reading}
                          </span>
                        ) : null}
                      </div>
                      <div className={styles.cardSub} style={{ marginTop: "2px" }}>
                        {card.meaning}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "32px", height: "32px" }}
                      onClick={() => onDeleteCard(card.id)}
                      aria-label={`Remove ${card.word}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
