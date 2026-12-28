use super::*;

const PT: &str = "A casa ficava no fim da rua, depois da ponte velha, e ninguém sabia \
    quem tinha morado ali antes. Quando a noite chegava, as janelas pareciam olhar para \
    quem passava, e as crianças da vizinhança atravessavam para o outro lado.";
const EN: &str = "The house stood at the end of the street, past the old bridge, and \
    nobody knew who had lived there before. When the night came, the windows seemed to \
    watch whoever walked by, and the children would cross to the other side.";
const ES: &str = "La casa estaba al final de la calle, después del puente viejo, y nadie \
    sabía quién había vivido allí antes. Cuando llegaba la noche, las ventanas parecían \
    mirar a los que pasaban, y los niños cruzaban hacia el otro lado.";
const FR: &str = "La maison se trouvait au bout de la rue, après le vieux pont, et \
    personne ne savait qui avait habité là auparavant. Quand la nuit tombait, les fenêtres \
    semblaient regarder les passants, et les enfants traversaient de l'autre côté.";
const DE: &str = "Das Haus stand am Ende der Straße, hinter der alten Brücke, und niemand \
    wusste, wer früher dort gewohnt hatte. Wenn die Nacht kam, schienen die Fenster jeden \
    zu beobachten, der vorbeiging, und die Kinder wechselten auf die andere Seite.";

fn language(declared: Option<&str>, samples: &[&str]) -> Option<String> {
    book_language(declared, samples)
}

#[test]
fn the_text_says_the_language() {
    for (expected, text) in [("pt", PT), ("en", EN), ("es", ES), ("fr", FR), ("de", DE)] {
        assert_eq!(
            language(None, &[text]).as_deref(),
            Some(expected),
            "{expected}"
        );
    }
}

#[test]
fn a_clear_text_wins_over_what_the_file_declares() {
    assert_eq!(language(Some("en"), &[PT]).as_deref(), Some("pt"));
    assert_eq!(language(Some("pt-BR"), &[EN, EN]).as_deref(), Some("en"));
}

#[test]
fn most_of_the_samples_decide() {
    assert_eq!(language(None, &[EN, PT, PT]).as_deref(), Some("pt"));
    assert_eq!(language(Some("pt"), &[EN, PT, EN]).as_deref(), Some("en"));
}

#[test]
fn a_text_that_cannot_tell_leaves_the_declared_language() {
    for text in ["", "   \n ", "Ok.", "12 34 56 78 90 12 34 56 78 90 -- 1999"] {
        assert_eq!(
            language(Some("en-GB"), &[text]).as_deref(),
            Some("en"),
            "{text:?}"
        );
    }
    assert_eq!(language(Some("fr"), &[]).as_deref(), Some("fr"));
}

#[test]
fn the_declared_language_is_read_as_files_write_it() {
    for (declared, expected) in [
        ("en-US", "en"),
        ("EN", "en"),
        (" pt_BR ", "pt"),
        ("eng", "en"),
        ("por", "pt"),
        ("spa", "es"),
        ("fre", "fr"),
        ("fra", "fr"),
        ("ger", "de"),
        ("deu", "de"),
        ("ita", "it"),
        ("fil", "fil"),
    ] {
        assert_eq!(
            language(Some(declared), &[]).as_deref(),
            Some(expected),
            "{declared:?}"
        );
    }
}

#[test]
fn nothing_is_known_without_a_clear_text_or_a_real_tag() {
    assert_eq!(language(None, &[]), None);
    assert_eq!(language(None, &["Ok."]), None);
    for declared in ["", "und", "zxx", "mul", "x", "english", "é1"] {
        assert_eq!(language(Some(declared), &[]), None, "{declared:?}");
    }
}

#[test]
fn a_tie_goes_to_the_declared_language_when_it_is_one_of_the_two() {
    assert_eq!(language(Some("pt-BR"), &[EN, PT]).as_deref(), Some("pt"));
    assert_eq!(language(Some("fr"), &[EN, PT]).as_deref(), Some("en"));
}
