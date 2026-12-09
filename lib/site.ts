/**
 * The site's public origin, for absolute URLs (sitemap, canonical links,
 * Open Graph). SITE_URL wins when set; on Vercel the production domain is
 * used otherwise, so the sitemap never points at localhost.
 */
export function siteUrl(): string {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "http://localhost:3000";
}

export const SITE_NAME = "Books Web Site";
