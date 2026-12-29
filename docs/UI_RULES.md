# UI rules

Binding for every screen, alongside `.ux-profile.md` and `.agents/skills/`.

1. **One container.** `PageShell` (`list` 1152px, `detail` 896px, `reading` 768px). No other page widths or page padding.
2. **One header.** `PageHeader`: back button, title, one line, one primary action. No breadcrumbs, eyebrows or hand-built headings.
3. **One primary action per screen** (`athar-btn-primary`). Everything else is `athar-btn-secondary` or a text link. One verb per action: "Start", "Continue", "Play all".
4. **Say each thing once.** One status per item, one progress display per screen section, no repeated figures or repeated sentences on every row.
5. **One card** (`athar-card`); rows in a list share one frame with hairline dividers. No decorative bands, gradients or nested boxes.
6. **One progress component:** `ProgressBar` with a single "n of N" label. At zero, show text only.
7. **Controls:** one toolbar line (search + one filter control). Hide controls that cannot change anything.
8. **Targets 44px**, text never below 12px, no page overflow at 375px or 1280px.
9. **Colour:** `brand` tokens only, on `#f7faf8`. No blue.

Kept on purpose: per-lesson play buttons and subject icons.
