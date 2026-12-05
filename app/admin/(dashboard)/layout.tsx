import Link from 'next/link';
import { redirect } from 'next/navigation';

import { auth } from '@/auth';
import LogoutButton from '@/components/admin/LogoutButton';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session?.user || session.user.role !== 'ADMIN') {
    redirect('/admin/login');
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="brand light" href="/">
          TRUELOVE<span>.</span>
        </Link>
        <p className="sidebar-label">ADMIN PANEL</p>
        <nav>
          <Link href="/admin">Overview</Link>
          <Link href="/admin/websites">Websites</Link>
          <Link href="/admin/websites/create">Create Website</Link>
          <Link href="/admin/orders">Orders</Link>
          <Link href="/admin/music">Music Library</Link>
          <span className="disabled-link">Templates · next</span>
          <span className="disabled-link">Settings · next</span>
        </nav>
        <LogoutButton />
      </aside>
      <div className="admin-content">{children}</div>
    </div>
  );
}
