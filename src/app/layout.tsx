import type { Metadata } from "next";
import { Newsreader, Inter, Bricolage_Grotesque, Figtree } from "next/font/google";
import "./globals.css";
import "./styles/flow-home-spaces.css";
import "./styles/flow-people.css";
import "./styles/flow-ops.css";

const serif = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-serif",
  display: "swap",
});
const sans = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

// The "Studio" redesign: Bricolage Grotesque for display, Figtree for text.
// Rolled out page by page; screens not yet redesigned keep Newsreader/Inter.
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["500", "700", "800"],
  variable: "--font-display",
  display: "swap",
});
const text = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-text",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Team Aydus",
  description: "Aydus internal portal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
