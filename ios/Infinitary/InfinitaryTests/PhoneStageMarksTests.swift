import SwiftUI
import Vision
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// INF-1395's approved plan, part stage-marks-app: a task's mark is its stage as a shape, and who it is with as a color,
/// with the ring outside the shape only while it waits on the captain. Which task stands where is
/// PhoneTaskFactsTests' to prove; this reads what each stage and color draws.
@MainActor final class PhoneStageMarksTests: XCTestCase {
    nonisolated private static let size: CGFloat = 32, margin: CGFloat = 8, scale: CGFloat = 3

    func testEachStageHasItsOwnShape() throws {
        // The quarters filled clockwise from twelve, and the share of the ring's line that is drawn.
        let shapes: [(stage: String, quarters: [Bool], ring: ClosedRange<Double>)] = [
            ("backlog", [false, false, false, false], 0.35...0.7),
            ("plan", [false, false, false, false], 0.97...1),
            ("start", [true, false, false, false], 0.97...1),
            ("build", [true, true, false, false], 0.97...1),
            ("check", [true, true, true, false], 0.97...1),
            ("shipped", [true, true, true, true], 0.97...1),
        ]
        for shape in shapes {
            let mark = try Picture(PhoneTaskMark(status: status(shape.stage, "rest"), size: Self.size))
            let quarters = [(3.0, -3.0), (3, 3), (-3, 3), (-3, -3)].map { mark.inked(x: $0.0, y: $0.1) }
            XCTAssertEqual(quarters, shape.quarters, "\(shape.stage)'s filled quarters")
            XCTAssertTrue(shape.ring.contains(mark.ring(6.25)), "\(shape.stage) draws \(mark.ring(6.25)) of its ring")
        }
        let cross = try Picture(PhoneTaskMark(status: status("dropped", "rest"), size: Self.size))
        XCTAssertEqual([(4.0, 4.0), (-4, 4), (0, -4), (4, 0)].map { cross.inked(x: $0.0, y: $0.1) }, [true, true, false, false], "a dropped task's cross")
    }

    func testTheColorSaysWhoTheTaskIsWith() throws {
        let palette = PhonePalette.dark
        let colors: [(who: String, stage: String, ink: UIColor, ringed: Bool)] = [
            ("you", "plan", palette.accent, true), ("aside", "check", palette.accent, false), ("crew", "build", palette.warning, false),
            ("rest", "check", palette.secondary, false), ("rest", "backlog", palette.muted, false),
        ]
        for each in colors {
            let mark = try Picture(PhoneTaskMark(status: status(each.stage, each.who), size: Self.size))
            XCTAssertGreaterThan(mark.ring(6.25, in: Ink(each.ink)), 0.35, "\(each.who) at \(each.stage) is drawn in its color")
            XCTAssertEqual(mark.ring(mark.outside) > 0.97, each.ringed, "\(each.who)'s ring")
        }
    }

    /// The plan: "the same in PhoneTaskMark", on every screen that lists the task, from one computer's rows, and the
    /// record's pill names the stage before the status word. The record and the summary read the task again once they
    /// open, and that read carries no card put aside. Each task has come one stage further by then, so its new shape on
    /// the screen says the read is drawn before its color is judged.
    func testTheTasksRowTheSummaryAndTheRecordDrawOneMark() async throws {
        let computer = Rows()
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { computer })
        session.start()
        defer { session.stop() }
        try await until("the board and its cards") { session.contact == "in-reach" && session.board?.tasks.count == Rows.looks.count && session.cards.count == 2 }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        /// The marks of `size` points a screen draws and its words, once a mark stands at `stage` or twenty seconds have
        /// passed. A record is asked for its `tab` once it lists it, since a row that has not begun lists no Crewmate.
        func drawn(_ view: some View, at stage: String? = nil, size: CGFloat = 12, tab: String? = nil) async throws -> (marks: [String], words: String) {
            let context = PhoneMessageContext()
            let window = UIWindow(windowScene: scene)
            window.overrideUserInterfaceStyle = .dark
            window.rootViewController = UIHostingController(rootView: view.font(PhoneFont.body).environment(context))
            window.makeKeyAndVisible()
            defer { window.isHidden = true; window.rootViewController = nil }
            var deadline = PhoneWaitDeadline(20)
            while true {
                let frames = await DisplaySample(ticks: 2).complete(within: 20)
                XCTAssertEqual(frames, .completed)
                if let tab, let record = context.recordShown, record.tab != tab, record.tabs.contains(tab) {
                    context.voiceTab = .init(task: record.task, tab: tab)
                }
                window.layoutIfNeeded()
                let image = try XCTUnwrap(window.picture().image.cgImage)
                let marks = try Picture(image, size: size, scale: window.screen.scale).marks(within: 160)
                let stands = stage.map { stage in marks.contains { $0.hasPrefix("\(stage) ") } } ?? true
                let shows = tab.map { context.recordShown?.tab == $0 } ?? true
                if stands && shows || deadline.expired() {
                    XCTAssertTrue(shows, "The record never showed its \(tab ?? "") tab")
                    return (marks, try words(in: image))
                }
                try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
            }
        }
        let list = try await drawn(NavigationStack { PhoneTasks(session: session) })
        XCTAssertEqual(list.marks.sorted(), Rows.looks.map(\.listed).sorted(), "The Tasks list")
        for (id, _, look, pill, _, _) in Rows.looks {
            let task = try XCTUnwrap(session.board?.tasks.first { $0.id == id })
            let stage = String(look.prefix { $0 != " " })
            for (screen, view, named) in [
                ("summary", AnyView(PhoneCrewSummary(session: session, task: task, tasks: session.board?.tasks ?? [])), nil),
                ("record", AnyView(PhoneTaskRecord(session: session, initial: task, leave: {})), pill),
            ] {
                let seen = try await drawn(view, at: stage)
                XCTAssertEqual(seen.marks, [look], "\(id)'s \(screen)")
                if let named { XCTAssertTrue(seen.words.contains(named), "\(id)'s \(screen) says \(seen.words)") }
            }
            // The Crewmate line under the transcript draws the same mark, at 10 points.
            let line = try await drawn(PhoneTaskRecord(session: session, initial: task, leave: {}), at: stage, size: 10, tab: "crewmate")
            XCTAssertEqual(line.marks, [look], "\(id)'s Crewmate line")
        }
    }

    /// The words a picture shows, line after line and without their marks: a test's own process builds no VoiceOver tree.
    /// The dot between a pill's words is PhoneTaskFactsTests' to prove.
    private func words(in image: CGImage) throws -> String {
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["en-US"]
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
            .split { !$0.isLetter }.joined(separator: " ")
    }

    private func until(_ what: String, _ holds: () -> Bool) async throws {
        var deadline = PhoneWaitDeadline(20)
        while !holds() {
            if deadline.expired() { throw PhoneError.refused("Never saw: \(what)") }
            try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
        }
    }

    private func status(_ stage: String, _ who: String) -> PhoneTaskFacts.Status {
        .init(mark: "idle", word: "Idle", reason: "", stage: stage, who: who, outOfReach: false, wait: nil, since: nil, waitsOn: nil)
    }

    /// A color as a picture's bytes hold it, worked out once: a screen is read a million times over.
    private struct Ink {
        let red: Int, green: Int, blue: Int
        init(_ color: UIColor) {
            var (red, green, blue) = (CGFloat(0), CGFloat(0), CGFloat(0))
            color.getRed(&red, green: &green, blue: &blue, alpha: nil)
            (self.red, self.green, self.blue) = (Int((red * 255).rounded()), Int((green * 255).rounded()), Int((blue * 255).rounded()))
        }
    }

    /// A drawing with a mark in it, read in the mark's own 16-unit box around a point, which is its middle until `marks`
    /// looks for more.
    private struct Picture {
        private let bytes: [UInt8], width: Int, height: Int, unit: Double, density: Double
        /// One point off the shape's edge, half of the line's own 1.25 points further, for a mark of `size` points.
        let outside: Double
        /// Half a point off the shape's edge, which is ground whether or not the ring is there, and a larger mark's own line.
        let gap: Double

        @MainActor init(_ mark: some View) throws {
            let renderer = ImageRenderer(content: mark.padding(margin).background(Color(PhonePalette.dark.background)).environment(\.colorScheme, .dark))
            renderer.scale = scale
            try self.init(XCTUnwrap(renderer.cgImage), size: size, scale: scale)
        }

        init(_ image: CGImage, size: CGFloat, scale: CGFloat) throws {
            let (width, height) = (image.width, image.height)
            var drawn = [UInt8](repeating: 0, count: width * height * 4)
            let context = try XCTUnwrap(CGContext(data: &drawn, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                                  space: try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            (bytes, self.width, self.height, unit, density) = (drawn, width, height, Double(size * scale / 16), Double(scale))
            outside = 7 + 1.625 * 16 / Double(size)
            gap = 7 + 0.5 * 16 / Double(size)
        }

        func inked(x: Double, y: Double) -> Bool { !near(x, y, Ink(PhonePalette.dark.background), within: 40) }

        /// The share of the circle of radius `r` that is drawn, in `ink` where one is named.
        func ring(_ r: Double, in ink: Ink? = nil, around center: (x: Int, y: Int)? = nil, step: Double = 2) -> Double {
            let turns = stride(from: 0.0, to: 360, by: step)
            let drawn = turns.filter { turn in
                let (x, y) = (r * cos(turn * .pi / 180), r * sin(turn * .pi / 180))
                return ink.map { near(x, y, $0, within: 24, around: center) } ?? inked(x: x, y: y)
            }
            return Double(drawn.count) * step / 360
        }

        /// Every mark drawn at the picture's `size` in its first `columns` points, from the top down, as its stage and who it is
        /// with. The backlog's dashed ring is not looked for.
        func marks(within columns: Double) -> [String] {
            let palette = PhonePalette.dark
            let inks = [("accent", Ink(palette.accent)), ("warning", Ink(palette.warning)), ("secondary", Ink(palette.secondary))]
            let stages = ["plan", "start", "build", "check", "shipped"]
            let edge = Int(10 * unit)
            // Most of a screen is ground, which holds no line: passing it by its red alone keeps a look well under a second.
            let top = Int((-6.25 * unit).rounded(.down)), least = inks.map(\.1.red).min()! - 24
            var found: [(x: Int, y: Int, look: String)] = []
            for y in edge..<height - edge {
                for x in edge..<min(Int(columns * density), width - edge) {
                    guard Int(bytes[((y + top) * width + x) * 4]) >= least, let (name, ink) = inks.first(where: { near(0, -6.25, $0.1, within: 24, around: (x, y)) }),
                          !found.contains(where: { abs($0.x - x) < edge && abs($0.y - y) < edge }),
                          ring(6.25, in: ink, around: (x, y), step: 45) == 1, ring(6.25, in: ink, around: (x, y), step: 10) > 0.95,
                          ring(gap, in: ink, around: (x, y), step: 10) < 0.2 else { continue }
                    let filled = [(3.0, -3.0), (3, 3), (-3, 3), (-3, -3)].map { near($0.0, $0.1, ink, within: 24, around: (x, y)) }
                    let count = filled.prefix { $0 }.count
                    guard count == filled.filter({ $0 }).count else { continue }
                    let ringed = ring(outside, in: ink, around: (x, y), step: 10) > 0.9
                    let who = switch name { case "accent": ringed ? "you" : "aside"; case "warning": "crew"; default: "rest" }
                    found.append((x, y, "\(stages[count]) \(who)"))
                }
            }
            return found.map(\.look)
        }

        private func near(_ x: Double, _ y: Double, _ ink: Ink, within: Int, around center: (x: Int, y: Int)? = nil) -> Bool {
            // A mark's middle is the corner four pixels share, so a point is in the pixel its distance rounds down to: rounded
            // to the nearest, it leaves a 10-point mark's line.
            let (middle, line) = center ?? (width / 2, height / 2)
            let at = ((line + Int((y * unit).rounded(.down))) * width + middle + Int((x * unit).rounded(.down))) * 4
            return abs(Int(bytes[at]) - ink.red) <= within && abs(Int(bytes[at + 1]) - ink.green) <= within && abs(Int(bytes[at + 2]) - ink.blue) <= within
        }
    }

    /// A first mate's computer with one task of each look, as its board lists it and as a read of its record answers a
    /// stage later; the sample home answers every read this names no answer for.
    private final class Rows: PhoneSocket, @unchecked Sendable {
        nonisolated(unsafe) static let looks: [(id: String, listed: String, look: String, pill: String, row: [String: Any], later: [String: Any])] = [
            ("asks", "start you", "build you", "Build Waiting on you",
             ["status": "open", "startedAt": NSNull(), "startPolicy": "on-request", "workStage": "start", "waitingCardId": "card-asks"],
             ["status": "active", "startedAt": 1_793_000_100_000, "workStage": "build"]),
            ("aside", "plan aside", "check aside", "Check Waiting on you", ["workStage": "plan", "waitingCardId": "card-aside"], ["workStage": "check"]),
            ("runs", "build crew", "check crew", "Check Working",
             ["workStage": "build", "activity": "running", "workPosture": ["state": "active", "reason": "turn"]], ["workStage": "check"]),
            // A computer from before the stage says only whether the work began.
            ("older", "start rest", "build rest", "Build Idle", ["status": "open", "startedAt": NSNull()], ["status": "active", "startedAt": 1_793_000_100_000]),
        ]
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        init() { socket = home.connect() }

        private static func row(_ id: String, read: Bool) -> [String: Any]? {
            guard let look = looks.first(where: { $0.id == id }) else { return nil }
            let number = looks.firstIndex { $0.id == id } ?? 0
            let base: [String: Any] = [
                "id": id, "key": "HAR-\(number + 1)", "projectId": "p-sample", "parentId": NSNull(), "kind": "work", "title": "Chart the harbour",
                "status": "active", "activity": "idle", "startPolicy": "when-ready", "blockedBy": [String](), "waitingCardId": NSNull(),
                "createdAt": 1_793_000_000_000 + number, "startedAt": 1_793_000_100_000,
            ]
            return base.merging(look.row) { $1 }.merging(read ? look.later : [:]) { $1 }
        }

        private static func card(_ task: String, minimized: Bool) -> [String: Any] {
            ["id": "card-\(task)", "author": "crewmate", "taskId": task, "createdAt": 1_793_000_200_000, "title": "Which harbour comes first?",
             "body": "<p>Two would do.</p>", "minimized": minimized,
             "actions": [["id": "a", "label": "The first", "default": true], ["id": "b", "label": "The second"]]]
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            let value: Any
            switch frame["channel"] as? String {
            case PhoneContract.cards: value = [Self.card("asks", minimized: false), Self.card("aside", minimized: true)]
            case PhoneRequest.board.rawValue:
                value = ["seq": 1, "tasks": Self.looks.compactMap { Self.row($0.id, read: false) }, "links": [Any](),
                         "projects": [["id": "p-sample", "key": "HAR", "name": "Harbour", "archived": false]]] as [String: Any]
            case PhoneRequest.detail.rawValue:
                guard let id = (frame["args"] as? [Any])?.first as? String, let row = Self.row(id, read: true) else { return try await socket.send(message) }
                value = row
            default: return try await socket.send(message)
            }
            let answer: [String: Any] = ["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": value]
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }
}
