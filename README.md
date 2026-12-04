# Critical Thinking Simulation — card game prototype

> **Desktop web version:** see [`web/`](web/README.md). It has a split-screen case file and card table, and keeps all content in JSON files.

Mobile-first card game built from the Fintellect Pre-Simulation cards and the Abacus Motors (Yaramaika) case.

**Design:** uses the Studymate design language from [Study-Companion-App](https://github.com/ahmadok12/Study-Companion-App): light cool-grey ground, white bordered cards, purple-gradient actions, gradient tiles, Plus Jakarta Sans, white bottom bar. Dark mode is in the menu.

**Flow:** Player Profile (5 critical-thinking questions: facts vs opinions, assumptions, alternatives, evaluate and decide, review and adapt) → Briefing (5 lectures, unlocked in order) → Case File (10 Abacus Motors text cards) → Scenario (15 Question Cards, 3 random Option Cards + "None of these" Wild Card each) → Reveal (Answer Cards).

Open `index.html` in a browser, or enable GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

## Adding the lecture videos
Put the files in `videos/` and set each `src` in the `LECTURES` list at the top of the script in `index.html`, e.g. `src:"videos/lecture1.mp4"`. Lectures with an empty `src` use an 8-second demo timer.

Lectures can be skipped for now (Skip button, or swipe on). To make players watch each one to the end again, set `ALLOW_SKIP=false` at the top of the script.

## Content files
- Case File: the `CASE` list in `index.html`, built from the Abacus Motors company profile & strategic briefing (.md)
- Questions, options and answers are in the `Q` list in `index.html` (from the Nivara Pre-Simulation PDFs).

## Interaction
Option Cards are dealt from the deck with a flip animation. Drag a card onto the table zone to play it (or tap it and press Play). Tap the played card to take it back.
