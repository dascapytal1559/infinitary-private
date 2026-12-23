The Secrets view may carry `neverPassword`, whether the first mate's Mac never accepts its password for secret uses, present only on a Mac (`docs/secrets.md`, "Never accept this Mac's password").
`inf:secrets:action` takes `{ kind: "never-password", on }`, which turns that switch on from any window, and off only in that Mac's own window after Touch ID confirms the person.
An older home neither sends nor reads them, so a newer window shows no switch; an older window shows no switch and ignores the field.
