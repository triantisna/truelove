import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ExpiredWebsiteView from '@/components/website/ExpiredWebsiteView';
import { getTemplateById } from '@/config/templates';
import { env } from '@/lib/env';
import { isWebsiteExpired } from '@/lib/package-expiry';
import { getServerRequestOrigin } from '@/lib/request-origin';
import { WebsiteRenderer } from '@/lib/website-renderer';
import { getWebsiteBySlug } from '@/lib/websites';

function resolveAbsoluteUrl(url: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(url)) {
    return url;
  }

  return `${baseUrl}/${url.replace(/^\/+/, '')}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  if (!slug || slug.includes('.')) {
    return {
      title: 'Not Found | TRUELOVE',
    };
  }

  const requestOrigin = await getServerRequestOrigin();
  const website = await getWebsiteBySlug(slug, {
    includeExpired: true,
    baseUrl: requestOrigin,
  });

  if (
    !website ||
    (website.status !== 'published' && website.status !== 'expired')
  ) {
    return {
      title: 'Not Found | TRUELOVE',
    };
  }

  if (website.status === 'expired' || isWebsiteExpired(website.expiresAt)) {
    return {
      title: 'Masa Aktif Berakhir | TRUELOVE',
      description:
        'Masa aktif halaman hadiah digital ini telah berakhir. Hubungi Admin TRUELOVE untuk memperpanjang masa aktif.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const content = (website.content as Record<string, any>) || {};
  const template = getTemplateById(website.templateId);
  const baseUrl = env.appUrl;

  // 1. Ambil Judul
  const title =
    content.heroTitle ||
    website.title ||
    `Kejutan Spesial untuk ${website.receiverName || 'Kamu'}`;

  // 2. Ambil Deskripsi
  let description =
    content.mainMessage ||
    website.message ||
    `Ada kejutan manis dari ${website.senderName || 'seseorang'} untukmu. Buka sekarang!`;
  if (description.length > 110) {
    description = description.substring(0, 107) + '...';
  }

  // 3. Ambil Gambar Thumbnail (Prioritas: heroImage > Media pertama > Template previewImage > Placeholder valid)
  let imageUrl = '';

  if (
    typeof content.heroImage === 'string' &&
    content.heroImage.startsWith('http')
  ) {
    imageUrl = content.heroImage;
  } else if (
    content.heroImage &&
    typeof content.heroImage === 'object' &&
    typeof content.heroImage.url === 'string' &&
    content.heroImage.url
  ) {
    imageUrl = content.heroImage.url;
  } else if (website.media && website.media.length > 0) {
    const imageMedia = website.media.find((m) => m.type === 'image');
    if (imageMedia?.url) {
      imageUrl = imageMedia.url;
    }
  }

  if (!imageUrl) {
    const fallbackPreview =
      template?.previewImage || '/placeholders/love-letter-01.svg';
    imageUrl = resolveAbsoluteUrl(fallbackPreview, baseUrl);
  }

  // Trik Cloudinary untuk kompresi Open Graph
  if (imageUrl.includes('cloudinary.com') && imageUrl.includes('/upload/')) {
    imageUrl = imageUrl.replace(
      /\/upload\/(v\d+\/)?(?:[a-zA-Z0-9_,-]+\/)?/,
      '/upload/w_1200,h_630,c_fill,q_80,f_jpg/',
    );
  }

  const normalizedSlug = slug.replace(/^\/+/, '');
  const pageUrl = `${baseUrl}/${normalizedSlug}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: pageUrl,
      siteName: 'TRUELOVE Digital Gifts',
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
    metadataBase: new URL(baseUrl),
  };
}

export default async function PublicGiftPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (!slug || slug.includes('.')) {
    notFound();
  }

  const requestOrigin = await getServerRequestOrigin();
  const website = await getWebsiteBySlug(slug, {
    includeExpired: true,
    baseUrl: requestOrigin,
  });

  if (
    !website ||
    (website.status !== 'published' && website.status !== 'expired')
  ) {
    notFound();
  }

  if (website.status === 'expired' || isWebsiteExpired(website.expiresAt)) {
    return (
      <ExpiredWebsiteView
        website={website}
        whatsappNumber={env.whatsappNumber}
      />
    );
  }

  return <WebsiteRenderer website={website} />;
}
