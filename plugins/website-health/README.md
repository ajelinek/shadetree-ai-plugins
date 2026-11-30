# Website Health

Checks how your website is doing across the tools you already use, and when something drops, points at the deploy or commit that likely caused it and proposes a fix.

It reads Google Analytics 4, Google Search Console, Bing Webmaster Tools, Microsoft Clarity, Chrome UX Report and PageSpeed Insights, Firebase Auth signups, Safe Browsing, DNS blocklists and, optionally, Cloud Monitoring for Firebase Hosting. It also probes your live site and runs a site audit that needs no account at all.

## What you can ask

- "Run a website health check on my site."
- "Why did search clicks drop last week?"
- "I just deployed. Did anything break?"
- "Audit my site for SEO, accessibility and performance."
- "Can ChatGPT, Claude and Perplexity crawlers see my site?"
- "Are any pages broken or not indexed?"
- "Give me growth ideas from my search data."

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `website-health`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install website-health@shadetree-ai-plugins`.

### Requirements

- [`uv`](https://docs.astral.sh/uv/getting-started/installation/) on your `PATH`. Claude warns you at the start of a session if it is missing.
- Optional: the GitHub CLI, signed in with `gh auth login`, so Claude can match a regression to your deploys, PRs and commits.

## Setup

The live-site probe, blocklist check and site audit work with no setup. Everything else needs a credential for that service.

1. Ask Claude to "check website health setup". It shows which sources are ready and gives you a setup command.
2. Run that command **in your own terminal**. It asks for each credential with hidden input (press Enter to skip one), checks that it works, and saves it to your OS keychain. Never paste a key into the chat.
3. In the account that owns the data, give the Google service account read access (GA4 Viewer, a Search Console user, Firebase Authentication Viewer). The setup command tells you which grants are missing.
4. Ask Claude to discover your properties and set up your site.

You only need the credentials for the sources you want. A source you skip is left out of the check.

## Settings

Ask Claude to change a site's settings, such as its timezone, key pages to watch, text that must appear on a page, GitHub repos to compare against, or alert thresholds. "List my sites" and "remove this site" work too.

## Privacy

- Runs on your machine. Requests go only to the services you set up and to your own site.
- Everything is read-only except one action: submitting changed URLs to Bing and Yandex through IndexNow. Claude shows you the list and asks first.
- Firebase Auth data is reduced to daily signup counts. No user emails are stored.
- Credentials live in your OS keychain, never in a file.

## Your data

Everything is kept in `~/.shadetree-ai-plugins/website-health/`:

- `config.json`: your sites and their settings (no secrets)
- `db/history.sqlite3`: metric history and audit results
- `state/raw/`: raw snapshots from each service

Credentials are in the OS keychain under `shadetree-ai-plugins:website-health`.

Uninstalling leaves the folder and the keychain entries in place. Delete the folder to remove your data. To remove credentials, run the setup command again and choose `d` for each one.

## Limits

- **Nothing runs on a schedule.** Data is collected when you ask for a check. Every source except Clarity catches up on the next run.
- **Clarity is tight.** It allows 10 calls per project per day and returns only the last one to three days, so runs more than three days apart leave a gap.
- **PageSpeed without a key is unreliable.** Google's shared free quota is usually used up. A free Google API key, set with the setup command, fixes it.
- **The AI crawler test has limits.** It sends each bot's user agent to your site. A block is real evidence, but a pass can still differ from what the real crawler sees.
- **Some reports have no API.** Bing's AI Performance report and Search Console's generative AI report must be checked by hand. The health check reminds you once a month.
- **Safe Browsing is for non-commercial use** under Google's terms. Web Risk is Google's paid option for commercial use.
