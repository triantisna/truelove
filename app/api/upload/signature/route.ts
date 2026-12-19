import { v2 as cloudinary } from 'cloudinary';
import { NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/admin-auth';
import { ALLOWED_IMAGE_FORMATS_CSV } from '@/lib/order-submission';

export const runtime = 'nodejs';

export async function GET() {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  const cloudName =
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
    process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: 'CLOUDINARY_NOT_CONFIGURED' },
      { status: 500 },
    );
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });

  const timestamp = Math.round(new Date().getTime() / 1000);
  const folder = 'truelove';
  const allowedFormats = ALLOWED_IMAGE_FORMATS_CSV;
  const signature = cloudinary.utils.api_sign_request(
    {
      allowed_formats: allowedFormats,
      folder,
      timestamp,
    },
    apiSecret,
  );

  return NextResponse.json({
    signature,
    timestamp,
    folder,
    apiKey,
    allowedFormats,
  });
}
