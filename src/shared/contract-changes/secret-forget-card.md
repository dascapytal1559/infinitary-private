The secret request's `forget` may carry `asked`, the version and revision of the secret a card already asked about.
With it, the home forgets that exact secret at once, or nothing when it changed since; without it, the home asks on the secret's row as before.
A card button's `change-setting` operation may name one more action, `secret-forget`, on the card the first mate raises when the captain asks to remove a saved secret.
No view sends `asked` itself: the home adds it at the press on its own card.
A view that lists `setting-press` draws the button and sends it as any card choice, and a view without that change is sent the card with Not now alone.
