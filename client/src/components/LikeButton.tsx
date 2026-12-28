"use client";

import { Heart } from "lucide-react";

export default function LikeButton({
  liked,
  label,
  size = 12,
  onToggle,
}: {
  liked: boolean;
  label: string;
  size?: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`like-button ${liked ? "liked" : ""}`}
      aria-pressed={liked}
      aria-label={`${liked ? "Unlike" : "Like"} ${label}`}
      title={`${liked ? "Unlike" : "Like"}`}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <Heart size={size} fill={liked ? "currentColor" : "none"} />
    </button>
  );
}
