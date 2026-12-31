import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { InputGuard } from "./input-guard";
import { FocusModality } from "./(portal)/ui/focus-modality";
import "./styles/flow-home-spaces.css";
import "./styles/flow-people.css";
import "./styles/flow-ops.css";
import "./styles/campaigns.css";
import "./styles/rd-access.css";
import "./styles/rd-admin.css";
import "./styles/rd-attendance.css";
import "./styles/rd-recs.css";
import "./styles/rd-system.css";
import "./styles/rd-ui.css";
import "./styles/rd-home.css";
import "./styles/rd-boards.css";
import "./styles/rd-claims.css";
import "./styles/rd-roles-team.css";

// Self-hosted from @fontsource-variable (Google's own font files): Google Fonts
// serves AWS build hosts a response next/font/google can't parse.
// One typeface everywhere, as on campaigns.aydus.co: Geist. The four
// variables the stylesheets use (serif, sans, display, text) all point at it.
const geist = localFont({
  src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Team Aydus",
  description: "Aydus internal portal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body>
        <InputGuard />
        <FocusModality />
        {children}
      </body>
    </html>
  );
}
