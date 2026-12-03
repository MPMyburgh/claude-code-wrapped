![Claude Code Wrapped](media/banner.png)

# Claude Code Wrapped: A recap

Your year in Claude Code as a 60-second video, ready to post on X.

About a minute after you ask, there is an MP4 in your Downloads folder and a caption to paste. It runs on a normal laptop, with no GPU, and nothing leaves your machine.

A fan-made concept, not affiliated with Anthropic.

## The fastest way

Paste this into Claude Code:

```
Make my Claude Code Wrapped: https://github.com/MPMyburgh/claude-code-wrapped
```

Claude reads [CLAUDE.md](CLAUDE.md), runs it once, and hands you the video. Ask it to "install it as a skill" if you want to keep `/claude-code-wrapped` for later.

**For Claude and other agents:** follow [CLAUDE.md](CLAUDE.md).

## What the video shows

15 cards, cut to the beat. This preview uses sample numbers:

![The 15 cards of the video, with sample numbers](media/cards.jpg)

1. The days you showed up
2. Tokens, and how many copies of War and Peace Claude wrote
3. Sessions and hours, and your longest session
4. The most Claudes you ran at the same time
5. Your favourite model
6. Your team: subagents, your favourite agent type, workflows
7. Your top tools
8. Your top skill
9. Your peak hour and busiest weekday
10. Your longest streak
11. How often you stopped Claude mid-run
12. Your builder type
13. What your year would cost at API list prices
14. Your forecast for next year
15. A share card with your highlights

## Install

You need Claude Code, Node 22 or later, and FFmpeg (`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Ubuntu, `winget install ffmpeg` on Windows).

With the skills CLI:

```bash
npx skills add MPMyburgh/claude-code-wrapped
```

Or by hand:

```bash
git clone https://github.com/MPMyburgh/claude-code-wrapped
cp -R claude-code-wrapped/skills/claude-code-wrapped ~/.claude/skills/
```

Then, in Claude Code:

```
/claude-code-wrapped
```

You can also run it without Claude: `node ~/.claude/skills/claude-code-wrapped/scripts/wrapped.mjs`.

## Privacy

- The script reads your session files in `~/.claude/projects` on your machine and writes only numbers, dates and a fixed list of safe labels: model names, built-in tool, agent and skill names, "MCP tools", "Other", and your builder type.
- It never puts prompt text, file paths, project names, custom skill or agent names, or MCP server names into the video. A skill that isn't one of Anthropic's shows as "a custom skill".
- The stats file is in `~/.cache/claude-code-wrapped/stats.json` if you want to check what went into the video.
- HyperFrames' usage telemetry is switched off for the render.

## Good to know

- It counts sessions from both the terminal and the Claude desktop app. Headless runs (`claude -p` and SDK scripts) count towards tokens and Claudes at once, but not towards your days, streak or peak hour, because nobody typed them.
- Claude Code deletes terminal session files older than 30 days by default, so your video may cover only your last month. To keep a full year for next time, add `"cleanupPeriodDays": 3650` to `~/.claude/settings.json`. Sessions from the Claude desktop app are kept until you delete them.
- "Longest session" is your longest sitting: it ends after an hour with no replies, so a desktop chat you come back to over several weeks isn't counted as one marathon.
- The price is an estimate at Anthropic's API list prices on the date in `scripts/prices.json`. Subscription plans cost less.
- "Claudes at once" is the most sessions replying at the same moment, headless runs included. A session counts as running while its replies are less than 5 minutes apart.

## How it works

- `skills/claude-code-wrapped/scripts/collect.mjs` reads the session files and writes `stats.json`.
- `skills/claude-code-wrapped/video/` is a [HyperFrames](https://hyperframes.heygen.com) composition: HTML, CSS and GSAP, rendered to MP4 in headless Chrome and FFmpeg.
- `skills/claude-code-wrapped/scripts/wrapped.mjs` runs both and prints the caption.

## Licence

MIT, see `LICENSE`. The bundled music, font and animation library have their own licences, listed in `THIRD_PARTY.md`.
