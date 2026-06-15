import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mafia: The Game',
  description: 'An online multiplayer Mafia game',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased h-screen overflow-hidden text-neutral-100 bg-[#080808]" suppressHydrationWarning>{children}</body>
    </html>
  );
}
