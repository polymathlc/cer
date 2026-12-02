# WhatsApp sender phone (`polymath-wasender`)

A spare Android phone sends the Office's queued WhatsApp messages from the
centre's **main WhatsApp Business number (90223314)**, one at a time, at a
human pace. There is no WhatsApp API and no robot on a server: the phone is a
linked device of the main number, and it does exactly what a person would do —
open the chat with the message typed in, press Send.

```
Office (📲 WhatsApp tab)                Firestore (officeSettings)          Sender phone (Automate)
  "Send the N automatically"    ───▶  walist-<ms>.queue{key:{phone,text}}
                                       walist-<ms>.autoOn = true
                                                                    ◀───  GET waSender?k=KEY&a=next
                                       waSender.inFlight = {list,key}  ───▶ {action:'send', url, pkg}
                                                                            open url in WhatsApp Business,
                                                                            press Send
                                                                    ◀───  GET …&a=done&list=…&item=…&ok=1
  ✓ "🤖 Sent by the sender phone" ◀──  walist-<ms>.sent{key:{at,how:'auto'}}
                                       waSender.sentToday += 1, nextAt = now + 30–90 s
```

## The rules (all in `functions/core.js`, tested by `tools/wasender-tests.mjs`)

| Rule | Default | Where to change |
| --- | --- | --- |
| Messages a day | 60 (max 300) | Office → 📲 WhatsApp → Sender phone |
| Sending hours (Singapore) | 9 AM to 9 PM | same |
| Gap between messages | random 30 to 90 seconds | same |
| Longest the phone waits before asking again | 5 minutes | `MAX_WAIT` |
| A message handed out and never reported | counted as a failure after 3 minutes | `IN_FLIGHT_MS` |
| A message that fails | tried once more a minute later, then set aside as "could not send" | `MAX_FAILS` |
| Failures in a row | 3 pause the phone until Resume in the Office | `PAUSE_AFTER` |

Order: the oldest queued list first, then in the order the people were queued.
A message sent by hand in the Office (💬 / Mark sent) is taken off the queue,
so the phone never sends it twice. Stop in the Office takes the whole list's
queue off at once.

## The address

`https://us-central1-mathgen--app.cloudfunctions.net/waSender`

| Request | Answer |
| --- | --- |
| `?k=KEY&a=next` | `{ok, action:'send', list, item, name, phone, url, pkg, again, waiting, sentToday, cap}` or `{ok, action:'wait', seconds, reason, …}` (reason: paused, empty, before-hours, after-hours, daily-cap, pacing) |
| `?k=KEY&a=done&list=L&item=I&ok=1` | `{ok, result:'sent'}` |
| `?k=KEY&a=done&list=L&item=I&ok=0&error=words` | `{ok, result:'retry' \| 'failed'}` |
| `?k=KEY&a=ping` | `{ok, version, waiting, sentToday, cap, paused}` |

Any error answers `{ok:false, code, error, action:'wait', seconds:120}`, so a
phone that only follows `action` and `seconds` is always safe. A wrong key is
HTTP 403 with `code:'bad-key'`.

The key is made in the Office (📲 WhatsApp → Sender phone → Make the phone's
link). The Office shows the full link once; only its sha256 hash is kept in
`officeSettings/waSender`. Making a new link stops the old one at once.

## Setting up the phone

1. **WhatsApp Business as a linked device.** On the spare Android phone install
   WhatsApp Business. On its first screen, instead of entering a number, open
   ⋮ → **Link as companion device**. On the centre's phone (90223314):
   WhatsApp Business → ⋮ → **Linked devices** → **Link a device**, and scan the
   QR code on the spare phone. The spare phone now sends as 90223314.
2. **Automate.** Install *Automate* by LlamaLab from the Play Store. Allow
   Accessibility when it asks (needed to press Send) and "Display over other apps".
3. **The flow.** In Automate, ＋ new flow. Make a variable `LINK` holding the
   link copied from the Office, then these blocks (the block names are
   Automate's own):

   | # | Block | Settings | Exits |
   | --- | --- | --- | --- |
   | 1 | Flow beginning | | → 2 |
   | 2 | Variable set | Variable `LINK`, Value = the link from the Office (in quotes) | → 3 |
   | 3 | HTTP request | Request URL `LINK ++ "&a=next"`, Method GET, Save response: **Response content** into `r` | OK → 4, Fail → 12 |
   | 4 | Variable set | Variable `j`, Value `jsonDecode(r)` | → 5 |
   | 5 | Expression true? | `j["action"] = "send"` | Yes → 6, No → 11 |
   | 6 | Content view | Content URI `j["url"]`, Package `j["pkg"]` | → 7 |
   | 7 | Delay | 4 seconds | → 8 |
   | 8 | Interact | Action **Click**, then tap *Record interaction* once in a real WhatsApp Business chat and tap the green Send arrow (it saves the button as `com.whatsapp.w4b:id/send`) | OK → 9, Fail → 10 |
   | 9 | HTTP request | `LINK ++ "&a=done&list=" ++ j["list"] ++ "&item=" ++ j["item"] ++ "&ok=1"` | → 13 |
   | 10 | HTTP request | `LINK ++ "&a=done&list=" ++ j["list"] ++ "&item=" ++ j["item"] ++ "&ok=0&error=Send%20button%20not%20found"` | → 13 |
   | 11 | Delay | Duration `j["seconds"]` seconds | → 3 |
   | 12 | Delay | 120 seconds (no internet) | → 3 |
   | 13 | Delay | 3 seconds, then **Interact → Back** (or *App start* of Automate) to leave the chat | → 3 |

   Start the flow. It runs for ever: it asks, sends or waits, and asks again.
4. **Keep it awake.** No screen lock. Settings → About phone → tap Build number
   7 times → Developer options → **Stay awake** (screen on while charging).
   Settings → Apps → Automate → Battery → **Unrestricted**. Leave it on the
   charger with Wi-Fi.
5. **Test.** In the Office make a list, ＋ Someone not in Families with your own
   number only, and press **🤖 Send the N automatically** and then **🤖 Yes, queue them**. Within a few
   minutes your phone should get it, and the Office row turns
   "🤖 Sent by the sender phone". The Sender phone card shows
   "Phone online" whenever the phone has checked in in the last 7 minutes.

## Deploy

`.github/workflows/deploy-wasender.yml` ("Deploy WhatsApp sender phone") runs
on every push to main that touches this folder: it runs the tests, deploys only
`functions:polymath-wasender:waSender` to mathgen--app with the
`FIREBASE_SERVICE_ACCOUNT` secret, and then proves the live address refuses a
wrong key. No Firestore rules change (Admin SDK, `officeSettings` only) and no
scheduled functions (the deploy account cannot create Cloud Scheduler jobs).
Phone setup guide for Zhi Kai: https://claude.ai/artifact/Lsv9wGUqSNUh5sGMPTDcZQ
