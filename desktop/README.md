# Critical Thinking Simulation — desktop version

Electron desktop app for the Fintellect Critical Thinking Simulation (Abacus Motors / Yaramaika case).
It runs the same game as the web version, with a desktop layout, keyboard play, offline fonts, a native menu,
saved progress, a results PDF and a progress backup.

## Run it (Mac or Windows)
```bash
npm install
npm start
```

## Build installers
```bash
npm run dist:mac    # on a Mac     -> dist/*.dmg and *.zip
npm run dist:win    # on Windows   -> dist/*Setup*.exe and a portable .exe
```
The Mac build is unsigned. If macOS says the app is damaged or from an unidentified developer, right-click the app and choose Open
(or run `xattr -cr "/Applications/Critical Thinking Simulation.app"`).

## What the desktop version adds
- Two-column layouts on wide windows: Home, Scenario (question left, table and hand right), 5-column Case File, wide reader, 3-column Reveal.
- Previous/next arrow buttons on the sides, plus the keyboard shortcuts below. Swipe and tap wording is changed to arrows and click.
- Plus Jakarta Sans is bundled, so nothing is downloaded and the game works fully offline.
- Progress is saved automatically on this computer and survives restarts.
- Menu bar: New Game, Home, jump to any unlocked stage (Ctrl/Cmd+1..5), Dark Mode, Sound, Full Screen, Zoom.
- Game > Export Results as PDF (score, skills, every card with your answer and the best answer).
- Game > Export / Import Progress Backup, to move a game between your MacBook and your work PC.

## Keyboard
| Keys | Action |
|---|---|
| ← → | previous / next card, lecture or question |
| 1–4 or A–D | answer in the profile; select a card in your hand (press again to play it) |
| Enter | play selected card; start / continue from Home; Submit hand when all 15 are played |
| Backspace | take the played card back |
| Space / S | play-pause / skip a lecture |
| 1–9, 0 | open Case File card 1 to 10 |
| Esc | close a card, menu or dialog |
| Ctrl/Cmd + D, N, P | dark mode, new game, results PDF |
| F11 | full screen |
| ? | shortcut list |

## Lecture videos
Put the five videos in the app's videos folder, named `lecture1.mp4` … `lecture5.mp4` (`.webm`, `.mov`, `.m4v` also work), then restart.
Use **Game > Open Lecture Videos Folder** to open the right folder. You can also drop them in this project's `videos/` folder before building,
and they are bundled inside the installer. Lectures without a video keep the 8-second demo timer.

## Updating when the web game changes
The desktop app is the web `index.html` plus small hooks (`patch_index.py`) and the desktop layer (`app/desktop.css`, `app/desktop.js`).
After you change the web game, regenerate with:
```bash
python3 patch_index.py ../index.html
```

## Files
- `main.js` window, menu, videos, PDF and backup · `preload.js` safe bridge
- `app/` the game, desktop CSS/JS and fonts · `build/icon.png` app icon
- `smoke.js` developer-only end-to-end test (Linux): `CTG_SMOKE=1 xvfb-run -a npx electron . --no-sandbox`
