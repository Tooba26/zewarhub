# Design system

The identity is a jeweller's display case: warm ivory, aubergine ink and fine rules, with antique gold used sparingly.

The living reference is the gallery, split into separate pages that are one click apart:

| Page                                                                              | Path                 |
| --------------------------------------------------------------------------------- | -------------------- |
| Foundations                                                                       | `/design`            |
| Components                                                                        | `/design/components` |
| Status and states                                                                 | `/design/feedback`   |
| Multi-step registration                                                           | `/design/register`   |
| Seller dashboard, with Products, Product details, Orders, Reports and Application | `/design/dashboard`  |

All of it uses sample data, and registration saves and sends nothing. The real forms arrive in M2 and M4.

## Rules

- **Pages:** keep one job on each page, and keep every section one click away from the menu. Long forms become steps, with a review step where each section can be edited directly.
- **Links:** no underlines. Links use colour and the `.hl` translucent highlight on hover, and always keep the visible focus ring.
- **Buttons:** `primary` is gold foil, `secondary` is solid, `glass` is see-through for rich backgrounds, and `ghost` is for low-priority actions.
- **Header:** solid at the top of the page, and transparent with a soft blur once scrolled. Its tint must keep header text at AA contrast over the darkest section.
- **Colour:** use the tokens in `apps/web/app/globals.css`. Tailwind's default palette is removed, so other colours are not available as classes.
- **Gold text:** `gold` is for decoration only, because it fails contrast as text. Use `gold-text` for words.
- **Direction:** use logical classes such as `ms-`, `pe-`, `start-` and `text-start`. Lint rejects physical ones, and a unit test checks the stylesheet.
- **Figures:** wrap prices, SKUs and IBANs in `Figure`, which keeps them left to right with Western digits. Do not wrap dates: Urdu dates contain month names and follow the page direction.
- **Meaning:** never rely on colour alone. Badges and alerts also have an icon and text.
- **Loading screens:** a `loading.tsx` must never sit above a page that can report "not found". It starts the response early, so that page returns HTTP 200 instead of 404. Browser tests check this.

## Gem tones and cards

Cards take a gem tone: `gold`, `ruby`, `emerald`, `sapphire` or `amethyst`, through the `gem` prop on `Case` and `StatTile`. The tone colours a soft corner wash, the edge, the shadow and the icon chip. Text always stays in ink colours, so contrast does not depend on the tone.

Interactive cards (`sheen`) lift on hover, glow where the pointer is, and catch a passing sheen. Dashboard figures count up the first time they appear. All of this stops under reduced motion.

## Side menu

The dashboard side menu folds to an icon rail. Names stay available to screen readers and appear as tips on hover or keyboard focus. The choice is kept in a cookie and read on the server, so the menu never jumps on load. The width animation is the one exception to the transform-and-opacity rule, and reduced motion removes it.

## Forms

Use `ClientForm` for every form handled by JavaScript. It posts rather than gets, and keeps its fields disabled until the page's script has loaded, so a fast click can never put a password into the address bar.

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
