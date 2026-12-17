# Pushing cards to a phone straight from the computer

A phone's registration for `inf:devices:push` may be the new shape `{direct: true, token, environment, key, withdrawals?}`, with no `grant`.
It asks the computer to post each card push and withdrawal itself to Apple's push service, signed with a push key the person keeps on that computer (docs/phone-push.md, "Direct pushes").
The computer keeps such a registration in `devices/push-direct.json`, beside `devices/pushes.json`, which keeps the shape an older app reads.
A computer answers `{kept: false}` to a direct registration while it holds no push key, and the phone never asks the relay on its behalf.
The channels `inf:devices:push-key`, `inf:devices:push-key:set` and `inf:devices:push-key:remove` read, keep and forget that key; its value is never returned.
The key sits in Secrets under the new consumer `phone-push`, so a computer without this change lists it as an unknown consumer and keeps the entry hidden.
A computer without this change does not list `phone-push-direct`, so a direct phone hands it no registration and says that computer needs an update.
