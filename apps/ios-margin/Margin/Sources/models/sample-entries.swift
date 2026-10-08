import Foundation

/// Seed entries for a first launch.
///
/// They are written to share threads — the same two people, a running argument
/// with the same job, one place that recurs — because a search tool over three
/// unrelated entries can only ever return nothing, and a tool that always
/// returns nothing looks identical to a tool that is broken.
enum SampleEntries {
    static var all: [Entry] {
        let day = TimeInterval(86_400)
        let now = Date()
        return [
            Entry(
                text: """
                Third week of the migration and I finally admitted to Priya that the \
                estimate was fantasy. She took it better than I did. We rewrote the \
                plan on the whiteboard in about forty minutes, which rather suggests \
                the original one was never worth the six days I spent on it.

                Walked home along the canal instead of taking the tube. Needed the hour.
                """,
                createdAt: now.addingTimeInterval(-2 * day)
            ),
            Entry(
                text: """
                Slept badly. Kept turning over the thing Daniel said about staying \
                another year — that the work will still be here whether or not I am, \
                and that this is either comforting or damning depending on the day.

                Ran the numbers again over breakfast. They say what they said last time.
                """,
                createdAt: now.addingTimeInterval(-9 * day)
            ),
            Entry(
                text: """
                Good day, and I want to write it down while it is still true, because \
                I have noticed I only ever open this thing when something has gone wrong.

                Shipped the importer. Priya found the one bug that mattered in about \
                four minutes flat. Bought the expensive coffee on the way back and sat \
                by the canal for a bit with no phone.
                """,
                createdAt: now.addingTimeInterval(-16 * day)
            ),
            Entry(
                text: """
                A year ago today I wrote that I would give it six more months. I have \
                no memory of writing that and would have sworn it was longer.

                Not doing anything about it tonight. Just noting it.
                """,
                createdAt: now.addingTimeInterval(-31 * day)
            ),
        ]
    }
}
