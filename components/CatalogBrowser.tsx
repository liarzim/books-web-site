"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  DEFAULT_UI_LOCALE,
  UI_LOCALE_AUTONYMS,
  UI_LOCALE_CHANGE_EVENT,
  readUiLocale,
  type UiLocale,
} from "@/lib/uiLocale";
import styles from "./CatalogBrowser.module.css";

export interface CatalogBook {
  slug: string;
  title: string;
  author: string;
  excerpt?: string;
  coverImage?: string;
  /** "rtl" | "ltr", from the book's own language. */
  dir: "rtl" | "ltr";
  languages: string[];
  defaultLang: string;
}

const STRINGS: Record<
  UiLocale,
  { search: string; all: string; noMatches: string; filterLabel: string }
> = {
  he: {
    search: "חיפוש ספר או מחבר…",
    all: "הכול",
    noMatches: "לא נמצאו ספרים שמתאימים לחיפוש.",
    filterLabel: "סינון לפי שפה",
  },
  en: {
    search: "Search for a book or author…",
    all: "All",
    noMatches: "No books match your search.",
    filterLabel: "Filter by language",
  },
  ru: {
    search: "Поиск книги или автора…",
    all: "Все",
    noMatches: "По вашему запросу ничего не найдено.",
    filterLabel: "Фильтр по языку",
  },
};

/** A language's own name when it's one of the UI languages, else its code. */
function languageName(code: string): string {
  return (UI_LOCALE_AUTONYMS as Record<string, string>)[code] ?? code.toUpperCase();
}

/**
 * The catalog grid with search and a language filter. Client-side, since
 * both filter as you type; the book data itself is read on the server (see
 * app/page.tsx) and passed in. Its chrome text follows the UI language,
 * including live switches (UI_LOCALE_CHANGE_EVENT).
 */
export default function CatalogBrowser({ books }: { books: CatalogBook[] }) {
  const [locale, setLocale] = useState<UiLocale>(DEFAULT_UI_LOCALE);
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState<string>("all");
  const t = STRINGS[locale];

  useEffect(() => {
    setLocale(readUiLocale());
    const onChange = () => setLocale(readUiLocale());
    window.addEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
  }, []);

  const catalogLanguages = useMemo(
    () => Array.from(new Set(books.flatMap((book) => book.languages))).sort(),
    [books],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return books.filter((book) => {
      if (language !== "all" && !book.languages.includes(language)) return false;
      if (!needle) return true;
      return [book.title, book.author, book.excerpt ?? ""].some((field) =>
        field.toLowerCase().includes(needle),
      );
    });
  }, [books, query, language]);

  return (
    <div className={styles.browser}>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.search}
            aria-label={t.search}
          />
        </label>

        {catalogLanguages.length > 1 && (
          <div className={styles.filters} role="group" aria-label={t.filterLabel}>
            {["all", ...catalogLanguages].map((code) => (
              <button
                key={code}
                type="button"
                className={styles.filter}
                aria-pressed={language === code}
                onClick={() => setLanguage(code)}
              >
                {code === "all" ? t.all : languageName(code)}
              </button>
            ))}
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className={styles.empty}>{t.noMatches}</p>
      ) : (
        <ul className={styles.grid}>
          {visible.map((book) => (
            <li key={book.slug}>
              {/* New tab, as before: opening a book shouldn't navigate away from the catalog. */}
              <Link
                href={`/books/${book.slug}/${book.defaultLang}`}
                className={styles.card}
                dir={book.dir}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className={styles.cover}>
                  {book.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- CMS-provided cover paths
                    <img src={book.coverImage} alt="" />
                  ) : (
                    <span className={styles.coverPlate}>{book.title}</span>
                  )}
                </span>
                <span className={styles.title}>{book.title}</span>
                <span className={styles.author}>{book.author}</span>
                <span className={styles.chips}>
                  {book.languages.map((code) => (
                    <span key={code} className={styles.chip} lang={code}>
                      {languageName(code)}
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
