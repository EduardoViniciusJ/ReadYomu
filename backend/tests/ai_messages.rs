//! What was said in a chat, kept in the database of the user (`readyomu.db`).

mod common;

use common::data_dir;
use common::talk_setup::{add_book, conversation};
use readyomu_domain::{
    AiAgent,
    talk::{Action, ActionState, Message, MessageState, Part, Speaker, TalkError},
};
use readyomu_lib::store::{Annotations, Store, migrations, new_id};
use rusqlite::Connection;

fn question(number: u32, text: &str) -> Message {
    Message {
        number,
        speaker: Speaker::User,
        parts: vec![Part::Text(text.into())],
        state: MessageState::Done,
    }
}

fn reply(number: u32, text: &str, state: MessageState) -> Message {
    let action = Action {
        id: "t1".into(),
        tool: "read_chapter".into(),
        chapter: Some(3),
        state: ActionState::Done,
    };
    Message {
        number,
        speaker: Speaker::Ai,
        parts: vec![Part::Action(action), Part::Text(text.into())],
        state,
    }
}

/// A book with one chat.
fn chat(store: &Store) -> (String, String) {
    let book = add_book(store, "h1");
    let talk = conversation(AiAgent::Claude);
    let chat = store.library.add_ai_chat(&book, &talk).unwrap();
    (book, chat.id)
}

fn count(store: &Store, chats: &[&str]) -> usize {
    let messages = |chat: &&str| store.library.ai_messages(chat).unwrap().len();
    chats.iter().map(messages).sum()
}

#[test]
fn a_chat_comes_back_whole_after_reopening() {
    let dir = data_dir("ai-messages-reopen");
    let store = Store::open(&dir).unwrap();
    let (_, chat) = chat(&store);
    let failed = MessageState::Failed(TalkError::UsageLimit);
    let said = [
        question(1, "Quem é \"Capitu\"?\n\u{1f4d6}"),
        reply(2, "A vizinha.", MessageState::Done),
        question(3, "E Escobar?"),
        reply(4, "O am", failed),
    ];
    // Not in order: it is the number that counts.
    for at in [1, 0, 3, 2] {
        store.library.save_ai_message(&chat, &said[at]).unwrap();
    }
    drop(store);
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.ai_messages(&chat).unwrap(), said);
}

/// "The AI does not remember what is above" is still true after reopening.
#[test]
fn from_where_the_program_remembers_is_kept_with_the_chat() {
    let dir = data_dir("ai-messages-remembers");
    let store = Store::open(&dir).unwrap();
    let (_, chat) = chat(&store);
    assert_eq!(store.library.ai_remembers_from(&chat).unwrap(), None);
    store.library.set_ai_remembers_from(&chat, Some(3)).unwrap();
    drop(store);
    let library = Store::open(&dir).unwrap().library;
    assert_eq!(library.ai_remembers_from(&chat).unwrap(), Some(3));
    let gone = new_id();
    let read = library.ai_remembers_from(&gone).expect_err("no chat");
    let set = library.set_ai_remembers_from(&gone, Some(3));
    assert_eq!(
        [read.code(), set.expect_err("no chat").code()],
        ["not_found"; 2]
    );
}

#[test]
fn a_reply_that_grows_is_still_one_message() {
    let store = Store::open(&data_dir("ai-messages-grow")).unwrap();
    let (_, chat) = chat(&store);
    let library = &store.library;
    for (text, state) in [
        ("Era", MessageState::Writing),
        ("Era uma", MessageState::Writing),
        ("Era uma vez", MessageState::Done),
    ] {
        library
            .save_ai_message(&chat, &reply(1, text, state))
            .unwrap();
    }
    let whole = reply(1, "Era uma vez", MessageState::Done);
    assert_eq!(library.ai_messages(&chat).unwrap(), [whole]);
}

#[test]
fn closing_the_tab_deletes_what_was_said_in_it_and_only_in_it() {
    let store = Store::open(&data_dir("ai-messages-close")).unwrap();
    let (book, closed) = chat(&store);
    let talk = conversation(AiAgent::Claude);
    let other = store.library.add_ai_chat(&book, &talk).unwrap().id;
    for chat in [&closed, &other] {
        let message = question(1, "Oi");
        store.library.save_ai_message(chat, &message).unwrap();
    }
    assert_eq!(count(&store, &[&closed, &other]), 2);
    store.library.forget_ai_chat(&book, &closed).unwrap();
    assert_eq!(count(&store, &[&closed]), 0);
    assert_eq!(count(&store, &[&other]), 1);
    // The program may still be saying its last words.
    let late = store.library.save_ai_message(&closed, &question(2, "Oi"));
    assert_eq!(late.expect_err("no tab").code(), "not_found");
}

#[test]
fn removing_the_book_with_its_notes_deletes_its_chats() {
    let store = Store::open(&data_dir("ai-messages-book")).unwrap();
    let (book, chat) = chat(&store);
    store
        .library
        .save_ai_message(&chat, &question(1, "Oi"))
        .unwrap();
    assert_eq!(count(&store, &[&chat]), 1);
    store.remove_book(&book, Annotations::Delete).unwrap();
    assert_eq!(count(&store, &[&chat]), 0);
}

/// Every version before the messages, and the tabs saved in it.
#[test]
fn a_library_without_messages_gets_them_with_a_backup_and_keeps_its_tabs() {
    let dir = data_dir("ai-messages-migration");
    let path = dir.join("readyomu.db");
    std::fs::create_dir_all(&dir).unwrap();
    let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/store");
    let version = |number: u32| {
        std::fs::read_to_string(source.join(format!("library_v{number}.sql"))).unwrap()
    };
    let versions: Vec<String> = (1..=22).map(version).collect();
    let versions: Vec<&str> = versions.iter().map(String::as_str).collect();
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 22");
    let (book, chat, talk) = (new_id(), new_id(), new_id());
    conn.execute(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES (?1, 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2)",
        [&book],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO ai_chats (id, book_id, agent, number, conversation, created_at, updated_at)
            VALUES (?1, ?2, 'claude', 2, ?3, 3, 4)",
        [&chat, &book, &talk],
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let chats = store.library.ai_chats(&book).unwrap();
    assert_eq!(chats.len(), 1);
    assert_eq!((chats[0].id.as_str(), chats[0].number), (&*chat, 2));
    assert_eq!(chats[0].conversation.id(), talk);
    assert_eq!(store.library.ai_messages(&chat).unwrap(), []);
    let said = question(1, "Oi");
    store.library.save_ai_message(&chat, &said).unwrap();
    assert_eq!(store.library.ai_messages(&chat).unwrap(), [said]);
    drop(store);
    let backup = Connection::open(dir.join("backups/readyomu-v22.db")).expect("a backup");
    let tabs = backup.query_row("SELECT COUNT(*) FROM ai_chats", [], |row| row.get(0));
    assert_eq!(tabs, Ok(1));
}
