import Link from 'next/link';

import { formatExpiryDateId } from '@/lib/package-expiry';
import type { WebsiteRecord } from '@/types/website';

type ExpiredWebsiteViewProps = {
  website: WebsiteRecord;
  whatsappNumber: string;
};

function getDisplayTitle(website: WebsiteRecord): string {
  const content = (website.content ?? {}) as Record<string, unknown>;
  const heroTitle =
    typeof content.heroTitle === 'string' ? content.heroTitle.trim() : '';
  if (heroTitle) return heroTitle;
  if (website.title?.trim()) return website.title.trim();
  if (website.receiverName?.trim()) {
    return `Kejutan Spesial untuk ${website.receiverName.trim()}`;
  }
  return 'Halaman Hadiah Digital TRUELOVE';
}

function getCoupleLabel(website: WebsiteRecord): string {
  const sender = website.senderName?.trim() || '';
  const receiver = website.receiverName?.trim() || '';
  if (sender && receiver) return `${sender} & ${receiver}`;
  if (receiver) return `Untuk ${receiver}`;
  if (sender) return `Dari ${sender}`;
  return '';
}

export default function ExpiredWebsiteView({
  website,
  whatsappNumber,
}: ExpiredWebsiteViewProps) {
  const displayTitle = getDisplayTitle(website);
  const coupleLabel = getCoupleLabel(website);
  const expiredDateLabel = formatExpiryDateId(website.expiresAt);
  const cleanWa = whatsappNumber.replace(/\D/g, '');

  const renewalMessage = `Halo Admin TRUELOVE! Saya ingin memperpanjang masa aktif link website hadiah saya: /${website.slug}${
    coupleLabel ? ` (${coupleLabel})` : ''
  }. Mohon info paket perpanjangannya ya.`;

  const encodedMessage = encodeURIComponent(renewalMessage);
  const whatsappHref = cleanWa
    ? `https://wa.me/${cleanWa}?text=${encodedMessage}`
    : `https://wa.me/?text=${encodedMessage}`;

  return (
    <main className="exp-root">
      <style>{css}</style>

      <div className="exp-orb exp-orb-top" aria-hidden="true" />
      <div className="exp-orb exp-orb-bottom" aria-hidden="true" />

      <section
        className="exp-card"
        aria-label="Informasi masa aktif website telah berakhir"
      >
        <div className="exp-inner-border">
          <div className="exp-brand">
            TRUELOVE<span>.</span>
          </div>

          <div className="exp-emblem" aria-hidden="true">
            <svg
              width="34"
              height="34"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 22h14" />
              <path d="M5 2h14" />
              <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
              <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
            </svg>
          </div>

          <span className="exp-kicker">MASA AKTIF BERAKHIR</span>

          <h1 className="exp-title">{displayTitle}</h1>

          {coupleLabel ? <p className="exp-couple">{coupleLabel}</p> : null}

          <div className="exp-slug-pill">/{website.slug}</div>

          <p className="exp-description">
            Masa aktif halaman hadiah digital ini telah berakhir
            {expiredDateLabel ? ` pada ${expiredDateLabel}` : ''}. Jangan
            khawatir—kenangan, cerita, dan foto Anda masih tersimpan rapi dan
            dapat diaktifkan kembali kapan saja.
          </p>

          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="exp-cta"
          >
            <span>Perpanjang Masa Aktif via WhatsApp</span>
            <span aria-hidden="true">↗</span>
          </a>

          <Link href="/" className="exp-home-link">
            Kembali ke Beranda TRUELOVE
          </Link>
        </div>
      </section>
    </main>
  );
}

const css = `
  .exp-root {
    position: relative;
    min-height: 100svh;
    width: 100%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 28px 16px;
    background:
      radial-gradient(circle at 18% 15%, rgba(244, 199, 206, 0.48), transparent 44%),
      radial-gradient(circle at 85% 84%, rgba(219, 178, 160, 0.36), transparent 46%),
      linear-gradient(155deg, #fff9f8 0%, #f9edf0 52%, #f4e2e6 100%);
    color: #3a2328;
    font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
  }

  .exp-root * {
    box-sizing: border-box;
  }

  .exp-orb {
    position: fixed;
    border-radius: 50%;
    filter: blur(65px);
    pointer-events: none;
    z-index: 0;
  }

  .exp-orb-top {
    width: 300px;
    height: 300px;
    top: -110px;
    right: -80px;
    background: rgba(183, 110, 121, 0.22);
  }

  .exp-orb-bottom {
    width: 320px;
    height: 320px;
    bottom: -120px;
    left: -90px;
    background: rgba(216, 167, 144, 0.24);
  }

  .exp-card {
    position: relative;
    z-index: 1;
    width: min(100%, 460px);
    padding: 12px;
    border-radius: 28px;
    background: rgba(255, 252, 251, 0.92);
    border: 1px solid rgba(183, 110, 121, 0.28);
    box-shadow:
      0 28px 70px rgba(142, 53, 74, 0.14),
      0 4px 16px rgba(183, 110, 121, 0.08);
    backdrop-filter: blur(12px);
  }

  .exp-inner-border {
    border-radius: 20px;
    border: 1px solid rgba(208, 159, 147, 0.42);
    padding: 36px 26px 32px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 14px;
  }

  .exp-brand {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: -0.04em;
    color: #3a2328;
  }

  .exp-brand span {
    color: #b76e79;
  }

  .exp-emblem {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    margin: 4px 0 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #8e354a;
    background: linear-gradient(145deg, #fcecef 0%, #f3d7dc 100%);
    border: 1.5px solid rgba(183, 110, 121, 0.4);
    box-shadow: 0 12px 28px rgba(183, 110, 121, 0.16);
  }

  .exp-kicker {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.2em;
    color: #b76e79;
  }

  .exp-title {
    margin: 0;
    font-family: Georgia, 'Times New Roman', serif;
    font-size: clamp(1.65rem, 6vw, 2.15rem);
    font-weight: 600;
    line-height: 1.18;
    color: #2f1a1f;
  }

  .exp-couple {
    margin: -4px 0 0;
    font-family: Georgia, 'Times New Roman', serif;
    font-style: italic;
    font-size: 1.05rem;
    color: #8e354a;
  }

  .exp-slug-pill {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    font-weight: 600;
    color: #7d424f;
    background: rgba(183, 110, 121, 0.1);
    border: 1px solid rgba(183, 110, 121, 0.24);
    padding: 5px 14px;
    border-radius: 999px;
  }

  .exp-description {
    margin: 4px 0 6px;
    font-size: 0.92rem;
    line-height: 1.72;
    color: #6b4d54;
    max-width: 360px;
  }

  .exp-cta {
    width: 100%;
    min-height: 50px;
    padding: 13px 22px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-decoration: none;
    font-size: 0.92rem;
    font-weight: 700;
    color: #fffaf9;
    background: linear-gradient(135deg, #b76e79 0%, #8e354a 100%);
    box-shadow: 0 14px 30px rgba(142, 53, 74, 0.24);
    transition: transform 0.2s ease, opacity 0.2s ease;
  }

  .exp-cta:hover {
    opacity: 0.95;
    transform: translateY(-1px);
  }

  .exp-home-link {
    margin-top: 4px;
    font-size: 0.82rem;
    font-weight: 600;
    color: #8e5662;
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  @media (prefers-reduced-motion: reduce) {
    .exp-cta {
      transition: none;
    }
    .exp-cta:hover {
      transform: none;
    }
  }
`;
