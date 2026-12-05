import { packages } from '@/config/packages';
import { getTemplateById } from '@/config/templates';
import type { PackageDefinition } from '@/types/package';
import type { TemplateField } from '@/types/template';

/**
 * Field teks dasar (nama & judul utama) yang tetap diizinkan
 * meskipun paket memiliki `allowText: false`.
 */
export const CORE_TEXT_FIELD_KEYS = new Set([
  'senderName',
  'receiverName',
  'heroTitle',
]);

export function getPackageById(id: string): PackageDefinition | undefined {
  return packages.find((pkg) => pkg.id === id);
}

export function isTemplateFieldAllowed(
  field: TemplateField,
  pkg: PackageDefinition | undefined,
): boolean {
  if (!pkg) {
    return false;
  }

  if (field.type === 'music' || field.key === 'backgroundMusic') {
    return pkg.allowMusic;
  }

  if (field.type === 'media' || field.type === 'date') {
    return true;
  }

  if (CORE_TEXT_FIELD_KEYS.has(field.key)) {
    return true;
  }

  if (field.type === 'textarea' || field.type === 'text') {
    return pkg.allowText;
  }

  return true;
}

export function enforcePackagePermissions<
  T extends {
    templateId: string;
    packageId: string;
    message?: string;
    musicId?: string | null;
    musicUrl?: string | null;
    musicStartTime?: number;
    content?: Record<string, any>;
  },
>(input: T): T {
  const pkg = getPackageById(input.packageId);
  if (!pkg) {
    throw new Error('PACKAGE_NOT_REGISTERED');
  }

  const template = getTemplateById(input.templateId);
  const schemaFieldsByKey = new Map(
    (template?.schema.fields ?? []).map((field) => [field.key, field]),
  );

  const sanitizedContent: Record<string, any> = { ...(input.content ?? {}) };

  if (!pkg.allowMusic) {
    delete sanitizedContent.backgroundMusic;
    delete sanitizedContent.music;
    delete sanitizedContent.musicStartTime;

    for (const [key, field] of schemaFieldsByKey.entries()) {
      if (field.type === 'music') {
        delete sanitizedContent[key];
      }
    }
  }

  if (!pkg.allowText) {
    delete sanitizedContent.mainMessage;
    delete sanitizedContent.message;
    delete sanitizedContent.openingText;
    delete sanitizedContent.closingText;

    for (const [key, field] of schemaFieldsByKey.entries()) {
      if (
        (field.type === 'textarea' || field.type === 'text') &&
        !CORE_TEXT_FIELD_KEYS.has(key)
      ) {
        delete sanitizedContent[key];
      }
    }
  }

  return {
    ...input,
    message: pkg.allowText ? (input.message ?? '') : '',
    musicId: pkg.allowMusic ? (input.musicId ?? null) : null,
    musicUrl: pkg.allowMusic ? (input.musicUrl ?? '') : '',
    musicStartTime: pkg.allowMusic ? (input.musicStartTime ?? 0) : 0,
    content: sanitizedContent,
  };
}
