import type { Metadata } from "next";

function sanitizeOrderCode(raw: string | undefined): string {
  let candidate = String(raw ?? "").trim();
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    // Mantiene el valor original si viene mal codificado.
  }

  return candidate
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 64);
}

export function generateMetadata({
  params,
}: {
  params: { code: string };
}): Metadata {
  const cleanCode = sanitizeOrderCode(params?.code);
  const title = cleanCode
    ? `Orden ${cleanCode} · Seguimiento de reparación`
    : "Seguimiento de reparación";
  const description = cleanCode
    ? `Consulta en tiempo real el estado de la orden ${cleanCode}, el saldo pendiente y los datos de pago.`
    : "Consulta en tiempo real el estado de tu equipo, el saldo pendiente y los datos de pago.";
  const url = cleanCode
    ? `https://cobranza.store/seguimiento/${encodeURIComponent(cleanCode)}`
    : "https://cobranza.store/seguimiento";

  return {
    title: {
      absolute: title,
    },
    description,
    robots: {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
      },
    },
    openGraph: {
      type: "website",
      locale: "es_VE",
      url,
      siteName: "Cobranza Online",
      title,
      description,
      images: [
        {
          url: "/og-seguimiento.png",
          width: 1200,
          height: 630,
          alt: cleanCode
            ? `Seguimiento en vivo de la orden ${cleanCode}`
            : "Seguimiento de Reparación - Consulta el estado de tu equipo en tiempo real",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-seguimiento.png"],
    },
  };
}

export default function TrackingDetailLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
