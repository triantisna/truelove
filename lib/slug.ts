import { randomBytes } from 'node:crypto';

import { prisma } from '@/lib/prisma';

export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'submit',
  'demo',
  'login',
  'dashboard',
  'explore',
  'websites',
  'orders',
  'music',
  'auth',
  'health',
  'preview',
  'new',
  'edit',
  'create',
  'settings',
  'about',
  'pricing',
  'terms',
  'privacy',
]);

export function sanitizeSlug(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

export function validateSlug(raw: string):
  | { valid: true; slug: string }
  | {
      valid: false;
      slug: string;
      reason: 'EMPTY' | 'TOO_SHORT' | 'RESERVED' | 'INVALID_FORMAT';
      message: string;
    } {
  const slug = sanitizeSlug(raw);

  if (!slug) {
    return {
      valid: false,
      slug,
      reason: 'EMPTY',
      message: 'Slug tidak boleh kosong.',
    };
  }

  if (slug.length < 3) {
    return {
      valid: false,
      slug,
      reason: 'TOO_SHORT',
      message: 'Slug minimal terdiri dari 3 karakter.',
    };
  }

  if (!/^[a-z0-9-]+$/.test(slug)) {
    return {
      valid: false,
      slug,
      reason: 'INVALID_FORMAT',
      message: 'Slug hanya boleh berisi huruf kecil, angka, dan tanda hubung (-).',
    };
  }

  if (isReservedSlug(slug)) {
    return {
      valid: false,
      slug,
      reason: 'RESERVED',
      message: `Slug "${slug}" adalah alamat sistem dan tidak dapat digunakan.`,
    };
  }

  return { valid: true, slug };
}

function shortRandomSuffix(): string {
  return randomBytes(2).toString('hex');
}

export async function generateUniqueWebsiteSlug(
  rawDesired: string | null | undefined,
  fallbackSeed: string,
  excludeWebsiteId?: string,
): Promise<string> {
  let base = sanitizeSlug(rawDesired ?? '');
  if (!base || base.length < 3 || isReservedSlug(base)) {
    base = sanitizeSlug(fallbackSeed);
  }
  if (!base || base.length < 3 || isReservedSlug(base)) {
    base = `untuk-${shortRandomSuffix()}`;
  }

  if (!prisma) {
    return base;
  }

  let candidate = base;
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await prisma.website.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });

    if (!existing || (excludeWebsiteId && existing.id === excludeWebsiteId)) {
      return candidate;
    }

    const suffix = shortRandomSuffix();
    candidate = `${base.slice(0, 54)}-${suffix}`;
  }

  return `${base.slice(0, 48)}-${randomBytes(4).toString('hex')}`;
}
