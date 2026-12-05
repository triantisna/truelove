'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

type OrderActionsProps = {
  orderId: string;
  submissionToken: string;
  paymentStatus: string;
  orderStatus: string;
  websiteId?: string | null;
};

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Lanjut ke fallback execCommand di bawah
    }
  }

  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      document.body.removeChild(textarea);
    }
  }

  return false;
}

export default function OrderActions({
  orderId,
  submissionToken,
  paymentStatus,
  orderStatus,
  websiteId,
}: OrderActionsProps) {
  const router = useRouter();
  const [isUpdating, setIsUpdating] = useState(false);
  const [activeWebsiteId, setActiveWebsiteId] = useState<string | null>(
    websiteId ?? null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const needsPaymentConfirmation =
    paymentStatus !== 'PAID' ||
    orderStatus === 'PENDING_PAYMENT' ||
    orderStatus === 'NEW' ||
    orderStatus === 'WAITING_PAYMENT';

  const isSubmitted = orderStatus === 'SUBMITTED';
  const isCompleted = orderStatus === 'COMPLETED';

  function buildSubmitUrl(token: string): string {
    return `${window.location.origin}/submit/${token}`;
  }

  async function confirmPaymentAndCopyLink() {
    setIsUpdating(true);
    setError(null);
    setFeedback(null);

    try {
      const response = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          paymentStatus: 'PAID',
          orderStatus: 'PAID_AWAITING_SUBMISSION',
        }),
      });

      if (!response.ok) {
        throw new Error('Gagal memperbarui status pembayaran.');
      }

      const updated = (await response.json()) as { submissionToken?: string };
      const activeToken = updated.submissionToken || submissionToken;
      const submitUrl = buildSubmitUrl(activeToken);
      const copied = await copyTextToClipboard(submitUrl);

      setFeedback(
        copied
          ? '✓ Lunas & link form disalin!'
          : `✓ Lunas! Link: /submit/${activeToken}`,
      );
      router.refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'Gagal memperbarui status pembayaran.',
      );
    } finally {
      setIsUpdating(false);
    }
  }

  async function copyExistingLink() {
    setError(null);
    const submitUrl = buildSubmitUrl(submissionToken);
    const copied = await copyTextToClipboard(submitUrl);
    setFeedback(
      copied ? '✓ Link form disalin!' : `Link: /submit/${submissionToken}`,
    );
    window.setTimeout(() => setFeedback(null), 3000);
  }

  async function markCompleted() {
    setIsUpdating(true);
    setError(null);
    setFeedback(null);

    try {
      const response = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ orderStatus: 'COMPLETED' }),
      });

      if (!response.ok) {
        throw new Error('Gagal menandai pesanan selesai.');
      }

      const updated = (await response.json()) as { websiteId?: string | null };
      if (updated.websiteId) {
        setActiveWebsiteId(updated.websiteId);
      }

      setFeedback('✓ Pesanan selesai');
      router.refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'Gagal memperbarui status pesanan.',
      );
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div
      className="order-actions"
      style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}
    >
      {needsPaymentConfirmation ? (
        <button
          className="button small primary"
          type="button"
          onClick={() => void confirmPaymentAndCopyLink()}
          disabled={isUpdating}
        >
          {isUpdating ? 'Memproses...' : 'Konfirmasi Bayar & Salin Link Form'}
        </button>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            className="button small ghost"
            type="button"
            onClick={() => void copyExistingLink()}
            disabled={isUpdating}
          >
            Salin Link Form
          </button>

          {(isSubmitted || isCompleted) && activeWebsiteId && (
            <Link
              className="button small primary"
              href={`/admin/websites/${activeWebsiteId}/edit`}
            >
              Edit Website
            </Link>
          )}

          {(isSubmitted || isCompleted) && (
            <Link
              className="button small ghost"
              href={`/submit/${submissionToken}`}
              target="_blank"
            >
              Lihat Data
            </Link>
          )}

          {isSubmitted && (
            <button
              className="button small ghost"
              type="button"
              onClick={() => void markCompleted()}
              disabled={isUpdating}
            >
              {isUpdating ? 'Menyimpan...' : 'Tandai Selesai'}
            </button>
          )}
        </div>
      )}

      {feedback ? (
        <small style={{ color: '#1c6b42', fontWeight: 600 }}>{feedback}</small>
      ) : null}
      {error ? <small className="action-error">{error}</small> : null}
    </div>
  );
}
