# Design Guidelines — Pracownia Serweta

Design system extracted on 2026-12-03 from <https://www.pracowniaserweta.pl/> (homepage, desktop width) with the `create-design-system` skill. The machine-readable source of truth is [`assets/design-tokens.json`](../assets/design-tokens.json); this document explains how to use it.

## Assets

| File | Description |
|---|---|
| [`assets/homepage.png`](../assets/homepage.png) | Full-page reference screenshot (cookie banner dismissed) |
| [`assets/logo.svg`](../assets/logo.svg) | Logo mark: hexagonal stained-glass sign, 40×40 viewBox |
| [`assets/favicon.ico`](../assets/favicon.ico) | Site favicon |
| [`assets/design-tokens.json`](../assets/design-tokens.json) | Colors, typography, spacing, radii, components |
| [`assets/fonts/cormorant-garamond/`](../assets/fonts/cormorant-garamond/) | Heading font (self-hosted WOFF2) |
| [`assets/fonts/jost/`](../assets/fonts/jost/) | Body/UI font (self-hosted WOFF2) |

> **License note:** the fonts and logo were downloaded from the website. Verify usage rights before using or redistributing them.

## Colors

The palette comes from the site's own CSS variables (`--sw-*`), named after stained-glass materials. Warm parchment light surfaces, dark "lead" night sections, and four glass colours as accents.

### Brand

| Token | Hex | Site variable | Usage |
|---|---|---|---|
| `brand.primary` | `#065539` | `--sw-glowny` | Primary button, links, eyebrow labels, checked form controls |
| `brand.primaryText` | `#fbf6ec` | `--sw-glowny-tekst` | Text on primary |
| `brand.accent` | `#ef9d32` | `--sw-bursztyn` (amber) | Hero CTA, italic accent words in headings, eyebrows on dark |
| `brand.ruby` | `#af2934` | `--sw-rubin` | Glass stripe, sale badge |
| `brand.emerald` | `#177c52` | `--sw-szmaragd` | Glass stripe, "new"/success |
| `brand.cobalt` | `#224fa7` | `--sw-kobalt` | Glass stripe, "recommended" badge |
| `brand.copper` | `#bb7146` | `--sw-miedz` | Copper-foil detail, "hit" badge |
| `brand.error` / `errorBackground` | `#b32228` / `#fbecea` | `--kolor-czerwony-blad` | Form errors |

### Backgrounds

| Token | Hex | Usage |
|---|---|---|
| `background.default` | `#faf4e9` | Page background (parchment) |
| `background.card` | `#fdfaf3` | Cards, inputs |
| `background.light` | `#f1e5d0` | Alternate section band, secondary surfaces |
| `background.dark` | `#170e09` | Top bar, footer, "night" sections, dark feature cards |
| `background.darkAlt` | `#2e241d` | Lead colour — outlines in logo, dark borders |
| `background.overlay` | `rgba(23,14,9,0.85)` | Overlays on photography |

### Text

| Token | Hex | Usage |
|---|---|---|
| `text.primary` | `#281910` | Body and headings on light |
| `text.secondary` | `#69574b` | Supporting copy, descriptions |
| `text.muted` | `#b0a290` | Footer links, meta text, top bar secondary |
| `text.onDark` | `#f4ead9` | Headings and body on dark |

### Borders and gradients

- `border.default` `#ddcebe` — dividers, outline buttons. Inputs use `#d7c8b6`, hover `#b0a290`.
- **Glass stripe** `linear-gradient(90deg, #af2934, #ef9d32, #177c52, #224fa7)` — thin (≈3px) signature band under the hero, above the footer and on top of CTA panels.
- **Amber glow** `radial-gradient(ellipse at 70% 40%, rgba(239,157,50,0.35), transparent 60%)` — warm light behind dark hero/night sections.

## Typography

| Role | Family | Weights | Files |
|---|---|---|---|
| Headings, wordmark, card titles | **Cormorant Garamond** (serif) | 500, 500 italic, 600 | `assets/fonts/cormorant-garamond/cormorant-garamond-latin{,-ext}-{500-normal,500-italic,600-normal}.woff2` |
| Body, UI, buttons, nav | **Jost** (geometric sans) | 400, 500, 600 | `assets/fonts/jost/jost-latin{,-ext}-{400,500,600}-normal.woff2` |

Each weight comes as two subsets: `latin` (U+0000–00FF…) and `latin-ext` (Polish diacritics: ą, ę, ł, ś, ż…). **Load both subsets** with matching `unicode-range` so Polish text renders correctly. Fonts are local; verify their license before use.

```css
@font-face {
  font-family: "Jost"; font-weight: 400; font-style: normal; font-display: swap;
  src: url("/assets/fonts/jost/jost-latin-400-normal.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: "Jost"; font-weight: 400; font-style: normal; font-display: swap;
  src: url("/assets/fonts/jost/jost-latin-ext-400-normal.woff2") format("woff2");
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF;
}
/* repeat for Jost 500/600 and Cormorant Garamond 500, 500 italic, 600 */
```

### Scale

| Element | Font | Size / line-height | Weight | Notes |
|---|---|---|---|---|
| H1 (hero) | Cormorant | 96px / 0.95 | 500 | letter-spacing −0.01em; one phrase in *italic amber* (`#ef9d32`) |
| H2 (section) | Cormorant | 46px / 1.05 | 500 | letter-spacing −0.01em |
| H3 (card) | Cormorant | 22px / 1.05 | 500 | |
| Body | Jost | 15px / 1.5 | 400 | |
| Nav, links | Jost | 14px | 400 | letter-spacing 0.04em |
| Button | Jost | 15–16px | 500 | letter-spacing 0.02em |
| Small / top bar | Jost | 12px / 1.5 | 400 | letter-spacing 0.04em |
| Eyebrow | Jost | 11.5px | 500 | UPPERCASE, letter-spacing 0.22em, green (amber on dark) |

## Spacing

4px base unit. Common values: 4, 8, 12, 16, 24, 32, 40, 56px. Sections are generous (≈80–100px vertical padding on desktop), content width ≈1230px. Buttons in a row are separated by 12–16px.

## Border radius

| Token | Value | Usage |
|---|---|---|
| `xs` | 2px | Cards, images, checkboxes |
| `sm` | 4px | Buttons, inputs (default) |
| `md` | 6px | Larger panels |
| `full` | 999px | Pills, slider dots |
| `circle` | 50% | Icon buttons (social, carousel arrows), cart badges |

The look is deliberately **squared-off** — no large rounded corners.

## Components

- **Top bar** — `#170e09`, 36px tall, 12px Jost. Left: short promise text (first phrase in `#f4ead9`, rest muted `#b0a290`); right: phone and e-mail.
- **Header** — parchment background. Logo mark (38px) + wordmark "Serweta" in Cormorant with a small uppercase letter-spaced tagline beneath. Centred nav, icon row (search, account, wishlist, cart with small red count badges) on the right.
- **Nav** — Jost 14px, `#281910`, weight 400, padding 10px 16px, sentence case. "Kolekcje" opens a dropdown (chevron).
- **Buttons** — all 4px radius, Jost 500, trailing arrow `→` on primary actions:
  - *Accent* (amber `#ef9d32`, text `#170e09`, amber glow shadow) — hero and main CTAs. 50px tall, 58px for the large variant.
  - *Primary* (green `#065539`, text `#fbf6ec`) — conversion CTA ("Opisz swój pomysł").
  - *Outline* (transparent, 1px `#ddcebe`, text `#281910`) — secondary action next to a filled button.
  - *Outline on dark* (1px `rgba(244,234,217,0.35)`, text `#f4ead9`).
- **Text link** — green `#065539`, 14px, trailing arrow.
- **Eyebrow** — small uppercase label above every section heading.
- **Feature strip** — three columns separated by 1px `#ddcebe` lines, each with a green line icon, Cormorant title and muted description.
- **Collection cards** — tall photo cards (2px radius) with a dark bottom gradient, Cormorant title and short Jost description in light text.
- **Dark feature panel** — `#170e09` block with photo on one side, Cormorant title + muted copy on the other, thin light border.
- **CTA panel** — `#f1e5d0` panel with the glass stripe along its top edge, heading left, green button right.
- **Inputs** — 42px tall, 4px radius, 1px `#d7c8b6` border (`#b0a290` on hover), background `#fdfaf3`; on dark: transparent with a `rgba(244,234,217,0.25)` border.
- **Footer** — `#170e09`, glass stripe on top, logo + short description + round social icons; column headings in amber uppercase eyebrow style; links in `#b0a290`; newsletter with amber "Zapisz" and outline "Wypisz".

## Logo usage

- [`assets/logo.svg`](../assets/logo.svg) is the **mark only**: a hexagon split into amber, emerald, ruby and cobalt glass panes with `#2e241d` lead lines. The "Serweta" wordmark and the tagline "pracownia witrażu i rękodzieła" are live HTML text set in Cormorant Garamond/Jost next to the mark.
- Use at 32–40px in headers, with ≈10px gap before the wordmark.
- The mark works on both parchment and `#170e09` backgrounds (the site uses it unchanged in the footer). On dark backgrounds set the wordmark in `#f4ead9`. No inverted variant exists.
- Do not recolour the panes, stretch the hexagon or place it on busy photography.

## Visual style summary

Pracownia Serweta feels like a quiet craft workshop lit by candlelight: warm parchment surfaces, deep brown-black "night" sections, and photography of glowing glass. Elegance comes from the contrast between a refined, high-contrast serif (Cormorant Garamond, with italic amber accents) and a clean geometric sans (Jost) for everything functional. Colour is used sparingly, like glass in lead: amber for the main call to action, bottle green for trust and secondary actions, and the four-colour glass stripe as the brand signature. Shapes are calm and squared (2–4px radii), spacing is generous, and decoration comes from light and material rather than ornaments.
