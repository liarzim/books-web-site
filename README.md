# Books Web Site

A Jamstack book catalog built with Next.js (App Router), designed to deploy to Vercel with zero extra config.

## Stack

- **Next.js 16** (App Router, Turbopack)
- **TypeScript**
- **gray-matter** — parses Markdown frontmatter
- **remark** / **remark-html** — renders Markdown body to HTML
- A custom admin editor at `/admin` — Google sign-in (allowlisted), commits straight to GitHub

## Content model

Each book is a directory in `content/books/`, with one Markdown file per language: `content/books/<slug>/<lang>.md` (for example `content/books/we/he.md`). The **directory name is the routing source of truth** for the slug, and the file name is the language. The `slug` frontmatter field is only used by the admin editor to name the directory when a book is first created.

```md
---
title: "אנחנו"
author: "יוסף ליארזי"
coverImage: "/covers/we.jpg"
excerpt: "A short teaser shown in the catalog."
language: "he"
slug: "we"
introduction: >
  Optional foreword, shown boxed on the cover page.
toc:
  - label: "Chapter 1"
    anchor: "chapter-1"
---

# Chapter 1

The Markdown body. Every top-level `#` heading is a chapter and is matched, in order, with a `toc` entry.
```

## Book pages (the reader)

The reader on `/books/<slug>/<lang>` is an image flipbook. It does not render the Markdown at request time: it shows pre-generated page images from `public/book-pages/<slug>/<lang>/`:

- `page-0000.webp` … one image per page
- `manifest.json`: `{ pageCount, chapterPages }` (small; loaded first)
- `page-text.json`: the text of every page (loaded later, for search and screen readers)

**This happens automatically:** when a book's Markdown changes on `main` (a push, or a save in `/admin`), the "Book pages" GitHub Action (`.github/workflows/book-pages.yml`) regenerates that book's pages and commits them, and the next deploy shows them. It can also be run by hand from the Actions tab (a slug, or `all`). A PR that changes the generator does a dry run and uploads sample pages as an artifact.

To do it locally instead:

```bash
npm run book:pages -- <slug>          # all languages of one book
npm run book:pages -- <slug> <lang>   # one language
npm run book:pages -- --all           # every book
```

The script needs Chrome installed (it uses the system Chrome; set `CHROME_PATH` to use another Chromium). A book that has no generated pages yet shows a "not ready" message in the reader.

Every book also has a plain text view at `/books/<slug>/<lang>/text`, rendered straight from the Markdown, so it is up to date even before the pages are regenerated.

## Analytics

`@vercel/analytics` is included in the layout. It starts collecting page views once Web Analytics is enabled for the project in the Vercel dashboard (Project → Analytics → Enable).

## Site languages

The site UI is available in Hebrew (default), English and Russian. A visitor's choice is saved in the browser. A book's own language is separate: a Hebrew book always reads right to left, whatever the UI language.

## Routes

- `/`: catalog (home page)
- `/books`: redirects to `/`
- `/books/<slug>`: redirects to the book's default language (Hebrew if available)
- `/books/<slug>/<lang>`: the book page with the reader, pre-rendered at build time for every book and language
- `/admin`: the editor (see below)

## Local setup

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Deploying to Vercel

Push this repo to GitHub/GitLab/Bitbucket and import it in Vercel — no configuration needed. Vercel auto-detects Next.js, runs `npm run build`, and statically serves the pre-rendered book pages.

## Adding a book

Add `content/books/<slug>/<lang>.md` with the frontmatter shown above (or use the admin editor below), run `npm run book:pages -- <slug>`, and commit both the Markdown and the generated `public/book-pages/<slug>/` folder. The book then appears in the catalog and in the reader after the next deploy.

## Content editing via the admin panel

`/admin` is a custom editor for the Markdown files in `content/books/`. Editors sign in with **Google** (no GitHub account needed); saves are committed to this repo through GitHub's API using one shared, server-only credential, which then triggers a normal Vercel redeploy.

This intentionally trades away Decap CMS's polished editor (rich-text widget, drag-and-drop image upload) for something with no GitHub-account requirement for editors and no extra hosted service — the Markdown body is a plain textarea, and cover images are pasted in as a URL/path rather than uploaded through the form.

Every save is attributed to whichever Google account made it in the commit message, but the actual GitHub commit author is the shared service account — GitHub's own history won't show individual editors by username.

### Members and roles

Who can sign in, and what they can do once they're in, is controlled by `content/members.json` — a JSON file in the repo, the same place books live, editable at `/admin/members`:

```json
[
  {
    "email": "you@gmail.com",
    "role": "admin",
    "addedAt": "2026-08-23T00:00:00.000Z",
    "addedBy": "setup"
  }
]
```

Two roles:

- **admin** — everything an editor can do, plus adding, removing, and re-role-ing members at `/admin/members`.
- **editor** — create, edit, and delete books. No access to the members page.

Adding, removing, or re-roling a member is itself a commit to `members.json` (via the same GitHub API path books use), so it takes effect after the next deploy — usually under a minute on Vercel — and the affected person may need to sign out and back in to pick up a role change. The system won't let you remove or demote the last remaining admin, so you can't lock yourself out that way.

`ADMIN_ALLOWED_EMAILS` / `ADMIN_ALLOWED_DOMAIN` (below) are a separate **failsafe**, not the real member list — they're only consulted for an email that isn't in `members.json` at all, and always grant the `admin` role. Keep your own email there permanently in case `members.json` is ever empty or broken.

### One-time setup

1. **Decide your stable production URL** — the one fixed domain you'll always use to reach the site (e.g. `https://books-web-site.vercel.app`, or a custom domain if you add one later). This matters because Vercel gives every individual deployment its own unique preview URL in addition to that stable one, and Google will only accept a sign-in redirect back to a URL you've explicitly registered.
2. **Create a Google OAuth Client** at [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials) → "Create Credentials" → "OAuth client ID" → Application type: Web application.
   - Authorized redirect URI: `<your stable production URL>/api/admin/auth/callback`
   - You'll also need to configure the OAuth consent screen if you haven't already (Google requires this before the client ID will work).
3. **Create a GitHub fine-grained token** at [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new), scoped to **only this repo**, with **Contents: Read and write** permission. This is the one shared credential the server uses to commit — it's never exposed to editors.
4. **Set environment variables** — copy `.env.example` to `.env.local` for local testing, and add the same keys in Vercel → Project Settings → Environment Variables for production:
   - `SITE_URL` — your stable production URL from step 1, no trailing slash. This pins the Google sign-in redirect to that one URL no matter which specific deployment URL someone visits — without it, opening the app via a preview/deployment-specific link breaks sign-in with "Error 400: redirect_uri_mismatch."
   - `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`
   - `ADMIN_ALLOWED_EMAILS` — your own email, as the lockout failsafe described above (not the general way to add people)
   - `ADMIN_ALLOWED_DOMAIN` — optional
   - `ADMIN_SESSION_SECRET` — any long random string (the `.env.example` comment has a one-liner to generate one)
   - `GITHUB_ADMIN_TOKEN`, `GITHUB_REPO` (`owner/repo-name`), `GITHUB_BRANCH`
5. **Seed the first admin(s)** by editing `content/members.json` before your first deploy (a one-admin seed is already included in this repo — update the email, or add a second entry for a second admin). After that, admins can add more people from `/admin/members` instead of hand-editing the file.
6. Deploy, always via your stable production URL from step 1 (not a per-deployment preview link). Anyone listed in `content/members.json` (or matching the failsafe) can sign in at `/admin` with their Google account.
