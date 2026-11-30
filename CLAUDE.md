# Claude Code Wrapped: instructions for Claude

Someone pointed you here because they want their Claude Code Wrapped: a 61-second square video of their year in Claude Code, saved to their Downloads folder and ready to post on X. One script does the work. Your job is to run it and hand back the result.

## Make the video (the default)

1. Check the two requirements:
   - `node --version` must be 22 or later.
   - `ffmpeg -version` must work.

   If either is missing, give the person the install command and stop. Do not install system packages without their yes.
   - Node: https://nodejs.org
   - FFmpeg: `brew install ffmpeg` (macOS), `sudo apt install ffmpeg` (Ubuntu), `winget install ffmpeg` (Windows)

2. Get the repo if you are not already inside it:

   ```bash
   git clone --depth 1 https://github.com/MPMyburgh/claude-code-wrapped ~/.cache/claude-code-wrapped-src
   ```

   If that folder exists, run `git -C ~/.cache/claude-code-wrapped-src pull` instead.

3. Run the script, with a 15-minute timeout. It usually takes about a minute.

   ```bash
   node ~/.cache/claude-code-wrapped-src/skills/claude-code-wrapped/scripts/wrapped.mjs
   ```

   Use the repo root instead of `~/.cache/claude-code-wrapped-src` if you are already in a clone. Add `--year 2025` only if they asked for another year.

4. Reply with only these four things, taken from the script's output:
   - the sign-off line
   - the path to the video
   - the caption, in a code block
   - "Upload the video to X and paste the caption."

## Install it as a skill (only if they want to keep it)

```bash
mkdir -p ~/.claude/skills
cp -R ~/.cache/claude-code-wrapped-src/skills/claude-code-wrapped ~/.claude/skills/
```

After that, `/claude-code-wrapped` works in any new Claude Code session.

## Rules

- Do not open or read `~/.claude/projects` yourself. Those files hold the person's private work. The script reads them and keeps only numbers and safe labels.
- Do not upload the video or post anything. The person posts it.
- Do not change the design, the music or the copy unless they ask.

## Working on this repo

- `skills/claude-code-wrapped/scripts/collect.mjs` reads the session files and writes `stats.json`. Privacy is the rule that matters most here. A string from a session file reaches the output only if it is on an allowlist (`BUILTIN_TOOLS`, `BUILTIN_AGENTS`, `BUILTIN_SKILLS`, or the model-name pattern). Any new label needs the same treatment.
- `skills/claude-code-wrapped/video/index.html` is a HyperFrames composition: 15 cards on a 125 BPM grid (one card is two bars, 3.84 s), filled from `window.WRAPPED`. HyperFrames forbids `Date.now()`, `Math.random()`, network calls and template literals inside `querySelector`.
- `skills/claude-code-wrapped/scripts/wrapped.mjs` checks the machine, collects, renders with a pinned `hyperframes` through `npx`, and prints the caption.
- `skills/claude-code-wrapped/scripts/prices.json` holds the API list prices for the cost estimate. Update `checkedOn` when you change them.
- `media/` holds the README banner, the social preview (1280×640) and the card grid, all made from sample numbers in `media/src/sample-stats.json`. `media/src/poster.html` is the source of the banner and the social preview; its first comment says how to render it.
- To check the template without writing to Downloads: copy `video/` to a scratch folder, write `data/stats.js` as `window.WRAPPED = <stats.json>;`, then run `HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes@0.10.2 check` and `... snapshot --at 2,6,10` in that folder.
