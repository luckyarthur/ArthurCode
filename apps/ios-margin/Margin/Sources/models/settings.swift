import Foundation
import Observation

/// User preferences, in `UserDefaults` because there are three of them.
@Observable
final class Settings {
    /// Whether to analyse an entry the moment it is saved. Off means the user
    /// taps to analyse, which some people want in a journal — the point of
    /// writing is sometimes that nothing reads it.
    var analyseOnSave: Bool {
        didSet { UserDefaults.standard.set(analyseOnSave, forKey: Keys.analyseOnSave) }
    }

    /// Whether the reflection may search past entries. This is the difference
    /// between the model seeing one entry and seeing the journal, and it is a
    /// privacy decision even though nothing leaves the device — so it is the
    /// user's to make.
    var allowsPastEntrySearch: Bool {
        didSet { UserDefaults.standard.set(allowsPastEntrySearch, forKey: Keys.allowsPastEntrySearch) }
    }

    /// Warmth of the reflection prose, mapped onto sampling temperature in
    /// `ReflectionWriter`. Extraction ignores it and always runs greedy.
    var reflectionWarmth: Double {
        didSet { UserDefaults.standard.set(reflectionWarmth, forKey: Keys.reflectionWarmth) }
    }

    private enum Keys {
        static let analyseOnSave = "analyseOnSave"
        static let allowsPastEntrySearch = "allowsPastEntrySearch"
        static let reflectionWarmth = "reflectionWarmth"
    }

    init() {
        let defaults = UserDefaults.standard
        defaults.register(defaults: [
            Keys.analyseOnSave: true,
            Keys.allowsPastEntrySearch: true,
            Keys.reflectionWarmth: 0.7,
        ])
        analyseOnSave = defaults.bool(forKey: Keys.analyseOnSave)
        allowsPastEntrySearch = defaults.bool(forKey: Keys.allowsPastEntrySearch)
        reflectionWarmth = defaults.double(forKey: Keys.reflectionWarmth)
    }
}
