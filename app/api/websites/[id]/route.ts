import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { requireAdmin } from '@/lib/admin-auth';
import { enforcePackagePermissions } from '@/lib/package-permissions';
import {
  getWebsiteById,
  updateWebsiteWithMeta,
  deleteWebsite,
} from '@/lib/websites';
import { websiteInputSchema } from '@/lib/validation';
import { cloudinary, cloudinaryReady } from '@/lib/cloudinary';

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_: Request, context: RouteContext) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    const { id } = await context.params;
    const website = await getWebsiteById(id);

    if (!website) {
      return NextResponse.json(
        { error: 'WEBSITE_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ website });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

    if (message === 'DATABASE_NOT_CONFIGURED') {
      return NextResponse.json({ error: message }, { status: 503 });
    }

    console.error('[GET /api/websites/[id]] Error:', error);
    return NextResponse.json(
      { error: 'WEBSITE_FETCH_FAILED' },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    const { id } = await context.params;
    const payload = await request.json();
    const input = enforcePackagePermissions(websiteInputSchema.parse(payload));

    const { website, previousSlug } = await updateWebsiteWithMeta(id, input);

    // Batasi revalidatePath hanya ke rute yang berubah & cegah error background revalidation menggagalkan response
    try {
      if (website?.slug) {
        revalidatePath(`/${website.slug}`);
      }
      if (previousSlug && previousSlug !== website?.slug) {
        revalidatePath(`/${previousSlug}`);
      }
      revalidatePath('/admin/websites');
    } catch (revalErr) {
      console.warn('[PATCH_WEBSITE_REVALIDATE_WARN]', revalErr);
    }

    return NextResponse.json({ website });
  } catch (error) {
    console.error('[PATCH_WEBSITE_ERROR]', error);

    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'INVALID_WEBSITE_PAYLOAD', issues: error.issues },
        { status: 400 },
      );
    }

    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

    if (message === 'DATABASE_NOT_CONFIGURED') {
      return NextResponse.json({ error: message }, { status: 503 });
    }

    if (message === 'WEBSITE_NOT_FOUND') {
      return NextResponse.json({ error: message }, { status: 404 });
    }

    if (message === 'TEMPLATE_NOT_SEEDED' || message === 'PACKAGE_NOT_SEEDED') {
      return NextResponse.json({ error: message }, { status: 409 });
    }

    if (
      (typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'P2002') ||
      message.includes('Unique constraint')
    ) {
      return NextResponse.json(
        { error: 'SLUG_ALREADY_EXISTS' },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: 'WEBSITE_UPDATE_FAILED' },
      { status: 500 },
    );
  }
}

export async function DELETE(_: Request, context: RouteContext) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    const { id } = await context.params;
    // 1. Dapatkan data website (termasuk media) sebelum dihapus
    const website = await getWebsiteById(id);

    if (!website) {
      return NextResponse.json({ error: 'WEBSITE_NOT_FOUND' }, { status: 404 });
    }

    // 2. Bersihkan file fisik di Cloudinary (HANYA media, bukan musik)
    if (cloudinaryReady() && website.media && website.media.length > 0) {
      const deletePromises = website.media.map(async (mediaItem) => {
        if (mediaItem.publicId) {
          try {
            await cloudinary.uploader.destroy(mediaItem.publicId);
          } catch (err) {
            console.error(
              `Failed to delete Cloudinary file: ${mediaItem.publicId}`,
              err,
            );
          }
        }
      });
      await Promise.all(deletePromises);
    }

    // 3. Hapus data secara permanen dari Database
    await deleteWebsite(id);

    if (website.slug) {
      revalidatePath(`/${website.slug}`);
    }

    return NextResponse.json({
      success: true,
      message: 'Website and media deleted successfully',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

    if (message === 'DATABASE_NOT_CONFIGURED') {
      return NextResponse.json({ error: message }, { status: 503 });
    }

    console.error('[DELETE /api/websites/[id]] Error:', error);
    return NextResponse.json(
      { error: 'WEBSITE_DELETE_FAILED' },
      { status: 500 },
    );
  }
}
