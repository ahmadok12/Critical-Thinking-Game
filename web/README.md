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

## Live training (presenter and participants)
For a trainer-led session, the presenter controls what every participant sees and when.

- **Presenter:** open `…/web/?present`. The title screen shows a room code and a join link. A dock at the bottom drives the session:
  - **Section buttons** (Title, Profile, Briefing, Case, Pre-sim, Solution, Post-sim, Debrief) move everyone to that section.
  - **‹ ›** move everyone to the previous or next card, with a live count of how many participants answered the current card (✓) and locked in their hand (🔒).
  - On the Briefing, **1–5** play a video on every screen (click again to close it).
  - **Free roam** lets participants move between cards of the current section on their own. Turn it off to pull everyone back to your card.
  - **Hold** covers every participant's screen ("Eyes on the presenter").
  - **Room code** shows the join link; **n joined** lists participants and their progress; **End** releases everyone.
  - Opening **Solution** or **Debrief** locks every participant's hand and reveals the answers. Reloading the presenter page keeps the same room and section.
- **Participants:** open the join link (`…/web/?join=CODE`), or choose *Join a live training* on the title screen and type the code, then enter a name.
  They play their own cards, but can't change section, restart, or reveal answers themselves. Their answers stay in their own browser (one saved game per room).

### Real-time connection
Sync uses **Supabase Realtime** (broadcast messages for what the presenter shows, presence for who is connected and their progress). No database tables are used and nothing is stored on the server.
Set the project URL and its public anon (publishable) key in `data/config.json`:
```json
"live": { "supabaseUrl": "https://xxxx.supabase.co", "supabaseKey": "your-anon-or-publishable-key" }
```
The key is the public client key and is meant to be in the page. The Supabase client is bundled in `vendor/supabase.min.js` (v2.120.1) and only loads in live mode.
Free Supabase projects pause after a week without use: restore it in the Supabase dashboard before a training.

Without a URL and key (or with `&transport=local` in the URL) the session runs over the browser's BroadcastChannel, which only reaches other tabs of the same browser on one computer. Use that to rehearse: open `?present` in one tab and the join link in two more.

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
