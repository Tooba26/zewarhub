# ADR 0002: M1 design system choices

Status: accepted, 2026-11-07. The visual direction still needs the owner's approval.

## Decisions

- **Fonts are bundled from Fontsource packages** through `next/font/local`, not fetched from a font service. Builds need no font network access and `font-src 'self'` can stay.
- **Native elements come first:** `dialog`, `select`, checkbox and radio inputs. They provide focus handling and keyboard behaviour without a component library. Tabs are the one custom widget.
- **`next/root-params`** supplies the locale, because next-intl 4.14 deprecates `requestLocale` and `setRequestLocale`. It needs Next 16.3 or later.
- **Every page renders per request,** because the CSP nonce requires it. Static caching is given up for a strict script policy.
- **The theme is a cookie read on the server,** so the correct theme arrives in the first paint with no inline script.
- **`lucide-react`** supplies icons, added beyond the plan's list. Imports are per icon.

- **Modular pages,** after the owner's review of the first version: the single gallery page became separate pages, registration became a multi-step form, and the dashboard gained its own sections.
- **Illustrations stand in for photos.** Drawn SVG jewellery fills product images until real photos arrive in M7. They are decorative and never carry meaning.
- **Reports use simple CSS and HTML bars** in the preview. Recharts arrives with real data in M8.

## Deferred

- **Lighthouse budgets** move to M10, when real public pages exist. The plan listed them under motion, but M1's public page has no images or data to measure meaningfully.
- **Dropdown menus and comboboxes** arrive with the first feature that needs them.
