"use client";

import { TappableText } from "./TappableText";

export default function NaturalJapaneseFeedback({ feedback, savedWordsSet, activeWord, onTapWord }) {
  return (
    <div
      style={{
        padding: "12px 13px",
        borderRadius: "15px",
        background: "var(--k-emerald-soft)",
        border: "1px solid rgba(5,150,105,0.3)",
        display: "grid",
        gap: "8px",
      }}
    >
      <div style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--k-emerald)" }}>
        Natural Native Japanese
      </div>
      <div style={{ fontSize: "14.5px", lineHeight: 1.65 }}>
        <TappableText
          text={feedback.natural}
          savedWordsSet={savedWordsSet}
          activeWord={activeWord}
          onTapWord={onTapWord}
        />
      </div>
      {feedback.praise && (
        <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-text-soft)" }}>
          {feedback.praise}
        </div>
      )}
      {feedback.takeaways?.length > 0 && (
        <div style={{ display: "grid", gap: "5px", paddingTop: "4px", borderTop: "1px solid rgba(5,150,105,0.2)" }}>
          {feedback.takeaways.map((t, idx) => (
            <div key={idx} style={{ fontSize: "12px", lineHeight: 1.45, color: "var(--k-text)" }}>
              <strong style={{ color: "var(--k-accent)" }}>{t.original}</strong>
              {" → "}
              <strong style={{ color: "var(--k-emerald)" }}>{t.better}</strong>
              {t.why ? <span style={{ color: "var(--k-text-muted)" }}> · {t.why}</span> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
