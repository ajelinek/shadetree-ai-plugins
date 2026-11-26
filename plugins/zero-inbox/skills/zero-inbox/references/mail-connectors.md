# Mailbox capabilities

Use an email skill, MCP server, connector, or equivalent integration available in the runtime. A marker is a message-level tag, label, category, or equivalent metadata.

- **Shared reads.** Verify mailbox identity, look up markers by exact name or ID, page through in-scope messages, and check individual message state without changing read status.
- **Scan reads.** Enumerate messages across the mailbox, or enumerate its folders and page through each one. Read each message's assigned marker names or IDs, even when it has no retention marker.
- **Process reads.** List the Inbox and get message details for classification. **Process apply.** Create needed markers, add markers, and archive individual messages while preserving other markers and read state. If the tool replaces the marker list, merge the new marker into the freshly read list. Prefer a combined marker-and-archive operation or verify the marker before a separate move.
- **Cleanup reads.** Search Archive by exact marker, or list it and filter by assigned markers. Get the received timestamp and current archive state. If archive membership is inferred, require received mail outside the Inbox and exclude spam, trash, drafts, sent, and snoozed mail. **Cleanup apply.** Move eligible messages to recoverable trash. Use a delete operation only when its documented behavior is recoverable.

Check the capabilities for the requested mode. Dry runs need only its reads. Leave an item untouched and report the gap if its identity, required metadata, or destination cannot be verified. Count applied changes only after a tool response or read-only lookup confirms them. Use returned IDs after moves. Reconcile unclear results against current mailbox state before retrying.
