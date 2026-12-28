import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "智联云电商 & ERP 一体化平台",
  description: "C 端买家商城 + B 端电商运营与 ERP 后台 + AI 智能助手",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
