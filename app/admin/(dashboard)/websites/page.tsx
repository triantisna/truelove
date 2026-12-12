import Link from 'next/link';
import { listWebsites } from '@/lib/websites';
import QRModalAction from '@/components/admin/QRModalAction';
import DeleteWebsiteAction from '@/components/admin/DeleteWebsiteAction';
import ExtendWebsiteExpiry from '@/components/admin/ExtendWebsiteExpiry';

export const dynamic = 'force-dynamic';

export default async function WebsitesPage() {
  const websites = await listWebsites();

  return (
    <main>
      <div className="admin-page-head">
        <div>
          <p className="eyebrow">CONTENT</p>
          <h1>Websites</h1>
          <p>Manage drafts and published customer websites.</p>
        </div>
        <Link className="button primary" href="/admin/websites/create">
          + Create Website
        </Link>
      </div>

      <section className="admin-panel table-panel">
        <div className="data-table">
          <div className="data-row websites-row data-head">
            <span>Slug</span>
            <span>Template</span>
            <span>Receiver</span>
            <span>Status &amp; Masa Aktif</span>
            <span>Actions</span>
          </div>

          {websites.map((site) => (
            <div className="data-row websites-row" key={site.id}>
              <strong>/{site.slug}</strong>
              <span>{site.templateId}</span>
              <span>{site.receiverName}</span>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  alignItems: 'flex-start',
                }}
              >
                <span
                  className={`badge ${
                    site.status === 'published' ? 'active' : ''
                  }`}
                >
                  {site.status}
                </span>
                <ExtendWebsiteExpiry
                  websiteId={site.id}
                  initialExpiresAt={site.expiresAt}
                  compact
                />
              </div>
              <span
                className="table-actions"
                style={{ display: 'flex', gap: '16px', alignItems: 'center' }}
              >
                {/* 2. PASANG TOMBOL QR DI SEBELAH KIRI EDIT */}
                <QRModalAction slug={site.slug} />

                <Link
                  href={`/admin/websites/${site.id}/edit`}
                  style={{ fontWeight: '600', textDecoration: 'underline' }}
                >
                  Edit
                </Link>
                {site.status === 'published' ? (
                  <Link href={`/${site.slug}`} target="_blank">
                    View ↗
                  </Link>
                ) : (
                  <span className="muted" style={{ fontSize: '0.85rem' }}>
                    (Draft)
                  </span>
                )}
                <DeleteWebsiteAction id={site.id} slug={site.slug} />
              </span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
