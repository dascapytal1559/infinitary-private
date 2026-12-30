import Foundation

/// INF-623: the programs the crew runs on every computer and their updates, as `inf:program-updates:status` answers them
/// (`programUpdatesViewSchema` in src/shared/programUpdates.ts). A computer answers it when its welcome lists
/// `program-updates`; the phone shows "Update N computers?" with the same table the desktop's notice draws (docs/ios.md,
/// "Updating the programs the crew runs").
public struct PhoneProgramUpdates: Decodable, Equatable, Sendable {
    public var computers: [Computer]

    public struct Computer: Decodable, Equatable, Sendable {
        /// Nil for the first mate's own computer.
        public var deviceId: String?
        public var name: String
        /// Too old to say which programs it runs: the row says to update Infinitary there first.
        public var needsInfinitary: Bool?
        public var programs: [Program]
        public init(deviceId: String?, name: String, needsInfinitary: Bool? = nil, programs: [Program]) {
            self.deviceId = deviceId; self.name = name; self.needsInfinitary = needsInfinitary; self.programs = programs
        }
    }

    public struct Program: Decodable, Equatable, Sendable {
        public var program: String
        public var name: String
        public var version: String?
        public var newest: String?
        public var minimum: String?
        public var offered: Bool
        /// An open list (`programStepSchema`): a word this phone does not know shows the versions alone.
        public var step: String?
        public var refused: String?
        public var output: String?
        public init(program: String, name: String, version: String? = nil, newest: String? = nil, minimum: String? = nil,
                    offered: Bool, step: String? = nil, refused: String? = nil, output: String? = nil) {
            self.program = program; self.name = name; self.version = version; self.newest = newest
            self.minimum = minimum; self.offered = offered; self.step = step; self.refused = refused; self.output = output
        }
    }

    public init(computers: [Computer]) { self.computers = computers }

    /// The table's rows, as `updateList` orders them: each computer with a program offered, updating or just done,
    /// showing only those, then each computer too old to say which it runs.
    public var listed: [Computer] {
        let shown = computers.map { computer in
            var only = computer
            only.programs = computer.programs.filter { $0.offered || $0.step != nil }
            return only
        }.filter { !$0.programs.isEmpty }
        return shown + computers.filter { $0.needsInfinitary == true }
    }

    /// Whether there is anything to show: a computer that can take an update lists a program.
    public var shown: Bool { listed.contains { $0.needsInfinitary != true } }

    /// How many programs have an update to offer.
    public var offeredPrograms: Int { computers.reduce(0) { $0 + $1.programs.filter(\.offered).count } }

    /// Whether any program anywhere waits for or runs its update, while the phone reads the list again every second.
    public var running: Bool { computers.contains { $0.programs.contains { $0.step == "waiting" || $0.step == "updating" } } }

    /// "Update 2 computers?": the computers with an update offered, or those listed once every update has run.
    public var title: String {
        let offering = computers.filter { $0.programs.contains(where: \.offered) }.count
        let listing = listed.filter { $0.needsInfinitary != true }.count
        return PhoneMessages.updateProgramsTitle(count: max(offering, listing))
    }

    /// The line under the title: how many updates, that they run, or that everything is up to date.
    public var subline: String {
        if offeredPrograms > 0 { return PhoneMessages.updateProgramsCount(count: offeredPrograms) }
        return running ? PhoneMessages.updateProgramsUpdating() : PhoneMessages.updateProgramsRowCurrent()
    }

    /// What the Settings button and the computer's row say of the updates: how many are offered, or that the last ones
    /// run; nil while there is nothing to say, when neither shows its dot.
    public var notice: String? {
        if offeredPrograms > 0 { return PhoneMessages.updateProgramsAvailable(count: offeredPrograms) }
        return running ? PhoneMessages.updateProgramsUpdating() : nil
    }

    /// The request Update sends: every computer that can take one and has an update offered; nil when none has.
    public var request: [String: Any]? {
        let asked = computers.filter { $0.needsInfinitary != true && $0.programs.contains(where: \.offered) }
        guard !asked.isEmpty else { return nil }
        return ["computers": asked.map { ["deviceId": $0.deviceId.map { $0 as Any } ?? NSNull()] }]
    }

    /// Update is pressable while some offered program is not already waiting or updating.
    public var canUpdate: Bool {
        request != nil && computers.contains { $0.programs.contains { $0.offered && $0.step != "updating" && $0.step != "waiting" } }
    }

    /// One program's line: its versions, as the desktop's `programLine` says them.
    public static func line(_ row: Program) -> String {
        let version = row.version ?? ""
        if let newest = row.newest, let installed = row.version, olderThan(installed, newest) {
            return PhoneMessages.updateProgramsNewer(name: row.name, newest: newest, version: version)
        }
        if let minimum = row.minimum, let installed = row.version, olderThan(installed, minimum) {
            return PhoneMessages.updateProgramsBelow(minimum: minimum, name: row.name, version: version)
        }
        return PhoneMessages.updateProgramsAt(name: row.name, version: version)
    }

    /// Where a program's update stands, as the desktop's `programStepWords` says it; nil before one was asked.
    public static func step(_ row: Program) -> String? {
        switch row.step {
        case "waiting": return PhoneMessages.updateProgramsWaiting()
        case "updating": return PhoneMessages.updateProgramsUpdating()
        case "updated":
            if let newest = row.newest, let installed = row.version, olderThan(installed, newest) {
                return PhoneMessages.updateProgramsUnchanged(version: installed)
            }
            return PhoneMessages.updateProgramsUpdated(version: row.version ?? "")
        case "failed":
            switch row.refused {
            case "moved": return PhoneMessages.updateProgramsMoved()
            case "out-of-reach": return PhoneMessages.updateProgramsOutOfReach()
            case "needs-infinitary": return PhoneMessages.updateProgramsNeedsInfinitary()
            default: return PhoneMessages.updateProgramsFailed()
            }
        default: return nil
        }
    }

    /// `olderThan` in src/shared/programUpdates.ts: x.y.z compared part by part.
    static func olderThan(_ a: String, _ b: String) -> Bool {
        let left = a.split(separator: ".").map { Int($0) ?? 0 }
        let right = b.split(separator: ".").map { Int($0) ?? 0 }
        for index in 0..<3 {
            let diff = (index < left.count ? left[index] : 0) - (index < right.count ? right[index] : 0)
            if diff != 0 { return diff < 0 }
        }
        return false
    }
}
