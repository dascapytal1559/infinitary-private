import SwiftUI
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The captain's ask that an urgent card and Attention stop looking alike (INF-962's approved plan): on the phone, as on
/// the computer, only the card the first mate marked is red, and Attention is amber on a card's head and on its
/// conversation tile.
@MainActor final class PhoneCardKindColorTests: XCTestCase {
    func testOnlyAnUrgentCardIsRedAndAttentionIsAmber() throws {
        XCTAssertEqual(try inks(head(author: "firstmate", urgent: true)), ["danger"])
        XCTAssertEqual(try inks(head(author: "host", urgent: false)), ["warning"])
        XCTAssertEqual(try inks(PhoneConversationTile(id: "card-sign-in", title: "", presentation: "attention", taskKey: nil) { _ in }),
                       ["warning"])
    }

    /// The captain, on his iPhone, about the app's card that a change merged on its own: "This shouldnt be attention."
    /// A card with nothing to choose is a note whoever wrote it, as on the computer (`cardPresentation`).
    func testAnAppCardWithNothingToChooseReadsAsANote() throws {
        let app = try head(author: "host", urgent: false, asks: false)
        XCTAssertEqual(try inks(app), ["note"])
        XCTAssertTrue(try pixels(app) == pixels(head(author: "firstmate", urgent: false, asks: false)),
                      "the app's note does not read as the first mate's does")
    }

    /// The captain's ask (INF-1051): Attention "only when work is stopped until you act … Other app requests read
    /// Decision", as the computer marks them (`workGoesOn`; `cardLabel`).
    func testAnAppRequestReadsAsADecisionWhileWorkGoesOn() throws {
        let request = try head(author: "host", urgent: false, workGoesOn: true)
        XCTAssertEqual(try inks(request), ["accent"])
        XCTAssertTrue(try pixels(request) == pixels(head(author: "crewmate", urgent: false)),
                      "the app's request does not read as a crewmate's decision does")
    }

    /// The kind chip a card's head draws.
    private func head(author: String, urgent: Bool, asks: Bool = true, workGoesOn: Bool = false) throws -> some View {
        var fields: [String: PhoneJSON] = [
            "id": .string("card-kind-\(author)"), "title": .string("The price service is down"), "author": .string(author),
            "body": .string("<p>It stopped at noon.</p>"),
            "actions": .array(asks ? [.object(["id": .string("restart"), "label": .string("Restart it")])] : []),
        ]
        if urgent { fields["priorityCard"] = .bool(true) }
        if workGoesOn { fields["workGoesOn"] = .bool(true) }
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "kind", deviceID: "kind", name: "Mac"),
                                      phone: try PhoneIdentity.loadOrCreate())
        return PhoneCardPane(card: try PhoneCard(.object(fields)), session: session, bodies: nil, fill: .null,
                             reply: .constant(""), notes: .constant([]), photos: .constant([]),
                             onSeen: {}, onRead: {}, onHide: {}, onSent: {}, shown: false, visible: false, replyLeaves: false,
                             row: PhoneCardRow(), onTask: { _ in }, onCrewmate: { _, _ in }, onDraft: { _ in }, side: .constant(PhoneCardSide())).kind
    }

    /// Which of the kinds' inks a view draws in Dark, where `warningWords` is the warning color itself.
    private func inks(_ view: some View) throws -> [String] {
        let bytes = try pixels(view)
        let palette = PhonePalette.dark
        return [("danger", palette.danger), ("warning", palette.warning), ("accent", palette.accent), ("note", palette.secondary)].filter { _, ink in
            var red = CGFloat(0), green = red, blue = red
            ink.getRed(&red, green: &green, blue: &blue, alpha: nil)
            let wanted = [red, green, blue].map { Int(($0 * 255).rounded()) }
            // A letter's own strokes at three times its size hold hundreds of whole pixels; antialiasing makes the rest.
            return stride(from: 0, to: bytes.count, by: 4).filter { at in (0..<3).allSatisfy { abs(Int(bytes[at + $0]) - wanted[$0]) <= 8 } }.count > 20
        }.map(\.0)
    }

    private func pixels(_ view: some View) throws -> [UInt8] {
        let renderer = ImageRenderer(content: view.frame(width: 240, height: 60).background(Color.black).environment(\.colorScheme, .dark))
        renderer.scale = 3
        let image = try XCTUnwrap(renderer.cgImage)
        let width = image.width, height = image.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let context = try XCTUnwrap(CGContext(data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                              space: try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return bytes
    }
}
