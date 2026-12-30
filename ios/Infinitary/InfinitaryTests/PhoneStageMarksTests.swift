import SwiftUI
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
            XCTAssertGreaterThan(mark.ring(6.25, in: each.ink), 0.35, "\(each.who) at \(each.stage) is drawn in its color")
            // One point off the shape's edge, half of the line's own 1.25 points further.
            let outside = 7 + 1.625 * 16 / Double(Self.size)
            XCTAssertEqual(mark.ring(outside) > 0.97, each.ringed, "\(each.who)'s ring")
        }
    }

    private func status(_ stage: String, _ who: String) -> PhoneTaskFacts.Status {
        .init(mark: "idle", word: "Idle", reason: "", stage: stage, who: who, outOfReach: false, wait: nil, since: nil, waitsOn: nil)
    }

    /// A drawn mark, read in its 16-unit box from the center.
    private struct Picture {
        let bytes: [UInt8], side: Int

        @MainActor init(_ mark: some View) throws {
            let renderer = ImageRenderer(content: mark.padding(margin).background(Color(PhonePalette.dark.background)).environment(\.colorScheme, .dark))
            renderer.scale = scale
            let image = try XCTUnwrap(renderer.cgImage)
            let side = image.width
            var drawn = [UInt8](repeating: 0, count: side * side * 4)
            let context = try XCTUnwrap(CGContext(data: &drawn, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                                  space: try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
            context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            (bytes, self.side) = (drawn, side)
        }

        func inked(x: Double, y: Double) -> Bool { !near(x, y, PhonePalette.dark.background, within: 40) }

        /// The share of the circle of radius `r` that is drawn, in `ink` where one is named.
        func ring(_ r: Double, in ink: UIColor? = nil) -> Double {
            let turns = stride(from: 0.0, to: 360, by: 2)
            let drawn = turns.filter { turn in
                let (x, y) = (r * cos(turn * .pi / 180), r * sin(turn * .pi / 180))
                return ink.map { near(x, y, $0, within: 24) } ?? inked(x: x, y: y)
            }
            return Double(drawn.count) / 180
        }

        private func near(_ x: Double, _ y: Double, _ ink: UIColor, within: Int) -> Bool {
            let unit = Double(size * scale) / 16
            let at = (Int(Double(side) / 2 + y * unit) * side + Int(Double(side) / 2 + x * unit)) * 4
            var red = CGFloat(0), green = red, blue = red
            ink.getRed(&red, green: &green, blue: &blue, alpha: nil)
            return zip(bytes[at..<at + 3], [red, green, blue]).allSatisfy { abs(Int($0) - Int(($1 * 255).rounded())) <= within }
        }
    }
}
