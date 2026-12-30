import UIKit
import WebKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// A card's one web view moves from the edge it loads behind into the card that shows it. WebKit draws a loading body that
/// passes through a slot with no size once every ten seconds, so the view waits for a slot that has one.
@MainActor final class PhoneCardSlotTests: XCTestCase {
    func testABodyThatMovesWhileItLoadsStillDrawsAtOnce() async throws {
        var deadline = PhoneWaitDeadline(20)
        var scene: UIWindowScene?
        while scene == nil, !deadline.expired() {
            scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            if scene == nil { try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick)) }
        }
        let window = UIWindow(windowScene: try XCTUnwrap(scene, "The app connected no scene"))
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        defer { window.isHidden = true; window.rootViewController = nil }
        let stage = try XCTUnwrap(window.rootViewController?.view)

        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "slot", deviceID: "slot", name: "Mac"),
                                      phone: try PhoneIdentity.loadOrCreate())
        let host = CardWebHost(card: try PhoneCard(.object([
            "id": .string("card-price-service"), "title": .string("The price service is down"), "author": .string("crewmate"),
            "body": .string("<p>It stopped at noon.</p><p>Restart it, or leave it until the exchange opens?</p>"),
            "actions": .array([.object(["id": .string("restart"), "label": .string("Restart it")])]),
        ])), session: session, fill: .array([]))
        defer { host.close() }
        _ = host.makeView(theme: "light", colorTheme: nil)
        let place = CGRect(x: 20, y: 120, width: 330, height: 48)
        let edge = CardWebSlot(host: host), card = CardWebSlot(host: host)

        // The body's first reading of its answers comes as it starts, before it draws. Its card's slot stands two of the
        // screen's frames before it has a size, as when SwiftUI lays the card out a frame after it made it.
        let started = expectation(description: "The body started")
        started.assertForOverFulfill = false
        var drawnBefore: Bool?
        host.onReading = { _ in
            guard drawnBefore == nil else { return }
            drawnBefore = host.drawn
            host.placed(card)
            stage.addSubview(card)
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(34)) { card.frame = place; started.fulfill() }
        }
        host.placed(edge)
        stage.addSubview(edge)
        edge.frame = place
        await fulfillment(of: [started], timeout: 60)
        XCTAssertEqual(drawnBefore, false, "The body drew before its view moved, so this shows nothing")

        // Under the ten seconds of one frame WebKit holds back.
        var drawing = PhoneWaitDeadline(8)
        while !host.drawn, !drawing.expired() { try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick)) }
        XCTAssertTrue(host.drawn, "The body never said it had drawn in the card that shows it, which keeps it cut off and its buttons off")
        window.layoutIfNeeded()
        XCTAssertTrue(host.placedView?.superview === card, "The card's slot never took the view")
        XCTAssertEqual(host.placedView?.frame, card.bounds)
    }
}
