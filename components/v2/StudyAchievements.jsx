"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, BookOpen, Check, Film, Lock, MessageCircle, Mic2, Sparkles, Trophy, Utensils, X } from "lucide-react";
import { fetchKaitenCloudSave } from "@/lib/kaitenCloudSync";
import { getKaitenReviewProgress } from "@/lib/kaitenProgress.mjs";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import {
  ARTICLE_TRACKING_SOURCE,
  STUDY_MILESTONES,
  YOUTUBE_TRACKING_SOURCES,
  summarizeStudyEvents,
  updateStudyMilestones,
} from "@/lib/studyAchievements.mjs";
import { supabase } from "@/lib/supabase";
import { getPendingTrackingEventsForMetric } from "@/lib/trackingEvents";
import styles from "./StudyAchievements.module.css";

const CATEGORIES = [
  { key: "listening", label: "Listening", unit: "hours", icon: AudioLines, color: "#e8aa38", titles: ["Good Listener", "Tuned In", "A World in Japanese"] },
  { key: "shadowing", label: "Shadowing", unit: "hours", icon: Mic2, color: "#e67e7b", titles: ["Echo", "In Rhythm", "Second Nature"] },
  { key: "kaiten", label: "Kaiten Kotoba", unit: "reviews", icon: Utensils, color: "#4bc8a5", titles: ["Counter Regular", "Steady Hands", "Kaiten Veteran"] },
  { key: "articles", label: "Daily Read", unit: "articles", icon: BookOpen, color: "#69b4ef", titles: ["Page Turner", "Daily Reader", "Hundred Stories"] },
  { key: "youtube", label: "YouTube", unit: "minutes", icon: Film, color: "#ec8b67", titles: ["On the Watchlist", "Screen Time", "Deep Dive"] },
  { key: "quests", label: "Conversations", unit: "quests", icon: MessageCircle, color: "#baa3f9", titles: ["First Conversation", "Getting Chatty", "Conversation Regular", "Quest Veteran"] },
];

const BADGES = CATEGORIES.flatMap((category) =>
  STUDY_MILESTONES[category.key].map((target, index) => ({
    ...category,
    id: `${category.key}-${target}`,
    name: category.titles[index],
    target,
    rank: index + 1,
  })),
);
const BADGES_BY_ID = new Map(BADGES.map((badge) => [badge.id, badge]));

async function loadStudyEvents(userId, signal) {
  const events = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("tracking_events")
      .select("metric, source, unit, amount, note, client_event_id")
      .eq("user_id", userId)
      .in("source", [ARTICLE_TRACKING_SOURCE, ...YOUTUBE_TRACKING_SOURCES])
      .order("id")
      .range(from, from + pageSize - 1)
      .abortSignal(signal);
    if (error) throw error;
    events.push(...data);
    if (data.length < pageSize) break;
  }
  return summarizeStudyEvents([
    ...events,
    ...getPendingTrackingEventsForMetric("listening", userId),
    ...getPendingTrackingEventsForMetric("reading", userId),
  ]);
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export default function StudyAchievements({ userId, totals, totalsReady, quests, refreshToken, open, onOpen, onClose }) {
  const [events, setEvents] = useState(null);
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [kaiten, setKaiten] = useState(null);
  const [initialQuests, setInitialQuests] = useState(null);
  const [earnedIds, setEarnedIds] = useState([]);
  const [announcedIds, setAnnouncedIds] = useState([]);
  const dialogRef = useRef(null);
  const questCount = initialQuests && new Set([...initialQuests, ...quests]).size;
  const storageKey = `kotonoha_study_achievements_v1:${userId}`;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadStudyEvents(userId, controller.signal).then((progress) => {
        if (controller.signal.aborted) return;
        setEvents(progress);
        setEventsUnavailable(false);
      }).catch(() => {
        if (!controller.signal.aborted) setEventsUnavailable(true);
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [refreshToken, userId]);

  useEffect(() => {
    let active = true;
    const localSave = () => readLocalJson(`kotonoha_sushi_rpg_v2:${userId || "local"}`, null);
    const updateKaiten = (event) => {
      if (event.detail?.userId === userId) setKaiten(event.detail.reviews);
    };
    const updateFromCloud = (event) => {
      const row = event.detail;
      if (!row?.save_data || (row.user_id && row.user_id !== userId)) return;
      setKaiten(Math.max(
        getKaitenReviewProgress(localSave()).reviews,
        getKaitenReviewProgress({ ...row.save_data, totalServed: Math.max(row.total_served || 0, row.save_data.totalServed || 0) }).reviews,
      ));
    };
    window.addEventListener("kotonoha:kaiten-reviews", updateKaiten);
    window.addEventListener("kotonoha:cloud-save-updated", updateFromCloud);
    fetchKaitenCloudSave(userId).then(({ save }) => {
      if (!active) return;
      setKaiten(Math.max(getKaitenReviewProgress(localSave()).reviews, getKaitenReviewProgress(save).reviews));
      setInitialQuests(Array.isArray(save?.kotonohaProfile?.clearedVoiceQuests) ? save.kotonohaProfile.clearedVoiceQuests : []);
    });
    return () => {
      active = false;
      window.removeEventListener("kotonoha:kaiten-reviews", updateKaiten);
      window.removeEventListener("kotonoha:cloud-save-updated", updateFromCloud);
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const frame = window.requestAnimationFrame(() => {
      const previous = readLocalJson(storageKey, {}) || {};
      const { earned, initialized, newlyEarned } = updateStudyMilestones(previous, {
        listening: totalsReady ? totals.listening : null,
        shadowing: totalsReady ? totals.shadowing : null,
        kaiten,
        articles: events?.articles,
        youtube: events?.youtube,
        quests: questCount,
      });
      if (earned.length !== previous.earned?.length || initialized.length !== previous.initialized?.length) {
        writeLocalJson(storageKey, { earned, initialized });
      }
      setEarnedIds((current) => current.length === earned.length && current.every((id, index) => earned[index] === id) ? current : earned);
      if (newlyEarned.length) setAnnouncedIds((current) => [...new Set([...current, ...newlyEarned])]);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [events, kaiten, questCount, storageKey, totals.listening, totals.shadowing, totalsReady, userId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!announcedIds.length) return;
    const timer = window.setTimeout(() => setAnnouncedIds([]), 8500);
    return () => window.clearTimeout(timer);
  }, [announcedIds]);

  const values = {
    listening: totalsReady ? totals.listening : null,
    shadowing: totalsReady ? totals.shadowing : null,
    kaiten,
    articles: events?.articles,
    youtube: events?.youtube,
    quests: questCount,
  };
  const earned = new Set(earnedIds);
  const latest = BADGES_BY_ID.get(announcedIds.at(-1));

  return (
    <>
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="study-achievements-title"
        onClose={onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className={styles.collection}>
          <header className={styles.header}>
            <div className={styles.headerIcon}><Trophy size={23} aria-hidden="true" /></div>
            <div>
              <h2 id="study-achievements-title">Study achievements</h2>
              <p>{BADGES.filter((badge) => earned.has(badge.id)).length} of {BADGES.length} unlocked</p>
            </div>
            <button type="button" className={styles.close} aria-label="Close achievements" onClick={onClose}><X size={19} /></button>
          </header>
          <div className={styles.categories}>
            {CATEGORIES.map((category) => {
              const count = values[category.key];
              const badges = BADGES.filter((badge) => badge.key === category.key);
              const next = badges.find((badge) => !earned.has(badge.id));
              return (
                <section key={category.key} style={{ "--medal-color": category.color }}>
                  <div className={styles.categoryHeader}>
                    <h3>{category.label}</h3>
                    <span>{Number.isFinite(count)
                      ? `${numberFormat.format(count)}${next ? ` / ${numberFormat.format(next.target)}` : ""} ${category.unit}`
                      : eventsUnavailable && ["articles", "youtube"].includes(category.key) ? "Unavailable" : "Loading…"}</span>
                  </div>
                  {next && Number.isFinite(count) && (
                    <progress className={styles.progress} max={next.target} value={Math.min(count, next.target)} aria-label={`Progress toward ${next.name}`} />
                  )}
                  <div className={styles.badges} style={{ gridTemplateColumns: `repeat(${badges.length}, minmax(0, 1fr))` }}>
                    {badges.map((badge) => (
                      <div key={badge.id} className={styles.badgeCard} data-earned={earned.has(badge.id)}>
                        <Medal badge={badge} unlocked={earned.has(badge.id)} />
                        <strong>{badge.name}</strong>
                        <span>{numberFormat.format(badge.target)} {badge.target === 1 ? "quest" : badge.unit}</span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </dialog>
      {latest && (
        <aside className={styles.announcement} style={{ "--medal-color": latest.color }}>
          <button type="button" className={styles.announcementLink} onClick={() => { setAnnouncedIds([]); onOpen(); }}>
            <Medal badge={latest} unlocked compact />
            <span role="status">
              <span className={styles.unlocked}>{announcedIds.length > 1 ? `${announcedIds.length} achievements unlocked` : "Achievement unlocked"}</span>
              <strong>{latest.name}</strong>
              <span>{numberFormat.format(latest.target)} {latest.target === 1 ? "quest" : latest.unit} · {latest.label}</span>
            </span>
          </button>
          <button type="button" className={styles.close} aria-label="Dismiss achievement" onClick={() => setAnnouncedIds([])}><X size={17} /></button>
        </aside>
      )}
    </>
  );
}

function Medal({ badge, unlocked, compact = false }) {
  const Icon = badge.icon;
  return (
    <div className={styles.medal} data-earned={unlocked} data-rank={badge.rank} data-compact={compact}>
      <span className={styles.medalFace} aria-hidden="true"><Icon size={compact ? 19 : 24} strokeWidth={1.65} /></span>
      <Sparkles className={styles.medalGlint} size={12} aria-hidden="true" />
      <span className={styles.medalStatus} aria-label={unlocked ? "Unlocked" : "Locked"} role="img">
        {unlocked ? <Check size={10} /> : <Lock size={10} />}
      </span>
    </div>
  );
}
