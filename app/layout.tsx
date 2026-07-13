import type { Metadata } from "next";
import "./globals.css";
import FontLoader from "@/components/FontLoader";

export const metadata: Metadata = {
  title: "AI Facilitator",
  description:
    "Zoom AI Services(Scribe/Translator/Summarizer)+LLMによる多言語 会議ファシリテーター",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>
        <FontLoader />
        {children}
      </body>
    </html>
  );
}
