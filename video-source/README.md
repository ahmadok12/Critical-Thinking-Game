# Briefing video sources

Source files for the briefing videos in `web/videos/`, built with the Studymate video kit (full-screen focus layout).

- `ct-v1/`: Video 1, *What is critical thinking?* (`web/videos/01-what-is-critical-thinking.mp4`)
  - `script.txt`: narration, one paragraph per line
  - `storyboard.json`: scenes, captions and the full-screen key-point cards
  - `scene.html`: the animation (rendered frame by frame by the kit)
  - `batches/`: voiceover text per section and the TTS style instruction

To re-render: copy a folder to `Studymate-Kit/lectures/`, add the voiceover WAVs to `batches/`, then run
`node split.mjs ct-v1 && node build.mjs ct-v1 && node render.mjs ct-v1`.
