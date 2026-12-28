//! Whether each voice of the system is male or female, when the system says so.
//! Never guessed from the name of the voice.

use std::collections::BTreeMap;

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Gender {
    Male,
    Female,
}

/// A voice as the system lists it: its name and what it says about the gender.
pub type ListedVoice = (String, Option<String>);

/// The voices whose gender is known, by name.
pub fn genders_of(voices: &[ListedVoice]) -> BTreeMap<String, Gender> {
    let mut known: BTreeMap<&str, Option<Gender>> = BTreeMap::new();
    for (name, gender) in voices {
        let Some(gender) = gender.as_deref().and_then(parse) else {
            continue;
        };
        let said = known.entry(name).or_insert(Some(gender));
        if *said != Some(gender) {
            *said = None;
        }
    }
    let named = known.into_iter().filter(|(name, _)| !name.is_empty());
    named
        .filter_map(|(name, gender)| Some((name.to_owned(), gender?)))
        .collect()
}

fn parse(gender: &str) -> Option<Gender> {
    if gender.eq_ignore_ascii_case("male") {
        Some(Gender::Male)
    } else if gender.eq_ignore_ascii_case("female") {
        Some(Gender::Female)
    } else {
        None
    }
}

/// The voices the system lists. The interface gets the same names from it.
#[cfg(windows)]
pub fn installed() -> Vec<ListedVoice> {
    use winreg::HKLM;

    // The classic voices and the newer ones are listed apart.
    const LISTS: [&str; 2] = [
        r"SOFTWARE\Microsoft\Speech\Voices\Tokens",
        r"SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens",
    ];
    let mut voices = Vec::new();
    for path in LISTS {
        let Ok(list) = HKLM.open_subkey(path) else {
            continue;
        };
        for key in list.enum_keys().filter_map(Result::ok) {
            let Ok(voice) = list.open_subkey(key) else {
                continue;
            };
            let Ok(name) = voice.get_value::<String, _>("") else {
                continue;
            };
            let gender = voice
                .open_subkey("Attributes")
                .and_then(|attributes| attributes.get_value::<String, _>("Gender"));
            voices.push((name, gender.ok()));
        }
    }
    voices
}

/// Other systems do not say it here: only the names are shown.
#[cfg(not(windows))]
pub fn installed() -> Vec<ListedVoice> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listed(voices: &[(&str, Option<&str>)]) -> BTreeMap<String, Gender> {
        let voices: Vec<ListedVoice> = voices
            .iter()
            .map(|(name, gender)| (name.to_string(), gender.map(str::to_owned)))
            .collect();
        genders_of(&voices)
    }

    #[test]
    fn the_gender_is_what_the_system_says() {
        let known = listed(&[("Voice A", Some("Male")), ("Voz B", Some("female"))]);
        assert_eq!(known.get("Voice A"), Some(&Gender::Male));
        assert_eq!(known.get("Voz B"), Some(&Gender::Female));
    }

    #[test]
    fn a_voice_that_says_nothing_clear_is_left_out() {
        let known = listed(&[
            ("Maria", None),
            ("Daniel", Some("")),
            ("Robot", Some("Neutral")),
            ("", Some("Male")),
            ("Known", Some("Male")),
        ]);
        assert_eq!(known.keys().collect::<Vec<_>>(), ["Known"]);
    }

    #[test]
    fn a_name_listed_with_two_genders_is_left_out() {
        let known = listed(&[
            ("Twice", Some("Male")),
            ("Twice", Some("Female")),
            ("Twice", Some("Male")),
            ("Same", Some("Female")),
            ("Same", Some("Female")),
        ]);
        assert_eq!(known.keys().collect::<Vec<_>>(), ["Same"]);
    }
}
