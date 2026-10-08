import SwiftUI

@main
struct MarginApp: App {
    @State private var store = EntryStore()
    @State private var availability = ModelAvailability()
    @State private var settings = Settings()

    var body: some Scene {
        WindowGroup {
            LibraryView()
                .environment(store)
                .environment(availability)
                .environment(settings)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
        }
    }
}
