import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var store: ProfileStore
    @EnvironmentObject private var service: ProxyService
    @EnvironmentObject private var log: ConnectionLog
    @EnvironmentObject private var vpn: VPNController

    var body: some View {
        ZStack {
            BackdropView()
            ScrollView {
                VStack(spacing: 18) {
                    powerCard
                    if let error = service.lastError { errorCard(error) }
                    trafficCard
                    ForEach(store.profile.groups) { group in
                        GroupPickerCard(group: group)
                    }
                    endpointCard
                    tunnelCard
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 32)
            }
        }
        .navigationTitle("Conduit")
        .onChange(of: store.profile) { _, profile in
            // Adopting a changed rule list means rebuilding the engine, so the
            // listeners are restarted rather than mutated underneath a live one.
            if service.isRunning { service.start(profile: profile, latency: store.latency) }
        }
    }

    // MARK: Power

    private var powerCard: some View {
        VStack(spacing: 16) {
            Button {
                if service.isRunning {
                    service.stop()
                } else {
                    service.start(profile: store.profile, latency: store.latency)
                }
            } label: {
                ZStack {
                    Circle()
                        .fill(service.isRunning ? AnyShapeStyle(Palette.accentGradient)
                                                : AnyShapeStyle(Palette.surfaceStrong))
                        .frame(width: 132, height: 132)
                    Circle()
                        .stroke(service.isRunning ? Palette.accent.opacity(0.4) : Palette.stroke, lineWidth: 1)
                        .frame(width: 152, height: 152)
                    Image(systemName: "power")
                        .font(.system(size: 44, weight: .medium))
                        .foregroundStyle(service.isRunning ? Palette.background : Palette.textSecondary)
                }
            }
            .buttonStyle(.plain)
            .padding(.top, 8)

            Text(service.isRunning ? "Engine running" : "Engine stopped")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Palette.text)

            Text(service.isRunning
                 ? "Rules are matching. Final policy: \(store.profile.name(for: store.profile.finalPolicy))"
                 : "Start the engine to open the local SOCKS and HTTP listeners.")
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(Palette.textSecondary)
                .padding(.horizontal, 12)
                .padding(.bottom, 6)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .card()
    }

    private func errorCard(_ message: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.danger)
            Text(message).font(.footnote).foregroundStyle(Palette.text)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .card()
    }

    // MARK: Traffic

    private var trafficCard: some View {
        HStack(spacing: 0) {
            statistic("Upload", byteLabel(log.totalUploaded), "arrow.up")
            divider
            statistic("Download", byteLabel(log.totalDownloaded), "arrow.down")
            divider
            statistic("Active", "\(log.activeCount)", "dot.radiowaves.left.and.right")
        }
        .padding(.vertical, 16)
        .card()
    }

    private var divider: some View {
        Rectangle().fill(Palette.stroke).frame(width: 1, height: 34)
    }

    private func statistic(_ title: String, _ value: String, _ symbol: String) -> some View {
        VStack(spacing: 6) {
            Label(title, systemImage: symbol)
                .font(.caption2)
                .foregroundStyle(Palette.textSecondary)
            Text(value)
                .font(.system(.body, design: .rounded).weight(.semibold))
                .foregroundStyle(Palette.text)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: Endpoints

    private var endpointCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Local listeners").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
            endpointRow("SOCKS5", store.profile.general.socksPort)
            endpointRow("HTTP", store.profile.general.httpPort)
            Text(store.profile.general.allowLAN
                 ? "Bound to all interfaces — other devices on this network can use them."
                 : "Bound to 127.0.0.1. Turn on “Allow LAN” in Settings to share them.")
                .font(.caption)
                .foregroundStyle(Palette.textSecondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .card()
    }

    private func endpointRow(_ name: String, _ port: Int) -> some View {
        HStack {
            Text(name).font(.footnote).foregroundStyle(Palette.textSecondary)
            Spacer()
            // String(port), not "\(port)" — interpolating an Int into a
            // LocalizedStringKey groups it, and "1,080" is not a port.
            Text("\(store.profile.general.allowLAN ? "0.0.0.0" : "127.0.0.1"):\(String(port))")
                .font(.system(.footnote, design: .monospaced))
                .foregroundStyle(Palette.text)
        }
    }

    // MARK: Tunnel

    private var tunnelCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("System tunnel").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
                Spacer()
                Text(vpn.status.label).font(.caption).foregroundStyle(Palette.textSecondary)
            }

            Text("Installs a VPN profile whose extension runs this same engine and points the system's proxy settings at it. Needs a signed build with the packet-tunnel-provider entitlement.")
                .font(.caption)
                .foregroundStyle(Palette.textSecondary)

            HStack(spacing: 10) {
                Button(vpn.isInstalled ? "Reinstall profile" : "Install profile") {
                    Task { await vpn.install() }
                }
                .buttonStyle(.bordered)

                if vpn.isInstalled {
                    Button(vpn.status == .connected ? "Stop" : "Start") {
                        Task {
                            if vpn.status == .connected { vpn.stop() } else { await vpn.start() }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(vpn.status.isBusy)
                }
            }
            .font(.footnote)

            if let error = vpn.lastError {
                Text(error).font(.caption2).foregroundStyle(Palette.danger)
            }
            if !SharedContainer.isShared {
                Text("App Group unavailable in this build — the profile is stored in the app's own container, so the extension could not read it.")
                    .font(.caption2)
                    .foregroundStyle(Palette.warning)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .card()
    }
}

/// Lets a `select` group be switched without leaving Home — the one control
/// people touch most.
struct GroupPickerCard: View {
    @EnvironmentObject private var store: ProfileStore
    let group: ProxyGroup

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(group.name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
                Spacer()
                Text(group.kind.label).font(.caption2).foregroundStyle(Palette.textSecondary)
            }

            if group.members.isEmpty {
                Text("No members yet — add a node and it joins this group automatically.")
                    .font(.caption).foregroundStyle(Palette.textSecondary)
            } else {
                ForEach(group.members, id: \.token) { member in
                    memberRow(member)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .card()
    }

    private func memberRow(_ member: Policy) -> some View {
        let isSelected = resolvedSelection == member
        return Button {
            guard group.kind == .select,
                  let index = store.profile.groups.firstIndex(where: { $0.id == group.id })
            else { return }
            store.profile.groups[index].selectedToken = member.token
        } label: {
            HStack {
                Image(systemName: isSelected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(isSelected ? Palette.accent : Palette.textFaint)
                Text(store.profile.name(for: member))
                    .foregroundStyle(Palette.text)
                Spacer()
                if case .proxy(let id) = member {
                    Text(latencyLabel(store.latency[id]))
                        .font(.caption)
                        .foregroundStyle(latencyColor(store.latency[id]))
                }
            }
            .font(.footnote)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(group.kind != .select)
    }

    /// `url-test` and `fallback` groups show what they would pick right now.
    private var resolvedSelection: Policy? {
        switch group.kind {
        case .select:
            return group.selected ?? group.members.first
        case .urlTest:
            return group.members.min { lhs, rhs in latency(lhs) < latency(rhs) }
        case .fallback:
            return group.members.first { latency($0) < Int.max } ?? group.members.first
        }
    }

    private func latency(_ policy: Policy) -> Int {
        if case .proxy(let id) = policy { return store.latency[id] ?? Int.max }
        return 0
    }
}
