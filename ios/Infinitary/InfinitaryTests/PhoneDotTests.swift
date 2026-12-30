import SwiftUI
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The approved plan for one set of status marks: the small status dot takes shapes, on the iPhone as on the computer, so
/// that no dot rests on its color alone. Read off the drawn picture with its color left out.
@MainActor final class PhoneDotTests: XCTestCase {
    func testEachTonesShapeSaysItWithoutItsColor() throws {
        let plan: [(PhoneDotTone, String)] = [
            (.ok, "disc"), (.captain, "disc"), (.busy, "disc"), (.idle, "ring"), (.ring, "ring"),
            (.warn, "hollow diamond"), (.danger, "filled diamond"),
        ]
        for (tone, shape) in plan { XCTAssertEqual(try shapeDrawn(tone), shape, "\(tone)") }
    }

    /// Two points of the dot's 16-unit box tell the four shapes apart: the middle, which only a filled mark covers, and one
    /// up and to the left, which a circle's edge covers and a diamond's side does not.
    private func shapeDrawn(_ tone: PhoneDotTone) throws -> String {
        let renderer = ImageRenderer(content: PhoneDot(tone: tone))
        renderer.scale = 20
        let picture = try XCTUnwrap(renderer.cgImage)
        XCTAssertEqual(picture.width, 160, "the dot keeps its 8 points")
        var alpha = [UInt8](repeating: 0, count: 160 * 160)
        let context = try XCTUnwrap(CGContext(data: &alpha, width: 160, height: 160, bitsPerComponent: 8, bytesPerRow: 160,
                                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue))
        context.draw(picture, in: CGRect(x: 0, y: 0, width: 160, height: 160))
        let paints = { (unit: Double) in alpha[Int(unit * 10) * 160 + Int(unit * 10)] > 127 }
        switch (paints(8), paints(3.4)) {
        case (true, true): return "disc"
        case (false, true): return "ring"
        case (true, false): return "filled diamond"
        case (false, false): return "hollow diamond"
        }
    }
}
