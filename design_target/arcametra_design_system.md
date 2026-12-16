---
name: "Arcametra"
description: "Dark-mode institutional charting and rule-based ICT/SMC analysis design system for active traders."
---

## Overview

Arcametra is a precision-first trading intelligence platform built for traders who want clean, repeatable market structure without noise. The interface adopts a **Dark Technical Minimalist** aesthetic: deep slate surfaces replace harsh pure black, tabular monospace figures anchor every price and risk-reward metric, and electric sky blue highlights primary actions while emerald and amber are reserved strictly for market structure signals (bullish order blocks, liquidity sweeps, and risk warnings).

## Colors

The palette preserves Arcametra's signature dark-mode trading environment with deep blue-slate surfaces (`#0F1418` to `#1B2024`) and high-contrast sky-blue primary accents (`#89CEFF` and `#0EA5E9`). Secondary emerald (`#4EDEA3`) and tertiary amber (`#FFB86E`) carry semantic market-structure meaning only.

- **Primary:** Electric sky blue for primary CTAs, active timeframe pills, and brand accents.
- **Secondary:** Institutional emerald for bullish setups, positive RR badges, and verified status.
- **Tertiary:** Warm amber for liquidity sweeps, economic calendar alerts, and caution states.
- **Surfaces:** Tiered dark slate containers (`surface-container-low` through `surface-container-highest`) establish depth without heavy drop shadows.

```yaml
colors:
  light:
    primary: "#006591"
    on-primary: "#FFFFFF"
    primary-container: "#0EA5E9"
    on-primary-container: "#003751"
    secondary: "#006C49"
    on-secondary: "#FFFFFF"
    secondary-container: "#6CF8BB"
    on-secondary-container: "#00714D"
    tertiary: "#8A5100"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#DE8712"
    on-tertiary-container: "#4D2B00"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F6FAFF"
    on-background: "#171C20"
    surface: "#F6FAFF"
    surface-dim: "#D6DAE0"
    surface-bright: "#F6FAFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F0F4FA"
    surface-container: "#EAEEF4"
    surface-container-high: "#E4E8EE"
    surface-container-highest: "#DEE3E9"
    on-surface: "#171C20"
    surface-variant: "#DAE4EE"
    on-surface-variant: "#3E4850"
    outline: "#6E7881"
    outline-variant: "#BEC8D2"
    inverse-surface: "#2C3135"
    inverse-on-surface: "#EDF1F7"
    inverse-primary: "#89CEFF"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#89CEFF"
    on-primary: "#00344D"
    primary-container: "#0EA5E9"
    on-primary-container: "#003751"
    secondary: "#4EDEA3"
    on-secondary: "#003824"
    secondary-container: "#00A572"
    on-secondary-container: "#002114"
    tertiary: "#FFB86E"
    on-tertiary: "#492900"
    tertiary-container: "#DE8712"
    on-tertiary-container: "#4D2B00"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0F1418"
    on-background: "#DEE3E9"
    surface: "#0F1418"
    surface-dim: "#0F1418"
    surface-bright: "#353A3E"
    surface-container-lowest: "#0A0F13"
    surface-container-low: "#171C20"
    surface-container: "#1B2024"
    surface-container-high: "#252B2F"
    surface-container-highest: "#30353A"
    on-surface: "#DEE3E9"
    surface-variant: "#3E4850"
    on-surface-variant: "#BEC8D2"
    outline: "#88929B"
    outline-variant: "#3E4850"
    inverse-surface: "#DEE3E9"
    inverse-on-surface: "#2C3135"
    inverse-primary: "#006591"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Archivo** drives all display and section headings with tight geometric authority, **Lato** provides clean, fatigue-free legibility for explanatory copy and plan details, and **Spline Sans Mono** renders market tickers (`XAUUSD`, `BTCUSDT`, `ETHUSDT`), timeframes, prices, and risk-reward ratios with crisp tabular alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Archivo"
    fontSize: 52px
    fontWeight: 700
    lineHeight: 58px
    letterSpacing: -1.0px
  display-lg-mobile:
    fontFamily: "Archivo"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Archivo"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Archivo"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  title-md:
    fontFamily: "Archivo"
    fontSize: 17px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Lato"
    fontSize: 17px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Lato"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Archivo"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

The layout uses a **12-column Fixed-Max-Width Grid** (`1200px` max content width) on desktop with `24px` gutters and `32px` page margins, collapsing to a single-column fluid stack on mobile (`16px` margins). A strict `4px`/`8px` spacing scale keeps card interiors compact and scannable while separating major page sections with generous `64px`–`80px` vertical rhythm.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 64px
  page-margin: 32px
```

## Elevation & Depth

Hierarchy is communicated through **Tonal Layers** paired with **1px Low-Contrast Outlines** (`outline-variant` at subtle opacity). Cards sit on `surface-container-low` (`#171C20`) or `surface-container` (`#1B2024`) over the `#0F1418` ground. Highlighted tiers (such as the recommended Pro plan or the interactive chart preview frame) step up to `surface-container-high` with a `1px` `primary` or `outline-variant` border. Heavy drop shadows and blurred glassmorphism are avoided so charts and data remain razor-sharp.

## Shapes

Arcametra balances technical precision with approachable modern containers: bento feature cards and pricing tiers use `12px` (`md`) or `16px` (`lg`) corners, inputs and chart overlays use `8px` (`DEFAULT`), and primary call-to-action buttons and status badges use `9999px` (`full`) pill geometry.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, mechanical, and restrained. Button hovers, tab switches, and card border highlights respond within `120ms` using `ease-out`. Nothing loops infinitely or animates layout geometry; only `transform`, `opacity`, and `color`/`border-color` transition.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, transparent, and trader-native. No hype, no profit promises, no developer-facing jargon.
- **Capitalisation:** Sentence case for all headings, feature titles, and button labels (`Get started free`, `View live chart`). Uppercase monospace is reserved for market tickers (`XAUUSD`, `BTCUSDT`, `ETHUSDT`), timeframes (`15m`, `1h`, `4h`, `1d`), and ICT/SMC acronyms (`FVG`, `OB`, `BOS/CHoCH`, `RR`).
- **Button and action labels:** Clear verb phrases naming the outcome (`Start free — 5 analyses/mo`, `Choose Pro`, `Open chart workspace`).
- **Numbers & formatting:** Always use `tabular-nums` for prices (`$0`, `$10`, `$50`), quotas (`5 analyses/mo`), and risk-reward ratios (`1:2.8 RR`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
