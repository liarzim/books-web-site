"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import HTMLFlipBook from "react-pageflip";
import styles from "./Reader.module.css";
import { readReadingPosition, writeReadingPosition } from "@/lib/preferences";
import { readUiLocale } from "@/lib/uiLocale";
import { useClientValue } from "@/lib/useClientValue";
import type { TocEntry } from "@/lib/books";

interface ReaderProps {
  /** Book slug -- also the first path segment of its generated page images. */
  slug: string;
  /**
   * Language code (e.g. "he"), the second path segment of its generated
   * page images: public/book-pages/<slug>/<lang>/page-NNNN.webp plus a
   * manifest.json alongside them (see PageManifest below). Reading position
   * is namespaced by both slug AND lang -- two translations of the same
   * book paginate differently, so a saved page index from one is meaningless
   * (and could be entirely out of range) for the other.
   */
  lang: string;
  /**
   * Text direction of the book's content -- see lib/rtl.ts. react-pageflip
   * has no concept of RTL of its own (checked its README: no mention of
   * RTL/direction/Hebrew/Arabic at all), so an RTL book is rendered by
   * mirroring the WHOLE flipbook horizontally (styles.rtlFlip) and then
   * mirroring each page's image a second time (styles.rtlPage) to cancel
   * that back out for the actual picture. Net effect: page content reads
   * normally, but the book opens from the right and "next" turns pages
   * right-to-left, exactly like a physical Hebrew book -- see the
   * goNext/goPrev comment below for why this needs no other RTL-specific
   * branching anywhere else in this component.
   */
  dir?: "rtl" | "ltr";
  /**
   * Chapter table of contents (from the book's frontmatter, via
   * lib/books.ts) -- the LABELS live here, server-rendered, same as
   * before. Only the per-chapter PAGE NUMBER comes from the generated
   * manifest (PageManifest.chapterPages) instead: labels are hand-authored
   * content and stay in the single place that already owns them; page
   * numbers are a derived-from-images artifact and belong with the other
   * generated indexing data.
   */
  toc?: TocEntry[];
  title: string;
  author: string;
}

/**
 * The generated indexing data for one book+language's page images, fetched
 * client-side from public/book-pages/<slug>/<lang>/manifest.json (built by
 * the offline generation pipeline -- see the pipeline's own README/scripts,
 * not part of this repo's build). Deliberately just the parts that can only
 * come from having actually rendered the pages: how many there are, which
 * page each chapter anchor starts on, and every page's plain visible text
 * (the search feature's index -- these are images with no text layer of
 * their own, so this is what search actually matches against instead of an
 * in-image or DOM text search).
 */
interface PageManifest {
  pageCount: number;
  chapterPages: Record<string, number>;
  /**
   * Legacy: older manifests inlined every page's text here, which made the
   * reader wait for a multi-megabyte download before showing page 1. New
   * manifests (scripts/generate-book-pages.ts) keep it in a separate
   * page-text.json that is fetched lazily -- see pageTextUrl below.
   */
  pageText?: string[];
}

// Must match build_page_html.py's PAGE_WIDTH/PAGE_HEIGHT in the generation
// pipeline -- this is the aspect ratio react-pageflip lays pages out at,
// not a hard pixel size (size="stretch" below lets it scale within
// min/max bounds), but a mismatch here would letterbox or crop every page.
const PAGE_WIDTH = 960;
const PAGE_HEIGHT = 1360;

const ZOOM_STEPS = [1, 1.15, 1.3, 1.5] as const;

// Matches react-pageflip's own switch to one-page (portrait) mode: it goes
// portrait when its container is narrower than twice minWidth.
const FLIP_MIN_PAGE_WIDTH = 200;
// The reader is sized to the screen, but never shorter than this.
const READER_MIN_HEIGHT = 360;
// On phones the reader takes the whole screen height (a short scroll past
// the title brings it fully into view), so the single page can use the full
// width instead of shrinking to fit under the title.
const PHONE_MAX_WIDTH = 640;

function pageImageUrl(slug: string, lang: string, index: number): string {
  return `/book-pages/${slug}/${lang}/page-${String(index).padStart(4, "0")}.webp`;
}

function manifestUrl(slug: string, lang: string): string {
  return `/book-pages/${slug}/${lang}/manifest.json`;
}

/** Plain text of every page (a JSON string array): the search index and the screen-reader text. */
function pageTextUrl(slug: string, lang: string): string {
  return `/book-pages/${slug}/${lang}/page-text.json`;
}

// How long after the pages appear to start fetching page-text.json in the
// background, so it never competes with the first page images.
const PAGE_TEXT_PREFETCH_DELAY_MS = 2500;

// This viewer's own chrome text (toolbar tooltips, panel headers, search
// placeholder) -- a small, local counterpart to lib/uiLocale.ts's
// site-wide dictionary rather than an extension of it. lib/uiLocale's
// live-switch mechanism (applyUiLocaleToDom) works by rewriting
// pre-rendered data-i18n-<locale> attributes on SERVER-rendered nodes; this
// entire component is client-rendered and highly dynamic (toggling panels,
// live search results), so wiring it into that same static-attribute
// mechanism would mean re-deriving most of it anyway. This reads the UI
// locale once, at mount -- consistent with the rest of the page at the
// moment the reader opens, but (unlike the rest of the site's chrome) it
// won't relabel itself live if the visitor flips the site language with
// the Reader already open; they'll see the new language next time they
// open a book. A reasonable gap, not a silent one -- worth knowing about if
// it's ever reported as surprising.
const VIEWER_STRINGS = {
  en: {
    loading: "Preparing pages…",
    notReady: "This book hasn't been prepared for the flipbook viewer yet.",
    prevPage: "Previous page",
    nextPage: "Next page",
    firstPage: "First page",
    lastPage: "Last page",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    contents: "Contents",
    thumbnails: "Thumbnails",
    search: "Search",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    close: "Close",
    searchPlaceholder: "Search this book…",
    noResults: "No matches found.",
    resultsCount: (n: number) => (n === 1 ? "1 match" : `${n} matches`),
    page: "Page",
    searchLoading: "Loading the book's text…",
    pageTextLabel: "Text of the current page",
    showContents: "Show contents",
    hideContents: "Hide contents",
    copyLink: "Copy a link to this page",
    linkCopied: "Link copied",
    addBookmark: "Bookmark this page",
    removeBookmark: "Remove bookmark",
    bookmarks: "Bookmarks",
    readAsText: "Read as text",
  },
  he: {
    loading: "מכין עמודים…",
    notReady: "הספר הזה עדיין לא הוכן לתצוגת ההפיכה.",
    prevPage: "עמוד קודם",
    nextPage: "עמוד הבא",
    firstPage: "עמוד ראשון",
    lastPage: "עמוד אחרון",
    zoomOut: "הקטן",
    zoomIn: "הגדל",
    contents: "תוכן עניינים",
    thumbnails: "תמונות ממוזערות",
    search: "חיפוש",
    fullscreen: "מסך מלא",
    exitFullscreen: "צא ממסך מלא",
    close: "סגור",
    searchPlaceholder: "חיפוש בספר…",
    noResults: "לא נמצאו התאמות.",
    resultsCount: (n: number) => `${n} תוצאות`,
    page: "עמוד",
    searchLoading: "טוען את טקסט הספר…",
    pageTextLabel: "הטקסט של העמוד הנוכחי",
    showContents: "הצגת תוכן העניינים",
    hideContents: "הסתרת תוכן העניינים",
    copyLink: "העתקת קישור לעמוד הזה",
    linkCopied: "הקישור הועתק",
    addBookmark: "הוספת סימנייה לעמוד",
    removeBookmark: "הסרת הסימנייה",
    bookmarks: "סימניות",
    readAsText: "קריאה כטקסט",
  },
  ru: {
    loading: "Подготовка страниц…",
    notReady: "Эта книга ещё не подготовлена для просмотра в виде книги.",
    prevPage: "Предыдущая страница",
    nextPage: "Следующая страница",
    firstPage: "Первая страница",
    lastPage: "Последняя страница",
    zoomOut: "Уменьшить",
    zoomIn: "Увеличить",
    contents: "Содержание",
    thumbnails: "Миниатюры",
    search: "Поиск",
    fullscreen: "Во весь экран",
    exitFullscreen: "Выйти из полноэкранного режима",
    close: "Закрыть",
    searchPlaceholder: "Поиск по книге…",
    noResults: "Совпадений не найдено.",
    resultsCount: (n: number) => `${n} совпадений`,
    page: "Стр.",
    searchLoading: "Загрузка текста книги…",
    pageTextLabel: "Текст текущей страницы",
    showContents: "Показать содержание",
    hideContents: "Скрыть содержание",
    copyLink: "Скопировать ссылку на эту страницу",
    linkCopied: "Ссылка скопирована",
    addBookmark: "Добавить закладку",
    removeBookmark: "Удалить закладку",
    bookmarks: "Закладки",
    readAsText: "Читать как текст",
  },
} as const;

type Panel = "thumbnails" | "search" | null;

// Below this width the contents panel overlays the book instead of sitting
// beside it, and starts closed.
const TOC_DOCK_MIN_WIDTH = 1000;
const TOC_OPEN_KEY = "reader:toc-open";

// Contents panel: docked beside the book on the side the book starts from
// (right for Hebrew, left for English/Russian). Its open/closed choice is
// remembered; with no saved choice it starts open on wide screens only.
/** The page a link points at: "#page=12" is the 12th page (index 11). */
function pageFromHash(pageCount: number): number | null {
  const match = /^#page=(\d+)$/.exec(window.location.hash);
  if (!match) return null;
  const index = Number(match[1]) - 1;
  return index >= 0 && index < pageCount ? index : null;
}

function bookmarksKey(slug: string, lang: string): string {
  return `reader:bookmarks:${slug}:${lang}`;
}

function readBookmarks(slug: string, lang: string): number[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(bookmarksKey(slug, lang)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

function readSavedTocOpen(): boolean {
  try {
    const saved = window.localStorage.getItem(TOC_OPEN_KEY);
    if (saved !== null) return saved === "1";
  } catch {
    // Storage can be unavailable (privacy modes).
  }
  return window.innerWidth >= TOC_DOCK_MIN_WIDTH;
}

export default function Reader({ slug, lang, dir = "ltr", toc, title, author }: ReaderProps) {
  const t = useMemo(() => VIEWER_STRINGS[readUiLocale()] ?? VIEWER_STRINGS.en, []);
  const isRtl = dir === "rtl";

  const [manifest, setManifest] = useState<PageManifest | null>(null);
  const [manifestError, setManifestError] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [openPanel, setOpenPanel] = useState<Panel>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [pageText, setPageText] = useState<string[] | null>(null);
  // null until the visitor opens or closes the panel; before that it follows
  // the saved choice (or the screen width), read once the page is in the
  // browser.
  const [tocChoice, setTocOpen] = useState<boolean | null>(null);
  const savedTocOpen = useClientValue(readSavedTocOpen, false);
  const tocOpen = tocChoice ?? savedTocOpen;
  const [readerHeight, setReaderHeight] = useState<number | null>(null);
  const [bookWidth, setBookWidth] = useState<number | null>(null);
  const [isLandscape, setIsLandscape] = useState(true);
  const [isTurning, setIsTurning] = useState(false);
  const canFullscreen = useClientValue(() => Boolean(document.fullscreenEnabled), true);
  const [bookmarks, setBookmarks] = useState<number[]>(() => readBookmarks(slug, lang));
  const [linkCopied, setLinkCopied] = useState(false);
  const pageTextRequestedRef = useRef(false);

  const flipBookRef = useRef<HTMLFlipBook | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const flipStageRef = useRef<HTMLDivElement | null>(null);
  const hasRestoredPositionRef = useRef(false);
  const positionKey = `${slug}:${lang}`;

  // Load the generated manifest once per (slug, lang). A book that hasn't
  // been through the offline page-image generation pass yet has no
  // manifest.json at all -- that 404 is expected for a freshly-added book,
  // not a bug, so it's surfaced as "not ready" rather than a console error.
  // (A different book or language remounts the Reader -- the page keys it
  // by slug and lang -- so there is no earlier book's state to reset here.)
  useEffect(() => {
    let cancelled = false;
    fetch(manifestUrl(slug, lang))
      .then((res) => {
        if (!res.ok) throw new Error(`manifest ${res.status}`);
        return res.json();
      })
      .then((data: PageManifest) => {
        if (cancelled) return;
        setManifest(data);
        if (Array.isArray(data.pageText)) {
          pageTextRequestedRef.current = true;
          setPageText(data.pageText);
        }
      })
      .catch(() => {
        if (!cancelled) setManifestError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, lang]);

  // page-text.json: fetched once, either when the visitor opens search or a
  // little after the pages are on screen (for the screen-reader text below),
  // whichever comes first. A missing file only disables search results.
  const loadPageText = useCallback(() => {
    if (pageTextRequestedRef.current) return;
    pageTextRequestedRef.current = true;
    fetch(pageTextUrl(slug, lang))
      .then((res) => {
        if (!res.ok) throw new Error(`page-text ${res.status}`);
        return res.json();
      })
      .then((data: unknown) => {
        if (Array.isArray(data)) setPageText(data as string[]);
      })
      .catch(() => setPageText([]));
  }, [slug, lang]);

  useEffect(() => {
    if (!manifest) return;
    const timer = window.setTimeout(loadPageText, PAGE_TEXT_PREFETCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [manifest, loadPageText]);

  useEffect(() => {
    if (openPanel === "search") loadPageText();
  }, [openPanel, loadPageText]);

  const setTocOpenAndSave = useCallback((open: boolean) => {
    setTocOpen(open);
    // Only a docked (wide-screen) choice is remembered; the narrow overlay
    // is always closed by default.
    if (window.innerWidth >= TOC_DOCK_MIN_WIDTH) {
      try {
        window.localStorage.setItem(TOC_OPEN_KEY, open ? "1" : "0");
      } catch {
        // Storage can be unavailable (privacy modes); the choice just isn't kept.
      }
    }
  }, []);

  // The flipbook sizes itself from its container only on window resize, so
  // nudge it once the dock has finished opening or closing.
  useEffect(() => {
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    return () => window.clearTimeout(timer);
  }, [tocOpen]);

  // Fit the reader to the screen: from where it starts down to the bottom
  // of the window, minus the space the site keeps clear at the bottom for
  // its fixed settings bar (body padding-bottom).
  useEffect(() => {
    if (!manifest) return;
    const measure = () => {
      const wrapper = wrapperRef.current;
      if (!wrapper || document.fullscreenElement) return;
      const top = wrapper.getBoundingClientRect().top + window.scrollY;
      const reserved = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
      const below = window.innerWidth <= PHONE_MAX_WIDTH ? 0 : top;
      const fits = Math.floor(window.innerHeight - below - reserved - 12);
      setReaderHeight(Math.max(READER_MIN_HEIGHT, fits));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [manifest]);

  // react-pageflip sizes the book from its container's WIDTH only, so a
  // wide screen gets a book taller than the screen. Cap the book's width so
  // that its height fits the space the stage actually has.
  useEffect(() => {
    if (!manifest) return;
    const stage = flipStageRef.current;
    if (!stage) return;
    let frame = 0;
    const fit = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      const pageRatio = PAGE_WIDTH / PAGE_HEIGHT;
      const landscape = width >= FLIP_MIN_PAGE_WIDTH * 2;
      const byHeight = height * pageRatio * (landscape ? 2 : 1);
      const next = Math.floor(Math.min(width, byHeight));
      setBookWidth((current) => (current === next ? current : next));
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(stage);
    fit();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [manifest]);

  // The library only re-measures on window resize; tell it the book's
  // width changed.
  useEffect(() => {
    if (bookWidth === null) return;
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("resize")), 30);
    return () => window.clearTimeout(timer);
  }, [bookWidth]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const goToPage = useCallback((index: number) => {
    flipBookRef.current?.pageFlip().turnToPage(index);
  }, []);

  // Deliberately direction-agnostic: "next"/"prev" always mean forward/back
  // in READING order (turnToNextPage/turnToPrevPage on the underlying
  // library), regardless of dir. The library's own page index therefore
  // never needs flipping for RTL -- only which PHYSICAL button and arrow
  // key trigger which of these two does (see the JSX below and
  // handleKeyDown), and how the book is drawn (see the ReaderProps.dir
  // comment on the mirroring trick). Keeping the index itself
  // direction-agnostic is what lets TOC jumps, thumbnails, search results,
  // and the saved reading position all just be a page NUMBER, with no
  // separate RTL bookkeeping anywhere else in this component.
  const goNext = useCallback(() => flipBookRef.current?.pageFlip().flipNext(), []);
  const goPrev = useCallback(() => flipBookRef.current?.pageFlip().flipPrev(), []);

  useEffect(() => {
    if (!manifest) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenPanel(null);
        return;
      }
      const forwardKey = isRtl ? "ArrowLeft" : "ArrowRight";
      const backwardKey = isRtl ? "ArrowRight" : "ArrowLeft";
      if (event.key === forwardKey) goNext();
      else if (event.key === backwardKey) goPrev();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [manifest, isRtl, goNext, goPrev]);

  // react-pageflip has no concept of RTL (see the ReaderProps.dir comment):
  // when you click or drag directly on the book, it decides which way to
  // flip using the RAW pointer position relative to its own container's
  // bounding box -- computed BEFORE our CSS mirror (styles.rtlFlip) is
  // applied. A CSS transform changes what's painted, not the box a real
  // getBoundingClientRect() reports, so the library always reads a click on
  // the physical right half as "forward", exactly like an LTR book, no
  // matter how the content is mirrored on screen. The two edge buttons are
  // unaffected -- they call flipNext()/flipPrev() with fixed synthetic
  // points, never real pointer coordinates -- but a direct click or drag on
  // the book itself flips the wrong way for a Hebrew/RTL reader.
  //
  // First attempt at a fix reconstructed and re-dispatched native
  // mousedown/mousemove/mouseup DOM events with a mirrored clientX. That
  // turned out to be unreliable -- redispatching a synthetic event
  // re-entrantly from inside another event's own capture-phase handler
  // raced with the browser/library's own state tracking and intermittently
  // produced no flip at all, or the wrong one. The library's PageFlip
  // instance (reached via HTMLFlipBook's ref, same as goNext/goPrev above)
  // exposes the exact methods its own mouse/touch listeners call --
  // startUserTouch/userMove/userStop -- as public API, so instead of
  // simulating input events we call those directly with a mirrored
  // position, after silencing the real event so the library's own raw
  // (unmirrored) listener never also processes it. No event synthesis, no
  // re-entrancy.
  useEffect(() => {
    if (!isRtl || !manifest) return;
    const stage = flipStageRef.current;
    if (!stage) return;

    let dragging = false;

    const getDistElement = (): HTMLElement | null => stage.querySelector(".stf__block");

    // react-pageflip's own type declarations only expose the handful of
    // methods its React props use (turnToPage, flipNext, ...) -- not the
    // PageFlip instance's startUserTouch/userMove/userStop, even though
    // they're public at runtime (that's how the library's own UI.ts calls
    // them). Cast through this narrow local type instead of `any` so the
    // rest of this effect still gets real type checking on the coordinate
    // shape.
    type PageFlipTouchController = {
      startUserTouch: (pos: { x: number; y: number }) => void;
      userMove: (pos: { x: number; y: number }, isTouch: boolean) => void;
      userStop: (pos: { x: number; y: number }, isSwipe?: boolean) => void;
    };

    const getPageFlip = (): PageFlipTouchController | undefined =>
      flipBookRef.current?.pageFlip() as unknown as PageFlipTouchController | undefined;

    // Mirrors a client-space point into distElement-relative coordinates
    // with x flipped around the element's own horizontal center -- exactly
    // what UI.ts's getMousePos() would produce from a physically-mirrored
    // click, i.e. what the RTL-mirrored page painted at that point.
    const toMirroredBookPos = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const distEl = getDistElement();
      if (!distEl) return null;
      const rect = distEl.getBoundingClientRect();
      return {
        x: rect.width - (clientX - rect.left),
        y: clientY - rect.top,
      };
    };

    const targetIsInsideBook = (event: Event): boolean => {
      const distEl = getDistElement();
      return !!distEl && event.target instanceof Node && distEl.contains(event.target);
    };

    const onMouseDown = (event: MouseEvent) => {
      if (!targetIsInsideBook(event)) return;
      const pos = toMirroredBookPos(event.clientX, event.clientY);
      const pf = getPageFlip();
      if (!pos || !pf) return;
      dragging = true;
      event.stopPropagation();
      event.preventDefault();
      pf.startUserTouch(pos);
    };

    const onMouseMove = (event: MouseEvent) => {
      // Only intercept while WE started the touch (a real drag after our
      // own mousedown). Plain hovering (no mousedown yet) is left to the
      // library's own unmirrored listener -- it only drives the corner-fold
      // hover hint, which is cosmetic, and leaving it alone avoids feeding
      // the library a mirrored position while `isUserTouch` is still false
      // (it would route into showCorner()/fold() with a position system
      // that method doesn't expect outside of an active touch).
      if (!dragging) return;
      const pos = toMirroredBookPos(event.clientX, event.clientY);
      const pf = getPageFlip();
      if (!pos || !pf) return;
      event.stopPropagation();
      pf.userMove(pos, false);
    };

    const onMouseUp = (event: MouseEvent) => {
      if (!dragging) return;
      dragging = false;
      const pos = toMirroredBookPos(event.clientX, event.clientY);
      const pf = getPageFlip();
      if (!pos || !pf) return;
      event.stopPropagation();
      pf.userStop(pos);
    };

    const onTouchStart = (event: TouchEvent) => {
      if (!targetIsInsideBook(event) || event.touches.length === 0) return;
      const touch = event.touches[0];
      const pos = toMirroredBookPos(touch.clientX, touch.clientY);
      const pf = getPageFlip();
      if (!pos || !pf) return;
      dragging = true;
      event.stopPropagation();
      pf.startUserTouch(pos);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!dragging || event.touches.length === 0) return;
      const touch = event.touches[0];
      const pos = toMirroredBookPos(touch.clientX, touch.clientY);
      const pf = getPageFlip();
      if (!pos || !pf) return;
      event.stopPropagation();
      pf.userMove(pos, true);
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!dragging) return;
      dragging = false;
      const touch = event.changedTouches[0];
      const pos = touch ? toMirroredBookPos(touch.clientX, touch.clientY) : null;
      const pf = getPageFlip();
      if (!pos || !pf) return;
      event.stopPropagation();
      pf.userStop(pos);
    };

    // capture:true on window so this always runs before the library's own
    // bubble-phase listeners (distElement.addEventListener for down/start,
    // window.addEventListener for move/up/end -- see page-flip's UI.ts),
    // and stopPropagation() keeps the raw, unmirrored event from ever
    // reaching them once we've handled it ourselves.
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("touchstart", onTouchStart, true);
    window.addEventListener("touchmove", onTouchMove, true);
    window.addEventListener("touchend", onTouchEnd, true);

    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("touchend", onTouchEnd, true);
    };
  }, [isRtl, manifest]);

  const handleInit = useCallback(() => {
    if (hasRestoredPositionRef.current || !manifest) return;
    hasRestoredPositionRef.current = true;
    // A link to a page (#page=N) wins over where this browser left off.
    const linked = pageFromHash(manifest.pageCount);
    const saved = readReadingPosition(positionKey);
    const target =
      linked ?? (saved !== null && saved > 0 && saved < manifest.pageCount ? saved : null);
    if (target !== null && target > 0) goToPage(target);
  }, [manifest, positionKey, goToPage]);

  const handleFlip = useCallback(
    (index: number) => {
      setCurrentPage(index);
      writeReadingPosition(positionKey, index);
      // Keep the address pointing at this page, so copying it from the
      // address bar (or the link button) shares this exact page.
      const url = index > 0 ? `#page=${index + 1}` : window.location.pathname + window.location.search;
      window.history.replaceState(window.history.state, "", url);
    },
    [positionKey],
  );

  // Following a #page=N link while the book is already open.
  useEffect(() => {
    if (!manifest) return;
    const onHashChange = () => {
      const linked = pageFromHash(manifest.pageCount);
      if (linked !== null) goToPage(linked);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [manifest, goToPage]);

  const toggleBookmark = useCallback(() => {
    setBookmarks((current) => {
      const next = current.includes(currentPage)
        ? current.filter((page) => page !== currentPage)
        : [...current, currentPage].sort((a, b) => a - b);
      try {
        window.localStorage.setItem(bookmarksKey(slug, lang), JSON.stringify(next));
      } catch {
        // Storage unavailable: the bookmark lasts only for this visit.
      }
      return next;
    });
  }, [currentPage, slug, lang]);

  const removeBookmark = useCallback(
    (page: number) => {
      setBookmarks((current) => {
        const next = current.filter((p) => p !== page);
        try {
          window.localStorage.setItem(bookmarksKey(slug, lang), JSON.stringify(next));
        } catch {
          // See toggleBookmark.
        }
        return next;
      });
    },
    [slug, lang],
  );

  const copyPageLink = useCallback(() => {
    const url = new URL(window.location.href);
    url.hash = currentPage > 0 ? `page=${currentPage + 1}` : "";
    navigator.clipboard
      ?.writeText(url.toString())
      .then(() => {
        setLinkCopied(true);
        window.setTimeout(() => setLinkCopied(false), 2000);
      })
      .catch(() => {
        // Clipboard blocked: the address bar already holds the same link.
      });
  }, [currentPage]);

  const toggleFullscreen = useCallback(() => {
    if (!wrapperRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      wrapperRef.current.requestFullscreen().catch(() => {
        // Fullscreen can be denied by the browser/OS for reasons outside
        // this component's control (permissions policy, user gesture
        // requirements not met, etc.) -- there's nothing useful to do here
        // beyond simply not entering fullscreen.
      });
    }
  }, []);

  const togglePanel = (panel: Exclude<Panel, null>) => {
    setOpenPanel((current) => (current === panel ? null : panel));
  };

  const zoom = ZOOM_STEPS[zoomIndex];
  const hasToc = Boolean(toc && toc.length > 0);

  // The chapter the current page belongs to: the last chapter starting at or
  // before it.
  const currentChapter = useMemo(() => {
    if (!manifest || !toc) return null;
    let found: string | null = null;
    let foundPage = -1;
    for (const entry of toc) {
      const page = manifest.chapterPages[entry.anchor];
      if (page !== undefined && page <= currentPage && page >= foundPage) {
        found = entry.anchor;
        foundPage = page;
      }
    }
    return found;
  }, [manifest, toc, currentPage]);

  const searchResults = useMemo(() => {
    if (!pageText || searchQuery.trim().length < 2) return [];
    const needle = searchQuery.trim().toLowerCase();
    const results: { page: number; snippet: string }[] = [];
    pageText.forEach((text, index) => {
      const haystack = text.toLowerCase();
      const at = haystack.indexOf(needle);
      if (at === -1) return;
      const start = Math.max(0, at - 30);
      const end = Math.min(text.length, at + needle.length + 30);
      const snippet = `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
      results.push({ page: index, snippet });
    });
    return results.slice(0, 100);
  }, [pageText, searchQuery]);

  const handleWrapperKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Prevent arrow keys from also scrolling an ancestor page while a panel
    // input has focus (e.g. typing in the search box) -- the global
    // keydown listener above already owns page-turning.
    // Only from text fields: stopping it everywhere also kept the arrows
    // from turning pages once any reader button had been clicked.
    const target = event.target as HTMLElement;
    const inTextField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
    if (inTextField && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.stopPropagation();
    }
  };

  if (manifestError) {
    return (
      <div className={styles.notReady} dir={dir}>
        {t.notReady}
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className={styles.loading} dir={dir}>
        {t.loading}
      </div>
    );
  }

  const flipMirrorClass = isRtl ? styles.rtlFlip : "";

  // In two-page mode a closed book (front cover, or a back cover that ends
  // up alone) only fills one half of the spread. Slide it to the middle so
  // the other half isn't an empty slot; it slides back as the cover is
  // turned. The shift is applied inside the RTL mirror, so the same class
  // moves the cover the right way for both directions.
  const atFrontCover = currentPage === 0;
  // The last spread: in two-page mode the final index may be the right-hand
  // page while the library reports the left one, so compare against the
  // spread, not just the exact last index.
  const atLastPage = currentPage >= manifest.pageCount - (isLandscape ? 2 : 1);
  const atLoneBackCover =
    manifest.pageCount % 2 === 0 && currentPage === manifest.pageCount - 1;
  const coverShiftClass =
    isLandscape && !isTurning
      ? atFrontCover
        ? styles.shiftFront
        : atLoneBackCover
          ? styles.shiftBack
          : ""
      : "";
  const pageMirrorClass = isRtl ? styles.rtlPage : "";

  return (
    <div
      ref={wrapperRef}
      className={`${styles.wrapper} ${isFullscreen ? styles.wrapperFullscreen : ""}`}
      style={readerHeight !== null && !isFullscreen ? { height: readerHeight } : undefined}
      dir="ltr"
      onKeyDown={handleWrapperKeyDown}
    >
      <div className={styles.topBar} data-dir={dir}>
        {hasToc && (
          <button
            type="button"
            className={styles.tocToggle}
            onClick={() => setTocOpenAndSave(!tocOpen)}
            aria-expanded={tocOpen}
            aria-controls="reader-toc"
            aria-label={tocOpen ? t.hideContents : t.showContents}
          >
            <ListIcon />
            <span>{t.contents}</span>
          </button>
        )}
        <div className={styles.topBarTitle}>
          <span className={styles.topBarBook}>{title}</span>
          <span className={styles.topBarAuthor}>{author}</span>
        </div>
        <span className={styles.topBarPage} aria-hidden="true">
          {currentPage + 1} / {manifest.pageCount}
        </span>
        <div className={styles.topBarActions}>
        <a
          className={`${styles.searchToggle} ${styles.textLink}`}
          href={`/books/${slug}/${lang}/text${currentChapter ? `#${currentChapter}` : ""}`}
          aria-label={t.readAsText}
          title={t.readAsText}
        >
          <TextIcon />
        </a>
        <button
          type="button"
          className={styles.searchToggle}
          onClick={copyPageLink}
          aria-label={t.copyLink}
          title={t.copyLink}
        >
          <LinkIcon />
        </button>
        <button
          type="button"
          className={styles.searchToggle}
          onClick={() => togglePanel("search")}
          aria-expanded={openPanel === "search"}
          aria-label={t.search}
        >
          <SearchIcon />
        </button>
        </div>
        <span className={styles.copiedToast} role="status" aria-live="polite">
          {linkCopied ? t.linkCopied : ""}
        </span>
      </div>

      {/* dir={dir} on this row puts the contents panel on the side the book
          opens from: right for RTL books, left for LTR. */}
      <div className={styles.body} dir={dir}>
        {hasToc && (
          <>
            {tocOpen && (
              <button
                type="button"
                className={styles.tocBackdrop}
                aria-label={t.hideContents}
                onClick={() => setTocOpenAndSave(false)}
              />
            )}
            <aside
              id="reader-toc"
              className={`${styles.tocDock} ${tocOpen ? styles.tocDockOpen : ""}`}
              aria-label={t.contents}
              inert={!tocOpen}
            >
              <div className={styles.tocDockInner}>
                <div className={styles.sidePanelHeader}>
                  <span>
                    {t.contents} <span className={styles.tocCount}>{toc!.length}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setTocOpenAndSave(false)}
                    aria-label={t.hideContents}
                    className={styles.tocCollapse}
                  >
                    {/* Points toward the edge the panel folds into. */}
                    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
                      <polyline
                        points="8,4 14,10 8,16"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={styles.tocCollapseIcon}
                      />
                    </svg>
                  </button>
                </div>
                <div className={styles.sidePanelBody}>
                {bookmarks.length > 0 && (
                  <div className={styles.bookmarkSection}>
                    <div className={styles.bookmarkHeading}>{t.bookmarks}</div>
                    <ul className={styles.tocList}>
                      {bookmarks.map((page) => (
                        <li key={page} className={styles.bookmarkRow}>
                          <button
                            type="button"
                            className={styles.tocEntry}
                            onClick={() => {
                              goToPage(page);
                              if (window.innerWidth < TOC_DOCK_MIN_WIDTH) setTocOpen(false);
                            }}
                          >
                            <span>
                              {t.page} {page + 1}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={styles.bookmarkRemove}
                            onClick={() => removeBookmark(page)}
                            aria-label={`${t.removeBookmark}: ${t.page} ${page + 1}`}
                          >
                            &times;
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <ol className={styles.tocList}>
                  {toc!.map((entry) => {
                    const page = manifest.chapterPages[entry.anchor];
                    return (
                      <li key={entry.anchor}>
                        <button
                          type="button"
                          className={styles.tocEntry}
                          onClick={() => {
                            if (page !== undefined) goToPage(page);
                            if (window.innerWidth < TOC_DOCK_MIN_WIDTH) setTocOpen(false);
                          }}
                          aria-current={entry.anchor === currentChapter ? "true" : undefined}
                        >
                          <span>{entry.label}</span>
                          {page !== undefined && (
                            <span className={styles.tocPageNum}>{page + 1}</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                </div>
              </div>
            </aside>
          </>
        )}

      <div className={styles.stage} dir="ltr">
        <button
          type="button"
          className={`${styles.edgeButton} ${styles.edgeButtonStart}`}
          onClick={isRtl ? goNext : goPrev}
          aria-label={isRtl ? t.nextPage : t.prevPage}
        >
          <ChevronIcon direction="start" />
        </button>

        <div
          ref={flipStageRef}
          className={`${styles.flipStage} ${flipMirrorClass}`}
          style={
            {
              "--zoom": zoom,
              ...(bookWidth !== null ? { "--book-width": `${bookWidth}px` } : {}),
            } as CSSProperties
          }
        >
          <HTMLFlipBook
            ref={flipBookRef}
            width={PAGE_WIDTH}
            height={PAGE_HEIGHT}
            size="stretch"
            minWidth={FLIP_MIN_PAGE_WIDTH}
            maxWidth={1400}
            minHeight={Math.round((FLIP_MIN_PAGE_WIDTH * PAGE_HEIGHT) / PAGE_WIDTH)}
            maxHeight={1980}
            showCover
            usePortrait
            mobileScrollSupport
            drawShadow
            className={`${styles.flipBook} ${coverShiftClass}`}
            onFlip={(e: { data: number }) => handleFlip(e.data)}
            onInit={(e: { data: { mode: string } }) => {
              setIsLandscape(e.data?.mode !== "portrait");
              handleInit();
            }}
            onChangeOrientation={(e: { data: string }) => setIsLandscape(e.data !== "portrait")}
            onChangeState={(e: { data: string }) =>
              setIsTurning(e.data === "flipping" || e.data === "user_fold")
            }
          >
            {Array.from({ length: manifest.pageCount }, (_, index) => (
              <div key={index} className={styles.page}>
                <img
                  src={pageImageUrl(slug, lang, index)}
                  alt={`${t.page} ${index + 1}`}
                  className={`${styles.pageImage} ${pageMirrorClass}`}
                  loading={index < 4 ? "eager" : "lazy"}
                  draggable={false}
                />
              </div>
            ))}
          </HTMLFlipBook>
        </div>

        <button
          type="button"
          className={`${styles.edgeButton} ${styles.edgeButtonEnd}`}
          onClick={isRtl ? goPrev : goNext}
          aria-label={isRtl ? t.prevPage : t.nextPage}
        >
          <ChevronIcon direction="end" />
        </button>
      </div>

      </div>

      {/* The pages are images, so screen readers get their text here instead:
          visually hidden, in the book's own language and direction. Covers
          the current page and the one facing it in a two-page spread. */}
      {pageText && (
        <section className={styles.srOnly} aria-label={t.pageTextLabel} dir={dir} lang={lang}>
          {[currentPage, currentPage + 1]
            .filter((index) => index < pageText.length && pageText[index])
            .map((index) => (
              <p key={index}>
                {t.page} {index + 1}: {pageText[index]}
              </p>
            ))}
        </section>
      )}

      {openPanel === "search" && (
        <SidePanel title={t.search} onClose={() => setOpenPanel(null)} closeLabel={t.close} dir={dir}>
          <input
            type="search"
            className={styles.searchInput}
            placeholder={t.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            dir={dir}
            autoFocus
          />
          {pageText === null && searchQuery.trim().length >= 2 && (
            <div className={styles.searchMeta}>{t.searchLoading}</div>
          )}
          {pageText !== null && searchQuery.trim().length >= 2 && (
            <div className={styles.searchMeta}>
              {searchResults.length > 0 ? t.resultsCount(searchResults.length) : t.noResults}
            </div>
          )}
          <ul className={styles.searchResults}>
            {searchResults.map((result) => (
              <li key={result.page}>
                <button
                  type="button"
                  className={styles.searchResult}
                  onClick={() => {
                    goToPage(result.page);
                    setOpenPanel(null);
                  }}
                >
                  <span className={styles.searchResultPage}>
                    {t.page} {result.page + 1}
                  </span>
                  <span className={styles.searchResultSnippet} dir={dir}>
                    {result.snippet}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </SidePanel>
      )}

      {openPanel === "thumbnails" && (
        <div className={styles.thumbSheet}>
          <div className={styles.thumbSheetHeader}>
            <span>{t.thumbnails}</span>
            <button
              type="button"
              className={styles.thumbSheetClose}
              onClick={() => setOpenPanel(null)}
              aria-label={t.close}
            >
              &times;
            </button>
          </div>
          <div className={styles.thumbGrid}>
            {Array.from({ length: manifest.pageCount }, (_, index) => (
              <button
                key={index}
                type="button"
                className={`${styles.thumb} ${index === currentPage ? styles.thumbActive : ""}`}
                onClick={() => {
                  goToPage(index);
                  setOpenPanel(null);
                }}
              >
                <img
                  src={pageImageUrl(slug, lang, index)}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
                <span>{index + 1}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={styles.bottomBar} data-dir={dir}>
        <div className={`${styles.bottomBarGroup} ${styles.zoomGroup}`}>
          <button
            type="button"
            onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
            disabled={zoomIndex === 0}
            aria-label={t.zoomOut}
          >
            <ZoomOutIcon />
          </button>
          <button
            type="button"
            onClick={() => setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            aria-label={t.zoomIn}
          >
            <ZoomInIcon />
          </button>
        </div>

        <div className={styles.bottomBarGroup}>
          <button
            type="button"
            className={styles.jumpButton}
            onClick={() => goToPage(isRtl ? manifest.pageCount - 1 : 0)}
            disabled={isRtl ? atLastPage : currentPage === 0}
            aria-label={isRtl ? t.lastPage : t.firstPage}
          >
            <ChevronIcon direction="start" double />
          </button>
          <button
            type="button"
            onClick={isRtl ? goNext : goPrev}
            disabled={isRtl ? atLastPage : currentPage === 0}
            aria-label={isRtl ? t.nextPage : t.prevPage}
          >
            <ChevronIcon direction="start" />
          </button>
          <span className={styles.pageIndicator} aria-live="polite">
            {currentPage + 1} / {manifest.pageCount}
          </span>
          <button
            type="button"
            onClick={isRtl ? goPrev : goNext}
            disabled={isRtl ? currentPage === 0 : atLastPage}
            aria-label={isRtl ? t.prevPage : t.nextPage}
          >
            <ChevronIcon direction="end" />
          </button>
          <button
            type="button"
            className={styles.jumpButton}
            onClick={() => goToPage(isRtl ? 0 : manifest.pageCount - 1)}
            disabled={isRtl ? currentPage === 0 : atLastPage}
            aria-label={isRtl ? t.firstPage : t.lastPage}
          >
            <ChevronIcon direction="end" double />
          </button>
        </div>

        <div className={styles.bottomBarGroup}>
          {hasToc && (
            <button
              type="button"
              onClick={() => setTocOpenAndSave(!tocOpen)}
              aria-expanded={tocOpen}
              aria-controls="reader-toc"
              aria-label={t.contents}
            >
              <ListIcon />
            </button>
          )}
          <button
            type="button"
            onClick={toggleBookmark}
            aria-pressed={bookmarks.includes(currentPage)}
            aria-label={bookmarks.includes(currentPage) ? t.removeBookmark : t.addBookmark}
            title={bookmarks.includes(currentPage) ? t.removeBookmark : t.addBookmark}
          >
            <BookmarkIcon filled={bookmarks.includes(currentPage)} />
          </button>
          <button
            type="button"
            onClick={() => togglePanel("thumbnails")}
            aria-expanded={openPanel === "thumbnails"}
            aria-label={t.thumbnails}
          >
            <GridIcon />
          </button>
          {canFullscreen && (
            <button
              type="button"
              className={styles.fullscreenButton}
              onClick={toggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? t.exitFullscreen : t.fullscreen}
            >
              <FullscreenIcon active={isFullscreen} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function SidePanel({
  title,
  onClose,
  closeLabel,
  dir,
  children,
}: {
  title: string;
  onClose: () => void;
  closeLabel: string;
  dir: "rtl" | "ltr";
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        className={styles.panelOverlay}
        aria-label={closeLabel}
        onClick={onClose}
      />
      <div className={styles.sidePanel} dir={dir}>
        <div className={styles.sidePanelHeader}>
          <span>{title}</span>
          <button type="button" onClick={onClose} aria-label={closeLabel}>
            &times;
          </button>
        </div>
        <div className={styles.sidePanelBody}>{children}</div>
      </div>
    </>
  );
}

// Small inline icon set -- kept local to this component rather than
// pulling in an icon library dependency for a handful of glyphs, all of
// which are simple enough to hand-write as plain SVG paths.
function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="6" stroke="currentColor" strokeWidth="1.6" />
      <line x1="13" y1="13" x2="18" y2="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ZoomOutIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="6" stroke="currentColor" strokeWidth="1.6" />
      <line x1="6" y1="8.5" x2="11" y2="8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="13" y1="13" x2="18" y2="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ZoomInIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="6" stroke="currentColor" strokeWidth="1.6" />
      <line x1="8.5" y1="6" x2="8.5" y2="11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="6" y1="8.5" x2="11" y2="8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="13" y1="13" x2="18" y2="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <line x1="3" y1="5" x2="17" y2="5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="3" y1="10" x2="17" y2="10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="3" y1="15" x2="17" y2="15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function TextIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <path d="M5 2.5h7l3 3v12H5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7.5 9h5M7.5 12h5M7.5 15h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <path
        d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path
        d="M6 3h8a1 1 0 0 1 1 1v13l-5-3.2L5 17V4a1 1 0 0 1 1-1z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <rect x="11" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <rect x="11" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function FullscreenIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <path
        d="M7 3v3a1 1 0 0 1-1 1H3M13 3v3a1 1 0 0 0 1 1h3M7 17v-3a1 1 0 0 0-1-1H3M13 17v-3a1 1 0 0 1 1-1h3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <path
        d="M3 7V4a1 1 0 0 1 1-1h3M17 7V4a1 1 0 0 0-1-1h-3M3 13v3a1 1 0 0 0 1 1h3M17 13v3a1 1 0 0 1-1 1h-3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronIcon({
  direction,
  double = false,
}: {
  direction: "start" | "end";
  double?: boolean;
}) {
  // "start"/"end" instead of "left"/"right": the wrapper is force-rendered
  // dir="ltr" (see the Reader wrapper's own dir attribute) so the chrome
  // itself never mirrors, but which SIDE of the screen "forward" is on
  // still depends on the book's own direction -- callers pass "start" for
  // whichever button should point toward the book's own beginning.
  const points = direction === "start" ? "12,4 6,10 12,16" : "8,4 14,10 8,16";
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
      <polyline
        points={points}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {double && (
        <polyline
          points={direction === "start" ? "16,4 10,10 16,16" : "4,4 10,10 4,16"}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
