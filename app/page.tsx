import Link from "next/link";
import CatalogBrowser, { type CatalogBook } from "@/components/CatalogBrowser";
import ContinueReading from "@/components/ContinueReading";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import {
  getAllBooksMeta,
  getBookBySlug,
  getBookLanguages,
  getBookPageCount,
  getDefaultBookLanguage,
} from "@/lib/books";
import { bookDir } from "@/lib/rtl";
import { chapterCount, i18nProps, pageCountLabel, titleCount } from "@/lib/uiLocale";
import styles from "./page.module.css";

/**
 * Home page, "modern catalog" design: a header, the featured book (the
 * first in the catalog), and the searchable catalog grid.
 */
export default async function Home() {
  const metas = getAllBooksMeta();

  const books: CatalogBook[] = metas.flatMap((meta) => {
    const defaultLang = getDefaultBookLanguage(meta.slug);
    if (!defaultLang) return [];
    return [
      {
        slug: meta.slug,
        title: meta.title,
        author: meta.author,
        excerpt: meta.excerpt,
        coverImage: meta.coverImage,
        dir: bookDir(meta.language),
        languages: getBookLanguages(meta.slug),
        defaultLang,
      },
    ];
  });

  const featured = books[0];
  const featuredBook = featured ? await getBookBySlug(featured.slug, featured.defaultLang) : null;
  const featuredPages = featured ? getBookPageCount(featured.slug, featured.defaultLang) : null;
  const featuredChapters = featuredBook?.toc?.length ?? 0;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          {/* The site's own name, identical in every UI language. */}
          <span className={styles.brand}>
            Books<span className={styles.brandDot}>.</span>Web Site
          </span>
          <div className={styles.headerActions}>
            <LocaleSwitcher />
            <Link href="/admin" className={styles.adminLink} {...i18nProps("adminLink")} />
          </div>
        </div>
      </header>

      {featured && (
        <section className={styles.featured} dir={featured.dir}>
          <div className={styles.featuredText}>
            <span className={styles.kicker} dir="auto" {...i18nProps("featuredKicker")} />
            <h1 className={styles.featuredTitle}>{featured.title}</h1>
            <p className={styles.featuredAuthor}>{featured.author}</p>
            {featured.excerpt && <p className={styles.featuredExcerpt}>{featured.excerpt}</p>}
            <p className={styles.stats} dir="auto">
              {featuredPages !== null && <span {...pageCountLabel(featuredPages)} />}
              {featuredChapters > 0 && <span {...chapterCount(featuredChapters)} />}
            </p>
            <div className={styles.actions}>
              <Link
                href={`/books/${featured.slug}/${featured.defaultLang}`}
                className={styles.primaryButton}
                target="_blank"
                rel="noopener noreferrer"
                {...i18nProps("startReading")}
              />
              <ContinueReading
                slug={featured.slug}
                lang={featured.defaultLang}
                className={styles.secondaryButton}
              />
            </div>
          </div>
          {featured.coverImage && (
            // eslint-disable-next-line @next/next/no-img-element -- CMS-provided cover path
            <img src={featured.coverImage} alt="" className={styles.featuredCover} />
          )}
        </section>
      )}

      <section className={styles.catalog} aria-labelledby="catalog-heading">
        <div className={styles.catalogHead}>
          <h2 id="catalog-heading" {...i18nProps("titlesHeading")} />
          <span className={styles.catalogCount} {...titleCount(books.length)} />
        </div>
        {books.length === 0 ? (
          <p className={styles.empty} {...i18nProps("noBooks")} />
        ) : (
          <CatalogBrowser books={books} />
        )}
      </section>
    </main>
  );
}
