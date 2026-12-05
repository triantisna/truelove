'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import type { PublicAudioLibraryTrack } from '@/app/api/audio/library/route';
import {
  formatSecondsToTimestamp,
  parseTimestampToSeconds,
} from '@/lib/audio-timestamp';
import type {
  PublicOrderSubmissionDTO,
  SubmittedAudioItem,
  SubmittedMediaItem,
} from '@/lib/order-submission';
import type { TemplateField } from '@/types/template';

type ClientSubmissionFormProps = {
  initialOrder: PublicOrderSubmissionDTO;
  whatsappNumber: string;
};

type FormValues = Record<
  string,
  string | SubmittedMediaItem | SubmittedMediaItem[] | SubmittedAudioItem | null
>;

type SlugCheckState = {
  status: 'idle' | 'checking' | 'available' | 'unavailable';
  message: string;
  suggestion?: string;
};

const CORE_TEXT_KEYS = new Set(['senderName', 'receiverName', 'heroTitle']);
const ALLOWED_IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic']);
const ALLOWED_AUDIO_EXT = new Set(['mp3', 'm4a']);
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function getFileExtension(name: string): string {
  const clean = name.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx < 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1);
}

function sanitizeClientSlug(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function computeFileSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await window.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isMediaItem(value: unknown): value is SubmittedMediaItem {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return typeof obj.publicId === 'string' && typeof obj.secureUrl === 'string';
}

function isAudioItem(value: unknown): value is SubmittedAudioItem {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.secureUrl === 'string' &&
    obj.secureUrl.length > 0 &&
    (obj.source === 'library' || obj.source === 'custom')
  );
}

function extractAudioDisplayUrl(value: unknown): string {
  if (isAudioItem(value) || isMediaItem(value)) {
    return value.secureUrl;
  }
  if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
    return value.trim();
  }
  return '';
}

function buildInitialValues(order: PublicOrderSubmissionDTO): FormValues {
  const initial: FormValues = {};
  const existing = order.submissionData ?? {};

  for (const field of order.schema.fields) {
    const val = existing[field.key];
    if (field.type === 'media') {
      if (field.multiple) {
        if (Array.isArray(val)) {
          initial[field.key] = val.filter(isMediaItem);
        } else if (isMediaItem(val)) {
          initial[field.key] = [val];
        } else {
          const restored = order.assets
            .filter(
              (asset) =>
                asset.slotKey === field.key && asset.resourceType === 'image',
            )
            .map((asset) => ({
              publicId: asset.publicId,
              secureUrl: asset.secureUrl,
              resourceType: asset.resourceType,
              bytes: asset.bytes,
            }));
          initial[field.key] = restored;
        }
      } else if (isMediaItem(val)) {
        initial[field.key] = val;
      } else {
        const restored = order.assets.find(
          (asset) =>
            asset.slotKey === field.key && asset.resourceType === 'image',
        );
        initial[field.key] = restored
          ? {
              publicId: restored.publicId,
              secureUrl: restored.secureUrl,
              resourceType: restored.resourceType,
              bytes: restored.bytes,
            }
          : null;
      }
      continue;
    }

    if (field.type === 'music') {
      if (isAudioItem(val)) {
        initial[field.key] = val;
      } else if (isMediaItem(val)) {
        initial[field.key] = {
          source: 'custom',
          publicId: val.publicId,
          secureUrl: val.secureUrl,
          resourceType: 'audio',
          bytes: val.bytes,
        };
      } else if (typeof val === 'string') {
        initial[field.key] = val;
      } else {
        const restored = order.assets.find(
          (asset) =>
            asset.slotKey === field.key &&
            (asset.resourceType === 'audio' || asset.resourceType === 'video'),
        );
        initial[field.key] = restored
          ? {
              source: 'custom',
              publicId: restored.publicId,
              secureUrl: restored.secureUrl,
              resourceType: 'audio',
              bytes: restored.bytes,
            }
          : null;
      }
      continue;
    }

    initial[field.key] = typeof val === 'string' ? val : '';
  }

  // Fallback jika template belum punya field music di schema.json
  const hasMusicField = order.schema.fields.some((f) => f.type === 'music');
  if (!hasMusicField && existing.backgroundMusic !== undefined) {
    const val = existing.backgroundMusic;
    if (isAudioItem(val)) {
      initial.backgroundMusic = val;
    } else if (typeof val === 'string') {
      initial.backgroundMusic = val;
    }
  }

  initial.musicRequestText =
    typeof existing.musicRequestText === 'string'
      ? existing.musicRequestText
      : typeof existing.audioRequestNote === 'string'
        ? existing.audioRequestNote
        : typeof existing.backgroundMusic === 'string' &&
            !/^https?:\/\//i.test(existing.backgroundMusic.trim())
          ? existing.backgroundMusic
          : '';

  initial.additionalNotes =
    typeof existing.additionalNotes === 'string'
      ? existing.additionalNotes
      : '';

  return initial;
}

function isFieldEditableForOrder(
  field: TemplateField,
  order: PublicOrderSubmissionDTO,
): boolean {
  if (field.type === 'music' || field.key === 'backgroundMusic') {
    return true;
  }
  if (field.type === 'media' || field.type === 'date') {
    return true;
  }
  if (CORE_TEXT_KEYS.has(field.key)) {
    return true;
  }
  if (field.type === 'text' || field.type === 'textarea') {
    return order.allowText;
  }
  return true;
}

export default function ClientSubmissionForm({
  initialOrder,
  whatsappNumber,
}: ClientSubmissionFormProps) {
  const router = useRouter();
  const [order, setOrder] = useState<PublicOrderSubmissionDTO>(initialOrder);
  const [values, setValues] = useState<FormValues>(() =>
    buildInitialValues(initialOrder),
  );

  // Slug state & real-time checker
  const [desiredSlug, setDesiredSlug] = useState<string>(() => {
    if (initialOrder.desiredSlug) {
      return sanitizeClientSlug(initialOrder.desiredSlug);
    }
    const existing = initialOrder.submissionData ?? {};
    const receiver =
      typeof existing.receiverName === 'string' ? existing.receiverName : '';
    const sender =
      typeof existing.senderName === 'string' ? existing.senderName : '';
    const seed =
      sender && receiver
        ? `${sender}-${receiver}`
        : receiver || initialOrder.customerName;
    return sanitizeClientSlug(seed);
  });
  const [slugTouched, setSlugTouched] = useState<boolean>(
    Boolean(initialOrder.desiredSlug),
  );
  const [slugCheck, setSlugCheck] = useState<SlugCheckState>({
    status: 'idle',
    message: '',
  });

  // Hybrid Audio Library state
  const [libraryTracks, setLibraryTracks] = useState<PublicAudioLibraryTrack[]>(
    [],
  );
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [audioMode, setAudioMode] = useState<'library' | 'custom'>('library');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [musicStartTimeInput, setMusicStartTimeInput] = useState<string>(() => {
    const raw = initialOrder.submissionData?.musicStartTime;
    const secs = parseTimestampToSeconds(
      raw as string | number | null | undefined,
    );
    return secs > 0 ? formatSecondsToTimestamp(secs) : '';
  });

  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const musicStartSeconds = useMemo(
    () => parseTimestampToSeconds(musicStartTimeInput),
    [musicStartTimeInput],
  );

  const editableFields = useMemo(
    () =>
      order.schema.fields.filter((field) =>
        isFieldEditableForOrder(field, order),
      ),
    [order],
  );

  const hasMusicSchemaField = useMemo(
    () => editableFields.some((f) => f.type === 'music'),
    [editableFields],
  );

  const lockedTextCount = useMemo(
    () =>
      order.schema.fields.filter(
        (field) =>
          (field.type === 'text' || field.type === 'textarea') &&
          !isFieldEditableForOrder(field, order),
      ).length,
    [order],
  );

  const totalUploadedPhotos = useMemo(() => {
    let count = 0;
    for (const field of order.schema.fields) {
      if (field.type !== 'media') continue;
      const val = values[field.key];
      if (Array.isArray(val)) {
        count += val.length;
      } else if (isMediaItem(val)) {
        count += 1;
      }
    }
    return count;
  }, [order.schema.fields, values]);

  const remainingPhotoSlots = Math.max(0, order.maxPhotos - totalUploadedPhotos);

  const isPendingPayment =
    order.orderStatus === 'PENDING_PAYMENT' ||
    order.orderStatus === 'NEW' ||
    order.orderStatus === 'WAITING_PAYMENT';

  const isOpenForSubmission = order.orderStatus === 'PAID_AWAITING_SUBMISSION';

  const isLockedSummary = !isPendingPayment && !isOpenForSubmission;

  // Muat pustaka audio publik dari AudioAsset
  useEffect(() => {
    let active = true;
    async function loadAudioLibrary() {
      try {
        const res = await fetch('/api/audio/library');
        if (res.ok && active) {
          const json = (await res.json()) as {
            tracks?: PublicAudioLibraryTrack[];
          };
          setLibraryTracks(Array.isArray(json.tracks) ? json.tracks : []);
        }
      } catch (err) {
        console.warn('[AUDIO_LIBRARY_LOAD_WARN]', err);
      } finally {
        if (active) setLoadingLibrary(false);
      }
    }
    void loadAudioLibrary();
    return () => {
      active = false;
    };
  }, []);

  // Otomatis sinkronkan desiredSlug dari nama pasangan/penerima selama belum diedit manual
  const senderVal =
    typeof values.senderName === 'string' ? values.senderName : '';
  const receiverVal =
    typeof values.receiverName === 'string' ? values.receiverName : '';

  useEffect(() => {
    if (!isOpenForSubmission || slugTouched) return;
    const combined =
      senderVal.trim() && receiverVal.trim()
        ? `${senderVal.trim()}-${receiverVal.trim()}`
        : receiverVal.trim() || senderVal.trim() || order.customerName;
    const nextSlug = sanitizeClientSlug(combined);
    if (nextSlug) {
      setDesiredSlug(nextSlug);
    }
  }, [
    senderVal,
    receiverVal,
    order.customerName,
    slugTouched,
    isOpenForSubmission,
  ]);

  // Real-time check ketersediaan slug (debounced)
  useEffect(() => {
    if (!isOpenForSubmission) return;
    const trimmed = desiredSlug.trim();
    if (!trimmed) {
      setSlugCheck({ status: 'idle', message: '' });
      return;
    }

    let cancelled = false;
    setSlugCheck({
      status: 'checking',
      message: 'Memeriksa ketersediaan link...',
    });

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/websites/check-slug?slug=${encodeURIComponent(trimmed)}`,
        );
        const json = (await res.json()) as {
          available?: boolean;
          message?: string;
          suggestion?: string;
        };
        if (cancelled) return;

        if (json.available) {
          setSlugCheck({
            status: 'available',
            message: json.message || `Link "/${trimmed}" tersedia!`,
          });
        } else {
          setSlugCheck({
            status: 'unavailable',
            message: json.message || 'Link tidak tersedia.',
            suggestion: json.suggestion,
          });
        }
      } catch {
        if (!cancelled) {
          setSlugCheck({ status: 'idle', message: '' });
        }
      }
    }, 380);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [desiredSlug, isOpenForSubmission]);

  function buildWhatsappHref(message: string): string | null {
    if (!whatsappNumber) return null;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
  }

  async function cleanupCloudinaryAsset(
    oldPublicId: string,
    resourceType: string,
  ): Promise<void> {
    try {
      await fetch('/api/upload/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionToken: order.submissionToken,
          oldPublicId,
          resourceType:
            resourceType === 'audio' || resourceType === 'video'
              ? 'video'
              : 'image',
        }),
      });
    } catch (err) {
      console.warn('[CLEANUP_ASSET_WARN]', err);
    }
  }

  async function uploadSignedImage(
    file: File,
    slotKey: string,
  ): Promise<SubmittedMediaItem> {
    const ext = getFileExtension(file.name);
    const mime = (file.type || '').toLowerCase();

    if (ext === 'svg' || ext === 'svgz' || mime.includes('svg')) {
      throw new Error('Format SVG tidak diizinkan demi keamanan.');
    }

    if (!ALLOWED_IMAGE_EXT.has(ext)) {
      throw new Error(
        'Format foto tidak didukung. Gunakan JPG, JPEG, PNG, WEBP, atau HEIC.',
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error('Ukuran file maksimal 15 MB.');
    }

    const signRes = await fetch('/api/upload/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionToken: order.submissionToken,
        slotType: 'image',
        slotKey,
        fileName: file.name,
        mimeType: file.type || undefined,
        fileSize: file.size,
      }),
    });

    const signJson = await signRes.json();
    if (!signRes.ok) {
      throw new Error(
        signJson.message || signJson.error || 'Gagal mendapatkan izin unggah.',
      );
    }

    const {
      signature,
      timestamp,
      folder,
      apiKey,
      cloudName,
      resourceType,
      allowedFormats,
      transformation,
    } = signJson as {
      signature: string;
      timestamp: number;
      folder: string;
      apiKey: string;
      cloudName: string;
      resourceType: 'image' | 'video';
      allowedFormats: string;
      transformation?: string;
    };

    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', apiKey);
    formData.append('timestamp', String(timestamp));
    formData.append('signature', signature);
    formData.append('folder', folder);
    formData.append('allowed_formats', allowedFormats);
    if (transformation) {
      formData.append('transformation', transformation);
    }

    const cloudRes = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
      {
        method: 'POST',
        body: formData,
      },
    );

    const cloudJson = await cloudRes.json();
    if (!cloudRes.ok) {
      throw new Error(
        cloudJson.error?.message || 'Unggah ke server media gagal.',
      );
    }

    const uploadedItem: SubmittedMediaItem = {
      publicId: String(cloudJson.public_id),
      secureUrl: String(cloudJson.secure_url),
      resourceType: 'image',
      bytes: typeof cloudJson.bytes === 'number' ? cloudJson.bytes : file.size,
    };

    const registerRes = await fetch('/api/upload/sign', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionToken: order.submissionToken,
        slotKey,
        publicId: uploadedItem.publicId,
        secureUrl: uploadedItem.secureUrl,
        resourceType: uploadedItem.resourceType,
        bytes: uploadedItem.bytes ?? 0,
      }),
    });

    if (!registerRes.ok) {
      await cleanupCloudinaryAsset(
        uploadedItem.publicId,
        uploadedItem.resourceType,
      );
      const regJson = await registerRes.json().catch(() => ({}));
      throw new Error(
        regJson.message || regJson.error || 'Gagal mencatat file unggahan.',
      );
    }

    return uploadedItem;
  }

  /**
   * Upload audio dengan deduplikasi SHA-256 via `crypto.subtle.digest`:
   * 1. Hitung SHA-256 di browser.
   * 2. Cek `POST /api/audio/check-hash` -> jika sudah ada, pakai langsung tanpa upload Cloudinary!
   * 3. Jika belum ada, minta signature `truelove/audio` (`resource_type: video`, `mp3,m4a`), upload,
   *    dan simpan `sha256Hash` ke `AudioAsset` (`isPublicLibrary: false`).
   */
  async function uploadOrReuseCustomAudio(
    file: File,
    slotKey: string,
  ): Promise<{ item: SubmittedAudioItem; deduplicated: boolean }> {
    const ext = getFileExtension(file.name);
    const mime = (file.type || '').toLowerCase();

    if (ext === 'svg' || ext === 'svgz' || mime.includes('svg')) {
      throw new Error('Format SVG tidak diizinkan demi keamanan.');
    }
    if (!ALLOWED_AUDIO_EXT.has(ext)) {
      throw new Error('Format audio tidak didukung. Gunakan MP3 atau M4A.');
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error('Ukuran file audio maksimal 15 MB.');
    }

    const baseTitle = file.name.replace(/\.[^.]+$/, '').trim() || 'Custom Audio';

    // 1. Hitung SHA-256 di browser
    let sha256Hash = '';
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      sha256Hash = await computeFileSha256Hex(file);
    }

    // 2. Cek deduplikasi SHA-256 di server
    if (sha256Hash) {
      const hashRes = await fetch('/api/audio/check-hash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sha256Hash,
          submissionToken: order.submissionToken,
        }),
      });

      if (hashRes.ok) {
        const hashJson = (await hashRes.json()) as {
          exists?: boolean;
          title?: string;
          artist?: string | null;
          publicId?: string;
          secureUrl?: string;
        };

        if (hashJson.exists && hashJson.secureUrl) {
          return {
            deduplicated: true,
            item: {
              source: 'custom',
              title: hashJson.title || baseTitle,
              artist: hashJson.artist ?? null,
              publicId: hashJson.publicId,
              secureUrl: hashJson.secureUrl,
              sha256Hash,
              resourceType: 'audio',
              bytes: file.size,
            },
          };
        }
      }
    }

    // 3. Belum ada di database -> lakukan signed upload ke folder truelove/audio
    const signRes = await fetch('/api/upload/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionToken: order.submissionToken,
        slotType: 'audio',
        slotKey,
        fileName: file.name,
        mimeType: file.type || undefined,
        fileSize: file.size,
      }),
    });

    const signJson = await signRes.json();
    if (!signRes.ok) {
      throw new Error(
        signJson.message || signJson.error || 'Gagal mendapatkan izin unggah audio.',
      );
    }

    const {
      signature,
      timestamp,
      folder,
      apiKey,
      cloudName,
      resourceType,
      allowedFormats,
    } = signJson as {
      signature: string;
      timestamp: number;
      folder: string;
      apiKey: string;
      cloudName: string;
      resourceType: 'video';
      allowedFormats: string;
    };

    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', apiKey);
    formData.append('timestamp', String(timestamp));
    formData.append('signature', signature);
    formData.append('folder', folder);
    formData.append('allowed_formats', allowedFormats);

    const cloudRes = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
      {
        method: 'POST',
        body: formData,
      },
    );

    const cloudJson = await cloudRes.json();
    if (!cloudRes.ok) {
      throw new Error(
        cloudJson.error?.message || 'Unggah audio ke server media gagal.',
      );
    }

    const uploadedAudio: SubmittedAudioItem = {
      source: 'custom',
      title: baseTitle,
      publicId: String(cloudJson.public_id),
      secureUrl: String(cloudJson.secure_url),
      ...(sha256Hash ? { sha256Hash } : {}),
      resourceType: 'audio',
      bytes: typeof cloudJson.bytes === 'number' ? cloudJson.bytes : file.size,
    };

    // 4. Catat ke OrderAsset & simpan sha256Hash ke AudioAsset (isPublicLibrary: false)
    const registerRes = await fetch('/api/upload/sign', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionToken: order.submissionToken,
        slotKey,
        publicId: uploadedAudio.publicId,
        secureUrl: uploadedAudio.secureUrl,
        resourceType: 'audio',
        bytes: uploadedAudio.bytes ?? 0,
        ...(sha256Hash ? { sha256Hash } : {}),
        title: baseTitle,
      }),
    });

    if (!registerRes.ok) {
      const regJson = await registerRes.json().catch(() => ({}));
      throw new Error(
        regJson.message || regJson.error || 'Gagal mencatat audio unggahan.',
      );
    }

    return { item: uploadedAudio, deduplicated: false };
  }

  async function handlePhotoUpload(
    field: TemplateField,
    fileList: FileList | null,
  ) {
    if (!fileList || fileList.length === 0) return;

    setSlotErrors((prev) => ({ ...prev, [field.key]: '' }));
    setFormError(null);

    const selectedFiles = Array.from(fileList);
    const currentValue = values[field.key];
    const isReplacingSingle = !field.multiple && isMediaItem(currentValue);

    const maxToUpload = field.multiple
      ? Math.min(selectedFiles.length, remainingPhotoSlots)
      : isReplacingSingle || remainingPhotoSlots > 0
        ? 1
        : 0;

    if (maxToUpload <= 0) {
      setSlotErrors((prev) => ({
        ...prev,
        [field.key]: `Kuota foto paket Anda (${order.maxPhotos} foto) sudah penuh. Hapus foto lama jika ingin mengganti.`,
      }));
      return;
    }

    if (field.multiple && selectedFiles.length > maxToUpload) {
      setSlotErrors((prev) => ({
        ...prev,
        [field.key]: `Hanya ${maxToUpload} foto pertama yang diunggah agar sesuai kuota paket (${order.maxPhotos} foto).`,
      }));
    }

    setUploadingSlot(field.key);
    try {
      const filesToProcess = selectedFiles.slice(0, maxToUpload);
      const newlyUploaded: SubmittedMediaItem[] = [];

      for (const file of filesToProcess) {
        const uploaded = await uploadSignedImage(file, field.key);
        newlyUploaded.push(uploaded);
      }

      if (field.multiple) {
        const existingList = Array.isArray(currentValue) ? currentValue : [];
        setValues((prev) => ({
          ...prev,
          [field.key]: [...existingList, ...newlyUploaded],
        }));
      } else {
        const oldItem = isMediaItem(currentValue) ? currentValue : null;
        setValues((prev) => ({
          ...prev,
          [field.key]: newlyUploaded[0] ?? null,
        }));
        if (oldItem) {
          void cleanupCloudinaryAsset(oldItem.publicId, oldItem.resourceType);
        }
      }
    } catch (err) {
      setSlotErrors((prev) => ({
        ...prev,
        [field.key]:
          err instanceof Error ? err.message : 'Gagal mengunggah foto.',
      }));
    } finally {
      setUploadingSlot(null);
      const inputEl = fileInputsRef.current[field.key];
      if (inputEl) inputEl.value = '';
    }
  }

  async function handleRemovePhoto(field: TemplateField, index?: number) {
    const currentValue = values[field.key];
    setSlotErrors((prev) => ({ ...prev, [field.key]: '' }));

    if (field.multiple && Array.isArray(currentValue) && index !== undefined) {
      const target = currentValue[index];
      setValues((prev) => ({
        ...prev,
        [field.key]: currentValue.filter((_, idx) => idx !== index),
      }));
      if (target) {
        await cleanupCloudinaryAsset(target.publicId, target.resourceType);
      }
      return;
    }

    if (!field.multiple && isMediaItem(currentValue)) {
      setValues((prev) => ({ ...prev, [field.key]: null }));
      await cleanupCloudinaryAsset(
        currentValue.publicId,
        currentValue.resourceType,
      );
    }
  }

  async function handleCustomAudioUpload(
    slotKey: string,
    fileList: FileList | null,
  ) {
    if (!fileList || fileList.length === 0) return;

    setSlotErrors((prev) => ({ ...prev, [slotKey]: '' }));
    setAudioNotice(null);
    setFormError(null);
    setUploadingSlot(slotKey);

    try {
      const file = fileList[0];
      const currentValue = values[slotKey];
      const oldAudioPublicId =
        isAudioItem(currentValue) && currentValue.source === 'custom'
          ? currentValue.publicId
          : undefined;

      const { item, deduplicated } = await uploadOrReuseCustomAudio(
        file,
        slotKey,
      );

      setValues((prev) => ({
        ...prev,
        [slotKey]: item,
      }));

      if (deduplicated) {
        setAudioNotice(
          `✓ File "${item.title}" terdeteksi identik di server (SHA-256) — langsung dipakai tanpa upload ulang!`,
        );
      } else {
        setAudioNotice(`✓ Audio "${item.title}" berhasil diunggah.`);
      }

      if (oldAudioPublicId && oldAudioPublicId !== item.publicId) {
        void cleanupCloudinaryAsset(oldAudioPublicId, 'audio');
      }
    } catch (err) {
      setSlotErrors((prev) => ({
        ...prev,
        [slotKey]:
          err instanceof Error ? err.message : 'Gagal mengunggah audio.',
      }));
    } finally {
      setUploadingSlot(null);
      const inputEl = fileInputsRef.current[slotKey];
      if (inputEl) inputEl.value = '';
    }
  }

  async function handleRemoveAudio(slotKey: string) {
    const currentValue = values[slotKey];
    setValues((prev) => ({ ...prev, [slotKey]: null }));
    setAudioNotice(null);
    if (
      isAudioItem(currentValue) &&
      currentValue.source === 'custom' &&
      currentValue.publicId
    ) {
      await cleanupCloudinaryAsset(currentValue.publicId, 'audio');
    }
  }

  function seekAudioPreview(seconds: number, autoPlay = false) {
    const audio = audioPreviewRef.current;
    if (!audio) return;

    const applySeek = () => {
      if (
        seconds > 0 &&
        Number.isFinite(audio.duration) &&
        audio.duration > 0
      ) {
        audio.currentTime =
          seconds < audio.duration
            ? seconds
            : Math.max(0, audio.duration - 1);
      } else {
        audio.currentTime = 0;
      }

      if (autoPlay) {
        void audio.play().catch(() => {
          // Abaikan jika browser memblokir autoplay
        });
      }
    };

    if (audio.readyState >= 1) {
      applySeek();
    } else {
      audio.addEventListener('loadedmetadata', applySeek, { once: true });
      audio.load();
    }
  }

  function renderHybridAudioControl(
    slotKey: string,
    label: string,
    isRequired = false,
  ) {
    const currentVal = values[slotKey];
    const selectedAudio = isAudioItem(currentVal) ? currentVal : null;
    const isSlotUploading = uploadingSlot === slotKey;
    const slotErr = slotErrors[slotKey];
    const musicRequestVal =
      typeof values.musicRequestText === 'string'
        ? values.musicRequestText
        : '';

    const selectedLibraryUrl =
      selectedAudio?.source === 'library' ? selectedAudio.secureUrl : '';

    return (
      <div key={slotKey} className="sub-field sub-media-field">
        <div className="sub-media-head">
          <div>
            <label>
              {label}
              {isRequired && <span className="sub-req">*</span>}
            </label>
            <small className="sub-desc">
              Pilih lagu dari pustaka bawaan
              {order.allowCustomAudio
                ? ', unggah file audio sendiri (.mp3 / .m4a),'
                : ''}{' '}
              atau tulis request judul lagu / catatan musik untuk admin di bawah.
            </small>
          </div>

          {order.allowCustomAudio && (
            <div className="sub-audio-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={audioMode === 'library'}
                className={`sub-tab ${audioMode === 'library' ? 'is-active' : ''}`}
                onClick={() => setAudioMode('library')}
              >
                Pustaka Lagu
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={audioMode === 'custom'}
                className={`sub-tab ${audioMode === 'custom' ? 'is-active' : ''}`}
                onClick={() => setAudioMode('custom')}
              >
                Upload Lagu Sendiri (.mp3 / .m4a)
              </button>
            </div>
          )}
        </div>

        {/* TAB 1: DROPDOWN PUSTAKA LAGU (SEMUA PAKET) */}
        {(audioMode === 'library' || !order.allowCustomAudio) && (
          <div className="sub-audio-panel">
            {loadingLibrary ? (
              <p className="sub-desc">Memuat daftar pustaka lagu...</p>
            ) : (
              <select
                className="sub-input"
                aria-label="Pilih lagu dari pustaka"
                value={selectedLibraryUrl}
                onChange={(e) => {
                  const nextUrl = e.target.value;
                  setAudioNotice(null);
                  if (!nextUrl) {
                    setValues((prev) => ({ ...prev, [slotKey]: null }));
                    return;
                  }
                  const matched = libraryTracks.find(
                    (t) => t.secureUrl === nextUrl,
                  );
                  if (matched) {
                    setValues((prev) => ({
                      ...prev,
                      [slotKey]: {
                        source: 'library',
                        title: matched.title,
                        artist: matched.artist,
                        publicId: matched.publicId || undefined,
                        secureUrl: matched.secureUrl,
                        resourceType: 'audio',
                      },
                    }));
                  }
                }}
              >
                <option value="">
                  {libraryTracks.length > 0
                    ? '-- Pilih Lagu dari Pustaka --'
                    : '-- Belum ada lagu di pustaka --'}
                </option>
                {libraryTracks.map((track) => (
                  <option key={track.id} value={track.secureUrl}>
                    {track.title}
                    {track.artist ? ` — ${track.artist}` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* TAB 2: UPLOAD LAGU SENDIRI (KHUSUS allowCustomAudio: true) */}
        {order.allowCustomAudio && audioMode === 'custom' && (
          <div className="sub-audio-panel">
            <input
              ref={(el) => {
                fileInputsRef.current[slotKey] = el;
              }}
              type="file"
              accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a"
              hidden
              onChange={(e) =>
                void handleCustomAudioUpload(slotKey, e.target.files)
              }
            />
            <button
              type="button"
              className="sub-dropzone sub-dropzone-compact"
              disabled={isSlotUploading || Boolean(uploadingSlot)}
              onClick={() => fileInputsRef.current[slotKey]?.click()}
            >
              <span>🎵</span>
              <strong>
                {isSlotUploading
                  ? 'Memeriksa SHA-256 & mengunggah audio...'
                  : selectedAudio?.source === 'custom'
                    ? 'Ganti File Audio (.mp3 / .m4a)'
                    : 'Upload Lagu Sendiri (.mp3 / .m4a)'}
              </strong>
              <small>
                Otomatis deduplikasi SHA-256 · Maks. 15 MB · Hanya MP3/M4A
              </small>
            </button>
          </div>
        )}

        {/* AUDIO PREVIEW BAWAAN BROWSER */}
        {selectedAudio?.secureUrl && (
          <div className="sub-audio-preview">
            <div className="sub-audio-meta">
              <span className="sub-audio-tag">
                {selectedAudio.source === 'library'
                  ? 'PUSTAKA LAGU'
                  : 'UPLOAD SENDIRI'}
              </span>
              <strong>
                {selectedAudio.title || 'Lagu Terpilih'}
                {selectedAudio.artist ? ` · ${selectedAudio.artist}` : ''}
              </strong>
            </div>
            <div className="sub-audio-controls">
              <audio
                ref={audioPreviewRef}
                controls
                preload="metadata"
                src={selectedAudio.secureUrl}
                onLoadedMetadata={(e) => {
                  const audio = e.currentTarget;
                  if (
                    musicStartSeconds > 0 &&
                    Number.isFinite(audio.duration) &&
                    musicStartSeconds < audio.duration
                  ) {
                    audio.currentTime = musicStartSeconds;
                  }
                }}
                onPlay={(e) => {
                  const audio = e.currentTarget;
                  if (
                    musicStartSeconds > 0 &&
                    Number.isFinite(audio.duration) &&
                    musicStartSeconds < audio.duration &&
                    audio.currentTime < 1
                  ) {
                    audio.currentTime = musicStartSeconds;
                  }
                }}
              />
              <button
                type="button"
                className="sub-btn sub-btn-outline sub-btn-sm"
                onClick={() => seekAudioPreview(musicStartSeconds, true)}
              >
                ▶ Preview dari {formatSecondsToTimestamp(musicStartSeconds)}
              </button>
              <button
                type="button"
                className="sub-btn sub-btn-ghost sub-btn-sm"
                onClick={() => void handleRemoveAudio(slotKey)}
              >
                Hapus
              </button>
            </div>
          </div>
        )}

        {audioNotice && <p className="sub-field-success">{audioNotice}</p>}

        {/* PENGATURAN WAKTU MULAI MUSIK (MENIT:DETIK) */}
        <div className="sub-music-request-box">
          <label htmlFor="field-musicStartTime">
            Mulai dari Menit:Detik (Opsional)
          </label>
          <small className="sub-desc">
            Ingin lagu langsung mulai dari bagian reff? Masukkan format
            menit:detik (contoh: 00:45 atau 01:15). Kosongkan atau isi 00:00
            untuk mulai dari awal.
          </small>
          <div className="sub-start-time-row">
            <input
              id="field-musicStartTime"
              type="text"
              inputMode="numeric"
              className="sub-input sub-start-time-input"
              placeholder="00:00"
              value={musicStartTimeInput}
              onChange={(e) => {
                const nextVal = e.target.value;
                setMusicStartTimeInput(nextVal);
                const parsedSec = parseTimestampToSeconds(nextVal);
                if (selectedAudio?.secureUrl) {
                  seekAudioPreview(parsedSec, false);
                }
              }}
              onBlur={() => {
                if (!musicStartTimeInput.trim()) return;
                const parsedSec = parseTimestampToSeconds(musicStartTimeInput);
                setMusicStartTimeInput(
                  parsedSec > 0 ? formatSecondsToTimestamp(parsedSec) : '00:00',
                );
              }}
            />
            {musicStartSeconds > 0 && (
              <span className="sub-start-time-badge">
                Mulai di {formatSecondsToTimestamp(musicStartSeconds)} (
                {musicStartSeconds} detik)
              </span>
            )}
          </div>
        </div>

        {/* INPUT TEKS REQUEST LAGU / CATATAN MUSIK UNTUK ADMIN (SEMUA PAKET) */}
        <div className="sub-music-request-box">
          <label htmlFor="field-musicRequestText">
            Request Judul Lagu / Link Referensi untuk Admin
          </label>
          <small className="sub-desc">
            Tersedia untuk semua paket — isi jika ingin request lagu lain,
            menambahkan link YouTube/Spotify, atau catatan mulai detik lagu.
          </small>
          <input
            id="field-musicRequestText"
            type="text"
            className="sub-input"
            placeholder="Contoh: Nadin Amizah - Bertaut (mulai detik 0:45) atau link YouTube/Spotify"
            value={musicRequestVal}
            onChange={(e) =>
              setValues((prev) => ({
                ...prev,
                musicRequestText: e.target.value,
              }))
            }
          />
        </div>

        {slotErr && <p className="sub-field-error">{slotErr}</p>}
      </div>
    );
  }

  async function handleFinalSubmit() {
    if (isSubmitting || uploadingSlot) return;
    setFormError(null);

    for (const field of editableFields) {
      if (!field.required) continue;
      const val = values[field.key];
      if (field.type === 'media') {
        const hasMedia = Array.isArray(val)
          ? val.length > 0
          : isMediaItem(val);
        if (!hasMedia) {
          setFormError(`Slot "${field.label}" wajib diisi sebelum dikirim.`);
          setConfirmReady(false);
          return;
        }
      } else if (field.type === 'music') {
        const hasSelectedAudio =
          isAudioItem(val) ||
          (typeof val === 'string' && val.trim() !== '');
        const hasMusicRequest =
          typeof values.musicRequestText === 'string' &&
          values.musicRequestText.trim() !== '';
        if (!hasSelectedAudio && !hasMusicRequest) {
          setFormError(
            `Bagian "${field.label}" wajib diisi: pilih lagu dari pustaka, unggah file audio, atau isi request lagu untuk admin.`,
          );
          setConfirmReady(false);
          return;
        }
      } else if (typeof val !== 'string' || val.trim() === '') {
        setFormError(`Kolom "${field.label}" wajib diisi sebelum dikirim.`);
        setConfirmReady(false);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/submit/${encodeURIComponent(order.submissionToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            desiredSlug: sanitizeClientSlug(desiredSlug),
            submissionData: {
              ...values,
              musicStartTime: parseTimestampToSeconds(musicStartTimeInput),
            },
          }),
        },
      );

      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json.message || json.error || 'Gagal menyimpan data pesanan.',
        );
      }

      if (json.order) {
        setOrder(json.order as PublicOrderSubmissionDTO);
      }
      setConfirmReady(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      router.refresh();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat mengirim data.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="sub-root">
      <style>{css}</style>

      <div className="sub-container">
        <header className="sub-header">
          <div className="sub-brand">
            TRUELOVE<span>.</span>
          </div>
          <span className="sub-pill">PORTAL PENGISIAN DATA PEMBELI</span>
        </header>

        {/* Ringkasan Identitas Pesanan */}
        <section className="sub-meta-card">
          <div className="sub-meta-row">
            <div>
              <span className="sub-meta-label">PEMESAN</span>
              <strong className="sub-meta-value">{order.customerName}</strong>
            </div>
            <div>
              <span className="sub-meta-label">PAKET</span>
              <strong className="sub-meta-value">{order.packageName}</strong>
            </div>
            <div>
              <span className="sub-meta-label">DESAIN</span>
              <strong className="sub-meta-value">
                {order.templateName ?? order.occasion}
              </strong>
            </div>
          </div>

          <div className="sub-quota-bar">
            <span className="sub-quota-chip">
              📸 Kuota Foto:{' '}
              <strong>
                {totalUploadedPhotos} / {order.maxPhotos}
              </strong>
            </span>
            <span className="sub-quota-chip">
              🎵 Audio:{' '}
              <strong>
                {order.allowCustomAudio
                  ? 'Pustaka + Upload MP3/M4A'
                  : 'Pustaka Lagu'}
              </strong>
            </span>
            <span className="sub-quota-chip">
              ✍️ Teks:{' '}
              <strong>
                {order.allowText ? 'Kustom Penuh' : 'Nama & Judul Inti'}
              </strong>
            </span>
          </div>
        </section>

        {/* STATE 1: MENUNGGU PEMBAYARAN */}
        {isPendingPayment && (
          <section className="sub-status-card sub-status-waiting">
            <div className="sub-status-icon" aria-hidden="true">
              ⏳
            </div>
            <h1>Menunggu Konfirmasi Pembayaran</h1>
            <p>
              Terima kasih, <strong>{order.customerName}</strong>! Pesanan Anda
              sedang menunggu verifikasi pembayaran oleh Admin TRUELOVE melalui
              WhatsApp. Begitu pembayaran dikonfirmasi, formulir pengisian teks,
              foto, dan musik akan otomatis terbuka di halaman ini.
            </p>
            <div className="sub-status-actions">
              {buildWhatsappHref(
                `Halo Admin TRUELOVE, saya ${order.customerName}. Saya ingin konfirmasi pembayaran untuk pesanan saya agar form pengisian data bisa dibuka.`,
              ) && (
                <a
                  className="sub-btn sub-btn-primary"
                  href={
                    buildWhatsappHref(
                      `Halo Admin TRUELOVE, saya ${order.customerName}. Saya ingin konfirmasi pembayaran untuk pesanan saya agar form pengisian data bisa dibuka.`,
                    ) ?? '#'
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Konfirmasi via WhatsApp Admin
                </a>
              )}
              <button
                type="button"
                className="sub-btn sub-btn-ghost"
                onClick={() => router.refresh()}
              >
                Periksa Status Terbaru
              </button>
            </div>
          </section>
        )}

        {/* STATE 2: FORM DINAMIS SELF-SERVICE */}
        {isOpenForSubmission && (
          <section className="sub-form-card">
            <div className="sub-form-head">
              <span className="sub-status-badge sub-badge-open">
                ✓ PEMBAYARAN TERKONFIRMASI · SIAP ISI DATA
              </span>
              <h1>Lengkapi Data Hadiah Digital Anda</h1>
              <p>
                Isi detail cerita, pilih alamat link website, dan unggah foto
                terbaik Anda di bawah ini. Semua foto diunggah aman pada
                resolusi penuh.
              </p>
            </div>

            {lockedTextCount > 0 && (
              <div className="sub-info-banner">
                Paket <strong>{order.packageName}</strong> mencakup kustomisasi
                nama, judul utama, tanggal, dan foto. Teks cerita bawaan
                template akan digunakan secara otomatis agar tampilan tetap
                rapi.
              </div>
            )}

            <div className="sub-fields">
              {editableFields.map((field) => {
                const value = values[field.key];
                const slotErr = slotErrors[field.key];
                const isSlotUploading = uploadingSlot === field.key;

                if (field.type === 'text' || field.type === 'date') {
                  return (
                    <div key={field.key} className="sub-field">
                      <label htmlFor={`field-${field.key}`}>
                        {field.label}
                        {field.required && <span className="sub-req">*</span>}
                      </label>
                      {field.description && (
                        <small className="sub-desc">{field.description}</small>
                      )}
                      <input
                        id={`field-${field.key}`}
                        type={field.type === 'date' ? 'date' : 'text'}
                        className="sub-input"
                        required={field.required}
                        placeholder={field.placeholder}
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) =>
                          setValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  );
                }

                if (field.type === 'textarea') {
                  return (
                    <div key={field.key} className="sub-field">
                      <label htmlFor={`field-${field.key}`}>
                        {field.label}
                        {field.required && <span className="sub-req">*</span>}
                      </label>
                      {field.description && (
                        <small className="sub-desc">{field.description}</small>
                      )}
                      <textarea
                        id={`field-${field.key}`}
                        rows={4}
                        className="sub-textarea"
                        required={field.required}
                        placeholder={field.placeholder}
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) =>
                          setValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  );
                }

                if (field.type === 'media') {
                  const mediaList = field.multiple
                    ? Array.isArray(value)
                      ? value
                      : []
                    : isMediaItem(value)
                      ? [value]
                      : [];

                  return (
                    <div key={field.key} className="sub-field sub-media-field">
                      <div className="sub-media-head">
                        <div>
                          <label>
                            {field.label}
                            {field.required && (
                              <span className="sub-req">*</span>
                            )}
                          </label>
                          <small className="sub-desc">
                            {field.description ||
                              'Format: JPG, PNG, WEBP, HEIC (maks. 15 MB · bukan SVG)'}
                          </small>
                        </div>

                        <button
                          type="button"
                          className="sub-btn sub-btn-outline"
                          disabled={
                            isSlotUploading ||
                            Boolean(uploadingSlot) ||
                            (field.multiple && remainingPhotoSlots <= 0) ||
                            (!field.multiple &&
                              mediaList.length === 0 &&
                              remainingPhotoSlots <= 0)
                          }
                          onClick={() =>
                            fileInputsRef.current[field.key]?.click()
                          }
                        >
                          {isSlotUploading
                            ? 'Mengunggah...'
                            : field.multiple
                              ? `+ Tambah Foto (Sisa ${remainingPhotoSlots})`
                              : mediaList.length > 0
                                ? 'Ganti Foto'
                                : 'Pilih Foto'}
                        </button>
                      </div>

                      <input
                        ref={(el) => {
                          fileInputsRef.current[field.key] = el;
                        }}
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.heic,image/jpeg,image/png,image/webp,image/heic"
                        multiple={Boolean(field.multiple)}
                        hidden
                        onChange={(e) =>
                          void handlePhotoUpload(field, e.target.files)
                        }
                      />

                      {mediaList.length > 0 ? (
                        <div className="sub-media-grid">
                          {mediaList.map((item, idx) => (
                            <div
                              key={`${item.publicId}-${idx}`}
                              className="sub-media-item"
                            >
                              <img
                                src={item.secureUrl}
                                alt={`${field.label} ${idx + 1}`}
                                className="sub-media-thumb"
                              />
                              <button
                                type="button"
                                className="sub-media-remove"
                                aria-label={`Hapus ${field.label} ${idx + 1}`}
                                onClick={() =>
                                  void handleRemovePhoto(field, idx)
                                }
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="sub-dropzone"
                          disabled={
                            isSlotUploading ||
                            Boolean(uploadingSlot) ||
                            remainingPhotoSlots <= 0
                          }
                          onClick={() =>
                            fileInputsRef.current[field.key]?.click()
                          }
                        >
                          <span>📸</span>
                          <strong>
                            {remainingPhotoSlots > 0
                              ? 'Ketuk untuk memilih foto'
                              : 'Kuota foto paket sudah penuh'}
                          </strong>
                          <small>JPG, JPEG, PNG, WEBP, HEIC · Maks. 15 MB</small>
                        </button>
                      )}

                      {slotErr && <p className="sub-field-error">{slotErr}</p>}
                    </div>
                  );
                }

                if (field.type === 'music') {
                  return renderHybridAudioControl(
                    field.key,
                    field.label,
                    Boolean(field.required),
                  );
                }

                return null;
              })}

              {/* Jika template tidak punya field music eksplisit, tetap tampilkan pemilih musik hybrid */}
              {!hasMusicSchemaField &&
                renderHybridAudioControl('backgroundMusic', 'Musik Latar')}

              {/* INPUT LINK WEBSITE (SLUG) + CEK KETERSEDIAAN REAL-TIME */}
              <div className="sub-field sub-slug-card">
                <label htmlFor="field-desiredSlug">
                  Link Website (Slug)
                </label>
                <small className="sub-desc">
                  Alamat link personal hadiah Anda. Otomatis diisi dari nama
                  pasangan/penerima dan dapat disesuaikan (huruf kecil, angka,
                  tanda hubung).
                </small>
                <div className="sub-slug-input-wrap">
                  <span className="sub-slug-prefix">truelove.id/</span>
                  <input
                    id="field-desiredSlug"
                    type="text"
                    className="sub-slug-input"
                    placeholder="dimas-nadia"
                    value={desiredSlug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setDesiredSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]/g, '-')
                          .replace(/-+/g, '-'),
                      );
                    }}
                    onBlur={() =>
                      setDesiredSlug((prev) => sanitizeClientSlug(prev))
                    }
                  />
                </div>

                {slugCheck.status !== 'idle' && (
                  <div
                    className={`sub-slug-status is-${slugCheck.status}`}
                    role="status"
                  >
                    <span>
                      {slugCheck.status === 'available'
                        ? '✓ '
                        : slugCheck.status === 'unavailable'
                          ? '✕ '
                          : '⋯ '}
                      {slugCheck.message}
                    </span>
                    {slugCheck.suggestion && (
                      <button
                        type="button"
                        className="sub-slug-suggest-btn"
                        onClick={() => {
                          setSlugTouched(true);
                          setDesiredSlug(slugCheck.suggestion ?? '');
                        }}
                      >
                        Pakai &ldquo;{slugCheck.suggestion}&rdquo;
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Catatan tambahan opsional */}
              <div className="sub-field">
                <label htmlFor="field-additionalNotes">
                  Catatan Tambahan untuk Tim Desain (Opsional)
                </label>
                <textarea
                  id="field-additionalNotes"
                  rows={3}
                  className="sub-textarea"
                  placeholder="Misalnya: urutan foto favorit, catatan pengucapan nama, atau detail kecil lainnya."
                  value={
                    typeof values.additionalNotes === 'string'
                      ? values.additionalNotes
                      : ''
                  }
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      additionalNotes: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            {formError && <div className="sub-error-box">{formError}</div>}

            <div className="sub-submit-footer">
              {!confirmReady ? (
                <button
                  type="button"
                  className="sub-btn sub-btn-primary sub-btn-block"
                  disabled={isSubmitting || Boolean(uploadingSlot)}
                  onClick={() => {
                    setFormError(null);
                    setConfirmReady(true);
                  }}
                >
                  {uploadingSlot
                    ? 'Menunggu unggahan selesai...'
                    : 'Kirim Data Final'}
                </button>
              ) : (
                <div className="sub-confirm-box">
                  <p>
                    <strong>Konfirmasi Pengiriman Final:</strong> Setelah
                    dikirim, formulir akan dikunci dan draf halaman hadiah Anda
                    otomatis dibuatkan untuk ditinjau &amp; diterbitkan oleh
                    Admin TRUELOVE.
                  </p>
                  <div className="sub-confirm-actions">
                    <button
                      type="button"
                      className="sub-btn sub-btn-primary"
                      disabled={isSubmitting}
                      onClick={() => void handleFinalSubmit()}
                    >
                      {isSubmitting
                        ? 'Menyimpan & Membuat Draft...'
                        : 'Ya, Kirim Data Final'}
                    </button>
                    <button
                      type="button"
                      className="sub-btn sub-btn-ghost"
                      disabled={isSubmitting}
                      onClick={() => setConfirmReady(false)}
                    >
                      Periksa Lagi
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* STATE 3: RINGKASAN TERKUNCI (READ-ONLY) */}
        {isLockedSummary && (
          <section className="sub-form-card">
            <div className="sub-form-head">
              <span className="sub-status-badge sub-badge-locked">
                {order.orderStatus === 'COMPLETED'
                  ? '✓ PESANAN SELESAI · ARSIP TERKUNCI'
                  : '🔒 DATA TERKIRIM · SEDANG DIPROSES'}
              </span>
              <h1>
                {order.orderStatus === 'COMPLETED'
                  ? 'Halaman Hadiah Anda Telah Selesai'
                  : 'Data Final Anda Sudah Kami Terima'}
              </h1>
              <p>
                Berikut ringkasan data yang telah terkunci untuk pesanan ini.
                Tim TRUELOVE akan menghubungi Anda melalui WhatsApp bila link
                hadiah sudah aktif.
              </p>
            </div>

            {(order.websiteSlug || order.desiredSlug) && (
              <div className="sub-summary-slug">
                <span className="sub-summary-label">LINK WEBSITE</span>
                <strong>/{order.websiteSlug || order.desiredSlug}</strong>
              </div>
            )}

            <div className="sub-summary-list">
              {order.schema.fields.map((field) => {
                const rawVal = order.submissionData?.[field.key];
                if (rawVal === undefined || rawVal === null || rawVal === '') {
                  return null;
                }

                if (field.type === 'media') {
                  const items = Array.isArray(rawVal)
                    ? rawVal.filter(isMediaItem)
                    : isMediaItem(rawVal)
                      ? [rawVal]
                      : [];
                  if (items.length === 0) return null;

                  return (
                    <div key={field.key} className="sub-summary-item">
                      <span className="sub-summary-label">{field.label}</span>
                      <div className="sub-media-grid">
                        {items.map((item, idx) => (
                          <div
                            key={`${item.publicId}-${idx}`}
                            className="sub-media-item"
                          >
                            <img
                              src={item.secureUrl}
                              alt={`${field.label} ${idx + 1}`}
                              className="sub-media-thumb"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }

                if (field.type === 'music') {
                  const audioUrl = extractAudioDisplayUrl(rawVal);
                  const title =
                    isAudioItem(rawVal) && rawVal.title
                      ? rawVal.title
                      : undefined;
                  const savedStartSec = parseTimestampToSeconds(
                    order.submissionData?.musicStartTime as
                      | string
                      | number
                      | null
                      | undefined,
                  );
                  if (audioUrl) {
                    return (
                      <div key={field.key} className="sub-summary-item">
                        <span className="sub-summary-label">{field.label}</span>
                        {title && <p className="sub-summary-text">{title}</p>}
                        {savedStartSec > 0 && (
                          <small className="sub-desc">
                            Mulai dari {formatSecondsToTimestamp(savedStartSec)}{' '}
                            ({savedStartSec} detik)
                          </small>
                        )}
                        <audio
                          controls
                          preload="metadata"
                          src={audioUrl}
                          onLoadedMetadata={(e) => {
                            const audio = e.currentTarget;
                            if (
                              savedStartSec > 0 &&
                              Number.isFinite(audio.duration) &&
                              savedStartSec < audio.duration
                            ) {
                              audio.currentTime = savedStartSec;
                            }
                          }}
                        />
                      </div>
                    );
                  }
                  if (typeof rawVal === 'string') {
                    return (
                      <div key={field.key} className="sub-summary-item">
                        <span className="sub-summary-label">{field.label}</span>
                        <p className="sub-summary-text">{rawVal}</p>
                      </div>
                    );
                  }
                  return null;
                }

                if (typeof rawVal === 'string') {
                  return (
                    <div key={field.key} className="sub-summary-item">
                      <span className="sub-summary-label">{field.label}</span>
                      <p className="sub-summary-text">{rawVal}</p>
                    </div>
                  );
                }

                return null;
              })}

              {!hasMusicSchemaField &&
                extractAudioDisplayUrl(
                  order.submissionData?.backgroundMusic,
                ) && (
                  <div className="sub-summary-item">
                    <span className="sub-summary-label">Musik Latar</span>
                    <audio
                      controls
                      preload="none"
                      src={extractAudioDisplayUrl(
                        order.submissionData?.backgroundMusic,
                      )}
                    />
                  </div>
                )}

              {parseTimestampToSeconds(
                order.submissionData?.musicStartTime as
                  | string
                  | number
                  | null
                  | undefined,
              ) > 0 && (
                <div className="sub-summary-item">
                  <span className="sub-summary-label">Waktu Mulai Musik</span>
                  <p className="sub-summary-text">
                    {formatSecondsToTimestamp(
                      parseTimestampToSeconds(
                        order.submissionData?.musicStartTime as
                          | string
                          | number
                          | null
                          | undefined,
                      ),
                    )}
                  </p>
                </div>
              )}

              {typeof order.submissionData?.musicRequestText === 'string' &&
                order.submissionData.musicRequestText.trim() !== '' && (
                  <div className="sub-summary-item">
                    <span className="sub-summary-label">
                      Request Lagu / Catatan Musik untuk Admin
                    </span>
                    <p className="sub-summary-text">
                      {order.submissionData.musicRequestText}
                    </p>
                  </div>
                )}

              {typeof order.submissionData?.additionalNotes === 'string' &&
                order.submissionData.additionalNotes.trim() !== '' && (
                  <div className="sub-summary-item">
                    <span className="sub-summary-label">Catatan Tambahan</span>
                    <p className="sub-summary-text">
                      {order.submissionData.additionalNotes}
                    </p>
                  </div>
                )}
            </div>

            {buildWhatsappHref(
              `Halo Admin TRUELOVE, saya ${order.customerName}. Saya sudah mengirim data final untuk pesanan saya.`,
            ) && (
              <div className="sub-status-actions">
                <a
                  className="sub-btn sub-btn-ghost"
                  href={
                    buildWhatsappHref(
                      `Halo Admin TRUELOVE, saya ${order.customerName}. Saya sudah mengirim data final untuk pesanan saya.`,
                    ) ?? '#'
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Hubungi Admin WhatsApp
                </a>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

const css = `
  .sub-root {
    min-height: 100svh;
    background: linear-gradient(165deg, #f9f4f0 0%, #f4ebe5 100%);
    color: #251b1b;
    padding: 28px 16px 64px;
  }

  .sub-root * {
    box-sizing: border-box;
  }

  .sub-container {
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .sub-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .sub-brand {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: -0.04em;
    color: #251b1b;
  }

  .sub-brand span {
    color: #8e354a;
  }

  .sub-pill {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #8e354a;
    background: rgba(142, 53, 74, 0.08);
    border: 1px solid rgba(142, 53, 74, 0.18);
    padding: 6px 12px;
    border-radius: 999px;
  }

  .sub-meta-card,
  .sub-status-card,
  .sub-form-card {
    background: #fffaf7;
    border: 1px solid rgba(70, 42, 45, 0.12);
    border-radius: 20px;
    padding: 24px;
    box-shadow: 0 14px 40px rgba(73, 35, 44, 0.06);
  }

  .sub-meta-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 14px;
  }

  .sub-meta-label {
    display: block;
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #766a68;
    margin-bottom: 4px;
  }

  .sub-meta-value {
    font-size: 1rem;
    color: #251b1b;
  }

  .sub-quota-bar {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid rgba(70, 42, 45, 0.1);
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .sub-quota-chip {
    font-size: 0.78rem;
    color: #5a4b4c;
    background: #f7f1ed;
    border: 1px solid rgba(70, 42, 45, 0.1);
    padding: 6px 11px;
    border-radius: 10px;
  }

  .sub-status-card {
    text-align: center;
    padding: 40px 26px;
  }

  .sub-status-icon {
    font-size: 2.6rem;
    margin-bottom: 10px;
  }

  .sub-status-card h1,
  .sub-form-head h1 {
    margin: 8px 0 10px;
    font-family: Georgia, 'Times New Roman', serif;
    font-size: clamp(1.5rem, 4.5vw, 2rem);
    font-weight: 600;
    color: #251b1b;
  }

  .sub-status-card p,
  .sub-form-head p {
    margin: 0;
    font-size: 0.94rem;
    line-height: 1.7;
    color: #655757;
  }

  .sub-status-actions {
    margin-top: 24px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
  }

  .sub-form-head {
    padding-bottom: 20px;
    border-bottom: 1px solid rgba(70, 42, 45, 0.1);
    margin-bottom: 22px;
  }

  .sub-status-badge {
    display: inline-block;
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    padding: 6px 12px;
    border-radius: 999px;
  }

  .sub-badge-open {
    background: #e9f7ef;
    color: #1c6b42;
    border: 1px solid #b8e3cb;
  }

  .sub-badge-locked {
    background: #f5eef8;
    color: #622236;
    border: 1px solid rgba(142, 53, 74, 0.25);
  }

  .sub-info-banner {
    background: #fdf6e9;
    border: 1px solid #ebd4a8;
    color: #6c4f1d;
    border-radius: 12px;
    padding: 12px 14px;
    font-size: 0.85rem;
    line-height: 1.55;
    margin-bottom: 20px;
  }

  .sub-fields {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .sub-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sub-field label {
    font-size: 0.9rem;
    font-weight: 600;
    color: #251b1b;
  }

  .sub-req {
    color: #b42318;
    margin-left: 4px;
  }

  .sub-desc {
    font-size: 0.78rem;
    color: #766a68;
    line-height: 1.45;
  }

  .sub-input,
  .sub-textarea {
    width: 100%;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(70, 42, 45, 0.2);
    background: #ffffff;
    color: #251b1b;
    font-size: 0.94rem;
    outline: none;
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
  }

  .sub-input:focus,
  .sub-textarea:focus {
    border-color: #8e354a;
    box-shadow: 0 0 0 3px rgba(142, 53, 74, 0.12);
  }

  .sub-textarea {
    resize: vertical;
    line-height: 1.6;
  }

  .sub-media-field,
  .sub-slug-card {
    padding: 16px;
    border-radius: 14px;
    background: #fcf7f4;
    border: 1px solid rgba(70, 42, 45, 0.12);
    gap: 12px;
  }

  .sub-media-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .sub-media-head label {
    display: block;
    margin-bottom: 2px;
  }

  /* Hybrid Audio Tabs */
  .sub-audio-tabs {
    display: inline-flex;
    background: #efe6e1;
    border-radius: 999px;
    padding: 3px;
    gap: 4px;
    flex-wrap: wrap;
  }

  .sub-tab {
    border: none;
    background: transparent;
    color: #5c4b4d;
    font-size: 0.76rem;
    font-weight: 600;
    padding: 7px 12px;
    border-radius: 999px;
    cursor: pointer;
    transition: background-color 0.18s ease, color 0.18s ease;
  }

  .sub-tab.is-active {
    background: #8e354a;
    color: #ffffff;
  }

  .sub-audio-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-dropzone {
    width: 100%;
    min-height: 112px;
    border-radius: 12px;
    border: 1.5px dashed rgba(142, 53, 74, 0.35);
    background: #ffffff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 16px;
    color: #5a4b4c;
    cursor: pointer;
    transition: background-color 0.2s ease, border-color 0.2s ease;
  }

  .sub-dropzone-compact {
    min-height: 92px;
  }

  .sub-dropzone:hover:not(:disabled) {
    background: #fdf6f7;
    border-color: #8e354a;
  }

  .sub-dropzone:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .sub-dropzone strong {
    font-size: 0.88rem;
    color: #251b1b;
  }

  .sub-dropzone small {
    font-size: 0.74rem;
    color: #766a68;
  }

  .sub-media-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 12px;
  }

  .sub-media-item {
    position: relative;
    border-radius: 12px;
    overflow: hidden;
    aspect-ratio: 1 / 1;
    border: 1px solid rgba(70, 42, 45, 0.14);
    background: #ffffff;
  }

  .sub-media-thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .sub-media-remove {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: none;
    background: rgba(37, 27, 27, 0.82);
    color: #ffffff;
    font-size: 1.05rem;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .sub-audio-preview {
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: #ffffff;
    border: 1px solid rgba(70, 42, 45, 0.12);
    border-radius: 12px;
    padding: 12px;
  }

  .sub-audio-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 0.84rem;
  }

  .sub-audio-tag {
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(142, 53, 74, 0.1);
    color: #8e354a;
  }

  .sub-audio-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .sub-audio-controls audio {
    flex: 1;
    min-width: 200px;
    height: 38px;
  }

  .sub-music-request-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 10px;
    border-top: 1px dashed rgba(70, 42, 45, 0.16);
  }

  .sub-music-request-box label {
    font-size: 0.84rem;
    font-weight: 600;
    color: #251b1b;
  }

  .sub-start-time-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .sub-start-time-input {
    max-width: 140px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-weight: 600;
    letter-spacing: 0.06em;
  }

  .sub-start-time-badge {
    font-size: 0.78rem;
    font-weight: 600;
    color: #8e354a;
    background: rgba(142, 53, 74, 0.09);
    border: 1px solid rgba(142, 53, 74, 0.2);
    padding: 6px 11px;
    border-radius: 999px;
  }

  /* Slug Input */
  .sub-slug-input-wrap {
    display: flex;
    align-items: center;
    background: #ffffff;
    border: 1px solid rgba(70, 42, 45, 0.2);
    border-radius: 12px;
    overflow: hidden;
  }

  .sub-slug-input-wrap:focus-within {
    border-color: #8e354a;
    box-shadow: 0 0 0 3px rgba(142, 53, 74, 0.12);
  }

  .sub-slug-prefix {
    padding: 12px 10px 12px 14px;
    background: #f5ede8;
    color: #6b5b5c;
    font-size: 0.88rem;
    font-weight: 600;
    border-right: 1px solid rgba(70, 42, 45, 0.12);
    white-space: nowrap;
  }

  .sub-slug-input {
    flex: 1;
    border: none;
    outline: none;
    padding: 12px 14px;
    font-size: 0.94rem;
    color: #251b1b;
    background: transparent;
    min-width: 0;
  }

  .sub-slug-status {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .sub-slug-status.is-checking {
    color: #766a68;
  }

  .sub-slug-status.is-available {
    color: #1c6b42;
  }

  .sub-slug-status.is-unavailable {
    color: #b42318;
  }

  .sub-slug-suggest-btn {
    border: 1px solid rgba(142, 53, 74, 0.35);
    background: #ffffff;
    color: #8e354a;
    font-size: 0.76rem;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 999px;
    cursor: pointer;
  }

  .sub-field-error {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 600;
    color: #b42318;
  }

  .sub-field-success {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 600;
    color: #1c6b42;
  }

  .sub-error-box {
    margin-top: 18px;
    padding: 12px 14px;
    border-radius: 12px;
    background: #fef3f2;
    border: 1px solid #fecdca;
    color: #b42318;
    font-size: 0.88rem;
    font-weight: 500;
  }

  .sub-submit-footer {
    margin-top: 26px;
    padding-top: 20px;
    border-top: 1px solid rgba(70, 42, 45, 0.1);
  }

  .sub-confirm-box {
    background: #fdf6f7;
    border: 1.5px solid rgba(142, 53, 74, 0.3);
    border-radius: 14px;
    padding: 18px;
  }

  .sub-confirm-box p {
    margin: 0 0 14px;
    font-size: 0.88rem;
    line-height: 1.6;
    color: #3e282d;
  }

  .sub-confirm-actions {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .sub-btn {
    min-height: 46px;
    padding: 11px 20px;
    border-radius: 999px;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    border: 1px solid transparent;
    transition: opacity 0.2s ease, background-color 0.2s ease;
  }

  .sub-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .sub-btn-block {
    width: 100%;
  }

  .sub-btn-sm {
    min-height: 36px;
    padding: 6px 14px;
    font-size: 0.8rem;
  }

  .sub-btn-primary {
    background: #8e354a;
    color: #ffffff;
  }

  .sub-btn-primary:hover:not(:disabled) {
    background: #722739;
  }

  .sub-btn-outline {
    background: #ffffff;
    border-color: rgba(142, 53, 74, 0.35);
    color: #8e354a;
    min-height: 40px;
    padding: 8px 14px;
    font-size: 0.82rem;
  }

  .sub-btn-outline:hover:not(:disabled) {
    background: #fdf6f7;
  }

  .sub-btn-ghost {
    background: transparent;
    border-color: rgba(70, 42, 45, 0.22);
    color: #251b1b;
  }

  .sub-btn-ghost:hover:not(:disabled) {
    background: rgba(70, 42, 45, 0.05);
  }

  .sub-summary-slug {
    margin-bottom: 16px;
    padding: 12px 16px;
    border-radius: 14px;
    background: #f5eef8;
    border: 1px solid rgba(142, 53, 74, 0.2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .sub-summary-slug strong {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.96rem;
    color: #622236;
  }

  .sub-summary-list {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .sub-summary-item {
    padding: 14px 16px;
    border-radius: 14px;
    background: #fcf7f4;
    border: 1px solid rgba(70, 42, 45, 0.1);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-summary-label {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #8e354a;
  }

  .sub-summary-text {
    margin: 0;
    font-size: 0.94rem;
    line-height: 1.65;
    color: #251b1b;
    white-space: pre-line;
  }

  @media (max-width: 540px) {
    .sub-meta-card,
    .sub-status-card,
    .sub-form-card {
      padding: 18px;
    }
  }
`;
