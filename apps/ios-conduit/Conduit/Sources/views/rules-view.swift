import SwiftUI

struct RulesView: View {
    @EnvironmentObject private var store: ProfileStore
    @State private var editing: Rule?
    @State private var showingTester = false

    var body: some View {
        ZStack {
            BackdropView()
            List {
                Section {
                    ForEach(store.profile.rules) { rule in
                        row(rule)
                    }
                    .onDelete { store.profile.rules.remove(atOffsets: $0) }
                    .onMove { store.profile.rules.move(fromOffsets: $0, toOffset: $1) }
                    .listRowBackground(Palette.surface)
                } header: {
                    Text("Matched top to bottom, first hit wins")
                        .foregroundStyle(Palette.textSecondary)
                }
            }
            .plainListStyling()
        }
        .navigationTitle("Rules")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { showingTester = true } label: { Image(systemName: "magnifyingglass") }
                Button {
                    let rule = Rule()
                    store.profile.rules.insert(rule, at: max(0, store.profile.rules.count - 1))
                    editing = rule
                } label: {
                    Image(systemName: "plus")
                }
                EditButton()
            }
        }
        .sheet(item: $editing) { rule in
            RuleEditView(rule: rule) { updated in
                guard let index = store.profile.rules.firstIndex(where: { $0.id == updated.id }) else { return }
                store.profile.rules[index] = updated
            }
        }
        .sheet(isPresented: $showingTester) { RuleTesterView() }
    }

    private func row(_ rule: Rule) -> some View {
        Button { editing = rule } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(rule.type.rawValue)
                            .font(.caption2.weight(.semibold))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(Palette.surfaceStrong, in: Capsule())
                            .foregroundStyle(Palette.textSecondary)
                        if rule.type.takesValue {
                            Text(rule.value)
                                .font(.system(.footnote, design: .monospaced))
                                .foregroundStyle(Palette.text)
                        }
                    }
                    if rule.noResolve {
                        Text("no-resolve").font(.caption2).foregroundStyle(Palette.textFaint)
                    }
                }
                Spacer()
                Text(store.profile.name(for: rule.policy))
                    .font(.caption.weight(.medium))
                    .foregroundStyle(policyColor(rule.policy))
            }
            .opacity(rule.enabled ? 1 : 0.4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func policyColor(_ policy: Policy) -> Color {
        switch policy {
        case .direct: return Palette.textSecondary
        case .reject: return Palette.danger
        case .proxy, .group: return Palette.accent
        }
    }
}

struct RuleEditView: View {
    @EnvironmentObject private var store: ProfileStore
    @Environment(\.dismiss) private var dismiss
    @State var rule: Rule
    var onSave: (Rule) -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section("Match") {
                    Picker("Type", selection: $rule.type) {
                        ForEach(RuleType.allCases) { type in
                            Text(type.rawValue).tag(type)
                        }
                    }
                    if rule.type.takesValue {
                        TextField(rule.type.placeholder, text: $rule.value)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                    if rule.type.needsAddress {
                        Toggle("no-resolve", isOn: $rule.noResolve)
                    }
                    Toggle("Enabled", isOn: $rule.enabled)
                }

                Section("Policy") {
                    PolicyPicker(selection: $rule.policy)
                }

                Section("Text form") {
                    Text(rule.text)
                        .font(.system(.caption, design: .monospaced))
                        .textSelection(.enabled)
                }
            }
            .navigationTitle("Rule")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { onSave(rule); dismiss() }
                        .disabled(rule.type.takesValue && rule.value.isEmpty)
                }
            }
        }
    }
}

struct PolicyPicker: View {
    @EnvironmentObject private var store: ProfileStore
    @Binding var selection: Policy

    var body: some View {
        Picker("Policy", selection: Binding(
            get: { selection.token },
            set: { token in if let policy = Policy(token: token) { selection = policy } }
        )) {
            Text("DIRECT").tag(Policy.direct.token)
            Text("REJECT").tag(Policy.reject.token)
            ForEach(store.profile.groups) { group in
                Text(group.name).tag(Policy.group(group.id).token)
            }
            ForEach(store.profile.servers) { server in
                Text(server.displayName).tag(Policy.proxy(server.id).token)
            }
        }
        .pickerStyle(.navigationLink)
    }
}

/// Answers "why did that go direct?" without having to make the request —
/// the same engine, run once against a host you type.
struct RuleTesterView: View {
    @EnvironmentObject private var store: ProfileStore
    @Environment(\.dismiss) private var dismiss

    @State private var host = ""
    @State private var port = "443"
    @State private var result: ProxyEngine.Decision?
    @State private var isMatching = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Target") {
                    TextField("Host", text: $host)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Port", text: $port).keyboardType(.numberPad)
                    Button("Match") { Task { await match() } }
                        .disabled(host.isEmpty || isMatching)
                }

                if let result {
                    Section("Result") {
                        LabeledContent("Matched", value: result.match.reason)
                        LabeledContent("Policy", value: result.label)
                        LabeledContent("Dials", value: result.resolved.label)
                    }
                }
            }
            .navigationTitle("Test a host")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }

    private func match() async {
        isMatching = true
        let engine = ProxyEngine(profile: store.profile, log: .shared, latency: store.latency)
        let target = NetTarget(host: host.trimmingCharacters(in: .whitespaces),
                               port: UInt16(port) ?? 443)
        result = await engine.decide(target)
        isMatching = false
    }
}
