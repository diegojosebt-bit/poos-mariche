import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/dashboard/pos"],
        disallow: ["/api/"],
      },
    ],
    sitemap: "https://cobranza.store/sitemap.xml",
    host: "https://cobranza.store",
  };
}
