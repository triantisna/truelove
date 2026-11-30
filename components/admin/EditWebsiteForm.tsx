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
import type { WebsiteRecord } from '@/types/website';

type SaveState = {
  type: 'idle' | 'success' | 'error';
  message: string;
  url?: string;
};

type ContentValue = string | UploadedMedia | UploadedMedia[] | null;

type Props = {
  website: WebsiteRecord;
};

function getStringValue(
  content: Record<string, ContentValue>,
  key: string,
): string {
  const value = content[key];
  return typeof value === 'string' ? value : '';
}

function buildInitialEditContent(
  website: WebsiteRecord,
): Record<string, ContentValue> {
  const existing = (website.content ?? {}) as Record<string, ContentValue>;

  const senderName =
    typeof existing.senderName === 'string' && existing.senderName
      ? existing.senderName
      : website.senderName;

  const receiverName =
    typeof existing.receiverName === 'string' && existing.receiverName
      ? existing.receiverName
      : website.receiverName;

  const heroTitle =
    typeof existing.heroTitle === 'string' && existing.heroTitle
      ? existing.heroTitle
      : website.title;

  const mainMessage =
    typeof existing.mainMessage === 'string' && existing.mainMessage
      ? existing.mainMessage
      : website.message;

  const eventDate =
    typeof existing.eventDate === 'string' && existing.eventDate
      ? existing.eventDate
      : (website.eventDate ?? '');

  const backgroundMusic =
    website.musicId ||
    (typeof existing.backgroundMusic === 'string'
      ? existing.backgroundMusic
      : '');

  return {
    ...existing,
    senderName,
    receiverName,
    heroTitle,
    mainMessage,
    eventDate,
    backgroundMusic,
  };
}

function resolveEventDate(
  content: Record<string, ContentValue>,
  fields: TemplateField[],
): string | null {
  const dateField = fields.find((field) => field.type === 'date');
  if (dateField) {
    const value = getStringValue(content, dateField.key).trim();
    if (value) {
      return value;
    }
  }

  const explicitDate = getStringValue(content, 'eventDate').trim();
  return explicitDate || null;
}

export default function EditWebsiteForm({ website }: Props) {
  const [templateId, setTemplateId] = useState(website.templateId);
  const [packageId, setPackageId] = useState(website.packageId);
  const [slug, setSlug] = useState(website.slug);
  const [content, setContent] = useState<Record<string, ContentValue>>(() =>
    buildInitialEditContent(website),
  );

  const [saving, setSaving] = useState(false);
  const [selectedMusic, setSelectedMusic] = useState<MusicOption | null>(() => {
    const initialUrl = website.music?.url || website.musicUrl || '';
    if (!initialUrl) return null;
    return {
      id: website.musicId ?? '',
      title: 'Lagu terpilih',
      url: initialUrl,
    };
  });

  const [saveState, setSaveState] = useState<SaveState>({
    type: 'idle',
    message: '',
  });

  const [receiverResponse, setReceiverResponse] = useState<Record<
    string,
    unknown
  > | null>(website.receiverResponse ?? null);
  const [resetting, setResetting] = useState(false);

  const template = useMemo(() => getTemplateById(templateId), [templateId]);

  const selectedPackage = useMemo(
    () => packages.find((item) => item.id === packageId),
    [packageId],
  );

  const fields = template?.schema.fields ?? [];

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
            onSelectMusic={setSelectedMusic}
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

      const response = await fetch(`/api/websites/${website.id}`, {
        method: 'PATCH',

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
        throw new Error(result.error ?? 'UPDATE_FAILED');
      }

      setSaveState({
        type: 'success',

        message:
          status === 'published'
            ? 'Website berhasil dipublish.'
            : 'Draft berhasil diperbarui.',

        url: `/${result.website.slug}`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'UPDATE_FAILED';

      setSaveState({
        type: 'error',
        message,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleResetResponse() {
    const confirmed = window.confirm(
      'Reset jawaban penerima? Status website akan kembali seperti belum dijawab.',
    );
    if (!confirmed) return;

    setResetting(true);
    setSaveState({ type: 'idle', message: '' });

    try {
      const res = await fetch(`/api/websites/${website.id}/response`, {
        method: 'DELETE',
      });
      const result = await res.json();

      if (!res.ok) {
        throw new Error(result.error ?? 'RESET_FAILED');
      }

      setReceiverResponse(null);
      setSaveState({
        type: 'success',
        message: 'Jawaban penerima berhasil direset.',
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'RESET_FAILED';
      setSaveState({ type: 'error', message: errMsg });
    } finally {
      setResetting(false);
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

            <p>Update the selected template.</p>
          </div>
        </div>

        <TemplatePicker value={templateId} onChange={setTemplateId} />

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

        <div className="builder-actions">
          <button
            type="button"
            className="button ghost"
            disabled={saving}
            onClick={() => save('draft')}
          >
            {saving ? 'Saving…' : 'Update Draft'}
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
          <span>LIVE PREVIEW</span>

          <span className="status-dot">● {website.status}</span>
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
                  controls
                  preload="none"
                  src={selectedMusic.url}
                  style={{ width: '100%', maxWidth: '220px', height: '32px' }}
                />
              </div>
            ) : null}
          </div>
        </div>

        <p className="preview-url">/{slug || 'your-slug'}</p>
        <div
          style={{
            marginTop: '20px',
            paddingTop: '16px',
            borderTop: '1px solid rgba(0, 0, 0, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.75rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
            }}
          >
            <span>RECEIVER RESPONSE</span>
            <span style={{ opacity: 0.7 }}>
              {receiverResponse ? '● Tersimpan' : '○ Kosong'}
            </span>
          </div>

          {receiverResponse ? (
            <>
              <pre
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(0, 0, 0, 0.04)',
                  fontSize: '0.72rem',
                  lineHeight: 1.5,
                  overflowX: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {JSON.stringify(receiverResponse, null, 2)}
              </pre>

              <button
                type="button"
                className="button ghost"
                disabled={resetting}
                onClick={handleResetResponse}
                style={{ width: '100%' }}
              >
                {resetting ? 'Mereset…' : '↺ Reset Jawaban Penerima'}
              </button>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.8rem', opacity: 0.65 }}>
              Belum ada jawaban atau pilihan tersimpan dari penerima.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
