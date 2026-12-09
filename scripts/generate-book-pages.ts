/**
 * Generates the flipbook page images for a book translation:
 *
 *   public/book-pages/<slug>/<lang>/page-0000.webp ... page-NNNN.webp
 *   public/book-pages/<slug>/<lang>/manifest.json    { pageCount, chapterPages }
 *   public/book-pages/<slug>/<lang>/page-text.json   string[] (one entry per page)
 *
 * The Reader (components/Reader.tsx) shows only these images, so a book added
 * or edited through /admin does not appear in the reader until this script has
 * been run for it and the output committed.
 *
 * Usage (from the repo root):
 *   npm run book:pages -- <slug> [lang]     one book (all its languages if lang is omitted)
 *   npm run book:pages -- --all             every book in content/books
 *
 * Needs a Chrome or Chromium install. It uses the system Chrome by default;
 * set CHROME_PATH to point at a different browser executable.
 *
 * How pagination works: the book's HTML (same rendering as the site, via
 * lib/books.ts) is split into sections (the cover, then one per chapter <h1>),
 * and each section is laid out in fixed-size CSS columns, one column per page.
 * Every chapter therefore starts on a fresh page. Each column is screenshotted
 * into its own image, and the words that fall inside it become that page's
 * text (used for search and for screen readers).
 */
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { chromium, type Browser } from "playwright-core";
import { getBookBySlug, getBookLanguages, getBookSlugs } from "../lib/books";
import { bookDir } from "../lib/rtl";

// Must match PAGE_WIDTH / PAGE_HEIGHT in components/Reader.tsx (the aspect
// ratio the flipbook lays pages out at).
const PAGE_WIDTH = 960;
const PAGE_HEIGHT = 1360;
const PAGE_PADDING = 64;
// Images are rendered at 1.5x for sharp text on high-density screens.
const DEVICE_SCALE = 1.5;
const WEBP_QUALITY = 80;

const OUTPUT_ROOT = path.join(process.cwd(), "public", "book-pages");

interface LayoutResult {
  pageCount: number;
  chapterPages: Record<string, number>;
  pageText: string[];
  /** For each section, the global index of its first page and its page count. */
  sections: { firstPage: number; pages: number }[];
}

function buildDocument(contentHtml: string, dir: "rtl" | "ltr", lang: string): string {
  const columnWidth = PAGE_WIDTH - PAGE_PADDING * 2;
  const columnHeight = PAGE_HEIGHT - PAGE_PADDING * 2;
  const gap = PAGE_PADDING * 2;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;700&family=Noto+Serif:wght@400;700&display=swap" rel="stylesheet">
<style>
  :root { --border: #d9cfbb; --muted: #6b6255; }
  html, body { margin: 0; background: #fffdf8; }
  .section {
    position: absolute; top: 0; left: 0;
    width: ${PAGE_WIDTH}px; height: ${PAGE_HEIGHT}px;
    overflow: hidden; visibility: hidden; background: #fffdf8;
  }
  .section.active { visibility: visible; }
  /* The cover is always exactly one page, vertically centered. */
  .section[data-section="0"] .flow { column-width: auto; columns: auto; }
  .section[data-section="0"] .content { height: 100%; }
  .section[data-section="0"] .content > div { box-sizing: border-box; height: 100%; min-height: 0 !important; }
  /* direction: ltr on the column box so pages always run left to right in
     the source, whatever the book's own direction. */
  .flow {
    position: absolute; top: ${PAGE_PADDING}px; left: ${PAGE_PADDING}px;
    width: ${columnWidth}px; height: ${columnHeight}px;
    column-width: ${columnWidth}px; column-gap: ${gap}px; column-fill: auto;
    direction: ltr;
  }
  .content {
    font-family: "Frank Ruhl Libre", "Noto Serif", "David", Georgia, serif;
    font-size: 19px; line-height: 1.65; color: #1c1a17;
  }
  .content h1 { font-size: 1.55em; line-height: 1.25; text-align: center; margin: 0 0 1.2em; }
  .content h2, .content h3 { line-height: 1.3; margin: 1.2em 0 0.5em; break-after: avoid; }
  .content p { margin: 0 0 0.7em; text-align: justify; orphans: 2; widows: 2; }
  .content img { max-width: 100%; height: auto; }
  .content blockquote { margin: 0 1.5em 0.7em; color: var(--muted); }
</style>
</head>
<body>
<div id="source" dir="${dir}" class="content" style="display:none">${contentHtml}</div>
</body>
</html>`;
}

// Runs inside the page: splits the book into sections, lays them out in
// columns, and works out each page's text and each chapter's first page.
const LAYOUT_SCRIPT = String.raw`        await document.fonts.ready;

        const source = document.getElementById("source");
        const dir = source.getAttribute("dir") || "ltr";

        // Split into sections: the cover (first node), then a new section at
        // each top-level <h1> (a chapter start).
        const nodes = Array.from(source.childNodes);
        const groups = [nodes.slice(0, 1)];
        let current = null;
        nodes.slice(1).forEach((node) => {
          const isChapter = node instanceof HTMLElement && node.tagName === "H1";
          if (isChapter || current === null) {
            current = [];
            groups.push(current);
          }
          current.push(node);
        });
        const hasContent = (group) =>
          group.some((node) => (node.textContent || "").trim() !== "" || (node instanceof HTMLElement && node.querySelector("img")));
        const nonEmptyGroups = groups.filter(hasContent);

        const sections = [];
        const chapterPages = {};
        const pageWords = [];
        let nextPage = 0;

        nonEmptyGroups.forEach((nodes, sectionIndex) => {
          const section = document.createElement("div");
          section.className = "section";
          section.dataset.section = String(sectionIndex);
          const flow = document.createElement("div");
          flow.className = "flow";
          const content = document.createElement("div");
          content.className = "content";
          content.setAttribute("dir", dir);
          nodes.forEach((node) => content.appendChild(node));
          flow.appendChild(content);
          section.appendChild(flow);
          document.body.appendChild(section);
        });

        // Wait for any images inside the content.
        await Promise.all(
          Array.from(document.images).map((img) =>
            img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }),
          ),
        );

        document.querySelectorAll(".section").forEach((section) => {
          const flow = section.querySelector(".flow");
          const flowLeft = flow.getBoundingClientRect().left;
          const pages = Math.max(1, Math.round((flow.scrollWidth + gap) / pageWidth));
          const firstPage = nextPage;
          sections.push({ firstPage, pages });
          for (let i = 0; i < pages; i++) pageWords.push([]);

          const pageOf = (rect) =>
            firstPage + Math.min(pages - 1, Math.max(0, Math.floor((rect.left - flowLeft + gap / 2) / pageWidth)));

          section.querySelectorAll("h1[id]").forEach((heading) => {
            chapterPages[heading.id] = pageOf(heading.getBoundingClientRect());
          });

          const walker = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent || "";
            const wordPattern = /\S+/g;
            for (let match = wordPattern.exec(text); match; match = wordPattern.exec(text)) {
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              const rect = range.getBoundingClientRect();
              if (rect.width === 0 && rect.height === 0) continue;
              pageWords[pageOf(rect)].push(match[0]);
            }
          }

          nextPage += pages;
        });

        return {
          pageCount: nextPage,
          chapterPages,
          pageText: pageWords.map((words) => words.join(" ")),
          sections,
        };
`;

// Runs inside the page: shows one section with its page `offset` in view.
const SHOW_PAGE_SCRIPT = `function (s, offset) {
  document.querySelectorAll(".section").forEach(function (el) {
    el.classList.toggle("active", el.dataset.section === String(s));
  });
  var flow = document.querySelector('.section[data-section="' + s + '"] .flow');
  flow.style.transform = "translateX(" + (-offset) + "px)";
}`;

async function layoutBook(browser: Browser, html: string, outDir: string): Promise<LayoutResult> {
  const page = await browser.newPage({
    viewport: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
    deviceScaleFactor: DEVICE_SCALE,
  });

  try {
    await page.setContent(html, { waitUntil: "load", timeout: 120_000 }).catch(async () => {
      // Fonts are optional (offline runs fall back to local serif fonts).
      await page.setContent(html, { waitUntil: "domcontentloaded" });
    });

    const layout = (await page.evaluate(
      // Plain JS source (not a TS function): tsx's transpiler injects helpers
      // into functions that don't exist inside the browser page.
      `(async ({ pageWidth, gap }) => {${LAYOUT_SCRIPT}})(${JSON.stringify({ pageWidth: PAGE_WIDTH, gap: PAGE_PADDING * 2 })})`,
    )) as LayoutResult;

    // Screenshot every page: show one section, slide its columns into view.
    for (let s = 0; s < layout.sections.length; s++) {
      const { firstPage, pages } = layout.sections[s];
      for (let i = 0; i < pages; i++) {
        await page.evaluate(`(${SHOW_PAGE_SCRIPT})(${s}, ${i * PAGE_WIDTH})`);
        const png = await page.screenshot({ type: "png" });
        const file = path.join(outDir, `page-${String(firstPage + i).padStart(4, "0")}.webp`);
        await sharp(png).webp({ quality: WEBP_QUALITY }).toFile(file);
      }
      process.stdout.write(`  pages ${firstPage + pages}/${layout.pageCount}\r`);
    }
    process.stdout.write("\n");

    return layout;
  } finally {
    await page.close();
  }
}

async function generate(browser: Browser, slug: string, lang: string): Promise<void> {
  const book = await getBookBySlug(slug, lang);
  if (!book) throw new Error(`No book at content/books/${slug}/${lang}.md`);

  const outDir = path.join(OUTPUT_ROOT, slug, lang);
  fs.mkdirSync(outDir, { recursive: true });
  for (const file of fs.readdirSync(outDir)) {
    if (/^page-\d{4}\.webp$/.test(file)) fs.unlinkSync(path.join(outDir, file));
  }

  console.log(`${slug}/${lang}: "${book.title}"`);
  const layout = await layoutBook(browser, buildDocument(book.contentHtml, bookDir(book.language ?? lang), lang), outDir);

  const missing = (book.toc ?? []).filter((entry) => layout.chapterPages[entry.anchor] === undefined);
  if (missing.length > 0) {
    console.warn(`  warning: ${missing.length} toc anchors were not found as chapter headings`);
  }

  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify({ pageCount: layout.pageCount, chapterPages: layout.chapterPages }),
  );
  fs.writeFileSync(path.join(outDir, "page-text.json"), JSON.stringify(layout.pageText));
  console.log(`  wrote ${layout.pageCount} pages to ${path.relative(process.cwd(), outDir)}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let targets: { slug: string; lang: string }[];

  if (args[0] === "--all") {
    targets = getBookSlugs().flatMap((slug) => getBookLanguages(slug).map((lang) => ({ slug, lang })));
  } else if (args[0]) {
    const slug = args[0];
    const langs = args[1] ? [args[1]] : getBookLanguages(slug);
    if (langs.length === 0) throw new Error(`No languages found for content/books/${slug}/`);
    targets = langs.map((lang) => ({ slug, lang }));
  } else {
    console.error("Usage: npm run book:pages -- <slug> [lang]   |   npm run book:pages -- --all");
    process.exit(1);
  }

  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
  try {
    for (const { slug, lang } of targets) {
      await generate(browser, slug, lang);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
