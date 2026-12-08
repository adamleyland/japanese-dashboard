"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Sparkles,
  Square,
  Trophy,
  Volume2,
} from "lucide-react";
import { VOICE_QUESTS } from "@/data/voiceQuests";
import { playBountyClaimSfx, playServeChime, unlockAudio } from "@/lib/sushiAudio";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64WavToObjectUrl(b64) {
  if (!b64) return "";
  try {
    const binary = window.atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  } catch {
    return "";
  }
}

export default function VoiceQuestPanel({
  savedWordsSet,
  activeWord,
  onTapWord,
  onBankShadowingSeconds,
  onCompleteStage,
  onNotify,
}) {
  const [selectedQuest, setSelectedQuest] = useState(null);
  const [started, setStarted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [messages, setMessages] = useState([]); // { id, role: "npc"|"user", text, audioUrl?, coachTip? }
  const [completed, setCompleted] = useState([false, false, false]);
  const [questCleared, setQuestCleared] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recState, setRecState] = useState("idle"); // "idle" | "recording" | "thinking"
  const [errorMsg, setErrorMsg] = useState("");

  const audioRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const createdUrlsRef = useRef([]);
  const feedEndRef = useRef(null);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
      audioRef.current = null;
    }
  }, []);

  const stopMic = useCallback((releaseStream = false) => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    if (releaseStream && mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {}
      mediaStreamRef.current = null;
    }
  }, []);

  const playUrl = useCallback(
    (url) => {
      if (!url) return;
      stopAudio();
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.play().catch(() => {});
    },
    [stopAudio],
  );

  // Active conversation timer (counts straight toward Shadowing!)
  useEffect(() => {
    if (!started) return undefined;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [started]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [messages.length, recState]);

  useEffect(
    () => () => {
      stopAudio();
      stopMic(true);
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [stopAudio, stopMic],
  );

  const bankAndReset = useCallback(
    (advanceStage = false) => {
      stopAudio();
      stopMic(true);
      if (elapsedSec >= 10) {
        onBankShadowingSeconds?.(elapsedSec);
        onNotify?.(`Banked ${Math.max(1, Math.round(elapsedSec / 60))}m to Shadowing`);
      }
      setStarted(false);
      setSelectedQuest(null);
      setMessages([]);
      setCompleted([false, false, false]);
      setQuestCleared(false);
      setElapsedSec(0);
      setRecState("idle");
      setErrorMsg("");
      if (advanceStage) {
        onCompleteStage?.();
      }
    },
    [elapsedSec, onBankShadowingSeconds, onCompleteStage, onNotify, stopAudio, stopMic],
  );

  const handleStartQuest = useCallback(async () => {
    if (!selectedQuest || starting) return;
    unlockAudio();
    setStarting(true);
    setErrorMsg("");
    setMessages([]);
    setCompleted(selectedQuest.objectives.map(() => false));
    setQuestCleared(false);
    setElapsedSec(0);

    try {
      const res = await fetch("/api/japanese/voice-quest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", questId: selectedQuest.id }),
      });
      const data = await res.json().catch(() => ({}));
      const url = base64WavToObjectUrl(data?.npcAudioBase64 || "");
      if (url) createdUrlsRef.current.push(url);
      setMessages([
        {
          id: `npc_open_${Date.now()}`,
          role: "npc",
          text: data?.npcReply || selectedQuest.openingLine,
          audioUrl: url,
        },
      ]);
      setStarted(true);
      if (url) playUrl(url);
    } catch {
      setMessages([
        {
          id: `npc_open_${Date.now()}`,
          role: "npc",
          text: selectedQuest.openingLine,
          audioUrl: "",
        },
      ]);
      setStarted(true);
    } finally {
      setStarting(false);
    }
  }, [playUrl, selectedQuest, starting]);

  const sendRecordedTurn = useCallback(
    async (blob, format) => {
      if (!selectedQuest) return;
      setRecState("thinking");
      setErrorMsg("");
      try {
        const audioBase64 = await blobToBase64(blob);
        const history = messages.map((m) => ({
          role: m.role === "user" ? "user" : "assistant",
          text: m.text,
        }));
        const res = await fetch("/api/japanese/voice-quest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "turn",
            questId: selectedQuest.id,
            audioBase64,
            format,
            history,
            completed,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Could not process voice turn.");
        }

        const prevDoneCount = completed.filter(Boolean).length;
        const nextCompleted = Array.isArray(data?.completed) ? data.completed : completed;
        const nextDoneCount = nextCompleted.filter(Boolean).length;

        const audioUrl = base64WavToObjectUrl(data?.npcAudioBase64 || "");
        if (audioUrl) createdUrlsRef.current.push(audioUrl);

        setCompleted(nextCompleted);
        setMessages((prev) => [
          ...prev,
          ...(data?.userTranscript
            ? [{ id: `usr_${Date.now()}`, role: "user", text: data.userTranscript }]
            : []),
          {
            id: `npc_${Date.now() + 1}`,
            role: "npc",
            text: data?.npcReply || "",
            audioUrl,
            coachTip: data?.coachTip || "",
          },
        ]);

        if (data?.questCleared && !questCleared) {
          setQuestCleared(true);
          playBountyClaimSfx();
          onNotify?.("Quest Complete! Time counts toward Shadowing.");
        } else if (nextDoneCount > prevDoneCount) {
          playServeChime(nextDoneCount + 2, false);
        }

        if (audioUrl) {
          playUrl(audioUrl);
        }
      } catch (err) {
        setErrorMsg(err?.message || "Could not reach voice model. Tap mic to try again.");
      } finally {
        setRecState("idle");
      }
    },
    [completed, messages, onNotify, playUrl, questCleared, selectedQuest],
  );

  const handleToggleMic = useCallback(async () => {
    if (!started || recState === "thinking") return;
    unlockAudio();

    if (recState === "recording") {
      stopMic(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorMsg("Microphone recording is not supported on this browser.");
      return;
    }

    stopAudio();
    setErrorMsg("");

    try {
      let stream = mediaStreamRef.current;
      const live = Boolean(stream && stream.active && stream.getAudioTracks().some((t) => t.readyState === "live"));
      if (!live) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
      }

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const format = mimeType.includes("mp4") ? "mp4" : "webm";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (!chunks.length) {
          setRecState("idle");
          return;
        }
        const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
        void sendRecordedTurn(blob, format);
      };

      setRecState("recording");
      recorder.start(250);
    } catch {
      setRecState("idle");
      setErrorMsg("Allow microphone access to speak in Japanese.");
    }
  }, [recState, sendRecordedTurn, started, stopAudio, stopMic]);

  // VIEW 1: QUEST PICKER (Zero API calls until user clicks a quest + Start!)
  if (!selectedQuest) {
    return (
      <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div>
            <h2 className={styles.cardTitle}>
              <Sparkles size={16} color="var(--k-accent)" /> Voice Quests
            </h2>
            <p className={styles.cardSub} style={{ marginTop: "2px" }}>
              Pick a Tokyo scenario, complete all 3 objectives in Japanese · Time logs to Shadowing
            </p>
          </div>
          <span className={`${styles.badge} ${styles.badgeIndigo}`}>GPT-Audio</span>
        </div>

        <div style={{ display: "grid", gap: "8px" }}>
          {VOICE_QUESTS.map((q) => (
            <button
              key={q.id}
              type="button"
              className={styles.listRow}
              style={{ padding: "12px 13px", alignItems: "flex-start" }}
              onClick={() => setSelectedQuest(q)}
            >
              <div style={{ display: "flex", gap: "10px", minWidth: 0, flex: 1 }}>
                <span
                  style={{
                    width: "38px",
                    height: "38px",
                    borderRadius: "12px",
                    background: "var(--k-surface)",
                    border: "1px solid var(--k-border)",
                    display: "grid",
                    placeItems: "center",
                    fontSize: "19px",
                    flexShrink: 0,
                  }}
                >
                  {q.emoji}
                </span>
                <div style={{ minWidth: 0, display: "grid", gap: "2px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "13.5px", fontWeight: 800 }}>{q.title}</span>
                    <span className={styles.badge} style={{ padding: "2px 7px", fontSize: "10px" }}>
                      {q.level}
                    </span>
                  </div>
                  <div className={styles.cardSub} style={{ fontSize: "11.5px" }}>
                    {q.jpTitle} · {q.objectives.length} objectives
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // VIEW 2: QUEST BRIEFING (Inspect Objectives before tapping Start!)
  if (!started) {
    return (
      <div className={styles.card} style={{ display: "grid", gap: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <button
            type="button"
            className={styles.ghostBtn}
            style={{ padding: "4px 6px" }}
            onClick={() => setSelectedQuest(null)}
          >
            <ArrowLeft size={15} /> All Quests
          </button>
          <span className={`${styles.badge} ${styles.badgeIndigo}`}>{selectedQuest.level} · GPT-Audio</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "15px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
              display: "grid",
              placeItems: "center",
              fontSize: "24px",
              flexShrink: 0,
            }}
          >
            {selectedQuest.emoji}
          </span>
          <div>
            <div style={{ fontSize: "17px", fontWeight: 900, lineHeight: 1.2 }}>{selectedQuest.title}</div>
            <div className={styles.cardSub} style={{ marginTop: "2px" }}>
              {selectedQuest.setting}
            </div>
          </div>
        </div>

        <div
          style={{
            padding: "12px 14px",
            borderRadius: "16px",
            background: "var(--k-surface-soft)",
            border: "1px solid var(--k-border)",
            display: "grid",
            gap: "9px",
          }}
        >
          <div className={styles.eyebrow}>Mission Objectives</div>
          {selectedQuest.objectives.map((obj, idx) => (
            <div key={idx} style={{ display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "13px", fontWeight: 600, lineHeight: 1.4 }}>
              <span
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: "999px",
                  background: "var(--k-accent-soft)",
                  color: "var(--k-accent)",
                  fontSize: "11px",
                  fontWeight: 900,
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  marginTop: "1px",
                }}
              >
                {idx + 1}
              </span>
              <span>{obj}</span>
            </div>
          ))}
        </div>

        <button
          type="button"
          className={styles.primaryBtn}
          style={{ width: "100%", padding: "13px 16px", fontSize: "14px" }}
          onClick={() => void handleStartQuest()}
          disabled={starting}
        >
          {starting ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Calling {selectedQuest.npcName}…
            </>
          ) : (
            <>
              <Mic size={16} /> Start Voice Quest
            </>
          )}
        </button>
      </div>
    );
  }

  // VIEW 3: LIVE MONITORED VOICE QUEST CONVERSATION
  const doneCount = completed.filter(Boolean).length;

  return (
    <div className={styles.card} style={{ display: "grid", gap: "12px" }} data-no-circuit-swipe="true">
      {/* Top Active Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "32px", height: "32px" }}
            onClick={() => bankAndReset(false)}
            aria-label="Leave quest"
          >
            <ArrowLeft size={15} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "13.5px", fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selectedQuest.emoji} {selectedQuest.title}
            </div>
            <div className={styles.cardSub} style={{ fontSize: "11px" }}>
              {selectedQuest.npcName} · {doneCount}/{selectedQuest.objectives.length} goals
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          <span style={{ fontSize: "14px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
            {formatClock(elapsedSec)}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "32px", height: "32px" }}
            onClick={() => setShowTranscript((v) => !v)}
            title={showTranscript ? "Hide Japanese transcript" : "Show Japanese transcript"}
            aria-label="Toggle transcript"
          >
            {showTranscript ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>

      {/* Live Monitored Quest Objectives Checklist */}
      <div
        style={{
          padding: "10px 12px",
          borderRadius: "14px",
          background: questCleared ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
          border: `1px solid ${questCleared ? "rgba(5,150,105,0.38)" : "var(--k-border)"}`,
          display: "grid",
          gap: "6px",
        }}
      >
        {questCleared && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 900, color: "var(--k-emerald)", marginBottom: "2px" }}>
            <Trophy size={14} /> Quest Cleared! Tap Finish to bank {formatClock(elapsedSec)} to Shadowing.
          </div>
        )}
        {selectedQuest.objectives.map((obj, idx) => {
          const isDone = Boolean(completed[idx]);
          return (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "7px",
                fontSize: "12px",
                fontWeight: isDone ? 800 : 600,
                color: isDone ? "var(--k-emerald)" : "var(--k-text-soft)",
                textDecoration: isDone ? "line-through" : "none",
                lineHeight: 1.35,
              }}
            >
              {isDone ? (
                <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: "2px" }} />
              ) : (
                <Circle size={14} style={{ flexShrink: 0, marginTop: "2px", opacity: 0.45 }} />
              )}
              <span>{obj}</span>
            </div>
          );
        })}
      </div>

      {/* Conversation Transcript Feed */}
      <div
        style={{
          display: "grid",
          gap: "8px",
          maxHeight: "260px",
          overflowY: "auto",
          paddingRight: "2px",
        }}
      >
        {messages.map((msg) => {
          const isNpc = msg.role === "npc";
          return (
            <div key={msg.id} style={{ display: "grid", gap: "4px", justifyItems: isNpc ? "start" : "end" }}>
              <div
                style={{
                  maxWidth: "90%",
                  padding: "10px 12px",
                  borderRadius: "16px",
                  background: isNpc ? "var(--k-surface-soft)" : "var(--k-accent-soft)",
                  border: `1px solid ${isNpc ? "var(--k-border)" : "rgba(225,29,72,0.22)"}`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  {showTranscript || !isNpc ? (
                    <TappableText
                      text={msg.text}
                      savedWordsSet={savedWordsSet}
                      activeWord={activeWord}
                      onTapWord={onTapWord}
                    />
                  ) : (
                    <span style={{ fontSize: "12.5px", color: "var(--k-text-muted)", fontWeight: 700 }}>
                      Audio hidden — tap 🔊 to replay or 👁️ to reveal
                    </span>
                  )}
                </div>
                {isNpc && msg.audioUrl && (
                  <button
                    type="button"
                    className={styles.iconBtn}
                    style={{ width: "30px", height: "30px", flexShrink: 0 }}
                    onClick={() => playUrl(msg.audioUrl)}
                    aria-label="Replay audio"
                  >
                    <Volume2 size={14} />
                  </button>
                )}
              </div>
              {isNpc && msg.coachTip && (
                <div
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "var(--k-indigo)",
                    padding: "2px 8px",
                  }}
                >
                  💡 {msg.coachTip}
                </div>
              )}
            </div>
          );
        })}
        <div ref={feedEndRef} />
      </div>

      {errorMsg && (
        <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-accent)" }}>{errorMsg}</div>
      )}

      {/* Speak + Finish & Bank Controls */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "8px" }}>
        <button
          type="button"
          className={styles.primaryBtn}
          style={{
            padding: "13px 16px",
            fontSize: "14px",
            background:
              recState === "recording"
                ? "#059669"
                : recState === "thinking"
                  ? "#d97706"
                  : "var(--k-accent)",
          }}
          onClick={() => void handleToggleMic()}
          disabled={recState === "thinking"}
        >
          {recState === "recording" ? (
            <>
              <Square size={15} fill="currentColor" /> Tap to Send
            </>
          ) : recState === "thinking" ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Listening &amp; Replying…
            </>
          ) : (
            <>
              <Mic size={16} /> Speak in Japanese
            </>
          )}
        </button>

        <button
          type="button"
          className={questCleared ? styles.primaryBtn : styles.secondaryBtn}
          style={{
            padding: "0 14px",
            background: questCleared ? "var(--k-emerald)" : undefined,
          }}
          onClick={() => bankAndReset(true)}
          title="Finish & bank time to Shadowing"
        >
          <Check size={16} /> {questCleared ? "Finish" : "Bank"}
        </button>
      </div>
    </div>
  );
}
