import Link from "next/link";

export default function NotFound() {
  return (
    <main className="spotify-shell">
      <div className="spotify-boot">
        <p>That page does not exist in MiJo Music.</p>
        <Link href="/">Back to the music</Link>
      </div>
    </main>
  );
}
