import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "选题台 · Ai科研研究员",
  description: "公众号候选新闻监控看板",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
