import Link from "next/link";

export const metadata = {
  title: "Privacy Policy — japanese-tracker (Kotonoha)",
  description: "Privacy Policy for japanese-tracker (https://www.jpdashboard.app/) and its Google / YouTube integration.",
};

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "#f8f7f4",
        color: "#0f172a",
        padding: "36px 20px 64px",
        fontFamily: "var(--font-geist-sans), -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      <article
        style={{
          maxWidth: "720px",
          margin: "0 auto",
          background: "#ffffff",
          border: "1px solid rgba(15, 23, 42, 0.08)",
          borderRadius: "24px",
          padding: "32px 28px",
          boxShadow: "0 12px 36px rgba(15, 23, 42, 0.06)",
          display: "grid",
          gap: "18px",
          lineHeight: 1.7,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "#64748b" }}>
              japanese-tracker · Kotonoha (jpdashboard.app)
            </div>
            <h1 style={{ margin: "4px 0 0", fontSize: "26px", fontWeight: 800, letterSpacing: "-0.02em" }}>
              Privacy Policy
            </h1>
          </div>
          <Link
            href="/"
            style={{
              padding: "8px 14px",
              borderRadius: "12px",
              background: "#f2f0ea",
              color: "#0f172a",
              textDecoration: "none",
              fontSize: "13px",
              fontWeight: 700,
            }}
          >
            Back to App
          </Link>
        </div>

        <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
          Last updated: December 9, 2026
        </p>

        <section style={{ display: "grid", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}>1. Overview</h2>
          <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
            <strong>japanese-tracker</strong> (also branded as Kotonoha at{" "}
            <a href="https://www.jpdashboard.app/" style={{ color: "#e11d48", fontWeight: 600 }}>
              https://www.jpdashboard.app/
            </a>
            , &ldquo;the App&rdquo;) is a Japanese language immersion and study tracker that helps users log listening,
            reading, shadowing, writing, and gaming time, practice Kanji recall in KaitenKotoba, and watch Japanese
            YouTube channels they already subscribe to.
          </p>
        </section>

        <section style={{ display: "grid", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}>2. Google &amp; YouTube Data We Access</h2>
          <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
            When you sign in with Google and connect YouTube, Kotonoha requests:
          </p>
          <ul style={{ margin: 0, paddingLeft: "20px", fontSize: "14.5px", color: "#334155", display: "grid", gap: "6px" }}>
            <li>
              <strong>Basic Google Account Information</strong> (email address and account identifier) solely to
              authenticate your account and sync your personal study logs.
            </li>
            <li>
              <strong>YouTube Read-Only Access (<code>https://www.googleapis.com/auth/youtube.readonly</code>)</strong>{" "}
              solely to read your subscribed YouTube channels and playlists so you can play your own Japanese immersion
              videos and Shorts inside the Watch tab. Kotonoha never posts, edits, deletes, or modifies anything on your
              YouTube account.
            </li>
          </ul>
        </section>

        <section style={{ display: "grid", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}>3. How We Use &amp; Protect Your Data</h2>
          <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
            Your study logs, saved vocabulary, and OAuth tokens are stored privately in Supabase for your authenticated
            account only. We do <strong>not</strong> sell, rent, or share your Google or YouTube data with third
            parties, advertisers, or data brokers, and we do <strong>not</strong> use Google user data to train
            generalized AI or machine learning models.
          </p>
          <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
            Kotonoha&apos;s use and transfer of information received from Google APIs to any other app will adhere to
            the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noreferrer"
              style={{ color: "#e11d48", fontWeight: 600 }}
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </section>

        <section style={{ display: "grid", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}>4. Revoking Access &amp; Data Deletion</h2>
          <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
            You can revoke Kotonoha&apos;s access to your Google and YouTube account at any time from your{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noreferrer"
              style={{ color: "#e11d48", fontWeight: 600 }}
            >
              Google Account Permissions
            </a>{" "}
            page, or sign out directly inside the App&apos;s Account menu. If you would like your stored study data
            deleted, you may request deletion at any time through the App administrator contact listed on the Google
            OAuth consent screen.
          </p>
        </section>
      </article>
    </main>
  );
}
