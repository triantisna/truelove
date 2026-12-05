const MAX_AUDIO_START_SECONDS = 36_000; // 10 jam

/**
 * Mengubah format waktu seperti "0:45", "01:15", "0:01:15", atau angka detik langsung ("45" / 45)
 * menjadi bilangan bulat detik (>= 0).
 */
export function parseTimestampToSeconds(
  input: string | number | null | undefined,
): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return 0;
    return Math.min(Math.floor(input), MAX_AUDIO_START_SECONDS);
  }

  if (typeof input !== 'string') {
    return 0;
  }

  const trimmed = input.trim();
  if (!trimmed) {
    return 0;
  }

  // Format angka detik langsung, misalnya "45" atau "75"
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const secs = Math.floor(Number(trimmed));
    return Number.isFinite(secs) && secs > 0
      ? Math.min(secs, MAX_AUDIO_START_SECONDS)
      : 0;
  }

  // Format MM:SS atau HH:MM:SS (contoh "0:45", "01:15", "0:01:15")
  const parts = trimmed.split(':').map((part) => part.trim());
  if (
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => /^\d+$/.test(part))
  ) {
    const nums = parts.map((part) => Number(part));
    const totalSeconds =
      parts.length === 2
        ? nums[0] * 60 + nums[1]
        : nums[0] * 3600 + nums[1] * 60 + nums[2];

    if (Number.isFinite(totalSeconds) && totalSeconds > 0) {
      return Math.min(Math.floor(totalSeconds), MAX_AUDIO_START_SECONDS);
    }
  }

  return 0;
}

/**
 * Mengubah jumlah detik menjadi format "MM:SS" (contoh: 45 -> "00:45", 75 -> "01:15").
 */
export function formatSecondsToTimestamp(
  sec: number | null | undefined,
): string {
  const safeSeconds =
    typeof sec === 'number' && Number.isFinite(sec) && sec > 0
      ? Math.min(Math.floor(sec), MAX_AUDIO_START_SECONDS)
      : 0;

  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}
