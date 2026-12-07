import { NextResponse } from "next/server";
import { getOptionalServerEnv } from "@/lib/serverEnv";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const WK_BASE = "https://api.wanikani.com/v2";

function resolveToken(request) {
  return String(
    request.headers.get("x-wanikani-token") ||
      getOptionalServerEnv("WANIKANI_API_KEY") ||
      "",
  ).trim();
}

async function wkFetch(path, token, options = {}) {
  const response = await fetch(`${WK_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Wanikani-Revision": "20170710",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

export async function GET(request) {
  const token = resolveToken(request);
  if (!token) {
    return NextResponse.json({
      configured: false,
      reviews: [],
      user: null,
    });
  }

  try {
    const [userRes, assignmentsRes] = await Promise.all([
      wkFetch("/user", token),
      wkFetch("/assignments?immediately_available_for_review=true&subject_types=kanji,vocabulary", token),
    ]);

    if (userRes.status === 401 || assignmentsRes.status === 401) {
      return NextResponse.json(
        { configured: true, error: "WaniKani API token is invalid or expired.", reviews: [] },
        { status: 401 },
      );
    }

    if (!assignmentsRes.ok) {
      return NextResponse.json(
        { configured: true, error: "Could not load WaniKani reviews.", reviews: [] },
        { status: 502 },
      );
    }

    const assignments = (assignmentsRes.data?.data || []).slice(0, 40);
    const totalAvailable = Number(assignmentsRes.data?.total_count || assignments.length);

    if (!assignments.length) {
      return NextResponse.json({
        configured: true,
        user: {
          username: userRes.data?.data?.username || "",
          level: userRes.data?.data?.level || 0,
        },
        totalAvailable: 0,
        reviews: [],
      });
    }

    const subjectIds = [...new Set(assignments.map((a) => a?.data?.subject_id).filter(Boolean))];
    const subjectsRes = await wkFetch(`/subjects?ids=${subjectIds.join(",")}`, token);
    const subjectMap = new Map(
      (subjectsRes.data?.data || []).map((s) => [s.id, s]),
    );

    const reviews = assignments
      .map((assignment) => {
        const subjectId = assignment?.data?.subject_id;
        const subject = subjectMap.get(subjectId);
        if (!subject?.data?.characters) return null;

        const readings = (subject.data.readings || [])
          .filter((r) => r.accepted_answer !== false)
          .map((r) => r.reading)
          .filter(Boolean);
        const primaryReading =
          (subject.data.readings || []).find((r) => r.primary)?.reading || readings[0] || "";
        const contextSentence = subject.data.context_sentences?.[0]?.ja || "";
        const primaryMeaning =
          (subject.data.meanings || []).find((m) => m.primary)?.meaning ||
          subject.data.meanings?.[0]?.meaning ||
          "";

        return {
          assignmentId: assignment.id,
          subjectId,
          srsStage: assignment.data?.srs_stage || 1,
          type: subject.object, // "kanji" | "vocabulary"
          level: subject.data.level || 1,
          word: subject.data.characters,
          reading: primaryReading,
          acceptedReadings: readings,
          meaning: primaryMeaning,
          contextSentence,
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      configured: true,
      user: {
        username: userRes.data?.data?.username || "",
        level: userRes.data?.data?.level || 0,
      },
      totalAvailable,
      reviews,
    });
  } catch {
    return NextResponse.json(
      { configured: true, error: "Could not reach WaniKani right now.", reviews: [] },
      { status: 502 },
    );
  }
}

export async function POST(request) {
  const token = resolveToken(request);
  if (!token) {
    return NextResponse.json({ error: "Missing WaniKani API token." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const assignmentId = Number(body?.assignmentId);
    const incorrectReadingAnswers = Math.max(0, Number(body?.incorrectReadingAnswers || 0));

    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return NextResponse.json({ error: "Invalid assignmentId." }, { status: 400 });
    }

    const submitRes = await wkFetch("/reviews", token, {
      method: "POST",
      body: JSON.stringify({
        review: {
          assignment_id: assignmentId,
          incorrect_meaning_answers: 0,
          incorrect_reading_answers: incorrectReadingAnswers,
        },
      }),
    });

    if (!submitRes.ok) {
      return NextResponse.json(
        { error: submitRes.data?.error || "Failed to submit WaniKani review." },
        { status: submitRes.status || 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      endingSrsStage: submitRes.data?.data?.ending_srs_stage ?? null,
    });
  } catch {
    return NextResponse.json({ error: "Could not submit review to WaniKani." }, { status: 502 });
  }
}
