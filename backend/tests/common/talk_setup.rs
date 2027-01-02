//! A book with a chat, in the database.

use readyomu_domain::{AiAgent, BookFormat, Conversation};
use readyomu_lib::store::{Added, NewBook, Store, new_id};

pub fn add_book(store: &Store, hash: &str) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: hash.into(),
        format: BookFormat::Txt,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    book.id
}

pub fn conversation(agent: AiAgent) -> Conversation {
    let id = match agent {
        AiAgent::Claude => new_id(),
        AiAgent::Codex => "01a2aa98-bce4-7b53-9153-03075cea5469".to_owned(),
        AiAgent::Opencode => "ses_4Fz9kQ".to_owned(),
    };
    Conversation::new(agent, &id).unwrap()
}
