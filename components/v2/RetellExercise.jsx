"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Headphones,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import NaturalJapaneseFeedback from "./NaturalJapaneseFeedback";
import styles from "./Kotonoha.module.css";

const MAX_RECORDING_MINUTES = 3;
const MAX_RECORDING_MS = MAX_RECORDING_MINUTES * 60_000;
const YT_API_SRC = "https://www.youtube.com/iframe_api";

function ensureYouTubeApiLoaded() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.YT?.Player) return Promise.resolve(window.YT.Player);

  return new Promise((resolve, reject) => {
    if (!document.querySelector(`script[src="${YT_API_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = YT_API_SRC;
      script.async = true;
      document.head.appendChild(script);
    }

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (window.YT?.Player) {
        window.clearInterval(timer);
        resolve(window.YT.Player);
      } else if (Date.now() - startedAt > 12000) {
        window.clearInterval(timer);
        reject(new Error("YouTube audio player timed out"));
      }
    }, 80);
  });
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function AudioOnlyYouTubeClip({ clip, hidden = false, pauseSignal = 0 }) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(clip?.durationSeconds || 0);
  const [playerError, setPlayerError] = useState("");

  useEffect(() => {
    if (!clip?.id) return undefined;
    let cancelled = false;
    readyRef.current = false;

    ensureYouTubeApiLoaded()
      .then((Player) => {
        if (cancelled || !hostRef.current) return;
        const mountEl = document.createElement("div");
        hostRef.current.replaceChildren(mountEl);

        playerRef.current = new Player(mountEl, {
          width: "100%",
          height: "100%",
          videoId: clip.id,
          playerVars: {
            autoplay: 0,
            playsinline: 1,
            controls: 0,
            rel: 0,
            modestbranding: 1,
            cc_load_policy: 0,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              readyRef.current = true;
              setReady(true);
              const d = event.target?.getDuration?.();
              if (Number.isFinite(d) && d > 0) setDuration(Math.round(d));
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const YTState = window.YT?.PlayerState;
              if (!YTState) return;
              const isNowPlaying = event.data === YTState.PLAYING;
              setPlaying(isNowPlaying);
              const d = event.target?.getDuration?.();
              if (Number.isFinite(d) && d > 0) setDuration(Math.round(d));
              if (event.data === YTState.ENDED) {
                setPlaying(false);
                if (Number.isFinite(d) && d > 0) setElapsed(d);
              }
            },
            onError: () => {
              if (cancelled) return;
              setPlaying(false);
              setPlayerError("Could not play this clip. Try loading a different clip.");
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) setPlayerError("Audio player failed to load. Please try again.");
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      setReady(false);
      setPlaying(false);
      try {
        playerRef.current?.destroy?.();
      } catch {}
      playerRef.current = null;
    };
  }, [clip?.id, clip?.durationSeconds]);

  useEffect(() => {
    if (!pauseSignal && !hidden) return;
    if (readyRef.current && playerRef.current) {
      try {
        playerRef.current.pauseVideo?.();
      } catch {}
    }
  }, [hidden, pauseSignal]);

  useEffect(() => {
    if (!ready) return undefined;
    const poll = () => {
      const player = playerRef.current;
      const t = player?.getCurrentTime?.();
      const d = player?.getDuration?.();
      if (Number.isFinite(t) && t >= 0) setElapsed(t);
      if (Number.isFinite(d) && d > 0) setDuration(d);
    };
    poll();
    const timer = window.setInterval(poll, playing ? 250 : 600);
    return () => window.clearInterval(timer);
  }, [playing, ready]);

  const togglePlay = useCallback(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      if (playing) {
        playerRef.current.pauseVideo?.();
      } else {
        playerRef.current.playVideo?.();
      }
    } catch {}
  }, [playing]);

  const rewindTen = useCallback(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      const current = playerRef.current.getCurrentTime?.() || 0;
      playerRef.current.seekTo?.(Math.max(0, current - 10), true);
      setElapsed(Math.max(0, current - 10));
    } catch {}
  }, []);

  const replayFromStart = useCallback(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.seekTo?.(0, true);
      playerRef.current.playVideo?.();
      setElapsed(0);
    } catch {}
  }, []);

  const progress = duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;

  return (
    <div
      style={{
        position: "relative",
        borderRadius: 16,
        overflow: "hidden",
        background: "var(--k-surface-soft)",
        border: "1px solid var(--k-border)",
        display: hidden ? "none" : "block",
      }}
    >
      {/* Keep YouTube IFrame mounted behind opaque audio UI for reliable desktop + iOS audio playback */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0.001,
          pointerEvents: "none",
          zIndex: 0,
        }}
      >
        <div ref={hostRef} style={{ width: "100%", height: "100%" }} />
      </div>

      <div
        style={{
          position: "relative",
          zIndex: 2,
          background: "var(--k-surface-soft)",
          padding: "14px",
          display: "grid",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>{clip.channel || clip.level || "Japanese Audio"}</span>
            {clip.level && clip.level !== clip.channel && (
              <span className={styles.badge}>{clip.level}</span>
            )}
            <span className={styles.badge}>
              <Volume2 size={11} aria-hidden="true" /> Audio only
            </span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "var(--k-text-muted)" }}>
            {formatClock(elapsed)} / {duration > 0 ? formatClock(duration) : "--:--"}
          </span>
        </div>

        <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.35 }}>
          {clip.title}
        </div>

        <div
          style={{
            height: 6,
            borderRadius: 999,
            background: "var(--k-border)",
            overflow: "hidden",
          }}
          role="progressbar"
          aria-label="Audio clip progress"
          aria-valuenow={Math.round(progress)}
        >
          <div
            style={{
              height: "100%",
              width: `${progress}%`,
              background: "var(--k-accent)",
              transition: "width 200ms linear",
            }}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ flex: "1 1 120px" }}
            disabled={!ready}
            onClick={togglePlay}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
            {!ready ? "Loading audio…" : playing ? "Pause" : elapsed > 1 ? "Resume" : "Play audio"}
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={!ready}
            onClick={rewindTen}
            aria-label="Rewind 10 seconds"
          >
            -10s
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={!ready}
            onClick={replayFromStart}
            aria-label="Replay from start"
          >
            <RotateCcw size={14} />
          </button>
        </div>

        {playerError && (
          <div role="alert" style={{ fontSize: 12.5, color: "var(--k-text-muted)" }}>
            {playerError}
          </div>
        )}
      </div>
    </div>
  );
}

export default function RetellExercise({ onFinish, savedWordsSet, activeWord, onTapWord, outputAlreadyDone = false }) {
  const [sourceMode, setSourceMode] = useState("read"); // "read" | "listen"
  const [passage, setPassage] = useState(null);
  const [audioClip, setAudioClip] = useState(null);
  const [level, setLevel] = useState("N4");
  const [isRetelling, setIsRetelling] = useState(false);
  const [draft, setDraft] = useState("");
  const [usedDictation, setUsedDictation] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [pauseAudioSignal, setPauseAudioSignal] = useState(0);
  const [activity, setActivity] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const operation = useRef(null);
  const recentTitles = useRef([]);
  const recentClipIds = useRef([]);

  useEffect(() => () => {
    operation.current?.abort();
  }, []);

  function switchSourceMode(nextMode) {
    if (nextMode === sourceMode) return;
    operation.current?.abort();
    setActivity("");
    setError("");
    setFeedback(null);
    setIsRetelling(false);
    setShowSource(false);
    setPauseAudioSignal((n) => n + 1);
    setSourceMode(nextMode);
  }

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
      setShowSource(false);
      setPassage({ ...result.passage, level });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause.message);
    } finally {
      if (!controller.signal.aborted) setActivity("");
    }
  }

  async function loadAudioClip() {
    const controller = new AbortController();
    operation.current = controller;
    setActivity("loading_clip");
    setError("");
    try {
      const params = new URLSearchParams();
      if (recentClipIds.current.length) {
        params.set("exclude", recentClipIds.current.join(","));
      }
      const response = await fetch(`/api/youtube/retell-clips?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !result.clip) {
        throw new Error(result.error || "Could not load a Nihongo no Jikan clip. Please try again.");
      }
      if (controller.signal.aborted) return;
      recentClipIds.current = [result.clip.id, ...recentClipIds.current.filter((id) => id !== result.clip.id)].slice(0, 30);
      setShowSource(false);
      setAudioClip(result.clip);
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

    setPauseAudioSignal((n) => n + 1);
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
      const payload =
        sourceMode === "listen"
          ? {
              text: draft.trim(),
              prompt: audioClip?.title
                ? `Retelling a short Japanese audio clip (${audioClip.channel || "YouTube"}): ${audioClip.title}`
                : "Retelling a short Japanese audio clip",
            }
          : {
              text: draft.trim(),
              sourcePassage: passage?.text || "",
            };
      const response = await fetch("/api/japanese/polish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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
  const canRead = sourceMode === "read" && passage && (!isRetelling || showSource);
  const canShowAudio = sourceMode === "listen" && audioClip && (!isRetelling || showSource);
  const hasResponse = Boolean(draft.trim());

  return (
    <div className={styles.card} style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        <button
          type="button"
          className={sourceMode === "read" ? styles.primaryBtn : styles.secondaryBtn}
          style={{ padding: "8px 10px", fontSize: 12.5 }}
          disabled={busy}
          onClick={() => switchSourceMode("read")}
        >
          <BookOpen size={14} /> Read passage
        </button>
        <button
          type="button"
          className={sourceMode === "listen" ? styles.primaryBtn : styles.secondaryBtn}
          style={{ padding: "8px 10px", fontSize: 12.5 }}
          disabled={busy}
          onClick={() => switchSourceMode("listen")}
        >
          <Headphones size={14} /> Listen (audio)
        </button>
      </div>

      <h2 className={styles.cardTitle}>
        {sourceMode === "listen" ? (
          <Headphones size={16} color="var(--k-emerald)" />
        ) : (
          <BookOpen size={16} color="var(--k-emerald)" />
        )}
        {isRetelling
          ? "2. Retell in your own words"
          : sourceMode === "listen"
            ? "1. Listen to the clip"
            : "1. Read the passage"}
      </h2>
      <p style={{ margin: 0, color: "var(--k-text-muted)", fontSize: 13 }}>
        {isRetelling
          ? `Describe the main idea and a couple of details in Japanese. You can type or record up to ${MAX_RECORDING_MINUTES} minutes at a time.`
          : sourceMode === "listen"
            ? "Listen to a short Japanese audio clip (≤ 3.5 min, no video), then retell it from memory."
            : "Read a short Japanese passage, then retell it from memory."}
      </p>

      {canRead && (
        <div lang="ja" style={{ padding: "12px 14px", borderRadius: 16, background: "var(--k-surface-soft)" }}>
          <span className={styles.badge}>{passage.level}</span>
          <p style={{ margin: "8px 0 0" }}><strong>{passage.title}</strong></p>
          <p style={{ margin: "6px 0 0", lineHeight: 1.9, overflowWrap: "anywhere" }}>{passage.text}</p>
        </div>
      )}

      {sourceMode === "listen" && audioClip && (
        <AudioOnlyYouTubeClip
          key={audioClip.id}
          clip={audioClip}
          hidden={!canShowAudio}
          pauseSignal={pauseAudioSignal}
        />
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {!isRetelling && sourceMode === "read" && (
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

        {!isRetelling && sourceMode === "listen" && (
          <>
            <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={loadAudioClip}>
              {activity === "loading_clip" ? "Loading clip…" : audioClip ? "Different clip" : "Load audio clip"}
            </button>
            {audioClip && (
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={busy}
                onClick={() => {
                  setPauseAudioSignal((n) => n + 1);
                  setIsRetelling(true);
                }}
              >
                Ready to retell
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
            {(hasResponse || sourceMode === "listen") && (
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={busy}
                aria-expanded={showSource}
                onClick={() => {
                  if (showSource) setPauseAudioSignal((n) => n + 1);
                  setShowSource((visible) => !visible);
                }}
              >
                {sourceMode === "listen"
                  ? showSource ? "Hide audio" : "Listen again"
                  : showSource ? "Hide passage" : "Compare with passage"}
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
            setShowSource(false);
            setPauseAudioSignal((n) => n + 1);
            setPassage(null);
            setAudioClip(null);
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
