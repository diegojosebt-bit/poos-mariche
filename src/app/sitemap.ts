import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    {
      url: "https://cobranza.store",
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://cobranza.store/dashboard/pos",
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
  ];
}
