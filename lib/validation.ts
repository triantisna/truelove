import { z } from 'zod';
import { getTemplateById } from '@/config/templates';
import {
  getPackageById,
  isTemplateFieldAllowed,
} from '@/lib/package-permissions';
import { isReservedSlug } from '@/lib/slug';
import type { PackageDefinition } from '@/types/package';

/**
 * JSON value accepted by the TRUELOVE dynamic content field.
 */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

// Terima format object baru ATAU string URL lama agar data lama tidak error
const mediaContentSchema = z.union([
  z.object({
    url: z.string().url(),
    publicId: z.string().min(1),
    resourceType: z.string().min(1).optional(),
    caption: z.string().optional(),
    sortOrder: z.number().int().nonnegative().optional(),
  }),
  z.string().url(),
]);

function buildTemplateContentSchema(
  templateId: string,
  status: string,
  pkg: PackageDefinition,
): z.ZodType {
  const template = getTemplateById(templateId);

  if (!template) {
    throw new Error('TEMPLATE_NOT_FOUND');
  }

  const shape: Record<string, z.ZodType> = {};

  for (const field of template.schema.fields) {
    const allowedByPackage = isTemplateFieldAllowed(field, pkg);

    let fieldSchema: z.ZodType =
      field.type === 'media'
        ? field.multiple
          ? z.array(mediaContentSchema).nullable().optional()
          : mediaContentSchema.nullable().optional()
        : z.string();

    if (!allowedByPackage || status === 'draft') {
      if (field.type !== 'media') {
        fieldSchema = fieldSchema.or(z.literal(''));
      }
      fieldSchema = fieldSchema.nullable().optional();
    } else if (field.required) {
      // Jika Publish & Required, paksa string text agar tidak kosong (Kecuali media)
      if (field.type !== 'media') {
        fieldSchema = fieldSchema.pipe(z.string().trim().min(1));
      }
    } else {
      if (field.type === 'music') {
        fieldSchema = z.string().or(z.literal(''));
      }
      if (field.type !== 'media') {
        fieldSchema = fieldSchema.optional();
      }
    }

    shape[field.key] = fieldSchema;
  }

  return z.object(shape).passthrough();
}

function validateContentForTemplate(
  templateId: string,
  content: Record<string, JsonValue>,
  status: string,
  pkg: PackageDefinition,
  context: z.RefinementCtx,
) {
  try {
    buildTemplateContentSchema(templateId, status, pkg).parse(content);
  } catch (error) {
    if (error instanceof z.ZodError) {
      for (const issue of error.issues) {
        context.addIssue({
          code: 'custom',
          path: ['content', ...issue.path],
          message: issue.message,
        });
      }
      return;
    }

    context.addIssue({
      code: 'custom',
      path: ['templateId'],
      message: 'Template is not registered.',
    });
  }
}

export const websiteInputSchema = z
  .object({
    slug: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9-]+$/),
    templateId: z.string().min(1),
    packageId: z.string().min(1),
    senderName: z.string().min(1).max(80),
    receiverName: z.string().min(1).max(80),
    title: z.string().max(140).optional().default(''),
    message: z.string().max(5000).optional().default(''),
    eventDate: z.string().optional().nullable(),
    expiresAt: z.string().datetime().optional().nullable(),
    musicId: z.string().optional().nullable(),
    musicUrl: z.string().url().optional().nullable().or(z.literal('')),
    musicStartTime: z.number().int().min(0).max(36000).optional().default(0),
    theme: z.string().max(40).optional().default('romantic'),
    content: z.record(z.string(), jsonValueSchema).optional().default({}),
    status: z.enum(['draft', 'preview', 'published']).default('draft'),
  })
  .superRefine((input, context) => {
    if (isReservedSlug(input.slug)) {
      context.addIssue({
        code: 'custom',
        path: ['slug'],
        message: 'Slug tidak boleh menggunakan alamat sistem (reserved word).',
      });
      return;
    }

    if (!getTemplateById(input.templateId)) {
      context.addIssue({
        code: 'custom',
        path: ['templateId'],
        message: 'Template is not registered.',
      });
      return;
    }

    const pkg = getPackageById(input.packageId);
    if (!pkg) {
      context.addIssue({
        code: 'custom',
        path: ['packageId'],
        message: 'Package is not registered.',
      });
      return;
    }

    validateContentForTemplate(
      input.templateId,
      input.content,
      input.status,
      pkg,
      context,
    );
  });

export type WebsiteInput = z.infer<typeof websiteInputSchema>;
