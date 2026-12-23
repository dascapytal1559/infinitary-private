# Pushing cards to a phone straight from the computer

The channels `inf:devices:push-key`, `inf:devices:push-key:set` and `inf:devices:push-key:remove` read, keep and forget a push key the person keeps on that computer; its value is never returned.
While it keeps that key, the computer posts each card push and withdrawal for the fork's own iPhone app straight to Apple's push service, signed with that key (docs/phone-push.md, "Direct pushes").
The phone hands an ordinary `inf:devices:push` registration, with a grant it made itself in the relay's shape, and the computer keeps it as it keeps any phone's.
The key sits in Secrets under the new consumer `phone-push`, so a computer without this change lists it as an unknown consumer and keeps the entry hidden.
A computer without this change does not list `phone-push-direct`, so a direct phone hands it no registration and says that computer needs an update.
A computer built while this change named a second registration shape, `{direct: true, token, environment, key}`, keeps a new phone's registration but posts it to the relay, which refuses the phone's own grant, so it pushes that phone nothing until it updates.
