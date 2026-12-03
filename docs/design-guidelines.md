# Design Guidelines — x-kom

Design system extracted on 2026-12-03 from <https://www.x-kom.pl/> (homepage, 1440px desktop viewport) with the `create-design-system` skill. It replaces the earlier Pracownia Serweta reference. The machine-readable source of truth is [`assets/design-tokens.json`](../assets/design-tokens.json); this document explains how to use it.

## Assets

| File | Description |
|---|---|
| [`assets/homepage.png`](../assets/homepage.png) | Full-page reference screenshot (cookie dialog dismissed, lazy content loaded) |
| [`assets/logo.svg`](../assets/logo.svg) | Logo: gradient "X" mark + "-KOM" wordmark + "Technologia po prostu" tagline, black text, 217.77×38 viewBox |
| [`assets/logo-inverse.svg`](../assets/logo-inverse.svg) | Same logo with white text for dark backgrounds |
| [`assets/favicon.ico`](../assets/favicon.ico) | Site favicon |
| [`assets/design-tokens.json`](../assets/design-tokens.json) | Colors, typography, spacing, radii, shadows, components |
| [`assets/fonts/instrument-sans/`](../assets/fonts/instrument-sans/) | Brand font (variable WOFF2) |

> **License note:** the font, logo and favicon were downloaded from the website. The logo is an x-kom trademark; verify usage rights before using or redistributing any of these assets.

## Colors

The site exposes a complete token set as CSS variables (`--color-*`). The UI itself is almost monochrome: white surfaces on light-grey page background, near-black text and **black (`#222`) primary buttons**. Brand colour appears in the logo, promo bar, links and promotional accents.

### Brand

| Token | Hex | Site variable | Usage |
|---|---|---|---|
| `brand.primary` | `#0082fa` | `--color-brand700` | Logo blue, brand accents |
| `brand.primaryDark` | `#0070cc` | `--color-brand800` | "Outlet reStart" nav link, emphasised links |
| `brand.primaryLight` | `#f0f8ff` | `--color-brand100` | Light blue tinted backgrounds |
| `brand.magenta` | `#be0064` | `--color-brand2700` | Logo, highlight frame ("Gorący Strzał") |
| `brand.magentaDark` | `#b50067` | `--color-brand2800` | "Promocje i nowości" nav link, promo text |
| `brand.violet` / `lilac` / `cyan` / `pink` | `#8250fa` / `#c382fa` / `#0fd2ff` / `#fa0064` | `--color-brand3700`, `--color-brand6700`, `--color-brand4700`, `--color-brand5700` | Logo gradient facets only; use sparingly |
| `background.promoBar` | `#0061cc` | `--color-info800` | Top promo bar |

### Status

| Token | Hex | Background | Usage |
|---|---|---|---|
| `success` | `#007d00` | `#eef7ed` | Discount code prices ("Z kodem"), availability, price drops |
| `error` | `#b4031c` | `#fff0f2` | Errors, form validation |
| `warning` | `#e0a000` | `#fff6e0` | Warnings |
| `info` | `#0061cc` | `#f0f7ff` | Information, promo bar |

### Neutrals, backgrounds and text

| Token | Hex | Usage |
|---|---|---|
| `neutral.900` / `text.primary` | `#1a1a1a` | Body text, headings |
| `neutral.800` / `background.dark` | `#222222` | Primary buttons, icon buttons, regular prices, badge text |
| `neutral.700` / `text.secondary` | `#444444` | Secondary text, footer links, "Pokaż wszystkie" |
| `neutral.600` / `text.muted` | `#6e6e6e` | Price metadata ("Najniższa cena z 30 dni"), captions |
| `neutral.400` | `#cccccc` | Input borders |
| `neutral.300` | `#dddddd` | Dividers |
| `neutral.200` | `#ebebeb` | Savings badge, active chip |
| `neutral.100` / `background.light` | `#f2f2f2` | Search field, badges |
| `neutral.50` / `background.default` | `#f7f7f7` | Page background, trust bar, footer |
| `background.surface` | `#ffffff` | Section panels, cards, header |
| `text.link` | `#1c73e7` | Inline links (hover `#004fe1`, visited `#6000b0`) |

## Typography

| Role | Family | Weights | File |
|---|---|---|---|
| Everything (UI, headings, prices) | **Instrument Sans** (variable font, `wdth` + `wght` axes) | 400–700 (used: 400, 600, 700) | `assets/fonts/instrument-sans/InstrumentSans-VariableFont_wdth-wght.woff2` |

One variable file covers all weights. The file was renamed from the site's `InstrumentSans-VariableFont_wdth,wght.woff2` (comma removed for safe URLs). Verify the font license before use.

```css
@font-face {
  font-family: "Instrument Sans";
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  font-variation-settings: "wdth" 100;
  src: url("/assets/fonts/instrument-sans/InstrumentSans-VariableFont_wdth-wght.woff2") format("woff2");
}
body { font-family: "Instrument Sans", Arial, sans-serif; font-size: 14px; line-height: 20px; color: #1a1a1a; }
```

### Scale (site variables `--font-size-*` / `--line-height-*`)

| Token | Size / line-height | Typical use |
|---|---|---|
| `5xl` | 45 / 56px | Large hero headings |
| `4xl` | 37 / 46px | — |
| `3xl` | 31 / 38px | — |
| `xxl` | 26 / 32px | Section titles ("Hity tygodnia", "Gorący Strzał"), weight 600 |
| `xl` | 24 / 30px | Featured price, banner headline |
| `l` | 20 / 26px | — |
| `mPlus` | 18 / 24px | — |
| `m` | 16 / 22px | Large buttons, category tile labels (600) |
| `s` | 14 / 20px | **Base**: body, nav, product names, small buttons |
| `xs` | 13 / 16px | Badges, promo bar button |
| `xxs` | 12 / 16px | Price metadata, legal notes |
| `3xs` / `4xs` | 11 / 14px, 10 / 12px | Micro labels |

Letter-spacing is slightly negative at every size (≈ −0.005em, e.g. −0.07px at 14px). Text is sentence case; uppercase is not used.

## Spacing

4px base unit; common values 4, 8, 12, 16, 20, 24, 32, 40px. The page has 32px side padding; white section panels have 24px inner padding; vertical gaps between panels are ≈ 24–32px. Nav items use 0 20px padding.

## Border radius

| Token | Value | Usage |
|---|---|---|
| `xs` | 2px | Small tags |
| `sm` | 4px | Product badges ("Nowość", "Polecamy"), checkboxes |
| `md` | 8px | **Default**: buttons, search, inputs, category tiles, chips, product cards |
| `lg` | 12px | Section panels, highlight card |
| `xl` / `2xl` | 16 / 24px | Large promo cards, modals |
| `full` | 512px | Pills |
| `circle` | 100% | Avatars, round icon buttons, carousel dots |

## Shadows

The site is mostly flat (separation through white panels on `#f7f7f7`). Elevation tokens exist for popovers and sticky elements: `sm` `0 2px 4px rgba(0,0,0,.08), 0 0 2px 1px rgba(0,0,0,.08)`, `md` `0 4px 8px rgba(0,0,0,.16), …`, `lg` `0 8px 12px rgba(0,0,0,.12), 0 0 4px 2px rgba(0,0,0,.12)`.

## Components

- **Promo bar** — full-width `#0061cc`, 40px tall, centered white 14px text with emoji, small outline button (white 48% border, 8px radius) and a close "×" on the right.
- **Trust bar** — `#f7f7f7`, 40px, short value propositions ("Polski sklep od 24 lat na rynku").
- **Header** — white, 72px: logo left (218×38), search center, account ("Cześć, zaloguj się"), help, wishlist and cart icons right (outline icons, `#1a1a1a`).
- **Search** — `#f2f2f2`, 8px radius, 40px tall, placeholder "Czego szukasz?", scope dropdown "Wszędzie" with a divider, square black 40px submit button with a magnifier icon.
- **Main nav** — white, 58px, category labels on two lines, 14px regular `#1a1a1a`; special items coloured: "Promocje i nowości" `#b50067`, "Outlet reStart" `#0070cc`.
- **Buttons** — all 8px radius, regular weight (400), sentence case:
  - *Primary* `#222` / white — "Kup teraz", "Zapisz się", "Losuj swoje zniżki" (48px large, 40px small).
  - *Outline* transparent with `rgba(0,0,0,.64)` border — "Sprawdź" on light banners; white variant on dark banners.
  - *Ghost* `#444` text — "Pokaż wszystkie" with chevron.
  - *Icon* 40px black square (search, chat bubble 56px fixed bottom-right).
- **Chip carousel** — translucent white (72%) bar with 8px radius under the hero, promo topics as text chips, active chip `#ebebeb`, arrow buttons at the ends and a pause button.
- **Section panel** — white, 12px radius, 24px padding, on the `#f7f7f7` page; title 26px / 600.
- **Category tiles** — white container, 8px radius, ≈177×191px, 12px padding; the image area carries a 4% black overlay (`--color-imageOverlay-Secondary`) so tiles read as light grey. 16px semibold `#1a1a1a` label centered below.
- **Badges** — `#f2f2f2` background, `#222` 13/16px text, **4px** radius ("Nowość", "Polecamy"); partner tags use their own colours.
- **Product card** — white, 8px radius, image on top, optional badge, product name 14/20px (2 lines). Price: large amount (20–26px) with a small 11px "zł"; regular prices `#222`, discounted/code prices green `#007d00` ("Z kodem"); grey 12px "Najniższa cena z 30 dni" and installment note.
- **Highlight card ("Gorący Strzał")** — white 12px-radius card inside a 2px brand-magenta frame; savings badge `#ebebeb` with 24px amount; countdown blocks; full-width black "Kup teraz".
- **Inputs** — 8px radius, 40px tall, 14px text; the 1px `#ccc` border sits on the wrapper (newsletter e-mail with black "Zapisz się").
- **Footer** — `#f7f7f7`, link columns with 16px / 600 black headings and 14px `#444` links, contact block with phone number, social icons, payment logos row.

## Logo usage

- [`assets/logo.svg`](../assets/logo.svg) is the full lockup: multicolour gradient "X" (violet, lilac, magenta, cyan, blue, pink facets), black "-KOM" wordmark and the "Technologia po prostu" tagline. Use it at ≈ 218×38px in the header on white.
- On dark backgrounds use [`assets/logo-inverse.svg`](../assets/logo-inverse.svg) (white text, same "X"). The site switches this automatically via `--color-full` in dark mode.
- Keep clear space of at least the "X" height around the logo; never recolour the "X" facets or place the logo on busy imagery.

## Visual style summary

x-kom is a large, confident electronics retailer whose interface stays out of the products' way: a clean, almost monochrome grid of white panels on light grey, near-black text and black buttons. Personality comes from the vivid multicolour "X" of the logo, a saturated blue promo bar and a few magenta and blue accents for promotions and outlet. Typography is a single modern grotesk (Instrument Sans) with slightly tight tracking, and everything is consistently softened with 8px corners (12px for panels). The overall feel is efficient, dense with offers and prices, and friendly rather than technical.
