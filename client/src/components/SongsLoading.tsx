import { LoaderCircle } from "lucide-react";

export default function SongsLoading({
  variant = "grid",
  count = 4,
}: {
  variant?: "grid" | "list";
  count?: number;
}) {
  return (
    <div
      className={`songs-loading songs-loading-${variant}`}
      role="status"
      aria-live="polite"
    >
      <span className="songs-loading-label">
        <LoaderCircle className="spinner" size={14} />
        Loading songs
      </span>
      <div className={`songs-loading-items songs-loading-items-${variant}`} aria-hidden="true">
        {Array.from({ length: count }, (_, index) =>
          variant === "grid" ? (
            <div className="mijo-track-skeleton" key={index} />
          ) : (
            <div className="songs-loading-row" key={index}>
              <i />
              <span>
                <b />
                <small />
              </span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}