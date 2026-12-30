import type { Metadata } from "next";

const TRACKING_TITLE = "Seguimiento de reparación";
const TRACKING_DESCRIPTION =
  "Consulta en tiempo real el estado de tu equipo, el saldo pendiente y los datos de pago con tu código de orden.";

export const metadata: Metadata = {
  title: TRACKING_TITLE,
  description: TRACKING_DESCRIPTION,
  openGraph: {
    type: "website",
    locale: "es_VE",
    url: "https://cobranza.store/seguimiento",
    siteName: "Cobranza Online",
    title: `${TRACKING_TITLE} · Cobranza Online`,
    description: TRACKING_DESCRIPTION,
    images: [
      {
        url: "/og-seguimiento.png",
        width: 1200,
        height: 630,
        alt: "Seguimiento de Reparación - Consulta el estado de tu equipo en tiempo real",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${TRACKING_TITLE} · Cobranza Online`,
    description: TRACKING_DESCRIPTION,
    images: ["/og-seguimiento.png"],
  },
};

export default function TrackingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
