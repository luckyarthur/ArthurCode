import Foundation

/// Seed passages, chosen to be dense with the cases a lookup table cannot
/// handle.
///
/// Every one of these contains at least one token whose correct reading depends
/// on the words around it — the same abbreviation expanding two ways, a number
/// that is a year in one clause and a quantity in the next. That is the entire
/// argument for spending a language model on this rather than a regex, so the
/// samples have to demonstrate it on first launch or the app argues for nothing.
enum SamplePassages {
    static var all: [Passage] {
        let day = TimeInterval(86_400)
        let now = Date()
        return [
            Passage(
                title: "The same abbreviation, twice",
                text: """
                Dr. Okonkwo drove from St. Louis to a clinic on Elm Dr., just off Main St., \
                arriving at 4:15 p.m. on Tues. She had read the file on the plane; by the \
                time she landed she had read it twice.
                """,
                createdAt: now.addingTimeInterval(-1 * day)
            ),
            Passage(
                title: "Numbers that are not quantities",
                text: """
                The 1996 audit found 1,996 unreconciled entries worth $1,400 each, or about \
                £2.2M in total. Section 3.1 of ISO 8601 covers the date format; the ticket is \
                #3401 and the room is 3401.
                """,
                createdAt: now.addingTimeInterval(-3 * day)
            ),
            Passage(
                title: "Acronyms, initialisms and neither",
                text: """
                The IEEE spec says the SQL layer should expose an API over HTTPS. NASA uses \
                the same approach; so does the WHO. On iOS you would reach for URLSession, \
                though a CLI works too. Ask the CEO, cc the CTO, and re: the deadline — ASAP.
                """,
                createdAt: now.addingTimeInterval(-6 * day)
            ),
            Passage(
                title: "Units, symbols and maths",
                text: """
                Heat the sample to 180 °C (356 °F) for 20–25 min, then cool at ~2 °C/min. \
                The tolerance is ±0.5 mm and the ratio is 3:2. At 60 mph that is roughly \
                97 km/h. See fig. 4 & table 2, pp. 31–33, e.g. the second column.
                """,
                createdAt: now.addingTimeInterval(-9 * day)
            ),
        ]
    }
}
