import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import ClientSubmissionForm from '@/components/submit/ClientSubmissionForm';
import { env } from '@/lib/env';
import { toPublicOrderSubmissionDTO } from '@/lib/order-submission';
import { prisma } from '@/lib/prisma';
import { getServerRequestOrigin } from '@/lib/request-origin';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Pengisian Data Pesanan | TRUELOVE',
  description:
    'Portal pengisian data teks, foto, dan musik latar untuk pesanan hadiah digital TRUELOVE.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ClientSubmissionPage({
  params,
}: {
  params: Promise<{ orderToken: string }>;
}) {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const { orderToken } = await params;
  const token = orderToken?.trim();
  if (!token || token.length < 12) {
    notFound();
  }

  const order = await prisma.order.findUnique({
    where: { submissionToken: token },
    select: {
      submissionToken: true,
      desiredSlug: true,
      customerName: true,
      occasion: true,
      orderStatus: true,
      paymentStatus: true,
      packageTier: true,
      maxPhotos: true,
      allowCustomAudio: true,
      submissionData: true,
      website: {
        select: {
          slug: true,
        },
      },
      template: {
        select: {
          key: true,
          name: true,
          schema: true,
        },
      },
      package: {
        select: {
          key: true,
          name: true,
          allowText: true,
          allowMusic: true,
        },
      },
      assets: {
        orderBy: { createdAt: 'asc' },
        select: {
          slotKey: true,
          publicId: true,
          secureUrl: true,
          resourceType: true,
          bytes: true,
        },
      },
    },
  });

  if (!order) {
    notFound();
  }

  const baseUrl = await getServerRequestOrigin();
  const publicOrder = toPublicOrderSubmissionDTO(order, baseUrl);

  return (
    <ClientSubmissionForm
      initialOrder={publicOrder}
      whatsappNumber={env.whatsappNumber}
    />
  );
}
