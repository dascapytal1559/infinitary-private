import Foundation

// The fork's own reads, apart from the session so upstream's file stays inside the size limit.
extension ReadOnlySession {
    /// What the welcome's `changes` say the computer offers of the fork's own features.
    func takeForkChanges(_ homeChanges: [String]) {
        homeUsesSavedReset = homeChanges.contains(PhoneContract.useSavedReset)
        homeLightsSpotlight = homeChanges.contains(PhoneContract.crewSpotlight)
        if !homeLightsSpotlight { crewSpotlight = "everyone" }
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

    /// Which crew the computer's look keeps in full light (`crew-spotlight`, docs/crew-orbits.md, "Spotlight"):
    /// `everyone`, `working` or `needs-you`. The scene draws the computer's own choice, as heard at the welcome or in a
    /// look push; the phone keeps none of its own, so a computer that does not light its crew this way lights everyone.
    func readCrewSpotlight() {
        guard homeLightsSpotlight, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let value = try? await self?.request(.settingsCurrent, args: [["crew-spotlight"]], as: PhoneJSON.self), let self,
                  self.homeLightsSpotlight, let spotlight = value["crew-spotlight"]["spotlight"].text else { return }
            self.crewSpotlight = spotlight
        }
    }

    /// A computer that lists the spotlight leaves it out of the look while everyone is lit.
    func takeSpotlight(from frame: [String: Any]) {
        guard homeLightsSpotlight, frame["channel"] as? String == "inf:shell:preferences",
              let look = (frame["payload"] as? [String: Any])?["appearance"] as? [String: Any] else { return }
        crewSpotlight = look["crewSpotlight"] as? String ?? "everyone"
    }
}
