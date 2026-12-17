import type { Metadata } from "next";
import localFont from "next/font/local";
import "./styles/themes.css";
import "./globals.css";
import { InputGuard } from "./input-guard";
import "./styles/flow-home-spaces.css";
import "./styles/flow-people.css";
import "./styles/flow-ops.css";
// Last: every page after the approved reference board (see the file header).
import "./styles/reference.css";

// Self-hosted from @fontsource-variable (Google's own font files): Google Fonts
// serves AWS build hosts a response next/font/google can't parse.
const serif = localFont({
  src: "../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-serif",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});
const sans = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-sans",
  display: "swap",
});

// The "Studio" redesign: Bricolage Grotesque for display, Figtree for text.
// Rolled out page by page; screens not yet redesigned keep Newsreader/Inter.
const display = localFont({
  src: "../../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-display",
  display: "swap",
});
const text = localFont({
  src: "../../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-text",
  display: "swap",
});

// campaigns.aydus.co look: Geist for everything.
const geist = localFont({
  src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
});

const THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )theme=(dark|default|client)/);if(m)document.documentElement.setAttribute("data-theme",m[1])}catch(e){}`;

export const metadata: Metadata = {
  title: "Team Aydus",
  description: "Aydus internal portal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="default" suppressHydrationWarning className={`${serif.variable} ${sans.variable} ${display.variable} ${text.variable} ${geist.variable}`}>
      <head>
        {/* Apply the saved theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <InputGuard />
        {children}
      </body>
    </html>
  );
}
