import { supabase } from "@/lib/supabase";

const USER_BOOKS_TABLE = "user_books";
const TARGET_PAGE_CHARS = 520;

export function paginateBookParagraphs(paragraphs = []) {
  const clean = (Array.isArray(paragraphs) ? paragraphs : [])
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  if (!clean.length) return [];

  const pages = [];
  let current = [];
  let currentChars = 0;

  for (const para of clean) {
    const len = para.replace(/\s+/g, "").length;
    if (current.length > 0 && currentChars + len > TARGET_PAGE_CHARS && currentChars >= 220) {
      pages.push(current);
      current = [para];
      currentChars = len;
    } else {
      current.push(para);
      currentChars += len;
    }
  }
  if (current.length) pages.push(current);
  return pages;
}

export function estimateWordsForParagraphs(paragraphs = []) {
  const chars = (Array.isArray(paragraphs) ? paragraphs : [])
    .join("")
    .replace(/\s+/g, "").length;
  return Math.max(15, Math.round(chars / 2.2));
}

export function computeBookProgressPct(book) {
  if (!book) return 0;
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  if (!chapters.length) return 0;
  let totalPages = 0;
  for (const ch of chapters) {
    totalPages += Math.max(1, paginateBookParagraphs(ch?.paragraphs).length);
  }
  const readCount = book.read_pages && typeof book.read_pages === "object"
    ? Object.keys(book.read_pages).length
    : 0;
  if (!totalPages) return 0;
  return Math.min(100, Math.round((readCount / totalPages) * 100));
}

export async function listUserBooks(userId) {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .select(
      "id, user_id, title, author, cover_data_url, hero_backdrop_url, hero_logo_url, total_chars, current_chapter, current_page, read_pages, words_banked, last_read_at, created_at",
    )
    .eq("user_id", userId)
    .order("last_read_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function fetchUserBookById(userId, bookId) {
  if (!supabase || !userId || !bookId) return null;
  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .select("*")
    .eq("user_id", userId)
    .eq("id", bookId)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

export async function fetchLatestUserBook(userId) {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .select("*")
    .eq("user_id", userId)
    .order("last_read_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

export async function createUserBook(userId, parsedBook) {
  if (!supabase || !userId || !parsedBook?.title) {
    throw new Error("Missing book data.");
  }

  const now = new Date().toISOString();
  const payload = {
    user_id: userId,
    title: String(parsedBook.title).slice(0, 200),
    author: String(parsedBook.author || "").slice(0, 140),
    cover_data_url: parsedBook.coverDataUrl || null,
    hero_backdrop_url: parsedBook.heroBackdropUrl || null,
    hero_logo_url: parsedBook.heroLogoUrl || null,
    chapters: Array.isArray(parsedBook.chapters) ? parsedBook.chapters : [],
    total_chars: Math.max(0, Math.round(Number(parsedBook.totalChars || 0))),
    current_chapter: 0,
    current_page: 0,
    read_pages: {},
    words_banked: 0,
    last_read_at: now,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .insert(payload)
    .select("*")
    .single();

  if (error) throw error;
  return data;
}

export async function updateUserBookProgress(
  userId,
  bookId,
  { currentChapter, currentPage, readPages, wordsBanked },
) {
  if (!supabase || !userId || !bookId) return null;
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .update({
      current_chapter: Math.max(0, Math.floor(Number(currentChapter) || 0)),
      current_page: Math.max(0, Math.floor(Number(currentPage) || 0)),
      read_pages: readPages && typeof readPages === "object" ? readPages : {},
      words_banked: Math.max(0, Math.floor(Number(wordsBanked) || 0)),
      last_read_at: now,
      updated_at: now,
    })
    .eq("user_id", userId)
    .eq("id", bookId)
    .select("id, current_chapter, current_page, read_pages, words_banked, last_read_at")
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function updateUserBookHeroArt(
  userId,
  bookId,
  { heroBackdropUrl = null, heroLogoUrl = null },
) {
  if (!supabase || !userId || !bookId) return null;
  const { data, error } = await supabase
    .from(USER_BOOKS_TABLE)
    .update({
      hero_backdrop_url: heroBackdropUrl || null,
      hero_logo_url: heroLogoUrl || null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("id", bookId)
    .select("id, hero_backdrop_url, hero_logo_url")
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function deleteUserBook(userId, bookId) {
  if (!supabase || !userId || !bookId) return false;
  const { error } = await supabase
    .from(USER_BOOKS_TABLE)
    .delete()
    .eq("user_id", userId)
    .eq("id", bookId);

  if (error) throw error;
  return true;
}
