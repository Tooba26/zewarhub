# Design system

The identity is a jeweller's display case: warm ivory, aubergine ink and fine rules, with antique gold used sparingly.

The living reference is the gallery at `/en/design` and `/ur/design`, with a seller dashboard preview at `/design/dashboard`.

## Rules

- **Colour:** use the tokens in `apps/web/app/globals.css`. Tailwind's default palette is removed, so other colours are not available as classes.
- **Gold text:** `gold` is for decoration only, because it fails contrast as text. Use `gold-text` for words.
- **Direction:** use logical classes such as `ms-`, `pe-`, `start-` and `text-start`. Lint rejects physical ones, and a unit test checks the stylesheet.
- **Figures:** wrap prices, SKUs and IBANs in `Figure`, which keeps them left to right with Western digits. Do not wrap dates: Urdu dates contain month names and follow the page direction.
- **Meaning:** never rely on colour alone. Badges and alerts also have an icon and text.
- **Loading screens:** put `loading.tsx` inside a route group, never directly in `app/[locale]`. There it would make unknown pages return HTTP 200 instead of 404.

## Urdu type

| Use                            | Font               | Why                                          |
| ------------------------------ | ------------------ | -------------------------------------------- |
| Headings and lead paragraphs   | Noto Nastaliq Urdu | The form Urdu readers expect                 |
| Body text, controls and tables | Noto Naskh Arabic  | Stays clear at small sizes and in tight rows |
| Figures                        | Instrument Sans    | Clear tabular digits                         |

Nastaliq has its own type scale and line heights in `globals.css`, because its tall forms clip in rows sized for Latin text. Urdu text never uses letter spacing, capitals or italics.

## Motion

- Animate only `transform` and `opacity`.
- Use `Reveal` below the fold only. The hero uses CSS, so the largest content never waits for JavaScript.
- Slides use the `--dir` variable or `directionOf`, so they mirror in Urdu.
- Lenis smooth scrolling runs on public pages only.
- `prefers-reduced-motion` removes all movement, including from the first paint. Browser tests check this.

## Adding text

Add every string to both `apps/web/messages/en.json` and `ur.json`. Unit tests fail if keys or placeholders differ, or if an Urdu value contains no Urdu.
