import Combine
import Foundation

/// Owns the running listeners for one configuration.
///
/// Both processes use it: the app runs it directly (which is how the engine is
/// exercised on the simulator, and how a manual Wi-Fi proxy setup works), and
/// the tunnel extension runs the identical thing and simply points the system's
/// proxy settings at it.
@MainActor
final class ProxyService: ObservableObject {
    static let shared = ProxyService()

    @Published private(set) var isRunning = false
    @Published private(set) var lastError: String?
    @Published private(set) var activePolicy: String = ""
    @Published private(set) var socksPort: Int = 0
    @Published private(set) var httpPort: Int = 0

    private var listeners: [LocalProxyServer] = []
    private var flushTimer: Timer?

    init() {}

    func start(profile: Profile, latency: [UUID: Int] = [:]) {
        stop()

        let engine = ProxyEngine(profile: profile, log: .shared, latency: latency)
        let settings = profile.general

        do {
            let socks = LocalProxyServer(mode: .socks5, port: UInt16(settings.socksPort),
                                         allowLAN: settings.allowLAN, engine: engine)
            let http = LocalProxyServer(mode: .http, port: UInt16(settings.httpPort),
                                        allowLAN: settings.allowLAN, engine: engine)
            try socks.start()
            try http.start()
            listeners = [socks, http]

            socksPort = settings.socksPort
            httpPort = settings.httpPort
            activePolicy = profile.resolve(profile.finalPolicy, latency: latency).label
            isRunning = true
            lastError = nil
            startFlushTimer()
        } catch {
            lastError = "Could not bind the local ports: \(error.localizedDescription)"
            stop()
        }
    }

    func stop() {
        listeners.forEach { $0.stop() }
        listeners = []
        flushTimer?.invalidate()
        flushTimer = nil
        isRunning = false
        activePolicy = ""
    }

    /// Traffic counters are coalesced in the log; this drains them for the UI.
    private func startFlushTimer() {
        flushTimer?.invalidate()
        flushTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
            ConnectionLog.shared.flush()
        }
    }

    var status: TunnelStatus {
        TunnelStatus(uploaded: ConnectionLog.shared.totalUploaded,
                     downloaded: ConnectionLog.shared.totalDownloaded,
                     activeConnections: ConnectionLog.shared.activeCount,
                     socksPort: socksPort,
                     httpPort: httpPort,
                     currentPolicy: activePolicy,
                     lastError: lastError)
    }
}
