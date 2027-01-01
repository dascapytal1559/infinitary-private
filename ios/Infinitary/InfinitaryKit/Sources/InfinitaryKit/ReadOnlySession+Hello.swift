extension ReadOnlySession {
    /// The contract changes the hello lists: what this phone reads and draws beyond its home's own version.
    static let helloChanges: [String] = [
        PhoneContract.frameParts, PhoneContract.cardAnnotations, PhoneGoogleWords.signInReturn, PhoneGoogleWords.accounts, PhoneGoogleWords.chat, PhoneContract.secretsAsk, PhoneContract.secretsBring,
        PhoneContract.administratorStep,
        PhoneContract.cardAnswerSkipped, PhoneContract.cardDrafts, PhoneContract.endedCardDrafts, PhoneContract.broughtOverPicks, PhoneContract.reviewModelMenu, PhoneContract.settingsCurrent,
        PhoneContract.choiceAttachments, PhoneContract.cardAnsweredByCrewmate, PhoneContract.catchUpShown,
        PhoneContract.removalNotice,
        PhoneContract.crewGrouping, PhoneContract.crewGroupingNone, PhoneContract.themeLooks, PhoneContract.automationSeveralTimes, PhoneContract.sentPictures,
        PhoneContract.sentFiles, PhoneContract.planStepsInBody, PhoneContract.projectFileRules,
        PhoneContract.integrationUseOn, PhoneContract.automationEventFact,
        PhoneContract.cardLabelFacts,
        PhoneContract.automationStartsTask,
        PhoneContract.automationStartTaskCap,
        PhoneContract.pastCardFiles, PhoneContract.bringBackNote, PhoneContract.crewmateTranscriptTails,
        PhoneContract.homeMoveReachPhone,
        PhoneContract.liveVoiceSources, PhoneContract.callVoiceMoves, PhoneContract.callVoiceHeldPresses, PhoneContract.callHoldChange,
        PhoneContract.callVoiceCardIds, PhoneContract.callVoiceSections,
        PhoneContract.callBetweenParts, PhoneContract.cardsDelta, PhoneContract.callTurns, PhoneContract.browserDialogs, PhoneContract.callEndLimited,
        PhoneContract.advocateGuess, PhoneContract.cardLevelFront
    ]
}
