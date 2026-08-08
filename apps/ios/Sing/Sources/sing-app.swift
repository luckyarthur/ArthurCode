import SwiftUI

@main
struct SingApp: App {
    @StateObject private var store = TakeStore.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .preferredColorScheme(.dark)
        }
    }
}

struct RootView: View {
    var body: some View {
        TabView {
            NavigationStack {
                LibraryView()
            }
            .tabItem { Label("Songs", systemImage: "music.note.list") }

            NavigationStack {
                TakesView()
            }
            .tabItem { Label("Takes", systemImage: "waveform") }
        }
        .tint(Palette.accent)
    }
}
