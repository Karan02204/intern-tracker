import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Intern Tracker · Bangalore',
  description: 'SWE internships in Bangalore, aggregated across job boards, with applied-tracking.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
