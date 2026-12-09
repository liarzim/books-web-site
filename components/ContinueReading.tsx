"use client";

import { useCallback } from "react";
import Link from "next/link";
import { readReadingPosition } from "@/lib/preferences";
import type { UiLocale } from "@/lib/uiLocale";
import { useClientValue, useUiLocale } from "@/lib/useClientValue";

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
  const readPage = useCallback(() => {
    const saved = readReadingPosition(`${slug}:${lang}`);
    return saved !== null && saved > 0 ? saved + 1 : null;
  }, [slug, lang]);
  const page = useClientValue(readPage, null);
  const locale = useUiLocale();

  if (page === null) return null;

  return (
    <Link href={`/books/${slug}/${lang}`} className={className} target="_blank" rel="noopener noreferrer">
      {LABEL[locale](page)}
    </Link>
  );
}
