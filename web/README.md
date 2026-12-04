# Critical Thinking Simulation — desktop web prototype

A desktop card-table game for critical thinking training, built on the Abacus Motors (Yaramaika) case.
Designed for 1366×768 and larger screens. Plain HTML, CSS and JavaScript: no build step.

## Run it
The game loads its content from `data/`, so it needs to be served (browsers block this when you double-click `index.html`).

```bash
cd web
python3 -m http.server 8000
# open http://localhost:8000
```
It also works as-is on GitHub Pages or any static host.

## Flow
1. **Preloader** with a shuffling deck, then Begin (or Continue / Start again for returning players).
2. **Thinking profile**: 5 onboarding situations, 4 answer cards each, no right answers.
3. **Briefing**: 5 video cards (placeholders until the videos are added).
4. **Case file**: full-screen reading of the Abacus Motors case.
5. **Pre-simulation**: split screen. Case file on the left (always reviewable), card table on the right.
   Each question deals 3 or 4 option cards from its pool of 5, plus a **wild card** ("None of these is the best answer").
   The answer card is dealt 75% of the time, so sometimes no dealt option is right. Move freely between the 15 cards, then **Lock in your hand**.
6. **Solution**: the hand flips over with the best answer for each card, and a **Solution** tab opens in the case file.
7. **Post-simulation**: round 2 on the same table with a different deck colour. Until its option cards exist it plays as reflection cards (write your answer, then compare with the answer card).
8. **Debrief**: answers vs answer cards, then a completion summary.

Progress is saved in the browser (localStorage). The restart button clears it.

Cards can be dragged onto the table or clicked. The case file is one continuous document with a sidebar: section list (follows your scroll), search (`/`), and favourites (click ☆ on any section or exhibit).

**Annotations.** Select any text in the case file to get a toolbar: four highlight colours, bold, italic, underline, strikethrough and erase (removes annotations from the selected text only). Ctrl/Cmd+B/I/U work too. Annotations are saved per section in the browser (localStorage, `annot`) and are dropped for a section if its text in `case.json` changes. "Clear all" sits in the sidebar.

Animations use GSAP 3.13 (`vendor/gsap.min.js`, bundled so the game works offline) and are skipped when reduced motion is on.

Keys: `1`–`4` play a card, `W` the wild card, `←` `→` move between cards, `Backspace` takes a card back, `C` shows or hides the case file.

## Editing content (no code changes needed)
| File | What it holds |
|---|---|
| `data/config.json` | Titles, preloader text, **videos**, deal rules (`minCards`, `maxCards`, `answerIncludedChance`, `wildCard`) |
| `data/onboarding.json` | The 5 profile situations and their answers |
| `data/case.json` | The case file: tabs and their blocks (text, KPI strips, tables, charts, photos). Tables and charts are numbered as exhibits automatically. |
| `data/pre-simulation.json` | 15 questions, each with its 5-option pool and the `answer` option id |
| `data/post-simulation.json` | 15 questions with `answerText`. Add 5 `options` and an `answer` id to a question and it becomes a card hand automatically. |
| `data/debrief.json` | The case solution shown after the pre-simulation (currently a **draft** written from the case figures, to be replaced by the trainer's solution) |

### Adding the videos
Put the files in `web/videos/` and set each item's `src` in `data/config.json`, for example `"src": "videos/01-what-is-critical-thinking.mp4"`.
Optional: `poster` (thumbnail image) and `duration` (e.g. `"4:30"`). Set `"requireWatching": true` to make players watch all five before the case file.

### Case file block types
`lead`, `paragraph`, `prose`, `heading`, `kpis`, `table`, `chart` (`bar`, `stacked`, `line`, `hbar`, `donut`), `list`, `steps`, `checklist`, `timeline`, `products`, `quotes`, `callout`, `figure`, `grid` (two columns), `note`, `dateline`, `signature`.
Table rows can be arrays, `{ "cells": [...], "style": "subtotal" | "total" }` or `{ "group": "Heading" }`. Numbers in brackets show as negatives.

## Sources
Case: `Abacus Motors Yaramaika 1-12.pdf`. Questions, answers and options: the three Nivara pre-simulation PDFs (the post-simulation pages are in the same questions and answers PDFs).
Photos in `assets/img/` are cropped from the case PDF.
