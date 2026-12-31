import Darwin
import XCTest

/// INF-17193: 0.33.0 ran out of main-thread stack as it opened on a phone, and every journey passed on a simulator's
/// 8 MB. The app every part tests has a phone's 1,008 KB instead (docs/ios.md, "The main thread's stack"), the size of
/// the stack in that phone's crash logs, so a view that outgrows it fails the journey that draws it.
@MainActor final class PhoneMainStackTests: XCTestCase {
    func testTheAppUnderTestHasAPhonesMainStack() {
        XCTAssertEqual(pthread_main_np(), 1, "This reads the app's main thread")
        XCTAssertLessThanOrEqual(pthread_get_stacksize_np(pthread_self()), 1_008 * 1_024)
    }
}

/// Zeroes what the main thread's stack is not using, so `mainStackUsed` tells of what ran since and not of an earlier test.
@MainActor func clearUnusedMainStack() {
    var here: UInt = 0
    withUnsafeMutablePointer(to: &here) {
        let low = pthread_get_stackaddr_np(pthread_self()) - pthread_get_stacksize_np(pthread_self())
        // The calls made from here stand on the stack below this frame, within these 16 KB.
        memset(low, 0, UnsafeMutableRawPointer($0) - low - 16_384)
    }
}

/// The most of the main thread's stack used since `clearUnusedMainStack`, in bytes: the lowest word that is not zero marks
/// how far down it has been.
@MainActor func mainStackUsed() -> Int {
    let size = pthread_get_stacksize_np(pthread_self())
    let words = UnsafeRawBufferPointer(start: pthread_get_stackaddr_np(pthread_self()) - size, count: size).bindMemory(to: UInt.self)
    return size - words.prefix { $0 == 0 }.count * MemoryLayout<UInt>.size
}
