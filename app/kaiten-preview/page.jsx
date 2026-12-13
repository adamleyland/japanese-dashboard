import { notFound } from "next/navigation";
import SushiGame from "@/components/v2/SushiGame";
import counter from "@/components/v2/KaitenCounter.module.css";
import styles from "@/components/v2/Kotonoha.module.css";

export const metadata = { title: "Kaiten Kotoba · Preview" };

export default function KaitenPreview() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <main className={styles.shell + " " + counter.lobby}>
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={counter.logo} src="/sprites/kaiten/logo-bilingual.png" alt="Kaiten Kotoba" />
        <SushiGame userId="kaiten-preview" />
        <p>Local preview · Separate save</p>
      </div>
    </main>
  );
}
