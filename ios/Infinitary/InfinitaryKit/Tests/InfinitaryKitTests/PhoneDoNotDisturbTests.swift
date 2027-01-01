import Testing
@testable import InfinitaryKit

/// The ask: "if you get a new card it won't show unless it's urgent. Like there's no indicator that new cards have come
/// up", so the row holds the read card alone, and only a Disaster card comes in front of it.
struct PhoneDoNotDisturbTests {
    private func card(_ id: String, _ title: String, level: String? = nil, holdsPlace: Bool = false) throws -> PhoneCard {
        var value: [String: PhoneJSON] = [
            "id": .string(id), "title": .string(title), "author": .string("crewmate"), "body": .string("<p>\(title)</p>"),
            "actions": .array([]),
        ]
        if let level { value["level"] = .string(level) }
        if level == "urgent" { value["priorityCard"] = .bool(true) }
        if holdsPlace { value["holdsPlace"] = .bool(true) }
        return try PhoneCard(.object(value))
    }

    @Test func anOrdinaryCardWaitsUnseenUntilItEnds() throws {
        let trips = try card("trips", "Autumn trips by train")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [trips])
        let backup = try card("backup", "Nightly backup finished", holdsPlace: true)
        let row = [backup, trips]
        let after = try #require(quiet.noting(row, typing: false))
        #expect(after.shown(in: row).map(\.id) == ["trips"])
    }

    @Test func anUrgentCardWaitsAsANormalOneDoes() throws {
        let trips = try card("trips", "Autumn trips by train")
        let contract = try card("contract", "Sign the venue contract", level: "high")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [trips])
        let after = try #require(quiet.noting([contract, trips], typing: false))
        #expect(after.shown(in: [contract, trips]).map(\.id) == ["trips"])
    }

    @Test func aDisasterCardComesForwardAndItsAnswerBringsTheReadCardBack() throws {
        let trips = try card("trips", "Autumn trips by train")
        let shop = try card("shop", "The shop is not taking payments", level: "urgent")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [trips])
        let during = try #require(quiet.noting([shop, trips], typing: false))
        #expect(during.shown(in: [shop, trips]).map(\.id) == ["shop"])
        let answered = try #require(during.noting([trips], typing: false))
        #expect(answered.shown(in: [trips]).map(\.id) == ["trips"])
    }

    @Test func aDisasterCardWaitsForTypingToEnd() throws {
        let trips = try card("trips", "Autumn trips by train")
        let shop = try card("shop", "The shop is not taking payments", level: "urgent")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [trips])
        let typing = try #require(quiet.noting([shop, trips], typing: true))
        #expect(typing.shown(in: [shop, trips]).map(\.id) == ["trips"])
        let sent = try #require(typing.noting([shop, trips], typing: false))
        #expect(sent.shown(in: [shop, trips]).map(\.id) == ["shop"])
    }

    @Test func aDisasterCardAlreadyOnTheRowStaysBehindTheReadCard() throws {
        let trips = try card("trips", "Autumn trips by train")
        let shop = try card("shop", "The shop is not taking payments", level: "urgent")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [shop, trips])
        let after = try #require(quiet.noting([shop, trips], typing: false))
        #expect(after.shown(in: [shop, trips]).map(\.id) == ["trips"])
    }

    @Test func itEndsWithTheReadCardAndEveryHeldCardIsBackAtOnce() throws {
        let trips = try card("trips", "Autumn trips by train")
        let backup = try card("backup", "Nightly backup finished")
        let photos = try card("photos", "Photos sorted by month")
        let quiet = PhoneDoNotDisturb(reading: trips, row: [trips])
        #expect(quiet.shown(in: [backup, photos]).map(\.id) == ["backup", "photos"])
        #expect(quiet.noting([backup, photos], typing: false) == nil)
    }
}
