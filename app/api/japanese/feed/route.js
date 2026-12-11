import { NextResponse } from "next/server";
import { DEFAULT_FEED_ACCOUNTS } from "@/data/japaneseFeedDefaults";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JP_CHAR_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/;
const URL_RE = /https?:\/\/[^\s<>()]+/g;

function decodeHtmlEntities(str = "") {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)));
}

function stripHtmlPreserveBreaks(html = "") {
  const withBreaks = String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withBreaks)
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanPostText(raw = "", hasLinkCard = false) {
  let text = String(raw || "").trim();
  if (hasLinkCard) {
    // Trim bare trailing URLs when an external card preview already displays the link cleanly
    text = text.replace(/\s*https?:\/\/\S+\s*$/g, "").trim();
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function estimateJapaneseWords(text = "") {
  const clean = String(text || "")
    .replace(URL_RE, "")
    .replace(/[#@][\w.-]+/g, "")
    .replace(/\s+/g, "");
  if (!clean) return 0;
  // Standard Japanese reading estimate (~2.1 chars per word, minimum 4 words for a short post)
  return Math.max(4, Math.round(clean.length / 2.1));
}

function hasEnoughJapanese(text = "") {
  const clean = String(text || "").replace(URL_RE, "").trim();
  if (clean.length < 6) return false;
  const jpMatches = clean.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/g) || [];
  return jpMatches.length >= 4 && JP_CHAR_RE.test(clean);
}

function extractBskyEmbed(embed) {
  const media = [];
  let linkCard = null;
  let quote = null;

  if (!embed || typeof embed !== "object") {
    return { media, linkCard, quote };
  }

  const parseMediaBlock = (m) => {
    if (!m || typeof m !== "object") return;
    const t = String(m.$type || "");
    if (t.includes("embed.images") && Array.isArray(m.images)) {
      for (const img of m.images.slice(0, 4)) {
        if (img?.fullsize || img?.thumb) {
          media.push({
            type: "image",
            url: img.fullsize || img.thumb,
            thumb: img.thumb || img.fullsize,
            alt: String(img.alt || ""),
            aspectRatio: img.aspectRatio || null,
          });
        }
      }
    } else if (t.includes("embed.video") && (m.playlist || m.thumbnail)) {
      media.push({
        type: "video",
        url: m.playlist || "",
        thumb: m.thumbnail || "",
        isHls: Boolean(m.playlist && m.playlist.includes(".m3u8")),
        alt: String(m.alt || ""),
        aspectRatio: m.aspectRatio || null,
      });
    } else if (t.includes("embed.external") && m.external?.uri) {
      linkCard = {
        uri: String(m.external.uri),
        title: String(m.external.title || "").trim(),
        description: String(m.external.description || "").trim(),
        thumb: String(m.external.thumb || ""),
      };
    }
  };

  const type = String(embed.$type || "");
  if (type.includes("recordWithMedia")) {
    parseMediaBlock(embed.media);
    const rec = embed.record?.record;
    if (rec?.value?.text && rec?.author) {
      quote = {
        authorName: String(rec.author.displayName || rec.author.handle || ""),
        handle: String(rec.author.handle || ""),
        text: String(rec.value.text || "").trim(),
      };
    }
  } else if (type.includes("embed.record")) {
    const rec = embed.record;
    if (rec?.value?.text && rec?.author) {
      quote = {
        authorName: String(rec.author.displayName || rec.author.handle || ""),
        handle: String(rec.author.handle || ""),
        text: String(rec.value.text || "").trim(),
      };
    }
  } else {
    parseMediaBlock(embed);
  }

  return { media, linkCard, quote };
}

function buildBskyPostUrl(handle, uri = "") {
  const rkey = String(uri || "").split("/").pop() || "";
  if (!handle || !rkey) return "https://bsky.app";
  return `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(rkey)}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 3400) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBlueskyAccountPosts(handle, { limit = 6, cursor = "", mediaOnly = false } = {}) {
  const cleanHandle = String(handle || "").trim().replace(/^@/, "");
  if (!cleanHandle) return { posts: [], nextCursor: "" };

  const filter = mediaOnly ? "posts_with_media" : "posts_no_replies";
  const params = new URLSearchParams({
    actor: cleanHandle,
    limit: String(limit),
    filter,
  });
  if (cursor) params.set("cursor", cursor);

  try {
    const res = await fetchWithTimeout(
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?${params.toString()}`,
      { headers: { Accept: "application/json" } },
      3400,
    );
    if (!res.ok) return { posts: [], nextCursor: "" };
    const data = await res.json();
    const feed = Array.isArray(data?.feed) ? data.feed : [];
    const posts = [];

    for (const item of feed) {
      const post = item?.post;
      const record = post?.record;
      if (!post || !record) continue;

      // Skip reposts of unrelated English/spam if author is reposting something non-Japanese
      const labels = Array.isArray(post.labels) ? post.labels : [];
      if (labels.some((l) => ["porn", "sexual", "nudity", "gore"].includes(String(l?.val || "").toLowerCase()))) {
        continue;
      }

      const { media, linkCard, quote } = extractBskyEmbed(post.embed);
      const text = cleanPostText(record.text || "", Boolean(linkCard));
      if (!hasEnoughJapanese(text)) continue;
      if (mediaOnly && media.length === 0) continue;

      const authorHandle = String(post.author?.handle || cleanHandle);
      posts.push({
        id: `bsky_${post.cid || post.uri}`,
        source: "bluesky",
        sourceLabel: "Bluesky",
        author: {
          name: String(post.author?.displayName || authorHandle),
          handle: authorHandle,
          avatar: String(post.author?.avatar || ""),
          url: `https://bsky.app/profile/${encodeURIComponent(authorHandle)}`,
        },
        text,
        wordCount: estimateJapaneseWords(text),
        createdAt: String(record.createdAt || post.indexedAt || new Date().toISOString()),
        url: buildBskyPostUrl(authorHandle, post.uri),
        metrics: {
          likes: Number(post.likeCount || 0),
          reposts: Number(post.repostCount || 0),
          replies: Number(post.replyCount || 0),
        },
        media,
        linkCard,
        quote,
      });
    }

    return { posts, nextCursor: String(data?.cursor || "") };
  } catch {
    return { posts: [], nextCursor: "" };
  }
}

async function fetchMstdnJpPosts({ limit = 26, maxId = "", mediaOnly = false } = {}) {
  const params = new URLSearchParams({
    local: "true",
    limit: String(limit),
  });
  if (mediaOnly) params.set("only_media", "true");
  if (maxId) params.set("max_id", maxId);

  try {
    const res = await fetchWithTimeout(
      `https://mstdn.jp/api/v1/timelines/public?${params.toString()}`,
      { headers: { Accept: "application/json" } },
      3400,
    );
    if (!res.ok) return { posts: [], nextMaxId: "" };
    const list = await res.json();
    if (!Array.isArray(list)) return { posts: [], nextMaxId: "" };

    const posts = [];
    let lastId = "";

    for (const item of list) {
      if (!item?.id) continue;
      lastId = String(item.id);
      if (item.reblog || item.sensitive || item.spoiler_text || item.in_reply_to_id) continue;
      if (item.account?.bot) continue;

      const text = stripHtmlPreserveBreaks(item.content || "");
      if (!hasEnoughJapanese(text)) continue;
      // Filter out overly noisy auto-diagnosis spam with tons of hashtags
      const hashCount = (text.match(/[#＃]/g) || []).length;
      if (hashCount >= 5) continue;

      const media = [];
      for (const att of Array.isArray(item.media_attachments) ? item.media_attachments.slice(0, 4) : []) {
        const t = String(att?.type || "");
        if (t === "image" && (att.url || att.preview_url)) {
          media.push({
            type: "image",
            url: att.url || att.preview_url,
            thumb: att.preview_url || att.url,
            alt: String(att.description || ""),
            aspectRatio: att.meta?.original?.width && att.meta?.original?.height
              ? { width: att.meta.original.width, height: att.meta.original.height }
              : null,
          });
        } else if ((t === "video" || t === "gifv") && att.url) {
          media.push({
            type: t === "gifv" ? "gifv" : "video",
            url: att.url,
            thumb: att.preview_url || "",
            isHls: false,
            alt: String(att.description || ""),
            aspectRatio: att.meta?.original?.width && att.meta?.original?.height
              ? { width: att.meta.original.width, height: att.meta.original.height }
              : null,
          });
        }
      }
      if (mediaOnly && media.length === 0) continue;

      const acct = String(item.account?.acct || item.account?.username || "");
      const handle = acct.includes("@") ? acct : `${acct}@mstdn.jp`;

      posts.push({
        id: `mstdn_${item.id}`,
        source: "mstdn",
        sourceLabel: "mstdn.jp",
        author: {
          name: String(item.account?.display_name || item.account?.username || "ユーザー").replace(/:[a-zA-Z0-9_]+:/g, "").trim() || acct,
          handle,
          avatar: String(item.account?.avatar_static || item.account?.avatar || ""),
          url: String(item.account?.url || "https://mstdn.jp"),
        },
        text,
        wordCount: estimateJapaneseWords(text),
        createdAt: String(item.created_at || new Date().toISOString()),
        url: String(item.url || "https://mstdn.jp"),
        metrics: {
          likes: Number(item.favourites_count || 0),
          reposts: Number(item.reblogs_count || 0),
          replies: Number(item.replies_count || 0),
        },
        media,
        linkCard: null,
        quote: null,
      });
    }

    return { posts, nextMaxId: lastId };
  } catch {
    return { posts: [], nextMaxId: "" };
  }
}

async function fetchMisskeyPosts({ limit = 22, untilId = "", mediaOnly = false } = {}) {
  try {
    const payload = {
      limit,
      withRenotes: false,
      withReplies: false,
      withFiles: mediaOnly,
    };
    if (untilId) payload.untilId = untilId;

    const res = await fetchWithTimeout(
      "https://misskey.io/api/notes/local-timeline",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      },
      3400,
    );
    if (!res.ok) return { posts: [], nextUntilId: "" };
    const list = await res.json();
    if (!Array.isArray(list)) return { posts: [], nextUntilId: "" };

    const posts = [];
    let lastId = "";

    for (const note of list) {
      if (!note?.id) continue;
      lastId = String(note.id);
      if (note.cw || note.replyId || note.renoteId) continue;
      if (note.user?.isBot) continue;

      const text = String(note.text || "")
        .replace(/:[a-zA-Z0-9_+-]+:/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      if (!hasEnoughJapanese(text)) continue;

      const files = Array.isArray(note.files) ? note.files : [];
      if (files.some((f) => f?.isSensitive)) continue;

      const media = [];
      for (const f of files.slice(0, 4)) {
        const mime = String(f?.type || "").toLowerCase();
        if (mime.startsWith("image/") && (f.url || f.thumbnailUrl)) {
          media.push({
            type: "image",
            url: f.url || f.thumbnailUrl,
            thumb: f.thumbnailUrl || f.url,
            alt: String(f.comment || ""),
            aspectRatio: f.properties?.width && f.properties?.height
              ? { width: f.properties.width, height: f.properties.height }
              : null,
          });
        } else if (mime.startsWith("video/") && f.url) {
          media.push({
            type: "video",
            url: f.url,
            thumb: f.thumbnailUrl || "",
            isHls: false,
            alt: String(f.comment || ""),
            aspectRatio: f.properties?.width && f.properties?.height
              ? { width: f.properties.width, height: f.properties.height }
              : null,
          });
        }
      }
      if (mediaOnly && media.length === 0) continue;

      const username = String(note.user?.username || "user");
      posts.push({
        id: `misskey_${note.id}`,
        source: "misskey",
        sourceLabel: "Misskey.io",
        author: {
          name: String(note.user?.name || username).replace(/:[a-zA-Z0-9_+-]+:/g, "").trim() || username,
          handle: `${username}@misskey.io`,
          avatar: String(note.user?.avatarUrl || ""),
          url: `https://misskey.io/@${encodeURIComponent(username)}`,
        },
        text,
        wordCount: estimateJapaneseWords(text),
        createdAt: String(note.createdAt || new Date().toISOString()),
        url: `https://misskey.io/notes/${encodeURIComponent(note.id)}`,
        metrics: {
          likes: Number(note.reactionCount || 0),
          reposts: Number(note.renoteCount || 0),
          replies: Number(note.repliesCount || 0),
        },
        media,
        linkCard: null,
        quote: null,
      });
    }

    return { posts, nextUntilId: lastId };
  } catch {
    return { posts: [], nextUntilId: "" };
  }
}

function interleaveBalanced(bskyPosts, livePosts) {
  const sortedBsky = [...bskyPosts].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const sortedLive = [...livePosts].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!sortedBsky.length) return sortedLive;
  if (!sortedLive.length) return sortedBsky;

  // Blend ~2 curated Bluesky posts per 1 live everyday Japanese post so the feed feels rich, varied & authentic
  const out = [];
  let bi = 0;
  let li = 0;
  while (bi < sortedBsky.length || li < sortedLive.length) {
    if (bi < sortedBsky.length) out.push(sortedBsky[bi++]);
    if (bi < sortedBsky.length) out.push(sortedBsky[bi++]);
    if (li < sortedLive.length) out.push(sortedLive[li++]);
  }
  return out;
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const tab = ["for_you", "following", "daily", "media"].includes(body?.tab) ? body.tab : "for_you";
    const includeLiveJp = body?.includeLiveJp !== false;
    const rawAccounts = Array.isArray(body?.accounts) && body.accounts.length > 0
      ? body.accounts
      : DEFAULT_FEED_ACCOUNTS.map((a) => a.handle);
    const handles = rawAccounts
      .map((a) => (typeof a === "string" ? a : a?.handle))
      .map((h) => String(h || "").trim().replace(/^@/, ""))
      .filter(Boolean)
      .slice(0, 14);

    const cursors = body?.cursors && typeof body.cursors === "object" ? body.cursors : {};
    const bskyCursors = cursors?.bsky && typeof cursors.bsky === "object" ? cursors.bsky : {};
    const mediaOnly = tab === "media";

    const wantBsky = tab === "for_you" || tab === "following" || tab === "media";
    const wantLive = tab === "daily" || ((tab === "for_you" || tab === "media") && includeLiveJp);

    const bskyPerAccount = tab === "following" ? 8 : mediaOnly ? 6 : 4;

    const [bskyResults, mstdnResult, misskeyResult] = await Promise.all([
      wantBsky
        ? Promise.all(
            handles.map((handle) =>
              fetchBlueskyAccountPosts(handle, {
                limit: bskyPerAccount,
                cursor: String(bskyCursors[handle] || ""),
                mediaOnly,
              }).then((r) => ({ handle, ...r })),
            ),
          )
        : Promise.resolve([]),
      wantLive
        ? fetchMstdnJpPosts({
            limit: tab === "daily" ? 28 : 18,
            maxId: String(cursors?.mstdnMaxId || ""),
            mediaOnly,
          })
        : Promise.resolve({ posts: [], nextMaxId: "" }),
      wantLive
        ? fetchMisskeyPosts({
            limit: tab === "daily" ? 22 : 14,
            untilId: String(cursors?.misskeyUntilId || ""),
            mediaOnly,
          })
        : Promise.resolve({ posts: [], nextUntilId: "" }),
    ]);

    const nextBskyCursors = { ...bskyCursors };
    const bskyPosts = [];
    for (const res of bskyResults) {
      if (res.nextCursor) nextBskyCursors[res.handle] = res.nextCursor;
      bskyPosts.push(...res.posts);
    }

    const livePosts = [...mstdnResult.posts, ...misskeyResult.posts];

    let combined = [];
    if (tab === "following") {
      combined = bskyPosts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    } else if (tab === "daily") {
      combined = livePosts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    } else {
      combined = interleaveBalanced(bskyPosts, livePosts);
    }

    // Deduplicate by id and text fingerprint
    const seen = new Set();
    const deduped = [];
    for (const p of combined) {
      const fp = `${p.id}|${p.text.slice(0, 40)}`;
      if (seen.has(p.id) || seen.has(fp)) continue;
      seen.add(p.id);
      seen.add(fp);
      deduped.push(p);
    }

    return NextResponse.json({
      posts: deduped.slice(0, 36),
      cursors: {
        bsky: nextBskyCursors,
        mstdnMaxId: mstdnResult.nextMaxId || cursors?.mstdnMaxId || "",
        misskeyUntilId: misskeyResult.nextUntilId || cursors?.misskeyUntilId || "",
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[JapaneseFeed API] error:", err);
    return NextResponse.json({ error: "Failed to load Japanese feed." }, { status: 500 });
  }
}
