import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/admin-auth';
import { prisma } from '@/lib/prisma';
import {
  getRequestOrigin,
  isMultipartBodyTooLarge,
  r2Ready,
  toPlayableAudioUrl,
  uploadAudioToR2,
  validateAudioFileInput,
  verifyAudioMagicBytes,
} from '@/lib/r2';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const origin = getRequestOrigin(request);
    const music = await prisma.music.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(
      music.map((item) => ({
        ...item,
        url: toPlayableAudioUrl(item.url, origin),
      })),
    );
  } catch (error) {
    console.error('[MUSIC_LIST_ERROR]', error);
    return NextResponse.json({ error: 'MUSIC_LIST_FAILED' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    if (!r2Ready()) {
      return NextResponse.json(
        {
          error: 'R2_NOT_CONFIGURED',
          message: 'Konfigurasi Cloudflare R2 belum lengkap di environment.',
        },
        { status: 500 },
      );
    }

    if (isMultipartBodyTooLarge(request)) {
      return NextResponse.json(
        {
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Ukuran unggahan melebihi batas maksimal 16 MB.',
        },
        { status: 413 },
      );
    }

    const formData = await request.formData();
    const title = formData.get('title');
    const file = formData.get('file');

    if (typeof title !== 'string' || !title.trim()) {
      return NextResponse.json(
        { error: 'TITLE_REQUIRED', message: 'Judul lagu wajib diisi.' },
        { status: 400 },
      );
    }

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        {
          error: 'AUDIO_FILE_REQUIRED',
          message: 'Pilih file audio terlebih dahulu.',
        },
        { status: 400 },
      );
    }

    const validation = validateAudioFileInput({
      fileName: file.name,
      mimeType: file.type,
      fileSize: file.size,
    });

    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.code, message: validation.message },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const magicCheck = verifyAudioMagicBytes(buffer, validation.extension);
    if (!magicCheck.ok) {
      return NextResponse.json(
        { error: magicCheck.code, message: magicCheck.message },
        { status: 400 },
      );
    }

    const sha256Hash = createHash('sha256').update(buffer).digest('hex');

    const existingAudio = await prisma.audioAsset.findUnique({
      where: { sha256Hash },
    });

    const canReuseExisting =
      existingAudio !== null &&
      existingAudio.secureUrl.trim() !== '' &&
      !existingAudio.secureUrl.includes('cloudinary.com');

    const uploadResult = canReuseExisting
      ? {
          url: existingAudio.secureUrl,
          key: existingAudio.publicId,
        }
      : await uploadAudioToR2({
          buffer,
          fileName: file.name || `${title.trim()}.${validation.extension}`,
          contentType: validation.contentType,
          folder: 'audio/catalog',
        });

    await prisma.audioAsset.upsert({
      where: { sha256Hash },
      update: {
        title: title.trim(),
        publicId: uploadResult.key,
        secureUrl: uploadResult.url,
        isPublicLibrary: true,
      },
      create: {
        title: title.trim(),
        sha256Hash,
        publicId: uploadResult.key,
        secureUrl: uploadResult.url,
        isPublicLibrary: true,
      },
    });

    const music = await prisma.music.create({
      data: {
        title: title.trim(),
        url: uploadResult.url,
        publicId: uploadResult.key,
      },
    });

    const origin = getRequestOrigin(request);
    return NextResponse.json(
      {
        ...music,
        url: toPlayableAudioUrl(music.url, origin),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[MUSIC_CREATE_ERROR]', error);
    return NextResponse.json(
      { error: 'MUSIC_CREATE_FAILED', message: 'Lagu gagal diunggah ke R2.' },
      { status: 500 },
    );
  }
}
