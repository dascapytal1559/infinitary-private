# A merge refusal names a direction's answer

INF-963, the captain's "make this autonomous" and "Start the fix now": the app had approved a local merge under one of their directions, its crewmate reworded the card before its turn ended, and the first mate was told that autonomy was off on a project that merges on its own.

The first mate now reads why a merge the app took under a direction stopped: the direction no longer approves this version, or the direction leaves this merge to the captain, where the refusal had named the project's setting or a crewmate's ask.
A crewmate's own `asks_first` and a project that asks before merging read as they did.
The words' one home is the merge gate's refusal (`mergeGate`, `src/core/orchestrator/settleRefusals.ts`); the fixed context does not grow.
