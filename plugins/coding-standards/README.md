# Coding Standards

Opinionated standards for TypeScript and web work. Each skill tells Claude how to write a kind of code the way this author does: how to structure it, what to reuse, and what to avoid.

## Skills

| Skill | Covers |
|---|---|
| `typescript-engineering` | Type modeling, error handling, naming, module shape, imports and exports, and `tsconfig` settings |
| `ui-engineering` | Cross-framework UI: component boundaries, accessibility, semantic HTML, CSS Modules, design tokens, and form UX |
| `react` | React components, foundational UI primitives, shared form hooks, SWR service modules, Zustand stores, and route and auth composition |
| `solid-js` | SolidJS components, signals, stores, context, async patterns, and testing with `@solidjs/testing-library` |
| `astro-js` | Astro 5 pages and layouts, SolidJS or React islands, hydration, content collections, server rendering, middleware, and Astro Actions |
| `astro-seo` | SEO for Astro 5 sites: metadata, canonical URLs, Open Graph, JSON-LD, sitemaps, `robots.txt`, IndexNow, and Core Web Vitals |
| `testing` | Unit, integration, and end-to-end tests: Playwright, page objects, the TestContext system, and test data |
| `firebase-dynamic-ports-setup` | Firebase emulator ports per developer, so several people can run emulators on one machine without conflicts |

## How the skills load

Claude loads a skill on its own when the work matches the skill's description. Building a React form, for example, brings in `react` and `ui-engineering`. You do not need to name them.

To load one yourself, run `/coding-standards:<skill>`, such as `/coding-standards:testing`.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `coding-standards`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install coding-standards@shadetree-ai-plugins`.

There are no other requirements.

## Your data

Coding Standards saves nothing and adds no tools. It only changes how Claude writes code, so there is no `~/.shadetree-ai-plugins/coding-standards/` folder to clean up after you uninstall it.
