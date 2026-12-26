import Foundation

/// The reads a task's record draws.
extension ReadOnlySession {
    /// A task record's own read, which also settles the intents it speaks about; the record draws `shown(_:)` of it.
    public func readDetail(_ id: String) async throws -> PhoneTask {
        let task: PhoneTask = try await request(.detail, args: [id])
        saw(.task(task))
        return task
    }

    /// The Crewmate tab's transcript; nil when `holding`, the transcript the record already draws, still stands. Only a
    /// home that lists `crewmate-transcript-held` is told its revision, since an older one refuses a second argument; a
    /// home that lists `crewmate-transcript-tails` answers a moved one with the lines from the first that moved, applied
    /// here to `holding`, and one that does not fit it is read again whole.
    public func readCrew(_ id: String, holding: PhoneCrew? = nil) async throws -> PhoneCrew? {
        let held = holding?.taskId == id ? holding : nil
        let args: [Any] = if let revision = held?.revision, homeHoldsTranscripts { [id, revision] } else { [id] }
        let read: PhoneCrewRead = try await request(.crew, args: args)
        let standing = read.standing(holding: held)
        if case .tail = read, standing == nil { return try await readCrew(id) }
        if let standing { saw(.crew(standing)) }
        if case .unchanged = read { return nil }
        return standing
    }

    /// A page of the thread beside a task's record: the newest, or the one before `cursor`.
    public func readTaskThread(_ id: String, before cursor: [String: Any]? = nil) async throws -> PhoneTaskThreadPage {
        var asked: [String: Any] = ["taskId": id]
        if let cursor { asked["before"] = cursor }
        return try await request(.thread, args: [asked])
    }
}
