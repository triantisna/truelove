'use client';

import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import FloatingMusicPlayer from '@/components/motion/FloatingMusicPlayer';
import { saveWebsiteResponse } from '@/lib/website-response';
import type { WebsiteRecord } from '@/types/website';

type ContentValue = Record<string, unknown>;

function getString(content: ContentValue, key: string, fallback = ''): string {
  const value = content[key];
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : fallback;
}

function getMediaUrl(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value) && value.length > 0) {
    return getMediaUrl(value[0]);
  }
  if (typeof value === 'object' && value !== null && 'url' in value) {
    const url = (value as { url?: unknown }).url;
    return typeof url === 'string' ? url.trim() : '';
  }
  return '';
}

function formatIndonesianDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  let parsed: Date;
  if (isoDateMatch) {
    parsed = new Date(
      Number(isoDateMatch[1]),
      Number(isoDateMatch[2]) - 1,
      Number(isoDateMatch[3]),
    );
  } else {
    parsed = new Date(trimmed);
  }

  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
}

const STAR_PARTICLES = [
  { id: 1, top: '7%', left: '14%', size: 3, delay: 0 },
  { id: 2, top: '13%', left: '84%', size: 2.5, delay: 0.9 },
  { id: 3, top: '24%', left: '9%', size: 2, delay: 1.6 },
  { id: 4, top: '32%', left: '91%', size: 3.2, delay: 0.4 },
  { id: 5, top: '48%', left: '6%', size: 2.2, delay: 1.2 },
  { id: 6, top: '57%', left: '94%', size: 2.6, delay: 2.1 },
  { id: 7, top: '72%', left: '11%', size: 3, delay: 0.7 },
  { id: 8, top: '83%', left: '88%', size: 2.4, delay: 1.8 },
  { id: 9, top: '91%', left: '22%', size: 2, delay: 0.3 },
];

export default function Proposal06({ website }: { website: WebsiteRecord }) {
  const prefersReducedMotion = useReducedMotion();
  const isPublished = website.status === 'published';
  const normalizedId = (website.id ?? '').trim().toLowerCase();
  const isDemoOrPreview =
    !normalizedId ||
    normalizedId === 'preview' ||
    normalizedId.startsWith('preview-') ||
    normalizedId.startsWith('mock') ||
    normalizedId.startsWith('demo');

  const savedResponse = (website.receiverResponse ?? {}) as ContentValue;
  const initialAccepted = isPublished && Boolean(savedResponse.accepted);

  const content = (website.content ?? {}) as ContentValue;

  const senderName = getString(
    content,
    'senderName',
    website.senderName || 'Aku',
  );
  const receiverName = getString(
    content,
    'receiverName',
    website.receiverName || 'Kamu',
  );
  const heroTitle = getString(
    content,
    'heroTitle',
    website.title || 'Satu Janji di Bawah Bintang',
  );
  const rawEventDate =
    getString(content, 'eventDate') || website.eventDate || '';
  const formattedEventDate = useMemo(
    () => formatIndonesianDate(rawEventDate),
    [rawEventDate],
  );

  const openingMessage = getString(
    content,
    'openingMessage',
    `Di antara begitu banyak malam yang pernah kita lalui, ada satu janji tulus yang sejak lama ingin kusampaikan langsung kepadamu, ${receiverName}.`,
  );

  const memoryCaptionOne = getString(
    content,
    'memoryCaptionOne',
    'Dari percakapan sederhana yang tiba-tiba membuat waktu lupa berjalan.',
  );
  const memoryCaptionTwo = getString(
    content,
    'memoryCaptionTwo',
    'Setiap langkah berdua selalu terasa seperti tempat pulang paling hangat.',
  );
  const memoryCaptionThree = getString(
    content,
    'memoryCaptionThree',
    'Di bawah langit malam mana pun, namamu tetap doa paling lembut di hatiku.',
  );

  const vowMessage = getString(
    content,
    'vowMessage',
    website.message ||
      `${receiverName}, bersamamu aku mengerti bahwa rumah bukan sekadar tempat, melainkan seseorang yang selalu membuat hati tenang saat kembali.\n\nAku berjanji untuk terus menjaga hatimu dengan sabar, merayakan setiap langkah kecilmu, dan tetap menggenggam tanganmu bahkan saat hari terasa berat.\n\nMalam ini, di bawah cahaya bintang yang menjadi saksi, aku ingin melangkah lebih jauh—bukan hanya hari ini, melainkan untuk seluruh musim yang akan datang bersamamu.`,
  );

  const vowParagraphs = useMemo(
    () =>
      vowMessage
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean),
    [vowMessage],
  );

  const confirmQuestion = getString(
    content,
    'confirmQuestion',
    'Maukah kamu jadi teman hidupku?',
  );

  const { heroPhoto, memoryPhotoOne, memoryPhotoTwo } = useMemo(() => {
    const imageMedia = (website.media ?? [])
      .filter((item) => item.type === 'image' && Boolean(item.url))
      .map((item) => item.url);

    const primary = getMediaUrl(content.heroPhoto) || imageMedia[0] || '';
    const remaining = imageMedia.filter((url) => url !== primary);
    const firstMem = getMediaUrl(content.memoryPhotoOne) || remaining[0] || '';
    const remainingSecond = remaining.filter((url) => url !== firstMem);
    const secondMem =
      getMediaUrl(content.memoryPhotoTwo) || remainingSecond[0] || '';

    return {
      heroPhoto: primary,
      memoryPhotoOne: firstMem,
      memoryPhotoTwo: secondMem,
    };
  }, [
    content.heroPhoto,
    content.memoryPhotoOne,
    content.memoryPhotoTwo,
    website.media,
  ]);

  const rawMusic =
    website.music?.url ||
    website.musicUrl ||
    getMediaUrl(content.backgroundMusic);
  const musicUrl =
    /^https?:\/\//i.test(rawMusic) || rawMusic.startsWith('/') ? rawMusic : '';

  const [isOpened, setIsOpened] = useState(false);
  const [hasAccepted, setHasAccepted] = useState(initialAccepted);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [acceptedAt, setAcceptedAt] = useState<string | null>(
    isPublished && typeof savedResponse.acceptedAt === 'string'
      ? savedResponse.acceptedAt
      : null,
  );
  const [sealAnimKey, setSealAnimKey] = useState(0);

  const confirmedDateLabel = useMemo(() => {
    if (acceptedAt) {
      return formatIndonesianDate(acceptedAt);
    }
    if (formattedEventDate) {
      return formattedEventDate;
    }
    return formatIndonesianDate(new Date().toISOString());
  }, [acceptedAt, formattedEventDate]);

  const handleOpenEnvelope = () => {
    setIsOpened(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const handleScrollTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const handleAccept = async () => {
    if (hasAccepted || isSubmitting) return;
    setIsSubmitting(true);
    const nowIso = new Date().toISOString();

    try {
      if (isPublished && !isDemoOrPreview) {
        await saveWebsiteResponse(website.id, {
          accepted: true,
          acceptedAt: nowIso,
        });
      }

      setHasAccepted(true);
      setAcceptedAt((prev) => prev ?? nowIso);
      setSealAnimKey((prev) => prev + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReplaySeal = () => {
    setSealAnimKey((prev) => prev + 1);
  };

  const fadeTransition = prefersReducedMotion
    ? { duration: 0.15 }
    : { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <main className="p06-root">
      <style>{css}</style>

      {/* Ambient Starlight Backdrop */}
      <div className="p06-sky" aria-hidden="true">
        <div className="p06-glow p06-glow-gold" />
        <div className="p06-glow p06-glow-rose" />
        {STAR_PARTICLES.map((star) => (
          <span
            key={star.id}
            className="p06-star"
            style={{
              top: star.top,
              left: star.left,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ))}
      </div>

      {/* Audio mounted from initial render */}
      <FloatingMusicPlayer url={musicUrl} isOpened={isOpened} />

      <div className="p06-shell">
        <AnimatePresence mode="wait">
          {!isOpened ? (
            <motion.section
              key="p06-opening"
              className="p06-opening"
              aria-label="Pembukaan surat lamaran Velvet Starlight Vow"
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 14 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96 }
              }
              transition={fadeTransition}
            >
              <div className="p06-opening-kicker">
                <span aria-hidden="true">✦</span>
                <span>VELVET STARLIGHT VOW</span>
                <span aria-hidden="true">✦</span>
              </div>

              <div className="p06-envelope-stage">
                <div className="p06-envelope" aria-hidden="true">
                  <div className="p06-envelope-inner-glow" />
                  <svg
                    className="p06-envelope-lines"
                    viewBox="0 0 320 210"
                    fill="none"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M10 10 L160 116 L310 10"
                      stroke="rgba(233, 196, 106, 0.55)"
                      strokeWidth="1.4"
                    />
                    <path
                      d="M10 200 L124 108 M310 200 L196 108"
                      stroke="rgba(233, 196, 106, 0.22)"
                      strokeWidth="1"
                    />
                  </svg>

                  {/* Champagne Gold Wax Seal on Envelope */}
                  <motion.div
                    className="p06-envelope-seal"
                    animate={
                      prefersReducedMotion ? undefined : { scale: [1, 1.04, 1] }
                    }
                    transition={{
                      duration: 3.6,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                  >
                    <svg
                      width="30"
                      height="30"
                      viewBox="0 0 32 32"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M16 3 L19.2 12.8 L29 16 L19.2 19.2 L16 29 L12.8 19.2 L3 16 L12.8 12.8 Z"
                        fill="#140E24"
                      />
                    </svg>
                  </motion.div>
                </div>
              </div>

              <div className="p06-opening-meta">
                <span className="p06-opening-for">SURAT JANJI UNTUK</span>
                <h1 className="p06-opening-receiver">{receiverName}</h1>
                <p className="p06-opening-from">
                  Dengan sepenuh hati, dari <strong>{senderName}</strong>
                </p>
                {formattedEventDate && (
                  <span className="p06-opening-date">{formattedEventDate}</span>
                )}
              </div>

              <motion.button
                type="button"
                className="p06-btn-primary"
                onClick={handleOpenEnvelope}
                aria-label={`Buka janji dari ${senderName} untuk ${receiverName}`}
                whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              >
                <span>Buka Janji Ini</span>
                <span className="p06-btn-spark" aria-hidden="true">
                  ✦
                </span>
              </motion.button>

              {musicUrl && (
                <p className="p06-audio-hint">
                  Nyalakan suara untuk alunan musik latar
                </p>
              )}
            </motion.section>
          ) : (
            <motion.article
              key="p06-story"
              className="p06-story"
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }
              }
              animate={{ opacity: 1, y: 0 }}
              transition={fadeTransition}
            >
              {/* 1. HERO HEADER */}
              <header className="p06-hero">
                <div className="p06-top-meta">
                  <span>VELVET STARLIGHT</span>
                  {formattedEventDate && (
                    <span>{formattedEventDate.toUpperCase()}</span>
                  )}
                </div>

                <div className="p06-couple-pill">
                  <span>{senderName}</span>
                  <span className="p06-pill-star" aria-hidden="true">
                    ✦
                  </span>
                  <span>{receiverName}</span>
                </div>

                <h1 className="p06-hero-title">{heroTitle}</h1>
                <p className="p06-opening-text">{openingMessage}</p>

                {heroPhoto && (
                  <motion.figure
                    className="p06-hero-frame"
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 16 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...fadeTransition, delay: 0.12 }}
                  >
                    <div className="p06-frame-ornament" aria-hidden="true">
                      <span>✦</span>
                    </div>
                    <img
                      src={heroPhoto}
                      alt={`Foto utama ${senderName} dan ${receiverName}`}
                      className="p06-hero-photo"
                    />
                    <figcaption className="p06-hero-caption">
                      {senderName} &amp; {receiverName}
                      {formattedEventDate ? ` · ${formattedEventDate}` : ''}
                    </figcaption>
                  </motion.figure>
                )}
              </header>

              {/* 2. STARLIGHT MEMORIES */}
              <section
                className="p06-section"
                aria-label="Tiga cahaya kenangan bersama"
              >
                <div className="p06-section-head">
                  <span className="p06-kicker">CONSTELLATION OF US</span>
                  <h2 className="p06-section-title">
                    Tiga Cahaya di Perjalanan Kita
                  </h2>
                </div>

                <div className="p06-memories">
                  {/* Memory 1 */}
                  <motion.div
                    className="p06-memory-card"
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 16 }
                    }
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    transition={fadeTransition}
                  >
                    {memoryPhotoOne && (
                      <div className="p06-memory-photo-wrap">
                        <img
                          src={memoryPhotoOne}
                          alt={`Kenangan pertama: ${memoryCaptionOne}`}
                          className="p06-memory-photo"
                        />
                      </div>
                    )}
                    <div className="p06-memory-body">
                      <span className="p06-memory-index">BINTANG 01</span>
                      <p className="p06-memory-caption">{memoryCaptionOne}</p>
                    </div>
                  </motion.div>

                  {/* Memory 2 */}
                  <motion.div
                    className="p06-memory-card"
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 16 }
                    }
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    transition={fadeTransition}
                  >
                    {memoryPhotoTwo && (
                      <div className="p06-memory-photo-wrap">
                        <img
                          src={memoryPhotoTwo}
                          alt={`Kenangan kedua: ${memoryCaptionTwo}`}
                          className="p06-memory-photo"
                        />
                      </div>
                    )}
                    <div className="p06-memory-body">
                      <span className="p06-memory-index">BINTANG 02</span>
                      <p className="p06-memory-caption">{memoryCaptionTwo}</p>
                    </div>
                  </motion.div>

                  {/* Memory 3 */}
                  <motion.div
                    className="p06-memory-card p06-memory-quote"
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 16 }
                    }
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    transition={fadeTransition}
                  >
                    <span className="p06-quote-star" aria-hidden="true">
                      ✦
                    </span>
                    <span className="p06-memory-index">BINTANG 03</span>
                    <p className="p06-memory-quote-text">
                      “{memoryCaptionThree}”
                    </p>
                  </motion.div>
                </div>
              </section>

              {/* 3. VELVET VOW LETTER */}
              <motion.section
                className="p06-vow-card"
                aria-label="Isi pesan lamaran"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={fadeTransition}
              >
                <div className="p06-vow-inner">
                  <span className="p06-kicker">THE STARLIGHT VOW</span>
                  <h2 className="p06-vow-salutation">Untuk {receiverName},</h2>

                  <div className="p06-vow-paragraphs">
                    {vowParagraphs.map((paragraph, idx) => (
                      <p key={idx} className="p06-vow-paragraph">
                        {paragraph}
                      </p>
                    ))}
                  </div>

                  <div className="p06-vow-divider" aria-hidden="true">
                    <span />
                    <i>✦</i>
                    <span />
                  </div>

                  <div className="p06-vow-sign">
                    <span className="p06-vow-closing">
                      Dengan seluruh hatiku,
                    </span>
                    <strong className="p06-vow-sender">{senderName}</strong>
                  </div>
                </div>
              </motion.section>

              {/* 4. 2-STATE ANTI-LOCKOUT CONFIRMATION */}
              <section
                className="p06-confirm-card"
                aria-label="Konfirmasi lamaran"
              >
                <AnimatePresence mode="wait">
                  {!hasAccepted ? (
                    <motion.div
                      key="p06-state-pending"
                      className="p06-confirm-state"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                    >
                      <span className="p06-kicker p06-kicker-rose">
                        SATU PERTANYAAN TERAKHIR
                      </span>
                      <h2 className="p06-question">{confirmQuestion}</h2>
                      <p className="p06-question-sub">
                        Ambil waktumu sejenak. Jika hatimu sudah yakin, segel
                        janji ini bersamaku.
                      </p>

                      <div className="p06-action-stack">
                        <motion.button
                          type="button"
                          className="p06-btn-primary"
                          disabled={isSubmitting}
                          aria-busy={isSubmitting}
                          aria-label={`Setujui lamaran: ${confirmQuestion}`}
                          onClick={() => void handleAccept()}
                          whileHover={
                            prefersReducedMotion || isSubmitting
                              ? undefined
                              : { scale: 1.02 }
                          }
                          whileTap={
                            prefersReducedMotion || isSubmitting
                              ? undefined
                              : { scale: 0.98 }
                          }
                        >
                          <span>
                            {isSubmitting
                              ? 'Mengikat Janji...'
                              : 'Iya, Aku Mau'}
                          </span>
                          <span className="p06-btn-spark" aria-hidden="true">
                            ✦
                          </span>
                        </motion.button>

                        <button
                          type="button"
                          className="p06-btn-secondary"
                          disabled={isSubmitting}
                          onClick={handleScrollTop}
                          aria-label="Gulir kembali ke awal cerita untuk membaca lagi"
                        >
                          Boleh Baca Lagi?
                        </button>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`p06-state-sealed-${sealAnimKey}`}
                      className="p06-sealed-state"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.4 }}
                    >
                      <span className="p06-kicker">
                        STARLIGHT WAX SEAL · PERMANEN
                      </span>

                      {/* Starlight Wax Seal Badge */}
                      <motion.div
                        className="p06-wax-seal"
                        role="status"
                        aria-label={`Janji Terikat pada ${confirmedDateLabel}`}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { scale: 1.55, opacity: 0, rotate: -14 }
                        }
                        animate={{ scale: 1, opacity: 1, rotate: 0 }}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.2 }
                            : {
                                type: 'spring',
                                stiffness: 260,
                                damping: 18,
                              }
                        }
                      >
                        <svg
                          className="p06-wax-svg"
                          viewBox="0 0 180 180"
                          aria-hidden="true"
                        >
                          <defs>
                            <radialGradient
                              id="p06WaxFill"
                              cx="34%"
                              cy="28%"
                              r="72%"
                            >
                              <stop offset="0%" stopColor="#FFF0BD" />
                              <stop offset="48%" stopColor="#E9C46A" />
                              <stop offset="100%" stopColor="#9C6F20" />
                            </radialGradient>
                          </defs>
                          <path
                            d="M90 6 C105 4, 121 12, 134 20 C148 28, 162 40, 168 56 C174 72, 175 91, 170 108 C165 125, 155 142, 141 154 C127 166, 108 174, 90 174 C72 174, 53 167, 39 155 C25 143, 14 126, 10 108 C6 90, 7 71, 14 55 C21 39, 34 25, 48 17 C62 9, 76 8, 90 6 Z"
                            fill="url(#p06WaxFill)"
                          />
                          <circle
                            cx="90"
                            cy="90"
                            r="68"
                            fill="none"
                            stroke="#140E24"
                            strokeOpacity="0.34"
                            strokeWidth="1.6"
                            strokeDasharray="4 4"
                          />
                          <circle
                            cx="90"
                            cy="90"
                            r="60"
                            fill="none"
                            stroke="#140E24"
                            strokeOpacity="0.48"
                            strokeWidth="1.2"
                          />
                        </svg>

                        <div className="p06-wax-content">
                          <span className="p06-wax-star" aria-hidden="true">
                            ✦
                          </span>
                          <strong className="p06-wax-main">
                            JANJI TERIKAT
                          </strong>
                          <span className="p06-wax-names">
                            {senderName} &amp; {receiverName}
                          </span>
                          <span className="p06-wax-date">
                            {confirmedDateLabel}
                          </span>
                        </div>
                      </motion.div>

                      <p className="p06-sealed-message">
                        Terima kasih sudah memilih berjalan bersama,{' '}
                        <strong>{receiverName}</strong>. Cerita, foto, dan lagu
                        di halaman ini akan selalu tetap di sini kapan pun kamu
                        ingin membacanya kembali.
                      </p>

                      <div className="p06-sealed-actions">
                        <button
                          type="button"
                          className="p06-btn-ghost"
                          onClick={handleReplaySeal}
                          aria-label="Putar ulang animasi segel lilin emas"
                        >
                          ↺ Putar ulang kilau segel
                        </button>
                        <button
                          type="button"
                          className="p06-btn-ghost"
                          onClick={handleScrollTop}
                          aria-label="Kembali ke bagian atas cerita"
                        >
                          ↑ Baca dari awal
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>

              <footer className="p06-footer">
                TRUELOVE · {senderName.toUpperCase()} &amp;{' '}
                {receiverName.toUpperCase()}
              </footer>
            </motion.article>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');

  .p06-root {
    position: relative;
    min-height: 100svh;
    width: 100%;
    overflow-x: hidden;
    background: linear-gradient(165deg, #140E24 0%, #1C1232 52%, #24163D 100%);
    color: #FDF8F2;
    font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    display: flex;
    justify-content: center;
    padding: 20px 16px 56px;
    -webkit-font-smoothing: antialiased;
  }

  .p06-root * {
    box-sizing: border-box;
  }

  .p06-root button:focus-visible {
    outline: 2px solid #E9C46A;
    outline-offset: 3px;
  }

  /* Ambient Sky */
  .p06-sky {
    position: fixed;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    z-index: 0;
  }

  .p06-glow {
    position: absolute;
    border-radius: 50%;
    filter: blur(70px);
  }

  .p06-glow-gold {
    width: 300px;
    height: 300px;
    top: -80px;
    left: -90px;
    background: rgba(233, 196, 106, 0.14);
  }

  .p06-glow-rose {
    width: 320px;
    height: 320px;
    bottom: -90px;
    right: -100px;
    background: rgba(242, 132, 130, 0.15);
  }

  .p06-star {
    position: absolute;
    border-radius: 50%;
    background: #FDF8F2;
    box-shadow: 0 0 8px rgba(233, 196, 106, 0.7);
    opacity: 0.4;
    animation: p06Twinkle 3.8s ease-in-out infinite;
  }

  @keyframes p06Twinkle {
    0%, 100% {
      opacity: 0.22;
      transform: scale(0.85);
    }
    50% {
      opacity: 0.92;
      transform: scale(1.25);
    }
  }

  /* Mobile-first Column */
  .p06-shell {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 440px;
    display: flex;
    flex-direction: column;
  }

  /* Opening Screen */
  .p06-opening {
    min-height: calc(100svh - 76px);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 24px;
    padding: 18px 4px;
  }

  .p06-opening-kicker {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.68rem;
    letter-spacing: 0.22em;
    color: #E9C46A;
  }

  .p06-envelope-stage {
    width: 100%;
    display: flex;
    justify-content: center;
    padding: 6px 0;
  }

  .p06-envelope {
    position: relative;
    width: min(100%, 324px);
    aspect-ratio: 320 / 210;
    border-radius: 18px;
    background: linear-gradient(155deg, #271845 0%, #170F2B 100%);
    border: 1.5px solid rgba(233, 196, 106, 0.45);
    box-shadow:
      0 26px 60px rgba(8, 4, 18, 0.65),
      inset 0 1px 0 rgba(253, 248, 242, 0.14);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .p06-envelope-inner-glow {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(circle at 50% 48%, rgba(233, 196, 106, 0.18), transparent 58%),
      radial-gradient(circle at 80% 20%, rgba(242, 132, 130, 0.14), transparent 46%);
    pointer-events: none;
  }

  .p06-envelope-lines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .p06-envelope-seal {
    position: relative;
    z-index: 2;
    width: 68px;
    height: 68px;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 28%, #FFF0BD 0%, #E9C46A 52%, #A67924 100%);
    border: 2px solid rgba(253, 248, 242, 0.35);
    box-shadow:
      0 10px 26px rgba(10, 5, 22, 0.55),
      0 0 24px rgba(233, 196, 106, 0.32);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .p06-opening-meta {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .p06-opening-for {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.64rem;
    letter-spacing: 0.2em;
    color: #F28482;
  }

  .p06-opening-receiver {
    margin: 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: clamp(2.2rem, 9vw, 2.9rem);
    font-weight: 600;
    line-height: 1.08;
    color: #FDF8F2;
  }

  .p06-opening-from {
    margin: 4px 0 0;
    font-size: 0.92rem;
    color: rgba(253, 248, 242, 0.8);
  }

  .p06-opening-from strong {
    color: #E9C46A;
    font-weight: 600;
  }

  .p06-opening-date {
    margin-top: 6px;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.68rem;
    letter-spacing: 0.14em;
    color: rgba(253, 248, 242, 0.6);
  }

  .p06-audio-hint {
    margin: -8px 0 0;
    font-size: 0.74rem;
    color: rgba(253, 248, 242, 0.56);
  }

  /* Buttons (min-height 48px) */
  .p06-btn-primary {
    width: 100%;
    min-height: 52px;
    padding: 14px 24px;
    border-radius: 999px;
    border: 1px solid rgba(255, 244, 214, 0.5);
    background: linear-gradient(135deg, #F3D586 0%, #E9C46A 55%, #D2A345 100%);
    color: #140E24;
    font-family: 'Plus Jakarta Sans', sans-serif;
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    box-shadow:
      0 14px 32px rgba(233, 196, 106, 0.24),
      0 4px 12px rgba(10, 5, 22, 0.4);
    transition: opacity 0.2s ease, transform 0.2s ease;
  }

  .p06-btn-primary:disabled {
    opacity: 0.72;
    cursor: wait;
  }

  .p06-btn-spark {
    font-size: 0.85rem;
  }

  .p06-btn-secondary {
    width: 100%;
    min-height: 48px;
    padding: 12px 20px;
    border-radius: 999px;
    border: 1px solid rgba(233, 196, 106, 0.36);
    background: rgba(253, 248, 242, 0.05);
    color: #FDF8F2;
    font-family: 'Plus Jakarta Sans', sans-serif;
    font-size: 0.88rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.2s ease, border-color 0.2s ease;
  }

  .p06-btn-secondary:hover:not(:disabled) {
    background: rgba(233, 196, 106, 0.12);
    border-color: rgba(233, 196, 106, 0.65);
  }

  .p06-btn-secondary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .p06-btn-ghost {
    min-height: 48px;
    padding: 10px 16px;
    border-radius: 999px;
    border: 1px solid rgba(253, 248, 242, 0.18);
    background: rgba(253, 248, 242, 0.04);
    color: rgba(253, 248, 242, 0.82);
    font-family: 'Plus Jakarta Sans', sans-serif;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.2s ease, color 0.2s ease;
  }

  .p06-btn-ghost:hover {
    border-color: rgba(233, 196, 106, 0.55);
    color: #E9C46A;
  }

  /* Main Story Layout */
  .p06-story {
    display: flex;
    flex-direction: column;
    gap: 32px;
    padding-top: 6px;
  }

  .p06-hero {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .p06-top-meta {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding-bottom: 12px;
    border-bottom: 1px solid rgba(233, 196, 106, 0.18);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.62rem;
    letter-spacing: 0.16em;
    color: rgba(253, 248, 242, 0.64);
  }

  .p06-couple-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 16px;
    border-radius: 999px;
    background: rgba(233, 196, 106, 0.1);
    border: 1px solid rgba(233, 196, 106, 0.28);
    font-size: 0.78rem;
    font-weight: 600;
    color: #FDF8F2;
  }

  .p06-pill-star {
    color: #E9C46A;
    font-size: 0.72rem;
  }

  .p06-hero-title {
    margin: 4px 0 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: clamp(2.15rem, 8.8vw, 2.8rem);
    font-weight: 600;
    line-height: 1.1;
    color: #FDF8F2;
  }

  .p06-opening-text {
    margin: 0;
    font-size: 0.93rem;
    line-height: 1.75;
    color: rgba(253, 248, 242, 0.82);
  }

  /* Hero Photo Frame */
  .p06-hero-frame {
    position: relative;
    margin: 8px 0 0;
    width: 100%;
    padding: 12px 12px 16px;
    border-radius: 190px 190px 20px 20px;
    background: linear-gradient(180deg, rgba(233, 196, 106, 0.14), rgba(36, 22, 61, 0.72));
    border: 1px solid rgba(233, 196, 106, 0.36);
    box-shadow: 0 22px 48px rgba(8, 4, 18, 0.55);
  }

  .p06-frame-ornament {
    position: absolute;
    top: -11px;
    left: 50%;
    transform: translateX(-50%);
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #1B1130;
    border: 1px solid rgba(233, 196, 106, 0.6);
    color: #E9C46A;
    font-size: 0.72rem;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .p06-hero-photo {
    width: 100%;
    aspect-ratio: 4 / 5;
    object-fit: cover;
    display: block;
    border-radius: 178px 178px 12px 12px;
  }

  .p06-hero-caption {
    margin-top: 12px;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.64rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: rgba(233, 196, 106, 0.88);
  }

  /* Sections */
  .p06-section {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .p06-section-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .p06-kicker {
    display: inline-block;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.64rem;
    font-weight: 600;
    letter-spacing: 0.2em;
    color: #E9C46A;
  }

  .p06-kicker-rose {
    color: #F28482;
  }

  .p06-section-title {
    margin: 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 1.75rem;
    font-weight: 600;
    line-height: 1.2;
    color: #FDF8F2;
  }

  /* Memories */
  .p06-memories {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .p06-memory-card {
    border-radius: 18px;
    overflow: hidden;
    background: rgba(253, 248, 242, 0.045);
    border: 1px solid rgba(233, 196, 106, 0.22);
    box-shadow: 0 14px 32px rgba(10, 5, 22, 0.35);
  }

  .p06-memory-photo-wrap {
    width: 100%;
    overflow: hidden;
    border-bottom: 1px solid rgba(233, 196, 106, 0.16);
  }

  .p06-memory-photo {
    width: 100%;
    aspect-ratio: 16 / 10;
    object-fit: cover;
    display: block;
  }

  .p06-memory-body {
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .p06-memory-index {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.6rem;
    letter-spacing: 0.16em;
    color: #E9C46A;
  }

  .p06-memory-caption {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.65;
    color: rgba(253, 248, 242, 0.88);
  }

  .p06-memory-quote {
    padding: 22px 20px;
    text-align: center;
    background:
      radial-gradient(circle at 50% 0%, rgba(242, 132, 130, 0.14), transparent 70%),
      rgba(253, 248, 242, 0.045);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .p06-quote-star {
    color: #F28482;
    font-size: 1.05rem;
  }

  .p06-memory-quote-text {
    margin: 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 1.32rem;
    font-style: italic;
    line-height: 1.48;
    color: #FDF8F2;
  }

  /* Vow Letter */
  .p06-vow-card {
    border-radius: 20px;
    padding: 10px;
    background: linear-gradient(160deg, rgba(36, 22, 61, 0.92), rgba(20, 14, 36, 0.96));
    border: 1px solid rgba(233, 196, 106, 0.34);
    box-shadow: 0 20px 50px rgba(8, 4, 18, 0.5);
  }

  .p06-vow-inner {
    border-radius: 14px;
    border: 1px solid rgba(233, 196, 106, 0.18);
    padding: 26px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .p06-vow-salutation {
    margin: 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 1.75rem;
    font-weight: 600;
    color: #FDF8F2;
  }

  .p06-vow-paragraphs {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .p06-vow-paragraph {
    margin: 0;
    font-size: 0.93rem;
    line-height: 1.8;
    color: rgba(253, 248, 242, 0.86);
  }

  .p06-vow-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 6px 0 2px;
    color: #E9C46A;
  }

  .p06-vow-divider span {
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(233, 196, 106, 0.45), transparent);
  }

  .p06-vow-divider i {
    font-style: normal;
    font-size: 0.8rem;
  }

  .p06-vow-sign {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .p06-vow-closing {
    font-size: 0.82rem;
    color: rgba(253, 248, 242, 0.68);
  }

  .p06-vow-sender {
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 1.85rem;
    font-style: italic;
    font-weight: 600;
    color: #E9C46A;
  }

  /* Confirmation Card (2-State Anti-Lockout) */
  .p06-confirm-card {
    border-radius: 22px;
    padding: 28px 20px;
    text-align: center;
    background:
      radial-gradient(circle at 50% 0%, rgba(233, 196, 106, 0.14), transparent 65%),
      radial-gradient(circle at 50% 100%, rgba(242, 132, 130, 0.14), transparent 65%),
      rgba(28, 18, 50, 0.88);
    border: 1.5px solid rgba(233, 196, 106, 0.4);
    box-shadow: 0 24px 56px rgba(8, 4, 18, 0.56);
  }

  .p06-confirm-state,
  .p06-sealed-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .p06-question {
    margin: 0;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: clamp(1.8rem, 7vw, 2.25rem);
    font-weight: 600;
    line-height: 1.2;
    color: #FDF8F2;
  }

  .p06-question-sub {
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.65;
    color: rgba(253, 248, 242, 0.72);
    max-width: 340px;
  }

  .p06-action-stack {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 6px;
  }

  /* State 2: Starlight Wax Seal */
  .p06-wax-seal {
    position: relative;
    width: 184px;
    height: 184px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 6px 0;
    filter: drop-shadow(0 16px 32px rgba(233, 196, 106, 0.28));
  }

  .p06-wax-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .p06-wax-content {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 0 20px;
    color: #140E24;
    text-align: center;
  }

  .p06-wax-star {
    font-size: 0.85rem;
    line-height: 1;
  }

  .p06-wax-main {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.2;
  }

  .p06-wax-names {
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 0.92rem;
    font-style: italic;
    font-weight: 700;
    line-height: 1.15;
    max-width: 118px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .p06-wax-date {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.56rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    opacity: 0.82;
    margin-top: 2px;
  }

  .p06-sealed-message {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.7;
    color: rgba(253, 248, 242, 0.84);
    max-width: 350px;
  }

  .p06-sealed-message strong {
    color: #E9C46A;
  }

  .p06-sealed-actions {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    margin-top: 4px;
  }

  /* Footer */
  .p06-footer {
    text-align: center;
    padding-top: 12px;
    border-top: 1px dashed rgba(233, 196, 106, 0.2);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.58rem;
    letter-spacing: 0.14em;
    color: rgba(253, 248, 242, 0.5);
  }

  @media (prefers-reduced-motion: reduce) {
    .p06-star {
      animation: none;
      opacity: 0.5;
    }
    .p06-btn-primary,
    .p06-btn-secondary,
    .p06-btn-ghost {
      transition: none;
    }
  }
`;
