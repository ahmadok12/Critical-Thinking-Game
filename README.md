# Critical Thinking Simulation — card game prototype

Mobile-first card game built from the Fintellect Pre-Simulation cards and the Abacus Motors (Yaramaika) case.

**Flow:** Player Profile (5 cards) → Briefing (5 lectures, unlocked in order) → Case File (12 Abacus Motors cards) → Scenario (15 Question Cards, 3 random Option Cards + "None of these" Wild Card each) → Reveal (Answer Cards).

Open `index.html` in a browser, or enable GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

## Adding the lecture videos
Put the files in `videos/` and set each `src` in the `LECTURES` list at the top of the script in `index.html`, e.g. `src:"videos/lecture1.mp4"`. Lectures with an empty `src` use an 8-second demo timer.

## Content files
- `case/c01.jpg` – `c12.jpg`: pages of *Abacus Motors Yaramaika 1-12.pdf*
- Questions, options and answers are in the `Q` list in `index.html` (from the Nivara Pre-Simulation PDFs).
