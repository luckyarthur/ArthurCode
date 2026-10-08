import Combine
import Foundation

struct ConnectionEntry: Identifiable, Hashable, Sendable {
    enum Status: String, Sendable {
        case active, closed, rejected, failed
    }

    let id: UUID
    let started: Date
    var target: String
    var policy: String
    var reason: String
    var status: Status = .active
    var uploaded: Int64 = 0
    var downloaded: Int64 = 0
    var detail: String?
}

/// The live connection list and the traffic counters behind the Home screen.
///
/// Capped at `limit` entries: an unbounded log is the classic way a network
/// extension gets itself killed for memory.
final class ConnectionLog: ObservableObject {
    static let shared = ConnectionLog()

    @Published private(set) var entries: [ConnectionEntry] = []
    @Published private(set) var totalUploaded: Int64 = 0
    @Published private(set) var totalDownloaded: Int64 = 0
    @Published private(set) var activeCount: Int = 0

    private let limit = 200
    private let lock = NSLock()
    private var pending: [UUID: (up: Int64, down: Int64)] = [:]

    private init() {}

    func begin(target: NetTarget, policy: String, reason: String) -> UUID {
        let entry = ConnectionEntry(id: UUID(), started: Date(), target: target.description,
                                    policy: policy, reason: reason)
        publish { log in
            log.entries.insert(entry, at: 0)
            if log.entries.count > log.limit { log.entries.removeLast(log.entries.count - log.limit) }
            log.activeCount += 1
        }
        return entry.id
    }

    /// Byte counts arrive per chunk, so they are coalesced and flushed on a
    /// timer rather than bouncing to the main actor thousands of times a second.
    func addTraffic(_ id: UUID, uploaded: Int, downloaded: Int) {
        lock.lock()
        var totals = pending[id] ?? (0, 0)
        totals.up += Int64(uploaded)
        totals.down += Int64(downloaded)
        pending[id] = totals
        let shouldFlush = pending.count > 32 || totals.up + totals.down > 65_536
        lock.unlock()
        if shouldFlush { flush() }
    }

    func flush() {
        lock.lock()
        let snapshot = pending
        pending.removeAll()
        lock.unlock()
        guard !snapshot.isEmpty else { return }

        publish { log in
            for (id, totals) in snapshot {
                log.totalUploaded += totals.up
                log.totalDownloaded += totals.down
                guard let index = log.entries.firstIndex(where: { $0.id == id }) else { continue }
                log.entries[index].uploaded += totals.up
                log.entries[index].downloaded += totals.down
            }
        }
    }

    func finish(_ id: UUID, status: ConnectionEntry.Status, detail: String? = nil) {
        flush()
        publish { log in
            log.activeCount = max(0, log.activeCount - 1)
            guard let index = log.entries.firstIndex(where: { $0.id == id }) else { return }
            log.entries[index].status = status
            if let detail { log.entries[index].detail = detail }
        }
    }

    func clear() {
        publish { log in
            log.entries.removeAll()
            log.totalUploaded = 0
            log.totalDownloaded = 0
        }
    }

    private func publish(_ change: @escaping (ConnectionLog) -> Void) {
        if Thread.isMainThread {
            change(self)
        } else {
            DispatchQueue.main.async { change(self) }
        }
    }
}

func byteLabel(_ bytes: Int64) -> String {
    let units = ["B", "KB", "MB", "GB", "TB"]
    var value = Double(bytes)
    var unit = 0
    while value >= 1024, unit < units.count - 1 {
        value /= 1024
        unit += 1
    }
    return unit == 0 ? "\(Int(value)) B" : String(format: "%.1f %@", value, units[unit])
}
