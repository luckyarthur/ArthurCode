import SwiftUI

struct ServersView: View {
    @EnvironmentObject private var store: ProfileStore
    @State private var showingAdd = false
    @State private var editing: ProxyServer?
    @State private var isProbing = false

    var body: some View {
        ZStack {
            BackdropView()
            content
        }
        .navigationTitle("Nodes")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { Task { await probeAll() } } label: {
                    Image(systemName: isProbing ? "bolt.horizontal" : "bolt.horizontal.circle")
                }
                .disabled(isProbing || store.profile.servers.isEmpty)

                Button { showingAdd = true } label: { Image(systemName: "plus") }
            }
        }
        .sheet(isPresented: $showingAdd) { AddServerView() }
        .sheet(item: $editing) { server in
            ServerEditView(server: server) { store.update($0) }
        }
    }

    @ViewBuilder
    private var content: some View {
        if store.profile.servers.isEmpty {
            emptyState
        } else {
            List {
                ForEach(sections, id: \.title) { section in
                    Section {
                        ForEach(section.servers) { server in
                            row(server)
                        }
                        .onDelete { offsets in delete(offsets, in: section.servers) }
                    } header: {
                        Text(section.title).foregroundStyle(Palette.textSecondary)
                    }
                    .listRowBackground(Palette.surface)
                }
            }
            .plainListStyling()
        }
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            Image(systemName: "server.rack").font(.system(size: 42)).foregroundStyle(Palette.textFaint)
            Text("No nodes yet").font(.headline).foregroundStyle(Palette.text)
            Text("Paste an ss://, trojan://, vmess:// or vless:// link, add one by hand, or subscribe to a list in Settings.")
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(Palette.textSecondary)
            Button("Add a node") { showingAdd = true }
                .buttonStyle(.borderedProminent)
                .padding(.top, 4)
        }
        .padding(32)
    }

    private func row(_ server: ProxyServer) -> some View {
        Button { editing = server } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(server.displayName)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.text)
                    HStack(spacing: 6) {
                        Text(server.proto.label)
                        Text("·")
                        Text("\(server.host):\(String(server.port))")
                    }
                    .font(.caption)
                    .foregroundStyle(Palette.textSecondary)
                }
                Spacer()
                if !server.proto.canDial {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.caption)
                        .foregroundStyle(Palette.warning)
                }
                Text(latencyLabel(store.latency[server.id]))
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(latencyColor(store.latency[server.id]))
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private struct Section2 { let title: String; let servers: [ProxyServer] }

    /// Nodes group under the subscription they came from, manual ones together.
    private var sections: [Section2] {
        var result: [Section2] = []
        let manual = store.profile.servers.filter { $0.subscriptionID == nil }
        if !manual.isEmpty { result.append(Section2(title: "Manual", servers: manual)) }
        for subscription in store.profile.subscriptions {
            let owned = store.profile.servers.filter { $0.subscriptionID == subscription.id }
            if !owned.isEmpty { result.append(Section2(title: subscription.displayName, servers: owned)) }
        }
        return result
    }

    private func delete(_ offsets: IndexSet, in servers: [ProxyServer]) {
        for index in offsets { store.profile.removeServer(servers[index].id) }
    }

    private func probeAll() async {
        isProbing = true
        let servers = store.profile.servers
        let settings = store.profile.general
        await LatencyProber.probeAll(servers, settings: settings) { id, milliseconds in
            Task { @MainActor in store.latency[id] = milliseconds }
        }
        isProbing = false
    }
}

/// Paste-a-link or fill-in-a-form, in one sheet — the two ways nodes arrive.
struct AddServerView: View {
    @EnvironmentObject private var store: ProfileStore
    @Environment(\.dismiss) private var dismiss

    @State private var pasted = ""
    @State private var parseResult: String?
    @State private var manual = ProxyServer()

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextEditor(text: $pasted)
                        .frame(minHeight: 90)
                        .font(.system(.footnote, design: .monospaced))
                        // Without these, autocorrect helpfully turns "ss://"
                        // into "As://" and nothing parses.
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Import") { importPasted() }
                        .disabled(pasted.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    if let parseResult {
                        Text(parseResult).font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                } header: {
                    Text("Paste links")
                } footer: {
                    Text("One link per line. ss://, trojan://, vmess://, vless://, socks5:// and http:// are understood.")
                }

                ServerFields(server: $manual)

                Section {
                    Button("Add node") {
                        store.addServer(manual)
                        dismiss()
                    }
                    .disabled(manual.host.isEmpty)
                }
            }
            .navigationTitle("Add node")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func importPasted() {
        let nodes = ProxyURI.parseAll(pasted)
        guard !nodes.isEmpty else {
            parseResult = "Nothing could be parsed from that."
            return
        }
        nodes.forEach { store.addServer($0) }
        dismiss()
    }
}

struct ServerEditView: View {
    @Environment(\.dismiss) private var dismiss
    @State var server: ProxyServer
    var onSave: (ProxyServer) -> Void

    @State private var copied = false

    var body: some View {
        NavigationStack {
            Form {
                ServerFields(server: $server)

                Section("Share link") {
                    Text(ProxyURI.string(for: server))
                        .font(.system(.caption, design: .monospaced))
                        .textSelection(.enabled)
                    Button(copied ? "Copied" : "Copy link") {
                        UIPasteboard.general.string = ProxyURI.string(for: server)
                        copied = true
                    }
                }

                if !server.proto.canDial {
                    Section {
                        Label("\(server.proto.label) can be stored and shared, but this build cannot dial it — its request header needs a cipher CryptoKit does not expose.",
                              systemImage: "exclamationmark.triangle")
                            .font(.caption)
                            .foregroundStyle(Palette.warning)
                    }
                }
            }
            .navigationTitle(server.displayName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { onSave(server); dismiss() }
                }
            }
        }
    }
}

/// The protocol-dependent form, shared by add and edit.
struct ServerFields: View {
    @Binding var server: ProxyServer

    var body: some View {
        Section("Node") {
            TextField("Name", text: $server.name)
            Picker("Protocol", selection: $server.proto) {
                ForEach(ProxyProtocol.allCases) { proto in
                    Text(proto.label).tag(proto)
                }
            }
            TextField("Host", text: $server.host)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            TextField("Port", value: $server.port, format: .number.grouping(.never))
                .keyboardType(.numberPad)
        }

        Section("Credentials") {
            if server.proto.usesCipher {
                Picker("Cipher", selection: $server.cipher) {
                    ForEach(ShadowsocksCipher.allCases) { cipher in
                        Text(cipher.rawValue).tag(cipher)
                    }
                }
            }
            if server.proto.usesUUID {
                TextField("UUID", text: $server.uuid)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
            if server.proto.usesUsername {
                TextField("Username (optional)", text: $server.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
            if !server.proto.usesUUID {
                SecureField("Password", text: $server.password)
            }
        }

        Section("TLS") {
            Toggle("Use TLS", isOn: $server.tls)
                .disabled(server.proto == .trojan) // trojan is TLS by definition
            TextField("SNI (defaults to host)", text: $server.sni)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Toggle("Skip certificate verification", isOn: $server.skipCertVerify)
        }
    }
}
