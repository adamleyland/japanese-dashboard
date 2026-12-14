"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, BookOpen, Check, ChevronRight, Clock, Film, Gamepad2, Lock, MessageCircle, Mic2, PenLine, Sparkles, Trophy, Utensils, X } from "lucide-react";
import { fetchKaitenCloudSave } from "@/lib/kaitenCloudSync";
import { getKaitenReviewProgress } from "@/lib/kaitenProgress.mjs";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import {
  ARTICLE_TRACKING_SOURCE,
  DICTATED_RETELL_TRACKING_SOURCE,
  RETELL_TRACKING_SOURCE,
  STUDY_CHALLENGES,
  STUDY_MILESTONES,
  YOUTUBE_TRACKING_SOURCES,
  getStudyChallengeProgress,
  summarizeStudyEvents,
  updateStudyMilestones,
} from "@/lib/studyAchievements.mjs";
import { supabase } from "@/lib/supabase";
import { getPendingTrackingEventsForMetric } from "@/lib/trackingEvents";
import styles from "./StudyAchievements.module.css";

const CATEGORIES = [
  { key: "immersion", label: "Overall immersion", unit: "hours", icon: Clock, color: "#f3be51", titles: { 1: "First Hour", 100: "A Hundred Hours", 1000: "The Long Game", 5000: "Halfway to Ten", 10000: "Ten Thousand Hours" } },
  { key: "retell", label: "Retell", unit: "retells", icon: BookOpen, color: "#81cdd5", titles: { 1: "In Your Own Words", 50: "Storyteller", 365: "A Story for Every Day", 1000: "Master Storyteller" } },
  { key: "listening", label: "Listening", unit: "hours", icon: AudioLines, color: "#e8aa38", titles: { 100: "Good Listener", 500: "Tuned In", 1500: "A World in Japanese" } },
  { key: "shadowing", label: "Shadowing", unit: "hours", icon: Mic2, color: "#e67e7b", titles: { 10: "Echo", 50: "In Rhythm", 100: "Second Nature" } },
  { key: "gaming", label: "Gaming", unit: "hours", icon: Gamepad2, color: "#ac8aed", titles: { 1: "New Game", 100: "New Game Plus", 1000: "One More Quest" } },
  { key: "kaiten", label: "Kaiten Kotoba", unit: "reviews", icon: Utensils, color: "#4bc8a5", titles: { 500: "Counter Regular", 2500: "Steady Hands", 10000: "Kaiten Veteran" } },
  { key: "articles", label: "Daily Read", unit: "articles", icon: BookOpen, color: "#69b4ef", titles: { 10: "Page Turner", 50: "Daily Reader", 100: "Hundred Stories" } },
  { key: "youtube", label: "YouTube", unit: "minutes", icon: Film, color: "#ec8b67", titles: { 600: "On the Watchlist", 3000: "Screen Time", 10000: "Deep Dive" } },
  { key: "quests", label: "Conversations", unit: "quests", icon: MessageCircle, color: "#baa3f9", titles: { 1: "First Conversation", 5: "Getting Chatty", 10: "Conversation Regular", 20: "Quest Veteran" } },
  { key: "dictated", label: "Dictated retells", unit: "retells", icon: Mic2, color: "#72cfb6", titles: { 1: "Mic Check", 50: "Off Script", 365: "The Oral Tradition" } },
  { key: "reading", label: "Reading", unit: "words", icon: BookOpen, color: "#70a3f6", titles: { 10000: "One More Page", 1000000: "Million-Word Reader", 10000000: "Library Regular" } },
  { key: "writing", label: "Writing", unit: "words", icon: PenLine, color: "#78c99a", titles: { 100: "First Draft", 10000: "Writer's Desk", 1000000: "A Million Words of Your Own" } },
  { key: "challenges", label: "Special challenges", icon: Sparkles, color: "#f2ab79" },
];

const CATEGORIES_BY_KEY = new Map(CATEGORIES.map((category) => [category.key, category]));
const BADGES = CATEGORIES.flatMap((category) =>
  category.key === "challenges"
    ? STUDY_CHALLENGES.map((challenge) => ({ ...category, ...challenge, rank: 4 }))
    : STUDY_MILESTONES[category.key].map((target, index, levels) => ({
        ...category,
        id: `${category.key}-${target}`,
        name: category.titles[target] || `${category.label} ${index + 1}`,
        target,
        rank: 1 + Math.floor(index * 4 / levels.length),
      })),
);
const BADGES_BY_ID = new Map(BADGES.map((badge) => [badge.id, badge]));
const BADGES_BY_TRACK = new Map(CATEGORIES.map(({ key }) => [key, BADGES.filter((badge) => badge.key === key)]));
const EVENT_TRACKS = new Set(["articles", "youtube", "retell", "dictated"]);

async function loadStudyEvents(userId, signal) {
  const events = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("tracking_events")
      .select("metric, source, unit, amount, note, client_event_id")
      .eq("user_id", userId)
      .in("source", [ARTICLE_TRACKING_SOURCE, ...YOUTUBE_TRACKING_SOURCES, RETELL_TRACKING_SOURCE, DICTATED_RETELL_TRACKING_SOURCE])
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
    ...getPendingTrackingEventsForMetric("writing", userId),
  ]);
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export default function StudyAchievements({
  userId, totals, totalsReady, gamingHours, immersionHours, readingWords,
  quests, refreshToken, open, onOpen, onClose,
}) {
  const [events, setEvents] = useState(null);
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [kaiten, setKaiten] = useState(null);
  const [initialQuests, setInitialQuests] = useState(null);
  const [earnedIds, setEarnedIds] = useState([]);
  const [announcedIds, setAnnouncedIds] = useState([]);
  const [track, setTrack] = useState("overview");
  const dialogRef = useRef(null);
  const bodyRef = useRef(null);
  const questCount = initialQuests && new Set([...initialQuests, ...quests]).size;
  const storageKey = `kotonoha_study_achievements_v1:${userId}`;
  const values = useMemo(() => ({
    immersion: totalsReady ? immersionHours : null,
    listening: totalsReady ? totals.listening : null,
    shadowing: totalsReady ? totals.shadowing : null,
    gaming: totalsReady ? gamingHours : null,
    reading: readingWords,
    writing: totalsReady ? totals.writing : null,
    kaiten,
    articles: events?.articles,
    youtube: events?.youtube,
    retell: events?.retell,
    dictated: events?.dictated,
    quests: questCount,
  }), [events, gamingHours, immersionHours, kaiten, questCount, readingWords, totals, totalsReady]);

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
      const { version, earned, initialized, newlyEarned } = updateStudyMilestones(previous, values);
      if (version !== previous.version || earned.length !== previous.earned?.length || initialized.length !== previous.initialized?.length) {
        writeLocalJson(storageKey, { version, earned, initialized });
      }
      setEarnedIds((current) => current.length === earned.length && current.every((id, index) => earned[index] === id) ? current : earned);
      if (newlyEarned.length) setAnnouncedIds((current) => [...new Set([...current, ...newlyEarned])]);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [storageKey, userId, values]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [track]);

  useEffect(() => {
    if (!announcedIds.length) return;
    const timer = window.setTimeout(() => setAnnouncedIds([]), 8500);
    return () => window.clearTimeout(timer);
  }, [announcedIds]);

  const earned = new Set(earnedIds);
  const latest = BADGES_BY_ID.get(announcedIds.at(-1));
  const category = CATEGORIES_BY_KEY.get(track);
  const selectedBadges = BADGES_BY_TRACK.get(track) || [];
  const next = selectedBadges.find((badge) => !earned.has(badge.id));
  const trackValue = values[track];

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
          <div className={styles.toolbar}>
            <select className={styles.trackSelect} aria-label="Achievement track" value={track} onChange={(event) => setTrack(event.target.value)}>
              <option value="overview">All tracks</option>
              {CATEGORIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
          <div className={styles.categories} ref={bodyRef}>
            {category ? (
              <section style={{ "--medal-color": category.color }}>
                {category.unit && (
                  <>
                    <div className={styles.categoryHeader}>
                      <h3>{category.label}</h3>
                      <span>{Number.isFinite(trackValue)
                        ? `${numberFormat.format(trackValue)} ${unitFor(trackValue, category.unit)}${next ? ` · Next at ${numberFormat.format(next.target)}` : ""}`
                        : eventsUnavailable && EVENT_TRACKS.has(track) ? "Unavailable" : "Loading…"}</span>
                    </div>
                    {next && Number.isFinite(trackValue) && (
                      <progress className={styles.progress} max={next.target} value={Math.min(trackValue, next.target)} aria-label={`Progress toward ${next.name}`} />
                    )}
                  </>
                )}
                {(track === "retell" || track === "dictated") && (
                  <p className={styles.trackNote}>Retells saved with dedicated tracking count here. Earlier retells are included in Writing.</p>
                )}
                <div className={category.unit ? styles.badges : styles.challengeGrid}>
                  {selectedBadges.map((badge) => (
                    <div key={badge.id} className={styles.badgeCard} data-earned={earned.has(badge.id)}>
                      <Medal badge={badge} unlocked={earned.has(badge.id)} />
                      <strong>{badge.name}</strong>
                      {badge.requirements ? (
                        <ul className={styles.requirements}>
                          {Object.entries(badge.requirements).map(([key, threshold]) => {
                            const goal = CATEGORIES_BY_KEY.get(key);
                            const met = Number.isFinite(values[key]) && values[key] >= threshold;
                            return (
                              <li key={key} data-met={met}>
                                {met ? <Check size={12} aria-label="Met" /> : <Lock size={12} aria-label="Still to reach" />}
                                <span>{goal.label} · {numberFormat.format(threshold)} {unitFor(threshold, goal.unit)}</span>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <span>{numberFormat.format(badge.target)} {unitFor(badge.target, badge.unit)}</span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <div className={styles.overview}>
                {CATEGORIES.map((item) => {
                  const badges = BADGES_BY_TRACK.get(item.key);
                  const unlocked = badges.filter((badge) => earned.has(badge.id));
                  const preview = unlocked.at(-1) || badges[0];
                  const nextTarget = badges.find((badge) => !earned.has(badge.id));
                  return (
                    <button key={item.key} type="button" className={styles.trackCard} style={{ "--medal-color": item.color }} onClick={() => setTrack(item.key)}>
                      <Medal badge={preview} unlocked={unlocked.length > 0} compact />
                      <span>
                        <strong>{item.label}</strong>
                        <span>{unlocked.length} / {badges.length} unlocked</span>
                        {nextTarget?.target && (
                          <span>Next · {numberFormat.format(nextTarget.target)} {unitFor(nextTarget.target, item.unit)}</span>
                        )}
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </dialog>
      {latest && (
        <aside className={styles.announcement} style={{ "--medal-color": latest.color }}>
          <button type="button" className={styles.announcementLink} onClick={() => { setTrack(latest.key); setAnnouncedIds([]); onOpen(); }}>
            <Medal badge={latest} unlocked compact />
            <span role="status">
              <span className={styles.unlocked}>{announcedIds.length > 1 ? `${announcedIds.length} achievements unlocked` : "Achievement unlocked"}</span>
              <strong>{latest.name}</strong>
              <span>{latest.target ? `${numberFormat.format(latest.target)} ${unitFor(latest.target, latest.unit)} · ` : ""}{latest.label}</span>
            </span>
          </button>
          <button type="button" className={styles.close} aria-label="Dismiss achievement" onClick={() => setAnnouncedIds([])}><X size={17} /></button>
        </aside>
      )}
    </>
  );
}

function unitFor(value, unit) {
  return value === 1 ? unit.slice(0, -1) : unit;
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
