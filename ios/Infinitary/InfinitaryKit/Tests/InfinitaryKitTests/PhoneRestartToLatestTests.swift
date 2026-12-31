import Foundation
import Testing
@testable import InfinitaryKit

/// The person's ask: "I just want the ability to be able to remotely command a restart to the latest", confirmed once on
/// the phone, which can then be put away, and which says on its return whether the computer restarted.
struct PhoneRestartToLatestTests {
    private static let running = "52f3d14a6b1c9e0f7d2a4b8c3e5f60718293a4b5"
    private static let main = "8e7c3aef75bb0e5d8c6406fbb3b79481b2d531d0"
    private static let now = 1_797_528_000_000.0

    private func home(ahead: Bool = true, step: String = "current", run: PhoneRestartToLatest.Run? = nil) -> PhoneHomeUpdate {
        PhoneHomeUpdate(version: "0.8.22", offered: nil, step: step,
                        restart: .init(running: Self.running, main: Self.main, ahead: ahead, run: run))
    }

    private func run(_ state: String, problem: String? = nil, waitingFor: [String]? = nil, at: Double = now) -> PhoneRestartToLatest.Run {
        .init(id: "offer-1", target: Self.main, state: state, waitingFor: waitingFor, problem: problem, at: at)
    }

    /// The computer's answers, as `homeRestartOfferSchema` and `homeUpdateSchema` in src/shared/homeUpdate.ts shape them.
    @Test func readsWhatTheComputerOffers() throws {
        let home = #"{"version":"0.8.22","channel":"alpha","offered":null,"step":"current","waitingFor":[],"stops":{"tasks":["Fix the footer"],"jobs":0},"problem":null,"restart":{"running":"\#(Self.running)","main":"\#(Self.main)","ahead":true}}"#
        let json = #"{"home":\#(home),"offer":{"id":"offer-1","target":"\#(Self.main)","running":"\#(Self.running)","built":false,"stops":{"tasks":["Fix the footer"],"jobs":0},"expiresAt":1797528600000,"waitMinutes":90},"problem":null}"#
        let answer = try JSONDecoder().decode(PhoneRestartToLatest.OfferAnswer.self, from: Data(json.utf8))
        #expect(answer.offer?.asked == ["offer": "offer-1", "target": Self.main, "running": Self.running])
        #expect(answer.home.offersRestart)
        #expect(answer.home.status(name: "Mac mini", checks: true, now: Self.now) == "Running 52f3d14\u{2003}main 8e7c3ae")
    }

    /// Main at the running commit, or a restart under way, offers nothing to press; an install that is ready is never
    /// offered beside it, since it can be an older commit than main.
    @Test func offersOneRestartAndNoOlderBuild() {
        #expect(!home(ahead: false).offersRestart)
        #expect(!home(run: run("building")).offersRestart)
        #expect(home(run: run("failed", problem: "Why")).offersRestart)
        var staged = home(step: "offered")
        staged.offered = "0.8.22 at 1111111"
        #expect(staged.offersRestart && !staged.offersUpdate)
    }

    /// It can be cancelled until the installer has the build; the confirmation is then beyond recall.
    @Test func cancelsUntilTheInstallerHasIt() {
        for state in ["building", "waiting", "saving"] { #expect(home(run: run(state)).offersRestartCancel, "\(state)") }
        for state in ["restarting", "done", "failed", "rolled-back", "cancelled"] {
            #expect(!home(run: run(state)).offersRestartCancel, "\(state)")
        }
        // The desktop's own save word is this run's wait, so Update later never shows beside Cancel restart.
        #expect(!home(step: "saving", run: run("waiting")).offersLater)
    }

    /// Put away while the computer builds or waits, the phone only went out of reach; the restart itself is what ends a
    /// connection while it saves or restarts.
    @Test func tellsTheRestartFromAPhonePutAway() {
        #expect(!home(step: "saving", run: run("waiting")).aboutToRestart && !home(run: run("building")).aboutToRestart)
        #expect(home(step: "saving", run: run("saving")).aboutToRestart && home(run: run("restarting")).aboutToRestart)
    }

    /// Nobody is sent to a computer that is still going back by itself: its installer waits 180 s for the new version,
    /// and going back took 28 s more when it was measured. An ordinary update keeps its 180 s.
    @Test func waitsForTheComputerToGoBack() {
        for state in ["saving", "restarting"] { #expect(home(run: run(state)).restartPatience > 180 + 28, "\(state)") }
        #expect(home(step: "restarting").restartPatience == 180)
    }

    /// What the person reads on return, under the message box: the exact commit that runs, or why it does not.
    @Test func saysHowItEnded() {
        let line = { (update: PhoneHomeUpdate) in update.line(name: "Mac mini", checks: true, now: Self.now) }
        #expect(line(home(ahead: false, run: run("done", at: Self.now - 20 * 60_000))) == "Mac mini restarted to 8e7c3ae.")
        #expect(line(home(ahead: false, run: run("done", at: Self.now - 61 * 60_000))) == nil)
        let why = "8e7c3ae did not start, so the previous version is back."
        #expect(line(home(run: run("rolled-back", problem: why, at: Self.now - 5 * 3_600_000))) == why)
        #expect(line(home(run: run("cancelled"))) == nil)
        #expect(line(home(run: run("waiting"))) == "8e7c3ae is built. Mac mini restarts once its work can stop safely.")
    }

    /// The one confirmation names the exact commit, the build, the work it touches and that the phone can be put away.
    @Test func confirmsTheExactCommitAndTheWork() {
        let offer = PhoneRestartToLatest.Offer(
            id: "offer-1", target: Self.main, running: Self.running, built: false,
            stops: .init(tasks: ["Fix the footer", "Plan the release"], jobs: 1, jobsBy: [.init(task: "Fix the footer", jobs: 1)]),
            waitMinutes: 90)
        let confirm = offer.confirm(name: "Mac mini")
        #expect(confirm.title == "Restart Mac mini to 8e7c3ae?")
        #expect(confirm.lines == [
            "Mac mini builds it first, which takes several minutes, and keeps working meanwhile.",
            "2 running tasks pause once they can do so safely, then carry on after the restart.",
            "1 background job stops at the restart. Jobs that start after this are waited for.",
            "You can put this device away. If work still runs after 90 minutes, nothing is installed and the reason shows here.",
        ])
        #expect(confirm.listed == 3)
    }

    /// Only a computer that names the change, or speaks the major that folds it in, is asked.
    @Test func asksOnlyAComputerThatAnswers() {
        #expect(PhoneHomeUpdate.restarts(homeVersion: "16.2.0", changes: [PhoneContract.homeUpdate, PhoneContract.homeRestart]))
        #expect(!PhoneHomeUpdate.restarts(homeVersion: "16.2.0", changes: [PhoneContract.homeUpdate, PhoneContract.homeUpdateChecks]))
        #expect(PhoneHomeUpdate.restarts(homeVersion: "\(PhoneContract.homeUpdateFolded).0.0", changes: []))
    }

    /// While it only reads across a version split, the phone still sends the offer's ask and the whole confirmation,
    /// and nothing that asks for a build in another shape.
    @MainActor @Test func sendsItsOwnAsksWhileReading() {
        let asked = ["offer": "offer-1", "target": Self.main, "running": Self.running]
        #expect(ReadOnlySession.homeUpdateAsk("inf:home-update:restart-offer", []))
        #expect(ReadOnlySession.homeUpdateAsk("inf:home-update:restart", [asked]))
        #expect(!ReadOnlySession.homeUpdateAsk("inf:home-update:restart", []))
        #expect(!ReadOnlySession.homeUpdateAsk("inf:home-update:restart", [["build": "true"]]))
        #expect(!ReadOnlySession.homeUpdateAsk("inf:home-update:install", [["build": true]]))
    }
}
