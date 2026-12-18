import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TableFlow QR — Fresh Websites for Cafés & Restaurants',
  description:
    'Multi-tenant QR table ordering, live prep ETA, cash/online checkout, and regular customer streak leaderboard.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
