import { notFound } from 'next/navigation';

import EditWebsiteForm from '@/components/admin/EditWebsiteForm';
import { parseTimestampToSeconds } from '@/lib/audio-timestamp';
import { prisma } from '@/lib/prisma';
import { getServerRequestOrigin } from '@/lib/request-origin';
import { getWebsiteById } from '@/lib/websites';

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

function extractOrderMusicRequest(submissionData: unknown): string | null {
  if (
    typeof submissionData !== 'object' ||
    submissionData === null ||
    Array.isArray(submissionData)
  ) {
    return null;
  }

  const record = submissionData as Record<string, unknown>;
  const direct =
    typeof record.musicRequestText === 'string'
      ? record.musicRequestText.trim()
      : '';
  if (direct) return direct;

  const legacyNote =
    typeof record.audioRequestNote === 'string'
      ? record.audioRequestNote.trim()
      : '';
  if (legacyNote) return legacyNote;

  const rawBg =
    typeof record.backgroundMusic === 'string'
      ? record.backgroundMusic.trim()
      : '';
  if (rawBg && !/^https?:\/\//i.test(rawBg)) {
    return rawBg;
  }

  return null;
}

export default async function EditWebsitePage({ params }: PageProps) {
  const { id } = await params;

  let website: Awaited<ReturnType<typeof getWebsiteById>> = null;
  let linkedOrder: { submissionData: unknown } | null = null;

  const baseUrl = await getServerRequestOrigin();

  try {
    [website, linkedOrder] = await Promise.all([
      getWebsiteById(id, { baseUrl }),
      prisma
        ? prisma.order.findUnique({
            where: { websiteId: id },
            select: {
              submissionData: true,
            },
          })
        : Promise.resolve(null),
    ]);
  } catch (err) {
    console.error(
      '[EDIT_WEBSITE_DB_ERROR]',
      err instanceof Error ? err.message : err,
    );
    throw err;
  }

  if (!website) {
    notFound();
  }

  const orderMusicRequestText = extractOrderMusicRequest(
    linkedOrder?.submissionData,
  );
  const orderMusicStartTime =
    linkedOrder?.submissionData &&
    typeof linkedOrder.submissionData === 'object' &&
    !Array.isArray(linkedOrder.submissionData)
      ? parseTimestampToSeconds(
          (linkedOrder.submissionData as Record<string, unknown>)
            .musicStartTime as string | number | null | undefined,
        )
      : 0;

  return (
    <main>
      <div className="admin-page-head">
        <div>
          <p className="eyebrow">EDIT WEBSITE</p>

          <h1>/{website.slug}</h1>

          <p>Update your draft, then publish when it is ready.</p>
        </div>
      </div>

      <EditWebsiteForm
        website={website}
        orderMusicRequestText={orderMusicRequestText}
        orderMusicStartTime={orderMusicStartTime}
      />
    </main>
  );
}
