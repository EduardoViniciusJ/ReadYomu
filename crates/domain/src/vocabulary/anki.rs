//! The saved words as a text file that Anki imports.

/// One card: the word and its sentence in front, the translation and the book behind.
#[derive(Debug, Clone, Copy)]
pub struct Card<'a> {
    /// Importing the same id again updates the card instead of adding another.
    pub id: &'a str,
    pub word: &'a str,
    pub sentence: &'a str,
    pub translation: &'a str,
    pub book: &'a str,
}

/// Tells Anki the separator, that the fields are HTML and which column is the id.
const HEADERS: &str = "#separator:tab\n#html:true\n#guid column:1\n#columns:Id\tFront\tBack\n";

pub fn anki_file(cards: &[Card]) -> String {
    let lines: String = cards.iter().map(line).collect();
    format!("{HEADERS}{lines}")
}

fn line(card: &Card) -> String {
    let front = filled(
        format!("<b>{}</b>", escaped(card.word)),
        &escaped(card.sentence),
    );
    let book = format!("<i>{}</i>", escaped(card.book));
    let back = match card.translation {
        "" => book,
        translation => filled(escaped(translation), &book),
    };
    format!("{}\t{front}\t{back}\n", card.id)
}

/// `second` under `first`, when there is one.
fn filled(first: String, second: &str) -> String {
    match second {
        "" => first,
        second => format!("{first}<br><br>{second}"),
    }
}

/// Text from a book, shown as it is: nothing in it is markup or a tag of Anki, such as
/// `[sound:…]`, and nothing ends a column or a line.
/// Without quotes of its own, no field needs to be quoted.
fn escaped(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('[', "&#91;")
        .replace(']', "&#93;")
        .replace(['\t', '\r', '\n'], " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "#separator:tab\n#html:true\n#guid column:1\n#columns:Id\tFront\tBack\n";

    fn card<'a>(word: &'a str, sentence: &'a str, translation: &'a str) -> Card<'a> {
        Card {
            id: "0197-a",
            word,
            sentence,
            translation,
            book: "Duna",
        }
    }

    #[test]
    fn the_headers_tell_how_to_read_the_file() {
        assert_eq!(anki_file(&[]), HEADER);
    }

    #[test]
    fn a_word_is_one_line_with_its_id_first() {
        let file = anki_file(&[card("año", "Feliz año nuevo.", "ano")]);
        let line = "0197-a\t<b>año</b><br><br>Feliz año nuevo.\tano<br><br><i>Duna</i>\n";
        assert_eq!(file, format!("{HEADER}{line}"));
    }

    #[test]
    fn a_word_with_no_sentence_or_translation_leaves_no_gap() {
        let file = anki_file(&[card("año", "", "")]);
        let line = "0197-a\t<b>año</b>\t<i>Duna</i>\n";
        assert_eq!(file, format!("{HEADER}{line}"));
    }

    /// The text of a book is not to be trusted: the card shows it, and runs nothing.
    #[test]
    fn book_text_cannot_become_markup_or_break_the_columns() {
        let file = anki_file(&[card("\"a\"", "<script>x()</script> & 'b'\tc\r\nd", "#e")]);
        let line = file.strip_prefix(HEADER).expect("headers");
        assert_eq!(
            line,
            "0197-a\t<b>&quot;a&quot;</b><br><br>&lt;script&gt;x()&lt;/script&gt; &amp; 'b' c  d\t#e<br><br><i>Duna</i>\n"
        );
    }

    /// Anki reads its own tags in a field, such as a sound to play or LaTeX to run.
    #[test]
    fn book_text_cannot_be_read_as_a_tag_of_anki() {
        let tags = "[sound:http://x/a.mp3] [latex]x[/latex] [$]y[/$]";
        let file = anki_file(&[Card {
            book: tags,
            ..card(tags, tags, tags)
        }]);
        let line = file.strip_prefix(HEADER).expect("headers");
        assert!(!line.contains(['[', ']']), "{line}");
        assert!(line.contains("&#91;sound:http://x/a.mp3&#93;"), "{line}");
    }
}
