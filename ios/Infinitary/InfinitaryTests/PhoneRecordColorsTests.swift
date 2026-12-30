import SwiftUI
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// INF-1395's approved plan, part record-one-color: inside a task record a state has one color, the task mark's own, in
/// the head's pill, on the Crewmate tab's line and on its Timeline lane. Waiting on you was the accent in the pill and
/// the warning color in the other two; Working was the reverse on the Timeline.
@MainActor final class PhoneRecordColorsTests: XCTestCase {
    func testWorkingAndWaitingOnYouEachHaveOneColor() throws {
        let states: [(name: String, lane: String, row: [String: Any])] = [
            ("working", "working", ["activity": "running", "workPosture": ["state": "active", "reason": "turn"]]),
            ("waiting", "waiting-on-you", ["activity": "idle", "waitingCardId": "which-datum", "flags": ["blocked": false, "held": false, "needsYou": true, "ready": true]]),
        ]
        for (name, lane, row) in states {
            let task = try task(row)
            let status = PhoneRecord.status(task, now: Date().timeIntervalSince1970 * 1000)
            XCTAssertEqual(status.mark, name)
            let pill = try inks(drawn(PhoneTaskMark(status: status)))
            XCTAssertEqual(pill, [name == "working" ? "warning" : "accent"], "the pill's mark for \(name)")
            XCTAssertEqual(try inks(crewLineMark(task)), pill, "the Crewmate tab's mark for \(name)")
            XCTAssertEqual(try inks(bar(lane)), pill, "the Timeline's \(lane) lane")
        }
    }

    /// The same plan: Checks and Review are work, so they take Working's color, hatched to stay apart from it.
    func testChecksAndReviewAreWorkingsColorHatched() throws {
        let solid = try count(PhonePalette.dark.warning, in: bar("working"))
        for lane in ["checks", "review"] {
            let picture = try bar(lane)
            XCTAssertEqual(try inks(picture), ["warning"], "\(lane)'s color")
            let share = Double(try count(PhonePalette.dark.warning, in: picture)) / Double(solid)
            XCTAssertTrue((0.25...0.75).contains(share), "\(lane) covers \(share) of the track Working fills")
        }
    }

    /// The left edge of the Crewmate tab's foot, as wide as the line's mark and short of its word.
    private func crewLineMark(_ task: PhoneTask) throws -> CGImage {
        let window = try record(task, tab: "crewmate")
        defer { window.isHidden = true; window.rootViewController = nil }
        let picture = window.picture()
        let height = window.bounds.height
        return try XCTUnwrap(picture.image.cgImage?.cropping(to: CGRect(
            x: 0, y: height / 2 * picture.scale, width: 30 * picture.scale, height: height / 2 * picture.scale)))
    }

    private func bar(_ lane: String) throws -> CGImage {
        let time = try XCTUnwrap(PhoneTaskTime(.object([
            "from": .number(0), "to": .number(3_600_000), "open": .bool(false),
            "lanes": .array([.object(["lane": .string(lane), "totalMs": .number(3_600_000),
                                      "spans": .array([.object(["from": .number(0), "to": .number(3_600_000)])])])]),
        ])))
        return try drawn(PhoneTaskTimelineView(time: time).font(PhoneFont.body).frame(width: 360))
    }

    /// The record on `tab`, in a window as wide as an iPhone, for a computer that has not answered.
    private func record(_ task: PhoneTask, tab: String) throws -> UIWindow {
        let messages = PhoneMessageContext()
        messages.voiceTab = .init(task: task.id, tab: tab)
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "colors", deviceID: "colors", name: "Mac"), phone: try PhoneIdentity.loadOrCreate())
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = UIHostingController(rootView: PhoneTaskRecord(session: session, initial: task, leave: {})
            .environment(messages).font(PhoneFont.body))
        window.makeKeyAndVisible()
        window.layoutIfNeeded()
        // The asked tab is shown by a change SwiftUI makes on its next pass.
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            MainActor.assumeIsolated { messages.recordShown?.tab == tab }
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [shown], timeout: 10), .completed, "the record shows its \(tab) tab")
        return window
    }

    private func task(_ state: [String: Any]) throws -> PhoneTask {
        let now = Date().timeIntervalSince1970 * 1000
        let row: [String: Any] = [
            "id": "harbour", "key": "INF-412", "projectId": "p-inf", "parentId": NSNull(), "kind": "work",
            "title": "Chart the harbour", "status": "active", "createdAt": now - 7_200_000, "startedAt": now - 7_000_000,
            "blockedBy": [], "activityLog": [["id": 1, "at": now - 120_000, "kind": "progress", "text": "Charted the soundings."]],
        ]
        return try JSONDecoder().decode(PhoneTask.self, from: JSONSerialization.data(withJSONObject: row.merging(state) { $1 }))
    }

    private func drawn(_ view: some View) throws -> CGImage {
        let renderer = ImageRenderer(content: view.background(Color(PhonePalette.dark.background)).environment(\.colorScheme, .dark))
        renderer.scale = 3
        return try XCTUnwrap(renderer.cgImage)
    }

    private func inks(_ picture: CGImage) throws -> [String] {
        let palette = PhonePalette.dark
        return try [("danger", palette.danger), ("warning", palette.warning), ("accent", palette.accent)]
            // Antialiasing leaves a few stray matches; the smallest mark's own dot holds some hundred pixels.
            .filter { try count($0.1, in: picture) > 20 }.map(\.0)
    }

    private func count(_ ink: UIColor, in picture: CGImage) throws -> Int {
        var red = CGFloat(0), green = red, blue = red
        ink.getRed(&red, green: &green, blue: &blue, alpha: nil)
        let wanted = [red, green, blue].map { Int(($0 * 255).rounded()) }
        let width = picture.width, height = picture.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let context = try XCTUnwrap(CGContext(data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                              space: try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(picture, in: CGRect(x: 0, y: 0, width: width, height: height))
        return stride(from: 0, to: bytes.count, by: 4).filter { at in (0..<3).allSatisfy { abs(Int(bytes[at + $0]) - wanted[$0]) <= 8 } }.count
    }
}
