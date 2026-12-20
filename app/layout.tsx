import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./styles.css";
import "./extraction.css";
import "./home.css";
import "./auth.css";
import "./workflow.css";
import "./theme.css";
import "./screens.css";

// Served from this app at build time: no request to Google at runtime.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "IDMS | Document composition workspace",
  description: "Compose, merge, and refine DOCX documents.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
