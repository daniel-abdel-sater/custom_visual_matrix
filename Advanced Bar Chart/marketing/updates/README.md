# Update clips

Short "what's new" videos, one per release worth posting. The full 2:25 product walkthrough lives one folder up in `marketing/walkthrough.html` — these are the follow-ups.

| Version | Clip | Runtime | What it shows |
|---|---|---|---|
| 1.6 → 1.10 | [1.10-columns-badges-fx/](1.10-columns-badges-fx/1.10-columns-badges-fx.html) · [storyboard](1.10-columns-badges-fx/1.10-columns-badges-fx-storyboard.md) | 88 s | Labels into columns, Extra fields, badges coloured by fx, and a measure on its own. Grew from the 1.6 clip as each release landed |

## How these are made

One folder per update, named after it (`<version>-<topic>/`), holding the clip and its storyboard — and later its recording, thumbnail or post copy if you keep them.

Each clip is one self-contained HTML file, built from the full walkthrough so the card on screen stays a real port of `src/renderer.ts` and `style/visual.less`. Keep the engine, replace the `SCENES` array, and add whatever the new feature needs to the ported `Card`.

Skill: `~/.claude/skills/pbi-visual-walkthrough-video`. Verify before recording:

```bash
node ~/.claude/skills/pbi-visual-walkthrough-video/scripts/verify_walkthrough.js marketing/updates/<folder>/<clip>.html --forbid "AppSource,Marketplace"
```

Aim for 45–90 s: an opening “what’s new” scene (the card as it is, a version pill, a short panel of what the update adds), two or three feature scenes, then the 4 s branded close. Record per the storyboard's tips (Chrome full screen, **H** to hide the controls, OBS at 1920 × 1080 / 60 fps).
