# Questions to Octopus

## Which condition exposes native placeholder creation in the story pencil menu?

In the DEV device, **Allow MOS object creation**, **Use mosObjCreate**, and **Default MOS object creation device** are enabled, VIDEO is the only allowed type, and **Object (auto) create shortcut number** is `2`. Browse -> Action / New successfully creates an object on DEV through the complete MOS request/ACK/metadata exchange.

The story VIDEO/VTR pencil menu nevertheless shows only **Create on XPression**, with no DEV creation action. Reopening the story and entering edit mode did not change it. Temporarily setting a `%NAME` naming pattern and allowing automatic creation also did not expose DEV; both temporary settings were restored.

Which client-side condition controls this menu? Does a device configuration change require a client reconnect, a particular form/plugin, a user preference, or another setting before native placeholder actions appear? A client restart check remains pending. The production MOSAgent was not restarted for this menu investigation.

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
