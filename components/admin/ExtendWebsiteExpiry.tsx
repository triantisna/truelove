'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { getExpiryStatusSummary } from '@/lib/package-expiry';

type ExtendWebsiteExpiryProps = {
  websiteId: string;
  initialExpiresAt?: string | null;
  compact?: boolean;
};

const EXTEND_PRESETS = [
  { label: '+2 Bln', days: 60 },
  { label: '+6 Bln', days: 180 },
  { label: '+1 Thn', days: 365 },
] as const;

const BADGE_STYLES: Record<
  'permanent' | 'active' | 'expiring_soon' | 'expired',
  { bg: string; color: string; border: string }
> = {
  permanent: {
    bg: 'rgba(118, 106, 104, 0.1)',
    color: '#5c5250',
    border: 'rgba(118, 106, 104, 0.24)',
  },
  active: {
    bg: '#e9f7ef',
    color: '#1c6b42',
    border: '#b8e3cb',
  },
  expiring_soon: {
    bg: '#fef4e1',
    color: '#9a5b06',
    border: '#f2d08f',
  },
  expired: {
    bg: '#fdecec',
    color: '#a82231',
    border: '#f5b8bf',
  },
};

export default function ExtendWebsiteExpiry({
  websiteId,
  initialExpiresAt,
  compact = false,
}: ExtendWebsiteExpiryProps) {
  const router = useRouter();
  const [expiresAt, setExpiresAt] = useState<string | null>(
    initialExpiresAt ?? null,
  );
  const [busyDays, setBusyDays] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const summary = getExpiryStatusSummary(expiresAt);
  const style = BADGE_STYLES[summary.state];

  async function handleExtend(days: number) {
    if (busyDays !== null) return;
    setBusyDays(days);
    setError(null);

    try {
      const response = await fetch(`/api/websites/${websiteId}/extend`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ days }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        expiresAt?: string | null;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(json.error || 'Gagal memperpanjang masa aktif.');
      }

      if (json.expiresAt) {
        setExpiresAt(json.expiresAt);
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memperpanjang masa aktif.',
      );
    } finally {
      setBusyDays(null);
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '6px' : '8px',
        alignItems: 'flex-start',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '3px 9px',
            borderRadius: '999px',
            fontSize: '0.72rem',
            fontWeight: 700,
            background: style.bg,
            color: style.color,
            border: `1px solid ${style.border}`,
            whiteSpace: 'nowrap',
          }}
        >
          {summary.label}
        </span>

        {summary.formattedDate ? (
          <small style={{ fontSize: '0.72rem', opacity: 0.72 }}>
            s/d {summary.formattedDate}
          </small>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
        {EXTEND_PRESETS.map((preset) => (
          <button
            key={preset.days}
            type="button"
            disabled={busyDays !== null}
            onClick={() => void handleExtend(preset.days)}
            style={{
              padding: compact ? '3px 7px' : '5px 10px',
              borderRadius: '8px',
              border: '1px solid rgba(142, 53, 74, 0.25)',
              background: '#fffaf7',
              color: '#8e354a',
              fontSize: compact ? '0.7rem' : '0.74rem',
              fontWeight: 600,
              cursor: busyDays !== null ? 'wait' : 'pointer',
              opacity: busyDays !== null && busyDays !== preset.days ? 0.5 : 1,
            }}
          >
            {busyDays === preset.days ? '…' : preset.label}
          </button>
        ))}
      </div>

      {error ? (
        <small style={{ color: '#a82231', fontSize: '0.72rem' }}>{error}</small>
      ) : null}
    </div>
  );
}
