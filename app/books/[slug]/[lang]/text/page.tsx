import { notFound } from "next/navigation";
import type { Metadata } from "next";
import IssueHero from "@/components/IssueHero";
import { getBookBySlug, getBookLanguages, getBookSlugs, introductionHeading } from "@/lib/books";
import { bookDir } from "@/lib/rtl";
import { SITE_NAME } from "@/lib/site";
import styles from "@/components/IssueChrome.module.css";

type PageParams = { slug: string; lang: string };

type PageProps = {
  params: Promise<PageParams>;
};

const CONTENTS_LABEL: Record<string, string> = {
  he: "תוכן עניינים",
  en: "Contents",
  ru: "Содержание",
};

export async function generateStaticParams(): Promise<PageParams[]> {
  return getBookSlugs().flatMap((slug) =>
    getBookLanguages(slug).map((lang) => ({ slug, lang })),
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, lang } = await params;
  const book = await getBookBySlug(slug, lang);
  if (!book) return { title: "Book not found" };

  return {
    title: `${book.title} · ${book.author} | ${SITE_NAME}`,
    description: book.excerpt,
    // The same book as the flipbook page: point search engines at that one
    // as the main URL, so the two aren't treated as duplicates.
    alternates: { canonical: `/books/${slug}/${lang}` },
  };
}

/**
 * The whole book as plain, flowing text: easier on a phone, works with the
 * browser's own zoom, reader mode, translation and screen readers, and
 * lets a chapter be linked to by its anchor (#chapter-N).
 */
export default async function BookTextPage({ params }: PageProps) {
  const { slug, lang } = await params;
  const book = await getBookBySlug(slug, lang);
  if (!book) notFound();

  const dir = bookDir(book.language);
  const languages = getBookLanguages(slug);

  return (
    <article dir={dir} lang={lang}>
      <IssueHero
        slug={slug}
        title={book.title}
        author={book.author}
        publishedYear={book.publishedYear}
        languages={languages}
        currentLang={lang}
        view="text"
      />

      <div className={styles.textSection}>
        {book.toc && book.toc.length > 0 && (
          <details className={styles.textToc}>
            <summary>
              {CONTENTS_LABEL[lang] ?? CONTENTS_LABEL.en} ({book.toc.length})
            </summary>
            <ol>
              {book.toc.map((entry) => (
                <li key={entry.anchor}>
                  <a href={`#${entry.anchor}`}>{entry.label}</a>
                </li>
              ))}
            </ol>
          </details>
        )}

        {book.introduction && (
          <section className={styles.textIntro}>
            <h2>{introductionHeading(book.language)}</h2>
            {book.introduction
              .split(/\n\s*\n/)
              .map((paragraph, index) => (
                <p key={index}>{paragraph.trim()}</p>
              ))}
          </section>
        )}

        {/* Rendered from the book's own Markdown on the server (lib/books.ts),
            the same HTML the page images are generated from, minus the
            cover page (the header above already shows title and author). */}
        <div className={styles.textBody} dangerouslySetInnerHTML={{ __html: book.bodyHtml }} />
      </div>
    </article>
  );
}
