# Email Domain Reputation

An email domain health check for IT providers. Give Claude an address at a client's domain, ideally with a test message the client sent you, and you get a graded report: what is wrong, the evidence for each finding, and DNS records you can copy and paste to fix it.

It checks SPF, DKIM, DMARC, MX, MTA-STS, TLS-RPT, BIMI, DNSSEC, DNS blocklists, domain registration and expiry, and the receiving server's verdict on the test message. It can also look at one unknown inbound sender and tell you what the evidence says, without calling a sender or message safe.

## What you can ask

- "Audit the email domain for jane@client.example. Here is a test message she sent me: ..."
- "Why is client.example's mail going to spam?"
- "Is client.example ready for the Gmail and Microsoft bulk sender rules?"
- "Just check the DNS for client.example." (no API key needed)
- "Why did this bounce with 550 5.7.26?" or "Why did this land in junk?" Paste the bounce or the message. (no API key needed)
- "Is this sender legit? billing@vendor.example"

For a test message, have the client send an ordinary email to a mailbox you control, then copy its original source: Gmail **⋮ → Show original**, or Outlook **⋯ → View → View message source**. Headers only is fine. A copy from the client's Sent folder will not help, because it has no receiver results.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `email-domain-reputation`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install email-domain-reputation@shadetree-ai-plugins`.

### Requirements

- **`uv`** on your PATH. [Install uv](https://docs.astral.sh/uv/getting-started/installation/). The plugin warns you at the start of a session if it is missing.
- An **AbstractAPI Email Reputation** API key for the full audit and sender triage. Get one at https://www.abstractapi.com/api/email-reputation-api. The DNS-only check, blocklist check, registration check, and message analysis work without a key.
- Runs on macOS, Windows, and Linux. It has been tested most on macOS.

## Setup

1. Ask Claude to check the email domain reputation setup.
2. Claude shows you a command. Run it yourself in a terminal on the same machine.
3. It asks for your API key twice, without showing it, then saves it in your OS keychain (macOS Keychain, Windows Credential Locker, or Linux Secret Service/KWallet).

Never paste the key into chat. To check, replace, or remove the key later, run the same command with `status`, `replace`, or `delete` in place of `set`. The key survives plugin updates.

## Privacy

Every check is read-only. Nothing is changed on any domain or DNS record. The plugin runs on your machine, but the checks do go out to the internet:

- **AbstractAPI** receives the email address. Each full audit or sender triage is one metered request, so Claude does not retry a failed one on its own.
- **Your DNS resolver** receives the domain and related lookups. Blocklist checks send the domain and sending IPs to the Spamhaus, SURBL, URIBL, Barracuda, SpamCop, and PSBL lists.
- **rdap.org** receives the domain for the registration lookup.
- **The domain's MTA-STS host** is asked for its policy file.
- **Pasted messages** are parsed on your machine. The body, subject, and unsubscribe links are never returned to Claude.

No lookup history is kept. Breach counts from AbstractAPI are personal data: Claude shows them but does not save them.

## Your data

The plugin keeps nothing on disk. Its folder, `~/.shadetree-ai-plugins/email-domain-reputation/`, is unused, and if it exists you can delete it.

Your API key is in the OS keychain under `shadetree-ai-plugins:email-domain-reputation`. Uninstalling the plugin leaves both the folder and the keychain entry in place. Remove the key first by running the setup command with `delete` in place of `set`.

## Limits

- **Public DNS resolvers skew blocklist results.** Spamhaus, URIBL, and SURBL refuse or distort queries from large public resolvers like 8.8.8.8 or 1.1.1.1. The plugin detects this and reports those lists as unknown rather than clean. For a reliable answer, run it from a network with its own or an ISP resolver.
- **Without a test message**, DKIM is checked against common selector names only, and the grade covers published DNS records, not what a real receiver saw.
- **AbstractAPI scores the address** as a sign-up or fraud risk. That is not the domain's sending reputation.
- **Some things only the client knows:** Google Postmaster Tools, Microsoft SNDS, sending volume, and which third-party services send as the domain. Claude will ask for them.
- No bulk screening, DNS changes, automatic blocking, or audit history.
