A home's allowance snapshot (`inf:quota`, `QuotaSnapshotView`) carries the optional `accountScores`: where each account on the home and on each computer that runs work stands for the next crewmate, as Settings and the phone's Intelligence page draw it (`src/shared/accountScores.ts`).
Each entry names its account, and its computer unless it is the home's, with the score, whether it is next, why it is held back, the allowance that decides it and the tasks counted against it.
A window or a phone from before it reads the snapshot as it did.
A window or a phone reading an older home gets no `accountScores` and draws no score.
A computer's own snapshot leaves it out, and a panel or card granted `quota.snapshot` is handed none of it (`panelQuotaSnapshot`).
