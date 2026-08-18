import Foundation

/// What the library holds on a first run.
///
/// Both are short on purpose: a first-run document has to finish rendering while
/// the user is still watching, or the app's first impression is a progress bar.
enum SampleLibrary {
    /// Ordered oldest first: the store sorts newest-first, so this is what puts
    /// the primer at the top of a first run.
    static var documents: [Document] {
        [
            Document(
                title: "The Wonderful Wizard of Oz",
                source: .sample,
                origin: "L. Frank Baum, 1900 — public domain",
                text: oz,
                createdAt: Date(timeIntervalSinceNow: -60)
            ),
            Document(
                title: "How Aloud works",
                source: .sample,
                origin: "Included with the app",
                text: primer
            ),
        ]
    }

    private static let primer = """
    Aloud turns anything you can read into something you can listen to. Paste a \
    passage, hand it a link, open a PDF, or photograph a printed page, and it \
    reads the result out loud while highlighting each word as it is spoken.

    The interesting part is that last bit. Playing audio is easy. Knowing which \
    word is being spoken at the fourteen-second mark, so the highlight lands on \
    it, is the problem the whole app is built around.

    Aloud solves it the way the commercial reading apps do. Before playback \
    starts, the text is synthesised into an audio file, and while that happens \
    the synthesiser announces each word it is about to say. Counting the audio \
    frames handed over up to that moment gives the timestamp of the word. The \
    result is a table of speech marks: every word, its position in the text, and \
    its position in the audio.

    Once that table exists, everything else falls out of it. Highlighting is a \
    lookup by time. Tapping a word is a lookup in the other direction. Scrubbing \
    is free, because the audio is a file rather than a performance in progress. \
    Even reading speed becomes a playback setting instead of a reason to start \
    over, because the marks were written in normal time and the player stretches \
    time underneath them.

    Try it. Drag the scrubber and watch the highlight land where you left it. \
    Then switch to the live engine in settings and try the same thing, and you \
    will see exactly what the extra work up front was buying.
    """

    private static let oz = """
    Dorothy lived in the midst of the great Kansas prairies, with Uncle Henry, \
    who was a farmer, and Aunt Em, who was the farmer's wife. Their house was \
    small, for the lumber to build it had to be carried by wagon many miles. \
    There were four walls, a floor and a roof, which made one room; and this \
    room contained a rusty looking cookstove, a cupboard for the dishes, a \
    table, three or four chairs, and the beds.

    When Dorothy stood in the doorway and looked around, she could see nothing \
    but the great gray prairie on every side. Not a tree nor a house broke the \
    broad sweep of flat country that reached to the edge of the sky in all \
    directions. The sun had baked the plowed land into a gray mass, with little \
    cracks running through it.

    Today, however, they were not playing. Uncle Henry sat upon the doorstep and \
    looked anxiously at the sky, which was even grayer than usual. Dorothy stood \
    in the door with Toto in her arms, and looked at the sky too. Aunt Em was \
    washing the dishes.

    From the far north they heard a low wail of the wind, and Uncle Henry and \
    Dorothy could see where the long grass bowed in waves before the coming \
    storm. There now came a sharp whistling in the air from the south, and as \
    they turned their eyes that way they saw ripples in the grass coming from \
    that direction also.
    """
}
