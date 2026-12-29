use crate::{Chosen, WordSenses};

type Same = fn(&str, &str) -> bool;

/// Points out the sense that shows up in the translated sentence: as it is or, when none
/// does, inflected. Only one, in all the lists; none when nothing matches.
pub fn choose(found: &mut [WordSenses], translation: &str) {
    let sentence = words_of(translation);
    let identical: Same = |word, said| word == said;
    for same in [identical, same_word] {
        for one in found.iter_mut() {
            one.chosen = used(one, &sentence, same);
            if one.chosen.is_some() {
                return;
            }
        }
    }
}

fn used(senses: &WordSenses, sentence: &[String], same: Same) -> Option<Chosen> {
    senses.entries.iter().enumerate().find_map(|(entry, one)| {
        let sense = one.senses.iter().position(|sense| {
            let words = words_of(&sense.text);
            !words.is_empty()
                && words
                    .iter()
                    .all(|word| sentence.iter().any(|said| same(word, said)))
        });
        sense.map(|sense| Chosen { entry, sense })
    })
}

fn words_of(text: &str) -> Vec<String> {
    text.split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_lowercase)
        .collect()
}

/// The start of the word is the same and the ending is not much longer: what was
/// measured with real sentences. In a word of one or two letters nothing is ending.
fn same_word(word: &str, said: &str) -> bool {
    let length = word.chars().count();
    if length <= 2 {
        return word == said;
    }
    let mut stem = word.chars().take(length.saturating_sub(2).max(3));
    let mut letters = said.chars();
    stem.all(|letter| letters.next() == Some(letter)) && said.chars().count() <= length + 4
}

#[cfg(test)]
mod tests {
    use super::choose;
    use crate::{Chosen, Credit, Entry, Sense, WordSenses};

    fn senses(entries: &[&[&str]]) -> WordSenses {
        let sense = |text: &&str| Sense {
            text: (*text).to_owned(),
            hint: None,
            region: None,
        };
        let entry = |texts: &&[&str]| Entry {
            pos: None,
            ipa: None,
            senses: texts.iter().map(sense).collect(),
            note: None,
        };
        WordSenses {
            word: "x".to_owned(),
            base: None,
            credit: Credit {
                name: "X".to_owned(),
                license: None,
                url: None,
            },
            entries: entries.iter().map(entry).collect(),
            chosen: None,
        }
    }

    fn chosen(entries: &[&[&str]], translation: &str) -> Option<(usize, usize)> {
        let mut found = [senses(entries)];
        choose(&mut found, translation);
        found[0].chosen.map(|chosen| (chosen.entry, chosen.sense))
    }

    #[test]
    fn picks_the_sense_of_the_sentence() {
        let bank: &[&[&str]] = &[&["banco", "caixa"], &["depositar"], &["margem", "talude"]];
        let sentence = "Adormeceu na margem do rio.";
        assert_eq!(chosen(bank, sentence), Some((2, 0)));
        assert_eq!(chosen(bank, "O Banco fechou."), Some((0, 0)));
    }

    #[test]
    fn accepts_other_endings() {
        assert_eq!(chosen(&[&["teimoso"]], "Ela é teimosa."), Some((0, 0)));
        assert_eq!(chosen(&[&["luz"]], "As luzes se apagaram."), Some((0, 0)));
        let expression = &[&["prestar atenção"][..]];
        assert_eq!(chosen(expression, "Prestou muita atenção."), Some((0, 0)));
        assert_eq!(chosen(expression, "Prestou contas."), None);
    }

    #[test]
    fn the_same_word_wins_over_one_that_only_starts_like_it() {
        let bank: &[&[&str]] = &[&["banco"], &["margem"]];
        let sentence = "Hasteou a bandeira na margem do rio.";
        assert_eq!(chosen(bank, sentence), Some((1, 0)));

        let mut found = [senses(&[&["banco"]]), senses(&[&["margem"]])];
        choose(&mut found, sentence);
        assert_eq!(found[0].chosen, None);
        assert_eq!(found[1].chosen, Some(Chosen { entry: 0, sense: 0 }));
    }

    #[test]
    fn points_at_nothing_when_nothing_matches() {
        assert_eq!(chosen(&[&["banco"]], "Adormeceu na margem."), None);
        assert_eq!(chosen(&[&["banco"]], ""), None);
        assert_eq!(chosen(&[&["", "-"]], "Uma frase - só."), None);
        assert_eq!(chosen(&[], "Uma frase."), None);
    }

    #[test]
    fn a_very_short_word_has_to_be_the_same() {
        assert_eq!(chosen(&[&["ir"]], "O irmão saiu."), None);
        assert_eq!(chosen(&[&["ir"]], "Quero ir."), Some((0, 0)));
    }

    #[test]
    fn only_one_in_all_the_lists() {
        let mut found = [
            senses(&[&["serra"]]),
            senses(&[&["ver"]]),
            senses(&[&["ver"]]),
        ];
        choose(&mut found, "Vamos ver.");
        let first = Some(Chosen { entry: 0, sense: 0 });
        let chosen: Vec<_> = found.iter().map(|one| one.chosen).collect();
        assert_eq!(chosen, [None, first, None]);
    }
}
