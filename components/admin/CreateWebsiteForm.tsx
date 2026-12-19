'use client';

import { motion } from 'framer-motion';
import { useMemo, useState } from 'react';

import TemplatePicker from '@/components/admin/TemplatePicker';
import PackagePicker from '@/components/admin/PackagePicker';
import MusicPicker, { type MusicOption } from '@/components/admin/MusicPicker';
import MediaUploader, {
  type UploadedMedia,
} from '@/components/admin/MediaUploader';

import { getTemplateById } from '@/config/templates';
import { packages } from '@/config/packages';
import { isTemplateFieldAllowed } from '@/lib/package-permissions';

import type { TemplateField } from '@/types/template';

type SaveState = {
  type: 'idle' | 'success' | 'error';
  message: string;
  url?: string;
};

type ContentValue = string | UploadedMedia | UploadedMedia[] | null;

function buildInitialContent(templateId: string): Record<string, ContentValue> {
  const fields = getTemplateById(templateId)?.schema.fields ?? [];
  const initial: Record<string, ContentValue> = {};

  for (const field of fields) {
    if (field.type === 'media') {
      initial[field.key] = field.multiple === true ? [] : null;
    } else {
      initial[field.key] = '';
    }
  }

  return initial;
}

function getStringValue(
  content: Record<string, ContentValue>,
  key: string,
): string {
  const value = content[key];
  return typeof value === 'string' ? value : '';
}

function resolveEventDate(
  content: Record<string, ContentValue>,
  fields: TemplateField[],
): string | null {
  const explicitDate = getStringValue(content, 'eventDate').trim();
  if (explicitDate) {
    return explicitDate;
  }

  const dateField = fields.find((field) => field.type === 'date');
  if (dateField) {
    const value = getStringValue(content, dateField.key).trim();
    if (value) {
      return value;
    }
  }

  return null;
}

export default function CreateWebsiteForm({
  databaseReady,
}: {
  databaseReady: boolean;
}) {
  const [templateId, setTemplateId] = useState('love-letter-01');
  const [packageId, setPackageId] = useState('paket-murah');
  const [slug, setSlug] = useState('for-melvina');

  const [content, setContent] = useState<Record<string, ContentValue>>(() => ({
    ...buildInitialContent('love-letter-01'),
    senderName: 'Arzaniel',
    receiverName: 'Melvina',
    heroTitle: 'A little thing for you',
    openingText: 'Someone made this just for you.',
    mainMessage:
      'I made this because some feelings deserve more than a normal chat bubble.',
    closingText: 'You are deeply loved.',
    heroImage: null,
    gallery: [],
    closingImage: null,
    backgroundMusic: '',
  }));

  const [saving, setSaving] = useState(false);
  const [selectedMusic, setSelectedMusic] = useState<MusicOption | null>(null);
  const [previewAudioError, setPreviewAudioError] = useState('');

  const [saveState, setSaveState] = useState<SaveState>({
    type: 'idle',
    message: '',
  });

  const template = useMemo(() => getTemplateById(templateId), [templateId]);

  const selectedPackage = useMemo(
    () => packages.find((item) => item.id === packageId),
    [packageId],
  );

  const fields = template?.schema.fields ?? [];

  function handleTemplateChange(nextTemplateId: string) {
    if (nextTemplateId === templateId) return;
    setTemplateId(nextTemplateId);
    setContent(buildInitialContent(nextTemplateId));
    setSelectedMusic(null);
    setSaveState({ type: 'idle', message: '' });
  }

  function updateContent(key: string, value: ContentValue) {
    setContent((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function isFieldAllowed(field: TemplateField) {
    return isTemplateFieldAllowed(field, selectedPackage);
  }

  function renderField(field: TemplateField) {
    if (!isFieldAllowed(field)) {
      return null;
    }

    const rawValue = content[field.key];

    if (field.type === 'media') {
      const isMultiple = field.multiple === true;

      const mediaValue = isMultiple
        ? Array.isArray(rawValue)
          ? (rawValue as UploadedMedia[])
          : []
        : rawValue && !Array.isArray(rawValue) && typeof rawValue !== 'string'
          ? (rawValue as UploadedMedia)
          : null;

      return (
        <div key={field.key} className="form-field full">
          <MediaUploader
            fieldKey={field.key}
            value={mediaValue}
            multiple={isMultiple}
            required={field.required === true}
            onChange={(value) => updateContent(field.key, value)}
          />

          {field.description ? <small>{field.description}</small> : null}
        </div>
      );
    }

    const value = typeof rawValue === 'string' ? rawValue : '';

    if (field.type === 'textarea') {
      return (
        <label key={field.key} className="full">
          {field.label}

          {field.required ? ' *' : ''}

          <textarea
            rows={5}
            value={value}
            placeholder={field.placeholder}
            required={field.required === true}
            onChange={(event) => updateContent(field.key, event.target.value)}
          />

          {field.description ? <small>{field.description}</small> : null}
        </label>
      );
    }

    if (field.type === 'date') {
      return (
        <label key={field.key}>
          {field.label}

          {field.required ? ' *' : ''}

          <input
            type="date"
            value={value}
            required={field.required === true}
            onChange={(event) => updateContent(field.key, event.target.value)}
          />

          {field.description ? <small>{field.description}</small> : null}
        </label>
      );
    }

    if (field.type === 'music') {
      return (
        <label key={field.key}>
          {field.label}
          {field.required ? ' *' : ''}
          <MusicPicker
            onChange={(eventValue) => updateContent(field.key, eventValue)}
            onSelectMusic={(music) => {
              setSelectedMusic(music);
              setPreviewAudioError('');
            }}
            required={field.required === true}
            value={value}
          />
          {field.description ? <small>{field.description}</small> : null}
        </label>
      );
    }

    return (
      <label key={field.key}>
        {field.label}

        {field.required ? ' *' : ''}

        <input
          type="text"
          value={value}
          placeholder={field.placeholder}
          required={field.required === true}
          onChange={(event) => updateContent(field.key, event.target.value)}
        />

        {field.description ? <small>{field.description}</small> : null}
      </label>
    );
  }

  async function save(status: 'draft' | 'published') {
    if (!databaseReady) {
      setSaveState({
        type: 'error',
        message:
          'Database belum tersambung. Isi DATABASE_URL + DIRECT_URL, migrate, lalu seed dulu.',
      });

      return;
    }

    setSaving(true);

    setSaveState({
      type: 'idle',
      message: '',
    });

    try {
      const eventDate = resolveEventDate(content, fields);
      const allowMusic = selectedPackage?.allowMusic ?? false;
      const musicId = allowMusic
        ? getStringValue(content, 'backgroundMusic') || null
        : null;
      const musicUrl = allowMusic ? (selectedMusic?.url ?? '') : '';

      const response = await fetch('/api/websites', {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          slug,
          templateId,
          packageId,
          senderName: getStringValue(content, 'senderName'),
          receiverName: getStringValue(content, 'receiverName'),
          title: getStringValue(content, 'heroTitle'),
          message: selectedPackage?.allowText
            ? getStringValue(content, 'mainMessage')
            : '',
          eventDate,
          musicId,
          musicUrl,
          theme: 'romantic',
          content,
          status,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'SAVE_FAILED');
      }

      setSaveState({
        type: 'success',

        message:
          status === 'published'
            ? 'Published. Link customer sudah siap dibuka.'
            : 'Draft berhasil disimpan.',

        url: `/${result.website.slug}`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'SAVE_FAILED';

      setSaveState({
        type: 'error',
        message,
      });
    } finally {
      setSaving(false);
    }
  }

  const senderName = getStringValue(content, 'senderName');
  const receiverName = getStringValue(content, 'receiverName');
  const heroTitle =
    getStringValue(content, 'heroTitle') || template?.name || '';
  const mainMessage = getStringValue(content, 'mainMessage');

  return (
    <div className="builder-layout">
      <section className="admin-panel builder-form">
        <div className="step-block">
          <span className="step-number">01</span>

          <div>
            <h2>Choose template</h2>

            <p>Only active templates appear here.</p>
          </div>
        </div>

        <TemplatePicker value={templateId} onChange={handleTemplateChange} />

        <div className="step-block">
          <span className="step-number">02</span>

          <div>
            <h2>Choose package</h2>

            <p>Package permissions control available fields.</p>
          </div>
        </div>

        <PackagePicker value={packageId} onChange={setPackageId} />

        <div className="step-block">
          <span className="step-number">03</span>

          <div>
            <h2>Customer content</h2>

            <p>Fields are generated from the selected template schema.</p>
          </div>
        </div>

        <div className="form-grid">
          {fields.map(renderField)}

          <label className="full">
            Slug
            <div className="slug-input">
              <span>truelove.id/</span>

              <input
                value={slug}
                onChange={(event) =>
                  setSlug(
                    event.target.value
                      .replace(/[^a-zA-Z0-9-]/g, '-')
                      .replace(/-+/g, '-')
                      .toLowerCase(),
                  )
                }
              />
            </div>
          </label>
        </div>

        <div className="integration-placeholder">
          <strong>Dynamic template schema</strong>

          <p>
            {template
              ? `${template.name} menyediakan ${fields.length} field yang dibaca langsung dari template.schema.`
              : 'Select a template.'}
          </p>
        </div>

        <div className="builder-actions">
          <button
            type="button"
            className="button ghost"
            disabled={saving}
            onClick={() => save('draft')}
          >
            {saving ? 'Saving…' : 'Save Draft'}
          </button>

          <button
            type="button"
            className="button primary"
            disabled={saving}
            onClick={() => save('published')}
          >
            {saving ? 'Publishing…' : 'Publish'}
          </button>
        </div>

        {saveState.type !== 'idle' ? (
          <div className={`save-status ${saveState.type}`}>
            {saveState.message}

            {saveState.url ? (
              <>
                {' '}
                <a href={saveState.url} target="_blank" rel="noreferrer">
                  Open website ↗
                </a>
              </>
            ) : null}
          </div>
        ) : null}
      </section>

      <aside className="admin-panel live-preview-panel">
        <div className="preview-head">
          <span>ANIMATED LIVE PREVIEW</span>

          <span className="status-dot">● Draft</span>
        </div>

        <div className="phone-shell">
          <div className="phone-screen">
            <span className="preview-brand">TRUELOVE</span>

            <motion.div
              className="preview-symbol"
              animate={{
                y: [0, -7, 0],
                rotateZ: [-2, 2, -2],
              }}
              transition={{
                duration: 4,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            >
              💌
            </motion.div>

            <motion.small
              key={receiverName}
              initial={{
                opacity: 0,
                y: 5,
              }}
              animate={{
                opacity: 1,
                y: 0,
              }}
            >
              To {receiverName || 'Someone'}
            </motion.small>

            <motion.h3
              key={heroTitle}
              initial={{
                opacity: 0,
                y: 8,
              }}
              animate={{
                opacity: 1,
                y: 0,
              }}
            >
              {heroTitle || 'Your title'}
            </motion.h3>

            <p>
              {selectedPackage?.allowText
                ? mainMessage || 'Your message will appear here.'
                : 'Text customization is not included in this package.'}
            </p>

            <strong>— {senderName || 'Someone'}</strong>

            {selectedPackage?.allowMusic && selectedMusic?.url ? (
              <div
                style={{
                  marginTop: '14px',
                  width: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  alignItems: 'center',
                }}
              >
                <small style={{ opacity: 0.8 }}>
                  🎵 {selectedMusic.title}
                </small>
                <audio
                  key={selectedMusic.url}
                  controls
                  preload="metadata"
                  src={selectedMusic.url}
                  onLoadedMetadata={() => setPreviewAudioError('')}
                  onError={() => {
                    console.warn(
                      '[CreateWebsiteForm] Gagal memuat audio preview:',
                      selectedMusic.url,
                    );
                    setPreviewAudioError(
                      'Audio gagal dimuat. Pastikan koneksi atau endpoint stream aktif.',
                    );
                  }}
                  style={{ width: '100%', maxWidth: '220px', height: '32px' }}
                />
                {previewAudioError ? (
                  <small
                    role="alert"
                    style={{
                      color: '#b42318',
                      fontSize: '0.72rem',
                      textAlign: 'center',
                    }}
                  >
                    {previewAudioError}
                  </small>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <p className="preview-url">/{slug || 'your-slug'}</p>
      </aside>
    </div>
  );
}
