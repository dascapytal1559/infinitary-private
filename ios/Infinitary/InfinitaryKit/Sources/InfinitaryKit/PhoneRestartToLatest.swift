import Foundation

/// Restart to latest as this phone reads it (`homeRestartSchema` in src/shared/homeUpdate.ts): a computer that runs a
/// build of the fork builds its own local main and restarts to it on one confirmation, with this phone away
/// (docs/ios.md, "Restart to latest").
public struct PhoneRestartToLatest: Decodable, Equatable, Sendable {
    /// The commit the computer runs, whole.
    public var running: String
    /// Its local main as last read, whole; nil when it could not be read.
    public var main: String?
    public var ahead: Bool
    /// The restart under way, or the last one while its end is still news.
    public var run: Run?

    public init(running: String, main: String?, ahead: Bool, run: Run? = nil) {
        self.running = running; self.main = main; self.ahead = ahead; self.run = run
    }

    /// "Running 52f3d14\u{2003}main 8e7c3ae", as the captain approved the row's second line.
    public var commits: String {
        PhoneMessages.viewHomeRestartCommits(main: Self.short(main ?? running), running: Self.short(running))
    }

    /// A commit as the desktop's Version row shows it.
    public static func short(_ commit: String) -> String { String(commit.prefix(7)) }

    public struct Run: Decodable, Equatable, Sendable {
        /// The confirmation that started it.
        public var id: String
        public var target: String
        /// An open list (`HOME_RESTART_STATES`).
        public var state: String
        public var waitingFor: [String]?
        /// The computer's words for why nothing was installed.
        public var problem: String?
        /// When it moved to this state, in milliseconds since the epoch.
        public var at: Double

        public init(id: String, target: String, state: String, waitingFor: [String]? = nil, problem: String? = nil, at: Double) {
            self.id = id; self.target = target; self.state = state; self.waitingFor = waitingFor; self.problem = problem; self.at = at
        }

        public var underWay: Bool { cancels || state == "restarting" }
        /// Until its installer has the build, the person can let it go.
        public var cancels: Bool { PhoneContract.homeRestartCancels.contains(state) }
        /// A connection that ends now is the restart. One that ends while the computer only builds or waits is this
        /// phone going away.
        var aboutToRestart: Bool { state == "saving" || state == "restarting" }

        /// How it ended still says something under the message box: a restart that did not happen as long as the
        /// computer tells it, and one that did for the hour in which the person reaches their desk.
        public func news(now: Double) -> Bool { state == "failed" || state == "rolled-back" || (state == "done" && now - at < 3_600_000) }

        /// Where it stands or how it ended; nil for a state this phone does not know.
        public func line(name: String) -> String? {
            let commit = PhoneRestartToLatest.short(target)
            switch state {
            case "building": return PhoneMessages.viewHomeRestartBuilding(commit: commit, name: name)
            case "waiting": return PhoneMessages.viewHomeRestartWaiting(commit: commit, name: name)
            case "saving": return PhoneMessages.viewHomeUpdateSaving(name: name)
            case "restarting": return PhoneMessages.viewHomeUpdateRestarting(name: name)
            case "done": return PhoneMessages.viewHomeRestartDone(commit: commit, name: name)
            case "cancelled": return PhoneMessages.viewHomeRestartCancelled(name: name)
            case "failed", "rolled-back": return problem
            default: return nil
            }
        }
    }

    /// What one confirmation covers, as the computer minted it for this phone (`homeRestartOfferSchema`).
    public struct Offer: Decodable, Equatable, Identifiable, Sendable {
        public var id: String
        public var target: String
        public var running: String
        public var built: Bool
        public var stops: PhoneHomeUpdate.Stops
        public var waitMinutes: Int

        public init(id: String, target: String, running: String, built: Bool, stops: PhoneHomeUpdate.Stops, waitMinutes: Int) {
            self.id = id; self.target = target; self.running = running; self.built = built; self.stops = stops
            self.waitMinutes = waitMinutes
        }

        /// The confirmation's one argument: the offer the person saw, with both commits it named.
        var asked: [String: String] { ["offer": id, "target": target, "running": running] }

        /// The confirmation's words: the exact commit, whether it builds first, the work it touches, and that the
        /// phone can be put away.
        public func confirm(name: String) -> PhoneHomeUpdate.Confirm {
            var lines = [built ? PhoneMessages.viewHomeRestartConfirmBuilt() : PhoneMessages.viewHomeRestartConfirmBuilds(name: name)]
            lines.append(stops.tasks.isEmpty ? PhoneMessages.viewHomeUpdateConfirmNoTasks()
                : PhoneMessages.viewHomeRestartConfirmTasks(count: stops.tasks.count))
            if stops.jobs > 0 {
                lines.append(PhoneMessages.settingsHomeUpdateStopsJobs(count: stops.jobs) + " " + PhoneMessages.viewHomeRestartConfirmLater())
            }
            lines.append(PhoneMessages.viewHomeRestartConfirmAway(minutes: PhoneFormats.whole(waitMinutes, locale: PhoneFormats.locale)))
            return .init(title: PhoneMessages.viewHomeRestartConfirmTitle(commit: PhoneRestartToLatest.short(target), name: name),
                         lines: lines, tasks: stops.tasks, jobsBy: stops.jobsBy ?? [])
        }
    }

    struct OfferAnswer: Decodable, Sendable {
        var home: PhoneHomeUpdate
        var offer: Offer?
        var problem: String?
    }

    struct Answer: Decodable, Sendable {
        var home: PhoneHomeUpdate
        var started: Bool
        var problem: String?
    }
}
