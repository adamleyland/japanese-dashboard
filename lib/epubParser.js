import JSZip from "jszip";

const MAX_PARAGRAPHS_PER_CHAPTER = 400;
const TARGET_CHUNK_CHARS = 12000;

function decodeHtmlEntities(str = "") {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractParagraphsFromXhtml(xhtml = "") {
  // Remove scripts, styles, head, and ruby furigana (<rt>...</rt> and <rp>...</rp>) so kanji stays clean!
  let body = String(xhtml || "");
  const bodyMatch = body.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) body = bodyMatch[1];

  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<rt[\s\S]*?<\/rt>/gi, "")
    .replace(/<rp[\s\S]*?<\/rp>/gi, "");

  // Extract heading as optional chapter title
  const headingMatch = body.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
  const heading = headingMatch
    ? decodeHtmlEntities(headingMatch[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()
    : "";

  // Turn block boundaries into newlines
  const textWithBreaks = body
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|section|article|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const paragraphs = decodeHtmlEntities(textWithBreaks)
    .split(/\n+/)
    .map((line) => line.replace(/^[\u3000\s]+|[\u3000\s]+$/g, ""))
    .filter((line) => line.length > 0 && /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fafA-Za-z0-9]/.test(line));

  return { heading, paragraphs };
}

function resolveRelativePath(basePath = "", relPath = "") {
  const cleanRel = String(relPath || "").split("#")[0].replace(/^\/+/, "");
  const baseDir = basePath.includes("/") ? basePath.slice(0, basePath.lastIndexOf("/") + 1) : "";
  const combined = (baseDir + cleanRel).split("/");
  const stack = [];
  for (const part of combined) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function splitLongChapter(title, paragraphs) {
  const totalChars = paragraphs.reduce((sum, p) => sum + p.replace(/\s+/g, "").length, 0);
  if (totalChars <= TARGET_CHUNK_CHARS && paragraphs.length <= MAX_PARAGRAPHS_PER_CHAPTER) {
    return [{ title, paragraphs, charCount: totalChars }];
  }

  const chunks = [];
  let cur = [];
  let curChars = 0;
  for (const p of paragraphs) {
    const len = p.replace(/\s+/g, "").length;
    if (cur.length > 0 && (curChars + len > TARGET_CHUNK_CHARS || cur.length >= MAX_PARAGRAPHS_PER_CHAPTER)) {
      chunks.push({ title: `${title} (${chunks.length + 1})`, paragraphs: cur, charCount: curChars });
      cur = [p];
      curChars = len;
    } else {
      cur.push(p);
      curChars += len;
    }
  }
  if (cur.length) {
    chunks.push({
      title: chunks.length > 0 ? `${title} (${chunks.length + 1})` : title,
      paragraphs: cur,
      charCount: curChars,
    });
  }
  return chunks;
}

async function compressCoverBytes(bytes, mediaType) {
  if (!bytes?.byteLength) return null;
  if (typeof window !== "undefined" && typeof document !== "undefined" && typeof Blob !== "undefined") {
    try {
      const blob = new Blob([bytes], { type: mediaType || "image/jpeg" });
      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = url;
        });
        const maxW = 360;
        const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          if (dataUrl && dataUrl.length <= 220 * 1024) return dataUrl;
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      // Fall through to raw check
    }
  }
  if (bytes.byteLength <= 160 * 1024) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    const b64 = typeof Buffer !== "undefined" ? Buffer.from(bytes).toString("base64") : btoa(binary);
    return `data:${mediaType};base64,${b64}`;
  }
  return null;
}

export async function lookupFallbackBookCover(title = "", author = "") {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle || typeof fetch !== "function") return null;
  try {
    const q = author ? `intitle:${cleanTitle} inauthor:${author}` : cleanTitle;
    const res = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    for (const item of data?.items || []) {
      const links = item?.volumeInfo?.imageLinks;
      const rawUrl = links?.large || links?.medium || links?.thumbnail || links?.smallThumbnail;
      if (rawUrl) {
        return String(rawUrl).replace(/^http:\/\//i, "https://").replace(/&edge=curl/i, "");
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Parses a plain .txt Japanese book into clean chapters.
 */
export function parseTextBook(rawText = "", fallbackTitle = "Uploaded Book") {
  const paragraphs = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) => line.replace(/^[\u3000\s]+|[\u3000\s]+$/g, ""))
    .filter((line) => line.length > 0);

  if (!paragraphs.length) {
    throw new Error("This text file appears to be empty.");
  }

  const chapters = splitLongChapter("Chapter 1", paragraphs);
  const totalChars = chapters.reduce((sum, ch) => sum + ch.charCount, 0);

  return {
    title: fallbackTitle.replace(/\.(txt|epub)$/i, "").trim() || "Uploaded Book",
    author: "",
    coverDataUrl: null,
    chapters,
    totalChars,
  };
}

/**
 * Parses an .epub ArrayBuffer / Buffer into { title, author, coverDataUrl, chapters, totalChars }.
 */
export async function parseEpubBook(arrayBuffer, fallbackTitle = "Uploaded Book") {
  const zip = await JSZip.loadAsync(arrayBuffer);

  // 1. Locate OPF path from META-INF/container.xml
  const containerFile = zip.file("META-INF/container.xml");
  if (!containerFile) {
    throw new Error("Invalid EPUB file (missing container.xml).");
  }
  const containerXml = await containerFile.async("string");
  const rootfileMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
  if (!rootfileMatch) {
    throw new Error("Invalid EPUB file (missing rootfile path).");
  }
  const opfPath = rootfileMatch[1];
  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new Error("Invalid EPUB file (OPF manifest not found).");
  }
  const opfXml = await opfFile.async("string");

  // 2. Extract metadata (title, author)
  const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
  const authorMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
  const title =
    (titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, "")).trim() : "") ||
    fallbackTitle.replace(/\.epub$/i, "").trim() ||
    "Uploaded Book";
  const author = authorMatch
    ? decodeHtmlEntities(authorMatch[1].replace(/<[^>]+>/g, "")).trim()
    : "";

  // 3. Build manifest map (id -> { href, mediaType, properties })
  const manifest = new Map();
  for (const match of opfXml.matchAll(/<item\b([^>]+)\/?>/gi)) {
    const attrs = match[1];
    const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1];
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
    const mediaType = attrs.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] || "";
    const properties = attrs.match(/\bproperties=["']([^"']+)["']/i)?.[1] || "";
    if (id && href) {
      manifest.set(id, { href: decodeURIComponent(href), mediaType, properties });
    }
  }

  // 4. Extract cover image (auto-compressed via canvas so even 2MB+ EPUB covers stay crisp & lightweight!)
  let coverDataUrl = null;
  try {
    let coverItem = [...manifest.values()].find((item) => item.properties.includes("cover-image"));
    if (!coverItem) {
      const metaCoverId = opfXml.match(/<meta[^>]+name=["']cover["'][^>]+content=["']([^"']+)["']/i)?.[1]
        || opfXml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']cover["']/i)?.[1];
      if (metaCoverId && manifest.has(metaCoverId)) {
        coverItem = manifest.get(metaCoverId);
      }
    }
    if (!coverItem) {
      coverItem = [...manifest.values()].find(
        (item) => /^image\/(jpeg|jpg|png|webp)$/i.test(item.mediaType) && /cover/i.test(item.href),
      );
    }
    if (coverItem && /^image\/(jpeg|jpg|png|webp)$/i.test(coverItem.mediaType)) {
      const coverPath = resolveRelativePath(opfPath, coverItem.href);
      const coverEntry = zip.file(coverPath);
      if (coverEntry) {
        const bytes = await coverEntry.async("uint8array");
        coverDataUrl = await compressCoverBytes(bytes, coverItem.mediaType);
      }
    }
  } catch {
    coverDataUrl = null;
  }

  // 5. Walk spine order and extract readable chapters
  const spineIds = [...opfXml.matchAll(/<itemref\b[^>]*\bidref=["']([^"']+)["'][^>]*\/?>/gi)]
    .map((m) => m[1])
    .filter(Boolean);

  const rawChapters = [];
  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) continue;
    if (!/html|xml/i.test(item.mediaType) && !/\.(x?html?|xml)$/i.test(item.href)) continue;

    const fullPath = resolveRelativePath(opfPath, item.href);
    const entry = zip.file(fullPath);
    if (!entry) continue;

    const xhtml = await entry.async("string");
    const { heading, paragraphs } = extractParagraphsFromXhtml(xhtml);
    const charCount = paragraphs.reduce((sum, p) => sum + p.replace(/\s+/g, "").length, 0);

    // Skip near-empty title/cover/TOC filler pages (< 25 chars)
    if (charCount < 25) continue;

    const chapterTitle = heading || `Chapter ${rawChapters.length + 1}`;
    rawChapters.push(...splitLongChapter(chapterTitle, paragraphs));
  }

  if (!rawChapters.length) {
    throw new Error("No readable text chapters were found in this EPUB (it may be image-only or DRM-protected).");
  }

  const totalChars = rawChapters.reduce((sum, ch) => sum + ch.charCount, 0);

  return {
    title,
    author,
    coverDataUrl,
    chapters: rawChapters,
    totalChars,
  };
}
