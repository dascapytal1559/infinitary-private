import Foundation

// The fork's own reads, apart from the session so upstream's file stays inside the size limit.
extension ReadOnlySession {
    /// What the welcome's `changes` say the computer offers of the fork's own features.
    func takeForkChanges(_ homeChanges: [String]) {
        homeUsesSavedReset = homeChanges.contains(PhoneContract.useSavedReset)
        homeProgramUpdates = homeChanges.contains(PhoneContract.programUpdates)
        if !homeProgramUpdates { programUpdates = nil }
        homeSendsGuess = homeChanges.contains(PhoneContract.advocateGuess)
        if !homeSendsGuess { advocateGuess = nil }
    }

    /// INF-623: `programUpdates` is the computer's last answer about the programs the crew runs and their updates
    /// (docs/ios.md, "Updating the programs the crew runs").
    public func readProgramUpdates() async throws {
        guard homeProgramUpdates else { return }
        programUpdates = try await request(.programUpdates, as: PhoneProgramUpdates.self)
    }

    /// Update for every program offered on every computer that can take it; the answer is the list with their steps.
    public func updatePrograms() async throws {
        guard homeProgramUpdates, let asked = programUpdates?.request else { throw PhoneError.unavailable }
        programUpdates = try await request(.programUpdatesUpdate, args: [asked], as: PhoneProgramUpdates.self)
    }
}
