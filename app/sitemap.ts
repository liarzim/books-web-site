import type { MetadataRoute } from "next";
import { getBookLanguages, getBookSlugs } from "@/lib/books";
import { siteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const books = getBookSlugs().flatMap((slug) => {
    const langs = getBookLanguages(slug);
    // Each translation lists all of the book's translations as alternates
    // (hreflang), so search engines show readers the one in their language.
    const languages = Object.fromEntries(langs.map((lang) => [lang, `${base}/books/${slug}/${lang}`]));
    return langs.map((lang) => ({
      url: `${base}/books/${slug}/${lang}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
      alternates: { languages },
    }));
  });

  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    ...books,
  ];
}
