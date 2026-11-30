# Questions to Octopus

The native pencil creation-menu question was resolved on 2026-11-30: **Script Config -> Advanced -> Using plugin-less MOS create** must be enabled. See the [verified configuration and menu path](octopus-configuration-3.0.5.md#object-creation).

## How can a MOS device clear `itemChannel` using `roElementStat`?

ABSMOS is authoritative for assigning rundown items to VTR channels `A` through `D`. Sending an assignment works correctly:

```xml
<roElementStat element="ITEM">
  <roID>...</roID>
  <storyID>...</storyID>
  <itemID>...</itemID>
  <objID>...</objID>
  <itemChannel>A</itemChannel>
  <status>READY</status>
  <time>...</time>
</roElementStat>
```

When the operator unassigns the item in ABSMOS, Octopus should clear the previously displayed channel. We tested both documented representations:

1. Omitting `itemChannel` from the next `roElementStat` - Octopus retains the previous channel.
2. Sending an explicit empty `<itemChannel/>` - Octopus ACKs the message but still retains the previous channel.

Question: What is the supported way for a MOS device to clear a previously assigned `itemChannel` through `roElementStat`? Is there a special empty value, sentinel value, or MOS-device setting required for this Octopus build?

We do not want to use `mosItemReplace` for this operation. The channel is transient controller status, not a story-item content edit, and `mosItemReplace` would be unnecessarily invasive and may make the item private.
