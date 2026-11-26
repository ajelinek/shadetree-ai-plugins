---
type: teams
adapter: microsoft 365 connector
scope: 1:1 chats, chats with key contacts, and mentions of the user
window: checkpoint
initial_window: 1 month
overlap: 1 hour
evaluate:
  favor: context/contacts.yml
  skip: [bots, meeting-started notices]
actions:
  available: []                   # no source actions with today's connectors
---
Teams has no reliable read state or last-message time on chats. List recent messages in
each in-scope chat with teams_list_chats and chat_message_search, and search for mentions
of the user, both since <checkpoint minus overlap>.

Item: key kind = message, id = message ID, rev = message ID plus last-edited time, grouped by chat for clarify.
