import Foundation

public struct PhonePanelCardIds: Equatable, Sendable {
    public var stack: [String]
    public var new: [String]
    public var putAside: [String]

    public init(stack: [String], new: [String], putAside: [String]) { self.stack = stack; self.new = new; self.putAside = putAside }
}

extension ReadOnlySession {
    /// INF-4794: a card push's tap opens that card on Home, as the in-app pill's tap does: from the stack, or from Past
    /// once it left the stage. Before the cards are read it waits for In reach.
    public func openCard(_ id: String) {
        switch Self.pushOpening(id, contact: contact, stack: cards.map(\.id)) {
        case .onReach: openOnReach = id
        case .stack: pushOpens += 1; showCardID = id
        case .past: pushOpens += 1; Task { try? await self.readPast(id); self.showCardID = id }
        }
    }

    /// Where a card push's tap finds its card: after In reach, since the cards are not read before; on the stack;
    /// or in Past once it left the stage.
    public enum PushOpening: Equatable { case onReach, stack, past }

    nonisolated public static func pushOpening(_ id: String, contact: String, stack: [String]) -> PushOpening {
        guard contact == "in-reach" else { return .onReach }
        return stack.contains(id) ? .stack : .past
    }

    /// Brings a card held off the stack forward (`PhoneCard.comesForward`): the computer puts it on the stack on every
    /// screen and turns Home to it (`open_card_shown`), as a window's bring forward does.
    public func bringForward(_ id: String) async throws {
        let result = try await ask(.show, [.string(id)])
        if let refusal = result["refusal"].text { throw PhoneRequestError(refusal) }
    }

    public func readPast(_ id: String) async throws {
        let result = try await ask(.past, [.string(id)])
        guard result != .null else { return }
        let card = try PhoneCard(result, home: mac.name)
        pastCards.removeAll { $0.id == id }; pastCards.insert(card, at: 0)
    }

    /// Updated homes own every current-update mark; the set is only the older-home fallback.
    public func hasSeen(_ card: PhoneCard) -> Bool {
        sharedCardSeen ? card.currentUpdateSeen : seenCards.contains(card.offerID ?? card.id)
    }

    /// The card ids a panel's view lists (`view.stackCardIds`, `view.newCardIds`, `view.putAsideCardIds`): Home's stack,
    /// its unseen cards, and the cards put aside.
    public var panelCardIds: PhonePanelCardIds {
        PhonePanelCardIds(stack: stack.map(\.id),
                          new: stack.filter { !hasSeen($0) }.map(\.id),
                          putAside: cards.filter { $0.minimized && ($0.awaiting == nil || $0.sentBackAt != nil) }.map(\.id))
    }

    /// Called only after the current pane drew in an active, visible, connected scene.
    public func markSeen(_ card: PhoneCard) {
        guard contact == "in-reach", let current = cards.first(where: { $0.id == card.id }),
              current.lifecycleID == card.lifecycleID, current.offerID == card.offerID,
              current.currentUpdateID == card.currentUpdateID else { return }
        if !sharedCardSeen { seenCards.insert(card.offerID ?? card.id) }
        if notice?.cardID == card.id { notice = nil }
        let currentGeneration = generation
        Task {
            guard currentGeneration == generation, contact == "in-reach",
                  let newest = cards.first(where: { $0.id == card.id }),
                  newest.lifecycleID == card.lifecycleID, newest.currentUpdateID == card.currentUpdateID else { return }
            if sharedCardSeen {
                guard let lifecycle = card.lifecycleID, let update = card.currentUpdateID else { return }
                await sendSighting(OwedSighting(card: card.id, lifecycle: lifecycle, update: update))
            } else if let offer = card.offerID {
                _ = try? await ask(.seen, [.string(card.id), .string(offer)])
            }
        }
    }

    /// INF-4541: the sighting reads at once, so N new walks on before the home's mark comes back; one the home did not
    /// take leaves the card new and is owed until the computer is back in reach.
    private func sendSighting(_ sighting: OwedSighting) async {
        let newest = cards.first { $0.id == sighting.card }
        let seen = newest?.currentUpdateSeen == true
            ? nil : ledger.add(.seen(card: sighting.card, lifecycle: sighting.lifecycle, update: sighting.update))
        if seen != nil { refold() }
        do {
            _ = try await ask(.seenUpdate, [.string(sighting.card), .string(sighting.lifecycle), .string(sighting.update)])
            owedSightings.remove(sighting)
            if let seen { accept(seen) }
        } catch {
            owedSightings.insert(sighting)
            if let seen, ledger.drop(seen) != nil { refold() }
        }
    }

    /// A sighting owed for an update the card no longer shows, or one the computer has marked since, is let go.
    func sendOwedSightings() {
        let owed = owedSightings
        owedSightings = []
        for sighting in owed {
            guard let card = cards.first(where: { $0.id == sighting.card }), card.lifecycleID == sighting.lifecycle,
                  card.currentUpdateID == sighting.update, !card.currentUpdateSeen else { continue }
            Task { await sendSighting(sighting) }
        }
    }

    /// The newest message of the card's thread read on any device, or nil from a home that keeps no such mark.
    public func threadReadThrough(_ card: String) -> Int? {
        thread(card)?["readThrough"].numeric.map(Int.init)
    }

    /// Called only while the thread shows with the app in front: its new lines read as read at once here, and on every
    /// other device once the home has it.
    public func markThreadRead(_ card: String, through message: Int) {
        guard let known = threadReadThrough(card), message > known else { return }
        threadReads[card] = message
        refold()
        if contact == "in-reach" { sendThreadRead(card, through: message) }
    }

    private func sendThreadRead(_ card: String, through message: Int) {
        Task { _ = try? await ask(.threadRead, [.string(card), .number(Double(message))]) }
    }

    /// A read made out of reach, or whose answer was lost, goes again; the home only moves its mark forward, so a second
    /// one changes nothing.
    func sendOwedThreadReads() {
        for (card, message) in threadReads {
            guard let home = syncedThreads[card]?["readThrough"].numeric, Int(home) < message else { continue }
            sendThreadRead(card, through: message)
        }
    }

    func observeCards(_ snapshot: [PhoneCard]) {
        cardSides.opened(snapshot)
        let live = snapshot.filter { $0.awaiting == nil || $0.sentBackAt != nil }
        let news = live.filter { !$0.minimized && primed && (notified[$0.id] == nil || (notified[$0.id] == true && $0.awaiting == nil)) }
        // A card that waited on its author after the captain's reply returns as a reply: one the stage
        // kept while it waited, or one that left the stage and was awaiting the answer.
        let reply = news.last.map { notified[$0.id] == true || awaited.contains($0.id) } ?? false
        notified = Dictionary(uniqueKeysWithValues: live.map { ($0.id, $0.awaiting != nil) })
        awaited = Set(snapshot.filter { $0.awaiting == "answer" || ($0.awaiting != nil && awaited.contains($0.id)) }.map(\.id))
        primed = true
        // The computer's Notifications switch covers only computers; this notice follows the phone alone.
        guard let newest = news.last, contact == "in-reach" else { return }
        if (sharedCardSeen || !reply) && hasSeen(newest) { return }
        notice = PhoneNotice(cardID: newest.id, title: newest.title, reply: reply)
    }
}
