---
type: imessage
adapter: iphone:imessage skill
scope: chats with key contacts, plus messages that ask the user something
window: checkpoint
initial_window: 1 month
overlap: 1 hour
evaluate:
  favor: context/contacts.yml
  skip: [short codes, verification codes]
actions:
  available: [reply]              # imessage_send, which previews before sending
---
Ask the imessage skill for messages in scope since <checkpoint minus overlap>. It reads
chat.db read-only, so read state never changes.

Item: key kind = message, id = message GUID, rev = message GUID, grouped by chat for clarify.
Messages can't be archived or marked read. The issue's key lines and the seen file are the only markers.

Reply: imessage_send with confirmed=false to preview the resolved recipient and text, show
it to the user, then confirmed=true only after approval. Record the sent GUID in a
gtd-rev comment on the issue.
