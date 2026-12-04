import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AvisosProvider } from "@/components/Avisos";
import { MARCA } from "@/lib/marca";
import "./globals.css";

// Fonte Inter: baixada na hora do build e servida pelo próprio app (sem depender do Google depois).
const inter = Inter({
  subsets: ["latin"],
  variable: "--fonte-inter",
  display: "swap",
});

// Nome, ícone e cor vêm da marca escolhida (ver lib/marca.ts)
export const metadata: Metadata = {
  title: MARCA.nome,
  description: MARCA.descricao,
  icons: { icon: MARCA.icone, apple: MARCA.iconeApple },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: MARCA.corTema,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={inter.variable} data-marca={MARCA.id}>
      <body>
        <AvisosProvider>{children}</AvisosProvider>
      </body>
    </html>
  );
}
