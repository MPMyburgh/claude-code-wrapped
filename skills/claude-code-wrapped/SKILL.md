---
name: claude-code-wrapped
description: Make the user's "Claude Code Wrapped" — a 60-second square recap video of their year in Claude Code (tokens, sessions, subagents, favourite model, peak hour, builder type, estimated API cost) with music, saved to their Downloads folder and ready to post on X. Use when the user runs /claude-code-wrapped or asks for their Claude Code Wrapped, year in review, or recap video.
---

# Claude Code Wrapped

One script does all the work. It reads the session files in `~/.claude/projects` on this machine, keeps only numbers and a fixed list of safe labels, renders the video (no GPU needed), and saves it to `~/Downloads`. Nothing is uploaded.

## Steps

1. Run the script from this skill's folder (it takes about a minute; give the command a 15-minute timeout):

   ```bash
   node "<this skill's base directory>/scripts/wrapped.mjs"
   ```

   Add `--year <yyyy>` only if the user asked for a year other than the current one.

2. If the script stops because Node 22+ or FFmpeg is missing, tell the user the exact install command it printed and stop. Do not install anything yourself.

3. When it finishes, reply with only this, using the script's output:
   - the sign-off line ("That's a wrap on ...")
   - the path to the video
   - the caption, in a code block so it is easy to copy
   - one line: "Upload the video to X and paste the caption."

## Rules

- Do not open or read the session files yourself. The script already reads them, and reading them again would put private project content into this conversation.
- Do not upload the video or post anything. The user posts it.
- Do not edit the video template to restyle it unless the user asks.
