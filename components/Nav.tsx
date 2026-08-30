'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function Nav({ appliedCount }: { appliedCount: number }) {
  const path = usePathname();
  return (
    <div className="nav">
      <h1>Intern Tracker · Bangalore</h1>
      <Link href="/" className={`tab${path === '/' ? ' on' : ''}`}>
        Jobs
      </Link>
      <Link href="/applied" className={`tab${path === '/applied' ? ' on' : ''}`}>
        Applied<span className="pill">{appliedCount}</span>
      </Link>
    </div>
  );
}
