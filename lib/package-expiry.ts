const DAY_MS = 24 * 60 * 60 * 1000;

export const PACKAGE_EXPIRY_DAYS: Record<string, number> = {
  'template-basic': 60, // 2 bulan
  'template-text': 60, // 2 bulan
  'template-music': 60, // 2 bulan
  'paket-murah': 180, // 6 bulan
  'paket-effort': 365, // 1 tahun
};

export const DEFAULT_EXPIRY_DAYS = 60;
export const EXPIRING_SOON_THRESHOLD_DAYS = 7;

export type ExpiryState = 'permanent' | 'active' | 'expiring_soon' | 'expired';

export type ExpiryStatusSummary = {
  state: ExpiryState;
  daysRemaining: number | null;
  label: string;
  formattedDate: string | null;
};

export function getPackageExpiryDays(packageId: string | null | undefined): number {
  const normalized = (packageId ?? '').trim().toLowerCase();
  return PACKAGE_EXPIRY_DAYS[normalized] ?? DEFAULT_EXPIRY_DAYS;
}

/**
 * Menghitung tanggal kedaluwarsa (`expiresAt`) berdasarkan ID paket TRUELOVE:
 * - 'template-basic' | 'template-text' | 'template-music' -> +60 hari (2 bulan)
 * - 'paket-murah' -> +180 hari (6 bulan)
 * - 'paket-effort' -> +365 hari (1 tahun)
 * - fallback -> +60 hari
 */
export function calculateWebsiteExpiry(
  packageId: string,
  baseDate: Date = new Date(),
): Date {
  const days = getPackageExpiryDays(packageId);
  return new Date(baseDate.getTime() + days * DAY_MS);
}

/**
 * Menambahkan durasi perpanjangan (hari). Jika website masih aktif, durasi ditambahkan
 * dari tanggal kedaluwarsa saat ini agar sisa hari tidak hilang; jika sudah kedaluwarsa
 * atau belum memiliki tanggal, dihitung mulai dari `now`.
 */
export function extendWebsiteExpiry(
  currentExpiresAt: Date | string | null | undefined,
  daysToAdd: number,
  now: Date = new Date(),
): Date {
  const parsedCurrent = toValidDate(currentExpiresAt);
  const anchor =
    parsedCurrent && parsedCurrent.getTime() > now.getTime()
      ? parsedCurrent
      : now;

  return new Date(anchor.getTime() + daysToAdd * DAY_MS);
}

function toValidDate(
  value: Date | string | null | undefined,
): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Mengecek apakah website sudah melewati masa aktif (`expiresAt`).
 * Mengembalikan `false` jika `expiresAt` null/undefined agar link demo permanen tetap aktif.
 */
export function isWebsiteExpired(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (expiresAt === null || expiresAt === undefined) {
    return false;
  }

  const parsed = toValidDate(expiresAt);
  if (!parsed) {
    return false;
  }

  return parsed.getTime() <= now.getTime();
}

export function formatExpiryDateId(
  expiresAt: Date | string | null | undefined,
): string | null {
  const parsed = toValidDate(expiresAt);
  if (!parsed) return null;

  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function getExpiryStatusSummary(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): ExpiryStatusSummary {
  const parsed = toValidDate(expiresAt);
  if (!parsed) {
    return {
      state: 'permanent',
      daysRemaining: null,
      label: 'Permanen',
      formattedDate: null,
    };
  }

  const diffMs = parsed.getTime() - now.getTime();
  const formattedDate = formatExpiryDateId(parsed);

  if (diffMs <= 0) {
    return {
      state: 'expired',
      daysRemaining: 0,
      label: 'Expired',
      formattedDate,
    };
  }

  const daysRemaining = Math.ceil(diffMs / DAY_MS);

  if (daysRemaining < EXPIRING_SOON_THRESHOLD_DAYS) {
    return {
      state: 'expiring_soon',
      daysRemaining,
      label: `Hampir Habis · ${daysRemaining} hari`,
      formattedDate,
    };
  }

  return {
    state: 'active',
    daysRemaining,
    label: `Aktif · ${daysRemaining} hari`,
    formattedDate,
  };
}
