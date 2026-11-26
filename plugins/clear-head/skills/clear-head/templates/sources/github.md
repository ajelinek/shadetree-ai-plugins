---
type: github
adapter: gh
scope: issues and PRs assigned to the user, review requests, and mentions in other repos
window: checkpoint
initial_window: 1 month
overlap: 1 hour
exclude_repos: [<owner>/<env>-gtd]   # never the environment repo itself
evaluate:
  skip: [bots, dependabot, CI notifications]
actions:
  available: [comment]            # drafted comment, after approval
---
List with `gh search issues --involves @me --updated ">=<checkpoint minus overlap>"` and
`gh search prs --review-requested @me`, excluding the environment repo.
Read each with `gh issue view` or `gh pr view`. Reading doesn't change notification state.

Item: key kind = issue, id = <owner>/<repo>#<number>, rev = updatedAt, link = html URL.
Review requests become next actions. Work the user asked others for becomes waiting.
