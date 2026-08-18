import SwiftUI

@main
struct AloudApp: App {
    @State private var store = DocumentStore()
    @State private var settings = Settings()

    var body: some Scene {
        WindowGroup {
            LibraryView()
                .environment(store)
                .environment(settings)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
        }
    }
}
