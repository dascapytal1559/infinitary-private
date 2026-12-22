# Each phone's choice of which cards it is pushed

A phone's registration for `inf:devices:push` may carry the new optional field `cards`, `priority` or `every`: the phone's own notification choice (docs/phone-push.md, "Each phone's choice").
With `priority` the computer pushes that phone only new priority cards and new cards asking to approve a use of a secret; with `every` it pushes every new card and every answered reply; the phone's Off hands null, as before.
The computer keeps the choice in `devices/push-cards.json`, beside `devices/pushes.json`, which keeps the shape an older app reads.
A registration without the field keeps what the phone was pushed before: a direct registration priority cards and secret approvals, any other every card.
A computer without this change does not list it, so a phone sends it no field, since that computer's registration refuses unknown fields, and that phone is pushed what it was before.
