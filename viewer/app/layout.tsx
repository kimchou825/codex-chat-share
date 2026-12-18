import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '对话实况 · Codex',
  description: '查看共享对话，和朋友交流。',
  referrer: 'no-referrer',
  robots: {index: false, follow: false},
  icons: {icon: '/favicon.svg'}
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
