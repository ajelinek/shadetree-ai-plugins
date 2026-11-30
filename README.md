# ShadeTree AI plugins

Plugins for Claude from ShadeTree. Each one adds a skill, and sometimes a small local tool server, that helps Claude do one job well on your own machine: auditing a website, triaging your inbox, recapping a meeting, keeping an eye on the code it writes.

## The plugins

| Plugin | What it does |
|---|---|
| [website-health](plugins/website-health) | Daily health checks across Google Analytics, Search Console, Bing, Clarity, PageSpeed and a live probe of your site, with regressions traced to the deploy that caused them |
| [email-domain-reputation](plugins/email-domain-reputation) | Audits a client's email domain (SPF, DKIM, DMARC, blocklists, expiry and more) and explains why mail bounces or lands in spam |
| [firebase-user-analytics](plugins/firebase-user-analytics) | Read-only Firebase Authentication reports: users by domain, sign-in provider, recency and signups over time |
| [meeting-recap](plugins/meeting-recap) | Turns a meeting transcript into decisions, action items with owners and dates, and open questions |
| [zero-inbox](plugins/zero-inbox) | Inbox Zero with retention labels: scan, flag what needs action, archive, and clear expired mail |
| [clear-head](plugins/clear-head) | Getting Things Done across your email, calendar, messages and GitHub, with tasks kept as GitHub issues |
| [iphone](plugins/iphone) | Search and send iMessages, read call history and look up contacts. macOS only |
| [audiobook-creator](plugins/audiobook-creator) | Turns a document into a chaptered audiobook with offline text-to-speech |
| [career-navigator](plugins/career-navigator) | A conversational career exploration for high school students, matched against O*NET occupations |
| [grilling](plugins/grilling) | Stress-tests a plan or decision by asking you hard questions one at a time |
| [code-guard](plugins/code-guard) | Flags complex or duplicated code as Claude writes it and shows what got fixed |
| [pilot-light](plugins/pilot-light) | A band above the prompt with context, usage limits and the cache clock, plus handoffs between sessions. Claude Code only |
| [storage](plugins/storage) | Saved settings and history for zero-inbox and clear-head. Claude Code installs it with them; in Desktop, install it first |

Each plugin's README covers what to ask, setup, privacy and where its data lives.

## Install

**Claude Desktop:** open **Customize → Plugins → (+) → Add marketplace**, enter `ajelinek/shadetree-ai-plugins`, then install the plugins you want.

**Claude Code:**

```
/plugin marketplace add ajelinek/shadetree-ai-plugins
/plugin install website-health@shadetree-ai-plugins
```

Many plugins run a small local server and need [`uv`](https://docs.astral.sh/uv/getting-started/installation/) installed. `uv` brings its own Python, so you do not need to install Python separately. A plugin that needs `uv` tells you when a session starts if it is missing.

## Updates

Plugins never update on their own. Update from Desktop's Plugins panel, or in Claude Code:

```
/plugin marketplace update shadetree-ai-plugins
/plugin update website-health@shadetree-ai-plugins
```

Each plugin has its own version and a `CHANGELOG.md` listing what changed.

## Your data

Plugins keep their settings and history in one folder, `~/.shadetree-ai-plugins/<plugin>/`, on your machine. API keys go in your operating system's keychain, never in a file and never in the chat. When a plugin needs a key, Claude gives you a command to run in your own terminal.

Uninstalling a plugin leaves its folder and keychain entries in place, so a reinstall picks up where you left off. Each plugin's README says how to remove them.

## Building plugins

This repo is also the source for every plugin. [`CLAUDE.md`](CLAUDE.md) holds the rules and [`docs/plugin-authoring.md`](docs/plugin-authoring.md) the step-by-step procedures. To work on it locally:

```
uv sync --all-packages --locked
uv run ruff check .
uv run pytest
claude plugin validate .
```

## License

[MIT](LICENSE)
