import Foundation
import Testing
@testable import InfinitaryKit

/// INF-1560, the captain: "for each card to remember which view i was on last: card or thread. when that card comes back,
/// i want it to be the same view". Each new store over the same preferences is the app opened again after iOS closed it.
@MainActor struct PhoneCardSidesTests {
    private func withPreferences(_ run: (UserDefaults) throws -> Void) rethrows {
        let suite = "PhoneCardSidesTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        try run(defaults)
    }

    private func card(_ id: String, opening: String = "opening-1", _ more: [String: PhoneJSON] = [:]) -> PhoneCard {
        let fields: [String: PhoneJSON] = ["id": .string(id), "lifecycleId": .string(opening), "title": .string("Which fix goes first?")]
        return PhoneCard(trusted: .object(fields.merging(more) { $1 }))
    }

    @Test func aCardComesBackOnTheSideItWasLeftOnAfterTheAppClosed() {
        withPreferences { defaults in
            let before = PhoneCardSides(computer: "studio", in: defaults)
            before.opened([card("read"), card("chat"), card("turned-back")])
            before.side("chat").faceDrew(card("chat", ["offerId": .string("version-1")]))
            before.side("chat").turned = true
            before.side("turned-back").turned = true
            before.side("turned-back").turned = false

            let after = PhoneCardSides(computer: "studio", in: defaults)
            // Home draws before the computer's first list, which must not lose what was saved.
            after.leave(except: [])
            after.opened([card("read"), card("chat"), card("turned-back"), card("new")])
            #expect(after.side("chat").turned)
            #expect(!after.side("chat").faceChanged(card("chat", ["offerId": .string("version-1")])))
            #expect(after.side("chat").faceChanged(card("chat", ["offerId": .string("version-2")])), "A revision that came meanwhile would go unmarked")
            #expect(!after.side("turned-back").turned)
            #expect(!after.side("read").turned)
            #expect(!after.side("new").turned)
        }
    }

    /// A card with no offer is told apart by its body, which can hold anything the crew wrote.
    @Test func aCardWithNoOfferMarksARevisionAndSavesNoneOfItsWords() throws {
        try withPreferences { defaults in
            let words = "The release waits for the signed build. "
            let first = card("chat", ["body": .string(String(repeating: words, count: 400))])
            let before = PhoneCardSides(computer: "studio", in: defaults)
            before.opened([first])
            before.side("chat").faceDrew(first)
            before.side("chat").turned = true

            let saved = try #require(defaults.data(forKey: "card-sides-studio"))
            #expect(!String(decoding: saved, as: UTF8.self).contains("signed build"))
            #expect(saved.count < 200, "What is saved grows with the card's words")
            let after = PhoneCardSides(computer: "studio", in: defaults).side("chat")
            #expect(!after.faceChanged(first))
            #expect(after.faceChanged(card("chat", ["body": .string(words)])))
        }
    }

    /// Past shows a closed card, whose thread can be read while another opening of it arrives.
    @Test func aClosedCardsThreadReadInPastIsNotTheNextOpenings() {
        withPreferences { defaults in
            let sides = PhoneCardSides(computer: "studio", in: defaults)
            sides.opened([card("other")])
            sides.side("plan").turned = true
            sides.opened([card("other"), card("plan", opening: "opening-2")])
            #expect(!sides.side("plan").turned)
            #expect(!PhoneCardSides(computer: "studio", in: defaults).side("plan").turned)
        }
    }

    @Test func aCardOffTheStackKeepsItsSideUntilItCloses() {
        withPreferences { defaults in
            let sides = PhoneCardSides(computer: "studio", in: defaults)
            sides.opened([card("aside"), card("asked")])
            sides.side("aside").turned = true
            sides.side("asked").turned = true

            sides.opened([card("aside", ["minimized": .bool(true)]), card("asked", ["awaiting": .string("answer")])])
            sides.leave(except: [])
            #expect(sides.side("aside").turned)
            #expect(sides.side("asked").turned)

            sides.opened([card("asked")])
            sides.opened([card("aside"), card("asked")])
            #expect(!sides.side("aside").turned, "A closed card raised again came back on its old thread")
            #expect(!PhoneCardSides(computer: "studio", in: defaults).side("aside").turned)
        }
    }

    @Test func aCardRaisedAgainWhileThePhoneWasAwayStartsOnItsFace() {
        withPreferences { defaults in
            let before = PhoneCardSides(computer: "studio", in: defaults)
            before.opened([card("plan")])
            before.side("plan").turned = true

            let after = PhoneCardSides(computer: "studio", in: defaults)
            after.opened([card("plan", opening: "opening-2")])
            #expect(!after.side("plan").turned)
        }
    }

    @Test func eachComputerKeepsItsOwnAndNothingPilesUp() {
        withPreferences { defaults in
            let kept = { defaults.dictionaryRepresentation().keys.filter { $0.hasPrefix("card-sides-") }.sorted() }
            let studio = PhoneCardSides(computer: "studio", in: defaults), mini = PhoneCardSides(computer: "mini", in: defaults)
            studio.opened([card("plan")]); mini.opened([card("plan")])
            studio.side("plan").turned = true
            #expect(!PhoneCardSides(computer: "mini", in: defaults).side("plan").turned)
            mini.side("plan").turned = true
            #expect(kept() == ["card-sides-mini", "card-sides-studio"])

            studio.opened([])
            #expect(kept() == ["card-sides-mini"], "A closed card's side stayed on the phone")
            studio.opened([card("plan")])
            studio.side("plan").turned = true
            // The phone keeps the studio alone: the mini was forgotten, or its record was too damaged to read.
            PhoneCardSides.keep(only: ["studio"], in: defaults)
            #expect(kept() == ["card-sides-studio"])
            #expect(PhoneCardSides(computer: "studio", in: defaults).side("plan").turned)
        }
    }

    @Test func theComputersListClosesACardsSide() {
        let session = ReadOnlySession.sample()
        session.observeCards([card("plan")])
        session.cardSides.side("plan").turned = true
        session.observeCards([card("plan", ["minimized": .bool(true)])])
        #expect(session.cardSides.side("plan").turned)
        session.observeCards([])
        #expect(!session.cardSides.side("plan").turned)
    }

    /// docs/ios.md, "The sample": opening it again starts over.
    @Test func theSampleOpensEachCardOnItsFaceEveryTime() {
        let first = ReadOnlySession.sample()
        first.observeCards([card("plan")])
        first.cardSides.side("plan").turned = true
        let again = ReadOnlySession.sample()
        #expect(!again.cardSides.side("plan").turned)
        again.observeCards([card("plan")])
        #expect(!again.cardSides.side("plan").turned)
    }
}
