# Career Navigator

Helps a high school student explore careers that fit them. Claude talks with the student about what they enjoy, works out their interest profile (a Holland Code, or RIASEC), and suggests real occupations one at a time. It remembers the conversation between sessions, so a returning student picks up where they left off.

## What you can ask

- "Help me figure out what career might fit me."
- "I don't know what I want to study after high school."
- "What jobs mix music and computers?"
- "Show me careers that don't need more than two years of school."
- "What does a veterinary technician earn?"

## How it works

1. Claude asks 8 to 15 open questions over the conversation, about free time, school, group work and what holds the student's attention. There is no rating-scale quiz.
2. It asks about grade level, favorite subjects, and clubs, sports or jobs. Grades and test scores are optional and never used to hide careers.
3. It suggests careers one at a time, explains why each one matched, and asks for the student's reaction. Careers the student already reacted to are not repeated, and ones similar to a career they disliked move down the list.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `career-navigator`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install career-navigator@shadetree-ai-plugins`.

### Requirements

- `uv` installed and on your `PATH`: https://docs.astral.sh/uv/getting-started/installation/. If it is missing, the plugin tells you how to install it when a session starts. Restart Claude after installing it.

## Privacy

- The student's profile and reactions are saved only on this computer. There is no account and nothing is hosted.
- The career data ships with the plugin, so matching makes no network calls.
- The conversation itself goes to Claude, like any other chat. For current facts the bundled data does not have (wages, job outlook, colleges, licensing), Claude may search the web and will say when it did.
- The saved files are plain, unencrypted JSON.

## Your data

Everything is in `~/.shadetree-ai-plugins/career-navigator/`:

- `state/student_profile.json`: interest scores, academics and activities.
- `state/student_preferences.json`: reactions to suggested careers and other notes.
- `logs/`: the plugin's log file.

To start over, delete the folder. Uninstalling the plugin leaves it in place, so delete `~/.shadetree-ai-plugins/career-navigator/` to remove the student's data.

## Limits

- It is a starting point for talking with a school counselor, not a replacement for one. The interest profile is Claude's judgment from the conversation, not a validated test.
- One student per computer. There is no switching between students and no sync across devices.
- The career data is a fixed snapshot of 923 occupations from O\*NET 30.3. It has no wages, job outlook, or school programs, and it does not change after release.

## Credits

This product includes information from O\*NET OnLine by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the CC BY 4.0 license. O\*NET® is a trademark of USDOL/ETA.
