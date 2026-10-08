import Combine
import Foundation
import NetworkExtension

/// The app's half of the two-process split: install the VPN configuration,
/// start and stop the tunnel, and talk to it over `sendProviderMessage`.
///
/// Note what is *not* here — no packets, no rules, no sockets. The app can only
/// ask; the extension is the one that does.
@MainActor
final class VPNController: ObservableObject {
    static let shared = VPNController()

    @Published private(set) var status: NEVPNStatus = .invalid
    @Published private(set) var isInstalled = false
    @Published private(set) var lastError: String?
    /// Nil until the extension answers — it cannot run without a signed
    /// `packet-tunnel-provider` entitlement, so on a simulator build it stays nil.
    @Published private(set) var tunnelStatus: TunnelStatus?

    private var manager: NETunnelProviderManager?
    private var observer: NSObjectProtocol?

    private init() {
        observer = NotificationCenter.default.addObserver(
            forName: .NEVPNStatusDidChange, object: nil, queue: .main
        ) { [weak self] notification in
            guard let session = notification.object as? NEVPNConnection else { return }
            Task { @MainActor in self?.status = session.status }
        }
    }

    // MARK: Configuration

    func load() async {
        do {
            let managers = try await NETunnelProviderManager.loadAllFromPreferences()
            manager = managers.first
            isInstalled = manager != nil
            status = manager?.connection.status ?? .invalid
        } catch {
            lastError = error.localizedDescription
        }
    }

    /// Creates (or updates) the VPN profile the system shows in Settings.
    func install() async {
        do {
            let managers = try await NETunnelProviderManager.loadAllFromPreferences()
            let manager = managers.first ?? NETunnelProviderManager()

            let proto = (manager.protocolConfiguration as? NETunnelProviderProtocol) ?? NETunnelProviderProtocol()
            // The address is only a label in the Settings UI — the tunnel reads
            // its real configuration from the shared container.
            proto.serverAddress = "Conduit"
            proto.providerBundleIdentifier = "com.arthurcode.conduit.tunnel"
            manager.protocolConfiguration = proto
            manager.localizedDescription = "Conduit"
            manager.isEnabled = true

            try await manager.saveToPreferences()
            try await manager.loadFromPreferences()

            self.manager = manager
            isInstalled = true
            status = manager.connection.status
            lastError = nil
        } catch {
            lastError = error.localizedDescription
        }
    }

    func remove() async {
        guard let manager else { return }
        try? await manager.removeFromPreferences()
        self.manager = nil
        isInstalled = false
        status = .invalid
    }

    // MARK: Control

    func start() async {
        if manager == nil { await install() }
        guard let manager else { return }
        do {
            try manager.connection.startVPNTunnel()
            lastError = nil
        } catch {
            lastError = error.localizedDescription
        }
    }

    func stop() {
        manager?.connection.stopVPNTunnel()
    }

    // MARK: IPC

    @discardableResult
    func send(_ request: TunnelRequest) async -> TunnelResponse? {
        guard let session = manager?.connection as? NETunnelProviderSession,
              session.status == .connected || session.status == .connecting
        else { return nil }

        return await withCheckedContinuation { continuation in
            do {
                try session.sendProviderMessage(request.encoded) { data in
                    continuation.resume(returning: data.flatMap(TunnelResponse.decode))
                }
            } catch {
                continuation.resume(returning: nil)
            }
        }
    }

    func refreshStatus() async {
        guard case .status(let status)? = await send(.status) else { return }
        tunnelStatus = status
    }
}

extension NEVPNStatus {
    var label: String {
        switch self {
        case .invalid: return "Not installed"
        case .disconnected: return "Disconnected"
        case .connecting: return "Connecting…"
        case .connected: return "Connected"
        case .reasserting: return "Reconnecting…"
        case .disconnecting: return "Disconnecting…"
        @unknown default: return "Unknown"
        }
    }

    var isBusy: Bool { self == .connecting || self == .disconnecting || self == .reasserting }
}
