# UI rules

Binding for every screen, alongside `.ux-profile.md` and `.agents/skills/`.

1. **One container.** `PageShell` (`list` 1152px, `detail` 896px, `reading` 768px). No other page widths or page padding.
2. **One header.** `PageHeader`: title, one line, one primary action. No back buttons, breadcrumbs, eyebrows or hand-built headings.
3. **One primary action per screen** (`athar-btn-primary`). Everything else is `athar-btn-secondary` or a text link. One verb per action: "Start", "Continue", "Play all".
4. **Say each thing once.** One status per item, one progress display per screen section, no repeated figures or repeated sentences on every row.
5. **One card** (`athar-card`); rows in a list share one frame with hairline dividers. No decorative bands, gradients or nested boxes.
6. **One progress component:** `ProgressBar` with a single "n of N" label. At zero, show text only.
7. **Controls:** one toolbar line (search + one filter control). Hide controls that cannot change anything.
8. **Targets 44px**, text never below 12px, no page overflow at 375px or 1280px.
9. **Colour:** `brand` tokens only, on `#f7faf8`. No blue.

Kept on purpose: per-lesson play buttons and subject icons.

## Spacing

One scale, the same on every screen. No other margins, paddings or gaps between blocks.

| Where | Class |
|---|---|
| Page padding | from `PageShell` only; pages add none |
| Header to content | from `PageHeader` only (`mb-6`) |
| Between page sections | `space-y-8` |
| Section heading to its content | `mb-3` |
| Between cards or grid items | `gap-4` |
| Inside a card | `athar-card` (`p-4 sm:p-5`); inside it `gap-2` or `gap-3` |
| Empty or loading blocks | `py-12` |

Say the speaker's name once per screen.

## Covers

`components/common/BrandCover.vue` is the only generated cover (courses, subjects,
lessons, hadith topics, library fallbacks). Colour comes from `utils/coverColor.js`;
pass the parent's slug as `seed` and the position as `step`. Decorative only:
the name must also be real text next to it unless the banner shows it as `title`
(then give the link an accessible name). Hadith books use `public/covers/hadith/`.

## Hadith and Quran cards

- `views/hadith/HadithCard.vue` is the model for long text cards: header (reference + unambiguous grade tag), Arabic (`font-arabic`, `dir="rtl"`, generous line height), translation, folded `<details>` for Benefits/Explanation, footer facts `dl` (label column + value column), action row (A−/A+ Arabic size, Copy, Share, Save) and HadeethEnc.com link for credit.
- Topic cards show only `HadeethEnc no. …` in the header; each book's name, hadith number and volume/page go in **Also in** (never another book's number in the header, and never invent chapter or page when the source lacks them).
- One narration per screen (`HadithTopicPane`, `HadithBookPane`) with sticky `HadithPager` (Previous / n of N / Next; arrow keys, swipe). No "Open narration" buttons. Paging updates the URL with `router.replace` so Back returns to the list.
- Quran `/quran` Reading uses `Ayah cards` in this style plus **Mushaf** book-page mode (`MushafPage.vue`). Quran text is rendered verbatim — never strip marks or inject text (C-SRC).
- `AppHeader` mobile menu has no X/Close state and closes on outside click or `Escape`.
