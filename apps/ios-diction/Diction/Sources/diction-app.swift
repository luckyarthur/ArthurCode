import SwiftUI

@main
struct DictionApp: App {
    @State private var store = PassageStore()
    @State private var availability = ModelAvailability()
    @State private var settings = Settings()

    var body: some Scene {
        WindowGroup {
            PassageListView()
                .environment(store)
                .environment(availability)
                .environment(settings)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
        }
    }
}
