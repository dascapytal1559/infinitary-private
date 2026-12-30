import Foundation

/// What the phone asks of its computer's own update (docs/ios.md, "Updating the computer").
extension ReadOnlySession {
    public func readHomeUpdate() async throws {
        guard homeUpdates else { return }
        keepHomeUpdate(try await request(.homeUpdate, as: PhoneHomeUpdate.self))
    }

    /// Keeps an answer; one whose release source answered since ends what a failed check said.
    private func keepHomeUpdate(_ next: PhoneHomeUpdate) {
        if PhoneHomeUpdate.answered(next, since: homeUpdate?.checkedAt) { homeUpdateCheckFailed = false }
        homeUpdate = next
    }

    /// Check for updates: the computer reads its release source now. A check whose answer is no newer than the one
    /// before, or that is not answered, failed, and the version known before stays offered.
    public func checkHomeUpdate() async {
        guard homeUpdateChecks, !homeUpdateChecking else { return }
        let before = homeUpdate?.checkedAt
        homeUpdateChecking = true
        homeUpdateCheckFailed = false
        if let answer = try? await request(.homeUpdateCheck, as: PhoneHomeUpdate.self) { homeUpdate = answer }
        homeUpdateChecking = false
        homeUpdateCheckFailed = !PhoneHomeUpdate.answered(homeUpdate, since: before)
    }

    /// Update: the computer saves its crew's work and installs the offered version, as its own Version row does.
    public func installHomeUpdate() async throws {
        guard homeUpdates else { throw PhoneError.unavailable }
        homeUpdate = try await request(.homeUpdateInstall, as: PhoneHomeUpdate.self)
    }

    /// What one press of Restart to latest would cover, for the person to confirm; it changes nothing on the computer.
    public func offerHomeRestart() async throws -> PhoneRestartToLatest.Offer {
        guard homeRestarts else { throw PhoneError.unavailable }
        let answer = try await request(.homeRestartOffer, as: PhoneRestartToLatest.OfferAnswer.self)
        homeUpdate = answer.home
        guard let offer = answer.offer else { throw PhoneError.refused(answer.problem ?? PhoneMessages.viewHomeRestartExpired()) }
        return offer
    }

    /// The person's one confirmation. A lost answer is settled by what the computer then says it runs: the offer's own
    /// restart is this confirmation taken, and it is never sent a second time by itself.
    public func confirmHomeRestart(_ offer: PhoneRestartToLatest.Offer) async throws {
        guard homeRestarts else { throw PhoneError.unavailable }
        do {
            let answer = try await request(.homeRestart, args: [offer.asked], as: PhoneRestartToLatest.Answer.self)
            homeUpdate = answer.home
            if !answer.started { throw PhoneError.refused(answer.problem ?? PhoneMessages.viewHomeRestartExpired()) }
        } catch PhoneError.unconfirmed {
            try? await readHomeUpdate()
            if homeUpdate?.restart?.run?.id != offer.id { throw PhoneError.unconfirmed }
        }
    }

    /// Update later: the computer keeps its version, as its own update notice's button does.
    public func laterHomeUpdate() async throws {
        guard homeUpdates else { throw PhoneError.unavailable }
        homeUpdate = try await request(.homeUpdateLater, as: PhoneHomeUpdate.self)
    }
}
