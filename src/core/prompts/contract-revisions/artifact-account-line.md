# Saving the Claude artifact account

Claude artifacts publish from one saved Claude account, and once that account was removed every Artifact call was refused with no way in the app to save another, though the feature's own rule let the first mate change it on the captain's word.
`app_change` now has the own-words `account-artifact` line: it saves one of this computer's Claude accounts, by id, as the one that publishes Claude artifacts, only on the captain's typed words, and its state marks the saved account `artifactAccount`.
The line's one home is its catalog entry (`ACTIONS["account-artifact"]`); the own-words list in the tool's description names it.
A crewmate refused because the saved account is removed is told to say so in its report, so the first mate hears it and can ask the captain.
