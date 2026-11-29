---
type: email
adapter: gmail connector          # or outlook connector, or an installed email skill
account: reader@example.com
scope:
  inbox: queue
  sent: checkpoint                # finds requests the user made, for waiting items
since: 2026-10-24                 # queue filter, from the initial scan window
initial_window: 1 month           # starting point for checkpoint scopes
overlap: 1 hour
evaluate:
  hints: [zb-action-required]     # strong hint that the mail needs action
  favor: context/contacts.yml
  skip: []                        # senders or patterns that are noise for GTD
actions:
  available: [archive, trash, draft-reply, reply]   # only actions setup verified
  default: archive
---
One file covers one mailbox: the inbox as a queue and sent mail as a checkpoint stream.

Item: key kind = thread, id = thread or conversation ID, link = web link.
  rev = the latest non-draft message ID, plus `+` and its hints sorted and comma-joined when it
  has any: `18c3a` or `18c3a+zb-action-required`. A hint added later changes rev, so GTD
  re-clarifies.
  direction comes from the sender. A message GTD sent for an approved action gets a gtd-rev
  comment on its issue and does not count as the user acting.

New message from others on an open issue: comment on the issue.
New message from others on a closed issue: open a new issue that links the old one.
New message from the user on an open issue: propose closing it or moving it to waiting.
New message from the user on a closed issue: record it and do nothing else.
Hint change with no new message: re-clarify against the existing issue only.
Sent mail asking someone for something, with no reply yet: a waiting issue.
A reply proposal can carry a follow-on status, such as "send, then move to waiting".

Propose archive, or trash on request, only for:
  - mail whose linked issues have all closed
  - mail with zb-action-required that GTD judged reference or nothing for GTD
Leave everything else alone. zero-inbox handles it.

Gmail: list the inbox with search_threads `in:inbox after:<since>` and sent mail with
  `in:sent after:<epoch seconds>`, paging through every result. Read whole threads with
  get_thread. Archive by removing INBOX from each message with update_message_labels.
  Trash with trash_thread. Draft with create_draft, send with reply. Never add or remove
  any other label. Removing INBOX is the one system label GTD changes.
Outlook: list with outlook_email_search by folder. Archive with outlook_modify_labels using
  moveToFolderId only, with no category changes. Key items by conversation ID, and keep the
  internet message ID in the issue, in case message IDs change on a move.
