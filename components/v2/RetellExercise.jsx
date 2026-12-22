"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Mic, Sparkles, Square } from "lucide-react";
import NaturalJapaneseFeedback from "./NaturalJapaneseFeedback";
import styles from "./Kotonoha.module.css";

const MAX_RECORDING_MINUTES = 3;
const MAX_RECORDING_MS = MAX_RECORDING_MINUTES * 60_000;

export default function RetellExercise({ onFinish, savedWordsSet, activeWord, onTapWord, outputAlreadyDone = false }) {
  const [passage, setPassage] = useState(null);
  const [level, setLevel] = useState("N4");
  const [isRetelling, setIsRetelling] = useState(false);
  const [draft, setDraft] = useState("");
  const [usedDictation, setUsedDictation] = useState(false);
  const [showPassage, setShowPassage] = useState(false);
  const [activity, setActivity] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const operation = useRef(null);
  const recentTitles = useRef([]);

  useEffect(() => () => {
    operation.current?.abort();
  }, []);

  async function generatePassage() {
    const controller = new AbortController();
    operation.current = controller;
    setActivity("generating");
    setError("");
    try {
      const response = await fetch("/api/writing/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "passage", jlptLevel: level, recentTitles: recentTitles.current }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !result.passage) {
        throw new Error(result.error || "Could not generate a passage. Please try again.");
      }
      if (controller.signal.aborted) return;
      recentTitles.current = [result.passage.title, ...recentTitles.current].slice(0, 8);
      setShowPassage(false);
      setPassage({ ...result.passage, level });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause.message);
    } finally {
      if (!controller.signal.aborted) setActivity("");
    }
  }

  async function startDictation() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Microphone recording is unavailable in this browser. You can still type your retelling.");
      return;
    }

    const controller = new AbortController();
    operation.current = controller;
    setActivity("opening");
    setError("");
    let stream;
    let timer;
    const releaseMicrophone = () => {
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const finish = () => {
      releaseMicrophone();
      if (controller.signal.aborted) return;
      setActivity("");
    };
    controller.signal.addEventListener("abort", releaseMicrophone, { once: true });

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) {
        releaseMicrophone();
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64000,
      });
      const chunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (!controller.signal.aborted) {
          setError("Recording failed. Try again or type your retelling.");
          finish();
          controller.abort();
        }
      };
      recorder.onstop = async () => {
        releaseMicrophone();
        if (controller.signal.aborted) return;
        setActivity("transcribing");
        try {
          const type = chunks[0]?.type || recorder.mimeType;
          const audio = new Blob(chunks, { type });
          if (!audio.size) throw new Error("No audio was recorded. Please try again.");
          const audioBase64 = await readAudioBase64(audio);
          const response = await fetch("/api/japanese/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "retelling",
              audioBase64,
              format: type.split(/[\/;]/)[1] || "webm",
            }),
            signal: controller.signal,
          });
          if (response.status === 413) throw new Error("This recording is too large. Try a shorter clip and continue in a second recording.");
          const result = await response.json();
          if (!response.ok || result.error) throw new Error("Dictation failed. Try again or type your retelling.");
          if (!result.transcript) throw new Error("No clear Japanese speech detected. Please try again.");
          if (!controller.signal.aborted) {
            setFeedback(null);
            setUsedDictation(true);
            setDraft((current) => [current.trimEnd(), result.transcript].filter(Boolean).join("\n"));
          }
        } catch (cause) {
          if (!controller.signal.aborted) setError(cause.message);
        } finally {
          finish();
        }
      };
      const stop = () => {
        if (recorder.state === "recording") recorder.stop();
      };
      controller.stopRecording = stop;
      recorder.start();
      timer = setTimeout(stop, MAX_RECORDING_MS);
      setActivity("recording");
    } catch {
      if (!controller.signal.aborted) {
        setError("Could not start the microphone. Check permissions or type your retelling.");
      }
      finish();
    }
  }

  async function checkNaturalness() {
    const controller = new AbortController();
    operation.current = controller;
    setActivity("reviewing");
    setError("");
    setFeedback(null);
    try {
      const response = await fetch("/api/japanese/polish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft.trim(), sourcePassage: passage.text }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !result.natural) {
        throw new Error("Could not check naturalness right now. Please try again.");
      }
      if (!controller.signal.aborted) setFeedback(result);
    } catch {
      if (!controller.signal.aborted) setError("Could not check naturalness right now. Please try again.");
    } finally {
      if (!controller.signal.aborted) setActivity("");
    }
  }

  const busy = Boolean(activity);
  const canRead = passage && (!isRetelling || showPassage);
  const hasResponse = Boolean(draft.trim());

  return (
    <div className={styles.card} style={{ display: "grid", gap: 12 }}>
      <h2 className={styles.cardTitle}>
        <BookOpen size={16} color="var(--k-emerald)" />
        {isRetelling ? "2. Retell in your own words" : "1. Read the passage"}
      </h2>
      <p style={{ margin: 0, color: "var(--k-text-muted)", fontSize: 13 }}>
        {isRetelling
          ? `Describe the main idea and a couple of details in Japanese. You can type or record up to ${MAX_RECORDING_MINUTES} minutes at a time.`
          : "Read a short Japanese passage, then retell it from memory."}
      </p>
      {canRead && (
        <div lang="ja" style={{ padding: "12px 14px", borderRadius: 16, background: "var(--k-surface-soft)" }}>
          <span className={styles.badge}>{passage.level}</span>
          <p style={{ margin: "8px 0 0" }}><strong>{passage.title}</strong></p>
          <p style={{ margin: "6px 0 0", lineHeight: 1.9, overflowWrap: "anywhere" }}>{passage.text}</p>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {!isRetelling && (
          <>
            <select className={styles.secondaryBtn} aria-label="JLPT level" disabled={busy} value={level} onChange={(event) => setLevel(event.target.value)}>
              {["N5", "N4", "N3", "N2", "N1"].map((option) => <option key={option}>{option}</option>)}
            </select>
            <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={generatePassage}>
              {activity === "generating" ? "Generating…" : passage ? "Different passage" : "Generate passage"}
            </button>
            {passage && (
              <button type="button" className={styles.primaryBtn} disabled={busy} onClick={() => setIsRetelling(true)}>
                Hide passage and retell
              </button>
            )}
          </>
        )}
        {isRetelling && (
          <>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={activity !== "recording" && busy}
              onClick={activity === "recording" ? () => operation.current?.stopRecording() : startDictation}
            >
              {activity === "recording" ? <Square size={14} /> : <Mic size={14} />}
              {{ opening: "Opening microphone…", recording: "Stop recording", transcribing: "Transcribing…" }[activity] || "Dictate in Japanese"}
            </button>
            {hasResponse && (
              <button type="button" className={styles.secondaryBtn} disabled={busy} aria-expanded={showPassage} onClick={() => setShowPassage((visible) => !visible)}>
                {showPassage ? "Hide passage" : "Compare with passage"}
              </button>
            )}
          </>
        )}
      </div>
      {error && <div role="alert" style={{ fontSize: 13 }}>{error}</div>}
      {isRetelling && (
        <>
          <textarea
            className={styles.textarea}
            style={{ minHeight: 112 }}
            lang="ja"
            aria-label="Your Japanese retelling"
            placeholder="自分の言葉で書いてみよう"
            value={draft}
            onChange={(event) => {
              if (activity === "reviewing") {
                operation.current?.abort();
                setActivity("");
              }
              setFeedback(null);
              if (!event.target.value.trim()) setUsedDictation(false);
              setDraft(event.target.value);
            }}
          />
          <button type="button" className={styles.secondaryBtn} disabled={busy || draft.trim().length < 4} onClick={checkNaturalness}>
            <Sparkles size={15} aria-hidden="true" />
            <span aria-live="polite">{activity === "reviewing" ? "Checking…" : "Check naturalness"}</span>
          </button>
          {feedback && (
            <NaturalJapaneseFeedback
              feedback={feedback}
              savedWordsSet={savedWordsSet}
              activeWord={activeWord}
              onTapWord={onTapWord}
            />
          )}
          <button type="button" className={styles.primaryBtn} disabled={busy || !hasResponse} onClick={() => {
            onFinish(draft.trim(), usedDictation);
            setDraft("");
            setUsedDictation(false);
            setFeedback(null);
            setIsRetelling(false);
            setShowPassage(false);
            setPassage(null);
          }}>
            <Check size={16} /> {outputAlreadyDone ? "Save & Bank" : "Save & Finish"}
          </button>
        </>
      )}
    </div>
  );
}

function readAudioBase64(audio) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the recording. Please try again."));
    reader.readAsDataURL(audio);
  });
}
