/**
 * Playback-error classification helpers.
 *
 * Browsers reject a pending HTMLMediaElement.play() promise with an
 * AbortError whenever load() or pause() interrupts it — routine when the
 * user switches tracks quickly or auto-advance kicks in. That is NOT a
 * user-visible failure (the new track plays fine), so it must never reach
 * the error banner. Same for MEDIA_ERR_ABORTED (code 1) from an
 * interrupted load: the old source was replaced, the new one is playing.
 */
export function isInterruptedPlayError(reason: unknown): boolean {
  return reason instanceof Error && reason.name === "AbortError";
}

export function isAbortedMediaError(code: number | null | undefined): boolean {
  return code === 1; // MEDIA_ERR_ABORTED
}
