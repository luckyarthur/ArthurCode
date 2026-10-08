import SwiftUI

@main
struct ConduitApp: App {
    @StateObject private var store = ProfileStore.shared
    @StateObject private var service = ProxyService.shared
    @StateObject private var log = ConnectionLog.shared
    @StateObject private var vpn = VPNController.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .environmentObject(service)
                .environmentObject(log)
                .environmentObject(vpn)
                .preferredColorScheme(.dark)
                .task { await vpn.load() }
        }
    }
}

struct RootView: View {
    var body: some View {
        TabView {
            NavigationStack { HomeView() }
                .tabItem { Label("Home", systemImage: "bolt.horizontal.circle") }

            NavigationStack { ServersView() }
                .tabItem { Label("Nodes", systemImage: "server.rack") }

            NavigationStack { RulesView() }
                .tabItem { Label("Rules", systemImage: "list.bullet.indent") }

            NavigationStack { LogsView() }
                .tabItem { Label("Log", systemImage: "waveform.path.ecg") }

            NavigationStack { SettingsView() }
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(Palette.accent)
    }
}
