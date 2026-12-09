"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { readReadingPosition } from "@/lib/preferences";
import {
  DEFAULT_UI_LOCALE,
  UI_LOCALE_CHANGE_EVENT,
  readUiLocale,
  type UiLocale,
} from "@/lib/uiLocale";

const LABEL: Record<UiLocale, (page: number) => string> = {
  he: (page) => `להמשיך מעמוד ${page}`,
  en: (page) => `Continue from page ${page}`,
  ru: (page) => `Продолжить со страницы ${page}`,
};

/**
 * "Continue from page N": shown only when this browser has a saved reading
 * position for the book (the Reader saves it on every page turn and
 * restores it on open, so the link itself is just the book's page).
 */
export default function ContinueReading({
  slug,
  lang,
  className,
}: {
  slug: string;
  lang: string;
  className?: string;
}) {
  const [page, setPage] = useState<number | null>(null);
  const [locale, setLocale] = useState<UiLocale>(DEFAULT_UI_LOCALE);

  useEffect(() => {
    const saved = readReadingPosition(`${slug}:${lang}`);
    setPage(saved !== null && saved > 0 ? saved + 1 : null);
    setLocale(readUiLocale());
    const onChange = () => setLocale(readUiLocale());
    window.addEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
  }, [slug, lang]);

  if (page === null) return null;

  return (
    <Link href={`/books/${slug}/${lang}`} className={className} target="_blank" rel="noopener noreferrer">
      {LABEL[locale](page)}
    </Link>
  );
}
