import Link from 'next/link';

import OrderActions from '@/components/admin/OrderActions';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const rupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function getOrderMusicRequest(submissionData: unknown): string | null {
  if (
    typeof submissionData !== 'object' ||
    submissionData === null ||
    Array.isArray(submissionData)
  ) {
    return null;
  }
  const record = submissionData as Record<string, unknown>;
  if (
    typeof record.musicRequestText === 'string' &&
    record.musicRequestText.trim()
  ) {
    return record.musicRequestText.trim();
  }
  return null;
}

export default async function OrdersPage() {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const orders = await prisma.order.findMany({
    orderBy: {
      createdAt: 'desc',
    },
    include: {
      package: true,
      template: {
        select: {
          name: true,
          key: true,
        },
      },
      website: {
        select: {
          id: true,
          slug: true,
        },
      },
      _count: {
        select: {
          assets: true,
        },
      },
    },
  });

  return (
    <main>
      <div className="admin-page-head">
        <div>
          <p className="eyebrow">SALES</p>
          <h1>Orders</h1>
          <p>
            Konfirmasi pembayaran, kirim link pengisian data mandiri ke pembeli,
            dan pantau progres pesanan.
          </p>
        </div>
        <Link className="button primary" href="/admin/orders/create">
          + Tambah Manual
        </Link>
      </div>

      <section className="admin-panel table-panel">
        <div className="data-table">
          <div className="data-row orders-row data-head">
            <span>Date</span>
            <span>Customer</span>
            <span>Occasion</span>
            <span>Package</span>
            <span>Price</span>
            <span>Status</span>
            <span>Actions</span>
          </div>

          {orders.map((order) => (
            <div className="data-row orders-row" key={order.id}>
              <span>{dateFormatter.format(order.createdAt)}</span>
              <div>
                <strong>{order.customerName}</strong>
                <small>{order.customerWhatsapp}</small>
              </div>
              <div>
                <span>{order.occasion}</span>
                {order.template?.name ? (
                  <small style={{ display: 'block', opacity: 0.72 }}>
                    {order.template.name}
                  </small>
                ) : null}
                {order.website?.slug || order.desiredSlug ? (
                  <small style={{ display: 'block', opacity: 0.72 }}>
                    /{order.website?.slug || order.desiredSlug}
                  </small>
                ) : null}
                {getOrderMusicRequest(order.submissionData) ? (
                  <small
                    style={{
                      display: 'block',
                      marginTop: '4px',
                      color: '#6c4f1d',
                      fontWeight: 600,
                    }}
                  >
                    🎵 {getOrderMusicRequest(order.submissionData)}
                  </small>
                ) : null}
              </div>
              <div>
                <span>{order.package?.name ?? order.packageTier}</span>
                <small style={{ display: 'block', opacity: 0.72 }}>
                  Maks. {order.maxPhotos} foto
                  {order.allowCustomAudio ? ' · Audio' : ''}
                  {order._count.assets > 0
                    ? ` (${order._count.assets} diunggah)`
                    : ''}
                </small>
              </div>
              <strong>{rupiah.format(order.price)}</strong>
              <div className="order-statuses">
                <span
                  className={`badge ${
                    order.paymentStatus === 'PAID' ? 'paid' : 'unpaid'
                  }`}
                >
                  {order.paymentStatus}
                </span>
                <span
                  className={`badge ${
                    order.orderStatus === 'COMPLETED' ||
                    order.orderStatus === 'SUBMITTED'
                      ? 'active'
                      : 'status'
                  }`}
                >
                  {order.orderStatus}
                </span>
              </div>
              <OrderActions
                orderId={order.id}
                submissionToken={order.submissionToken}
                paymentStatus={order.paymentStatus}
                orderStatus={order.orderStatus}
                websiteId={order.websiteId}
              />
            </div>
          ))}

          {orders.length === 0 ? (
            <div className="empty-state">
              <strong>No orders yet</strong>
              <p>New customer orders will appear here.</p>
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
