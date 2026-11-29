# Clean up expired archive mail

Record one UTC run-start time. Use the active account's exact labels with finite `months` and honor any narrower scope.

1. Find Archive candidates by exact finite-retention marker. Collect and deduplicate message IDs before moving any so paging stays stable.
2. Require current Archive membership, exactly one retention marker matching a configured finite label, no `zb-action-required` or `zb-action-event` marker, and a reliable mailbox-reported received timestamp. Leave items with uncertain dates or state in place.
3. With a date utility, add the configured calendar months to the received timestamp in UTC. Clamp the day to the destination month's last day and preserve the UTC time. Expiry must be at or before run start. Use date filters for discovery only and check the exact received timestamp.
4. On apply, recheck eligibility immediately before each individual or batch move to recoverable trash.

Report the account, reviewed and remaining scope, counts by label, exceptions, and unresolved moves.
