import { notFound } from "next/navigation";
import Gallery from "./Gallery";

export const metadata = { title: "Kaiten Kotoba · Art book" };

export default function ArtBook() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Gallery />;
}
