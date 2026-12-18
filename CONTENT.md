# Content and publishing guide

How articles and trackers are written, published and shown on AI Capital Wire.
Everything here is read at build time; the site is fully static.

## Articles — `content/articles/<slug>.md`

The file name is the URL: `taiwan-war.md` is served at `/taiwan-war/`. Do not
rename a published file — external links and search results point at it. If a
rename is unavoidable, add a permanent redirect in `next.config.ts`.

### Required frontmatter

| Field         | Example                         | Notes                                               |
| ------------- | ------------------------------- | --------------------------------------------------- |
| `title`       | `"Was Ceuta an Invasion? …"`    | The headline. Over 55 characters it is used without the site-name suffix in `<title>`. |
| `description` | `"A judge calls …"`             | The dek under the headline and the meta description. Aim for 150–160 characters. |
| `pubDate`     | `"2026-09-08T09:00:00.000Z"`    | ISO 8601, UTC. See *Scheduling* below.              |
| `category`    | `"geopolitics-markets"`         | One of `artificial-intelligence`, `finance-markets`, `geopolitics-markets`, `ai-tools-reviews`. |
| `author`      | `"Lucas Gil Gonzalez"`          |                                                     |

### Optional frontmatter

| Field          | Purpose |
| -------------- | ------- |
| `draft: true`  | Never built in production. |
| `updatedDate`  | Set only when the piece was materially revised. Shown as "Updated …" and used in structured data and the sitemap. Never set it to the build date. |
| `tags`         | List of short topics. Only tags used by three or more articles get a `/tag/` page. |
| `image`, `imageAlt` | Header illustration in `public/images/`. Shown with the caption "Illustration: AI-generated" unless `imageCredit` says otherwise. |
| `imageCredit`  | The caption under the header image, for art that is not AI-generated (the editorial office's typographic covers use "Graphic: AI Capital Wire"). |
| `imageWithheld` | A sentence saying why the header image is not shown (for example, it contains figures or claims the article does not support). The image file stays in `public/`; the page falls back to the default social image. |
| `format`       | `analysis`, `guide` or `review`. If omitted: articles in `ai-tools-reviews` are reviews, `type: evergreen` pieces are guides, everything else is analysis. Guides and reviews are labelled in lists and listed under *Investor guides* on the home page. |
| `featured`     | A number. The home page leads with the lowest-numbered featured article, then the next two. If no article is featured it falls back to the three newest. Featured is an editorial choice, not "newest": remove the field (or renumber) when a piece should leave the front. |
| `type`         | Legacy field (`news`, `evergreen`). Still read to derive `format`. |
| `aiAssisted: true` | Drafted by the editorial office (see `OFICINA.md`) and reviewed by the editor. The page says so under the byline and the author box reads "Reviewed and published by". |
| `automated: true`  | A data note published by the office without an editor's review. Bylined to the Data Desk (`dataDesk` in `src/lib/site.ts`), credited to the organisation in structured data, and it switches on the Data Desk paragraph of the editorial policy. |

### Optional article modules

These render only when filled in. **Never back-fill them for an existing
article with content that is not already in the text** — they are a promise to
the reader that someone wrote them deliberately.

```yaml
keyTakeaways:
  - "One sentence each. Inline Markdown is allowed."
investmentImplications:
  - "What this means for positioning, stated plainly."
risks:
  - "The strongest case against the thesis."
watchNext:
  - "A dated, observable event — not a vague theme."
sources:
  - title: "Federal Reserve statement, 17 December 2026"
    url: "https://www.federalreserve.gov/…"
    publisher: "Federal Reserve"
    date: "2026-12-17"
affiliateDisclosure: true        # or a custom sentence
updateNotes:
  - date: "2026-12-18"
    note: "What changed and why."
```

- Key takeaways sit above the body; implications, risks and what-to-watch sit
  after it; sources and the revisions log close the article.
- `affiliateDisclosure: true` prints the standard disclosure at the top. Use it
  whenever the article contains an affiliate link, unless the body already
  carries its own disclosure.
- `updateNotes` are shown under *Corrections and updates*. The newest note's
  date becomes the "Updated" date. Material errors belong in the corrections
  log (`src/lib/corrections.ts`), which is listed on `/corrections/` and on the
  article itself.

### Body conventions

- `[chart:<tracker-slug>]` on its own line embeds a live tracker chart. Its
  caption says when the chart's data runs past the article's publication date.
- `[tv:SYMBOL]` embeds a click-to-load TradingView chart.
- Headings get stable ids from their text. Changing a heading's wording
  changes its anchor; check in-page links (a manual contents list, "see
  below") after editing one.
- Articles of 6+ minutes with at least four `##` sections get a generated
  contents list, unless the article already has its own ("Table of Contents"
  as a heading or bold line).
- Wide tables scroll inside their own box on small screens; no extra markup is
  needed.
- **Internal links are checked at build time.** A link to an article, section
  or tracker that does not exist is printed as plain text, and the build log
  names it (`[articles] Link to a page that does not exist …`). A link line or
  list item that consisted only of such a link is dropped. Images on our own
  domain that are not in `public/` are left out the same way. Neither changes
  the Markdown: fix the source, restore the missing piece, or reword.

### Scheduling

An article whose `pubDate` is in the future is **scheduled**: production
builds leave it out of every page, list, feed and sitemap until a build runs on
or after that date (`npm run dev` shows everything, so it can be previewed).
The build log lists scheduled articles. Because the site is static, a
scheduled piece appears at the first build after its date — trigger a deploy on
the day, or rely on the weekday tracker workflow if it redeploys the site.

## Trackers — `content/trackers/<slug>.md`

Trackers are rewritten by `scripts/update-trackers.mjs` (GitHub Action
`update-trackers.yml`, weekdays). The script writes the whole file —
frontmatter, series and the explanatory text — from its own configuration, so
edit a tracker there, not in the Markdown: manual changes to these files are
overwritten on the next run.

Every tracker page and card shows two dates, kept apart on purpose:

- **Data to** — the date of the latest observation. Monthly series published
  as the first of the month print as the month ("Nov 2026"); annual series
  dated 31 December print as the year.
- **Checked** — when the source was last queried (`source.retrieved`).

A series whose latest observation is older than its cadence allows (monthly 80
days, quarterly 200, annual 550) is marked *Stale* in words.

The home page shows the trackers listed in `homeTrackers` in `src/lib/site.ts`.

## Things that need a decision before they can exist

- **Email newsletter.** There is no newsletter provider in the repo, so the
  site offers RSS (`/feed.xml`) and the archive instead, and `/newsletter`
  redirects to `/archive/`. To add one: choose a provider (Buttondown,
  Beehiiv, Mailchimp, ConvertKit…), add a server-side subscribe endpoint or the
  provider's hosted form, add the provider and its data handling to
  `/privacy/`, and only then put a form on the site. Do not show a form whose
  submission goes nowhere.
- **Replacement header images** for the four articles with `imageWithheld`.

## Checks before publishing

```bash
npm run lint
npm run build
```

Read the build output for `[articles]` warnings and the scheduled-article list.
