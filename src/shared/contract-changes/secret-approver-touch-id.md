`inf:secrets:enroll` takes the new optional `needsTouchId: true` in place of `key` or `cannot`, which a Mac asked to approve secret uses sends while it has no Touch ID sensor, so it keeps and offers no key.
The home then answers that Mac's waiting entry in the Secrets view's `phones` with the new optional `needsTouchId: true`, which Settings → Devices shows as a line saying that Mac needs Touch ID.
An older home refuses the field, so such a Mac never approves there and the home's row keeps waiting.
An older view ignores it.
