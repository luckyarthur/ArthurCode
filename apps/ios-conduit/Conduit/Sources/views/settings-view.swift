import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var store: ProfileStore
    @EnvironmentObject private var service: ProxyService

    @State private var showingSubscription = false
    @State private var showingGeoIP = false
    @State private var refreshing: UUID?

    var body: some View {
        ZStack {
            BackdropView()
            Form {
                listenerSection
                routingSection
                subscriptionSection
                dataSection
                aboutSection
            }
            .plainListStyling()
        }
        .navigationTitle("Settings")
        .sheet(isPresented: $showingSubscription) { SubscriptionEditView() }
        .sheet(isPresented: $showingGeoIP) { GeoIPImportView() }
    }

    // MARK: Listeners

    private var listenerSection: some View {
        Section {
            // `.grouping(.never)` — a port is an identifier, not a quantity,
            // and the default locale format renders 1080 as "1,080".
            LabeledContent("SOCKS5 port") {
                TextField("1080", value: $store.profile.general.socksPort,
                          format: .number.grouping(.never))
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
            }
            LabeledContent("HTTP port") {
                TextField("8080", value: $store.profile.general.httpPort,
                          format: .number.grouping(.never))
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
            }
            Toggle("Allow LAN", isOn: $store.profile.general.allowLAN)
        } header: {
            Text("Local listeners")
        } footer: {
            Text(service.isRunning
                 ? "Changing a port restarts the listeners."
                 : "Point a browser, another device, or curl -x at these once the engine is running.")
        }
    }

    // MARK: Routing

    private var routingSection: some View {
        Section {
            Toggle("Bypass private addresses", isOn: $store.profile.general.bypassLAN)
            LabeledContent("Connect timeout") {
                Text("\(Int(store.profile.general.connectTimeout)) s").foregroundStyle(Palette.textSecondary)
            }
            Slider(value: $store.profile.general.connectTimeout, in: 2...30, step: 1)
            TextField("Latency test URL", text: $store.profile.general.latencyTestURL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Picker("Log level", selection: $store.profile.general.logLevel) {
                ForEach(GeneralSettings.LogLevel.allCases) { level in
                    Text(level.label).tag(level)
                }
            }
        } header: {
            Text("Routing")
        } footer: {
            Text("Private addresses are answered before the rule list, so a LAN device never leaves the network by accident.")
        }
    }

    // MARK: Subscriptions

    private var subscriptionSection: some View {
        Section {
            ForEach(store.profile.subscriptions) { subscription in
                VStack(alignment: .leading, spacing: 4) {
                    Text(subscription.displayName).font(.footnote).foregroundStyle(Palette.text)
                    if let error = subscription.lastError {
                        Text(error).font(.caption2).foregroundStyle(Palette.danger)
                    } else if let updated = subscription.lastUpdated {
                        Text("\(subscription.lastNodeCount) nodes · \(updated.formatted(date: .abbreviated, time: .shortened))")
                            .font(.caption2)
                            .foregroundStyle(Palette.textSecondary)
                    } else {
                        Text("Never refreshed").font(.caption2).foregroundStyle(Palette.textSecondary)
                    }
                }
                .swipeActions {
                    Button("Delete", role: .destructive) {
                        store.profile.subscriptions.removeAll { $0.id == subscription.id }
                    }
                    Button("Refresh") { Task { await refresh(subscription) } }
                }
            }
            .onDelete { store.profile.subscriptions.remove(atOffsets: $0) }

            Button("Add subscription") { showingSubscription = true }
            if !store.profile.subscriptions.isEmpty {
                Button("Refresh all") {
                    Task { for subscription in store.profile.subscriptions { await refresh(subscription) } }
                }
                .disabled(refreshing != nil)
            }
        } header: {
            Text("Subscriptions")
        } footer: {
            Text("Swipe a subscription to refresh it. Nodes keep their identity across a refresh, so group membership survives.")
        }
    }

    // MARK: Data

    private var dataSection: some View {
        Section {
            Button("Import a GEOIP list") { showingGeoIP = true }
            LabeledContent("GEOIP CN ranges") {
                Text("\(GeoIPDatabase.shared.rangeCount(country: "CN"))")
                    .foregroundStyle(Palette.textSecondary)
            }
            Button("Reset to the starter profile", role: .destructive) {
                service.stop()
                store.profile = .starter
            }
        } header: {
            Text("Data")
        } footer: {
            Text(SharedContainer.isShared
                 ? "Profile stored in the shared App Group container."
                 : "No App Group in this build — the profile lives in the app's own Documents directory, so the tunnel extension cannot read it.")
        }
    }

    private var aboutSection: some View {
        Section("About") {
            LabeledContent("Nodes", value: "\(store.profile.servers.count)")
            LabeledContent("Rules", value: "\(store.profile.rules.count)")
            LabeledContent("Engine", value: service.isRunning ? "running" : "stopped")
        }
    }

    private func refresh(_ subscription: Subscription) async {
        refreshing = subscription.id
        do {
            let nodes = try await SubscriptionFetcher.fetch(subscription)
            store.merge(nodes: nodes, for: subscription.id)
        } catch {
            store.recordSubscriptionError(error.localizedDescription, for: subscription.id)
        }
        refreshing = nil
    }
}

struct SubscriptionEditView: View {
    @EnvironmentObject private var store: ProfileStore
    @Environment(\.dismiss) private var dismiss

    @State private var subscription = Subscription()
    @State private var isFetching = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Subscription") {
                    TextField("Name", text: $subscription.name)
                    TextField("URL", text: $subscription.url)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                }
                if let error {
                    Section { Text(error).font(.caption).foregroundStyle(Palette.danger) }
                }
            }
            .navigationTitle("Add subscription")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { Task { await add() } }
                        .disabled(subscription.url.isEmpty || isFetching)
                }
            }
        }
    }

    private func add() async {
        isFetching = true
        error = nil
        do {
            let nodes = try await SubscriptionFetcher.fetch(subscription)
            store.profile.subscriptions.append(subscription)
            store.merge(nodes: nodes, for: subscription.id)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
        isFetching = false
    }
}

struct GeoIPImportView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var country = "CN"
    @State private var text = ""
    @State private var message: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Country code") {
                    TextField("CN", text: $country)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                }
                Section {
                    TextEditor(text: $text)
                        .frame(minHeight: 200)
                        .font(.system(.caption, design: .monospaced))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("CIDR list")
                } footer: {
                    Text("One CIDR per line. The imported list replaces the abbreviated one that ships with the app.")
                }
                if let message {
                    Section { Text(message).font(.caption).foregroundStyle(Palette.textSecondary) }
                }
            }
            .navigationTitle("Import GEOIP")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Import") { save() }
                        .disabled(text.isEmpty || country.isEmpty)
                }
            }
        }
    }

    private func save() {
        do {
            try GeoIPDatabase.shared.importList(text, country: country)
            message = "Imported \(GeoIPDatabase.shared.rangeCount(country: country)) ranges."
            dismiss()
        } catch {
            message = error.localizedDescription
        }
    }
}
