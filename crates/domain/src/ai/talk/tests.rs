use serde_json::json;

use super::*;

fn action(id: &str, state: ActionState) -> Action {
    Action {
        id: id.into(),
        tool: "read_chapter".into(),
        chapter: Some(3),
        state,
    }
}

fn request(id: &str) -> Request {
    Request::new(id, ToolKind::Internet, "Capitu").expect("fits")
}

fn asked(text: &str) -> Talk {
    let mut talk = Talk::default();
    talk.ask(text).expect("sent");
    talk
}

fn changes(notices: Vec<Notice>) -> Vec<Change> {
    notices.into_iter().map(|notice| notice.change).collect()
}

fn text(text: &str) -> Heard {
    Heard::Text(text.into())
}

fn last(talk: &Talk) -> Message {
    talk.messages().last().expect("a message").clone()
}

#[test]
fn a_question_opens_a_reply_that_is_still_coming() {
    let mut talk = Talk::default();
    let user = Message {
        number: 1,
        speaker: Speaker::User,
        parts: vec![Part::Text("Quem é Capitu?".into())],
        state: MessageState::Done,
    };
    let reply = Message {
        number: 2,
        speaker: Speaker::Ai,
        parts: vec![],
        state: MessageState::Writing,
    };
    let notices = talk.ask("Quem é Capitu?").unwrap();
    let expected = [
        Change::Message(user.clone()),
        Change::Message(reply.clone()),
    ];
    assert_eq!(changes(notices), expected);
    assert_eq!(talk.messages(), [user, reply]);
    assert!(talk.snapshot().busy);
}

#[test]
fn text_and_actions_stay_in_the_order_they_came() {
    let mut talk = asked("?");
    for heard in [
        text("Vou "),
        text("ler."),
        Heard::Action(action("a", ActionState::Running)),
        text("Li."),
        Heard::Action(action("a", ActionState::Done)),
        Heard::End(MessageState::Done),
    ] {
        assert_eq!(talk.hear(heard.clone()).len(), 1, "{heard:?}");
    }
    let reply = last(&talk);
    let expected = [
        Part::Text("Vou ler.".into()),
        Part::Action(action("a", ActionState::Done)),
        Part::Text("Li.".into()),
    ];
    assert_eq!(reply.parts, expected);
    assert_eq!(reply.state, MessageState::Done);
    assert!(!talk.snapshot().busy);
}

/// A screen counts them to know that it lost one.
#[test]
fn the_notices_are_numbered_with_no_gap() {
    let mut talk = Talk::default();
    let mut notices = talk.ask("?").unwrap();
    notices.extend(talk.hear(text("Oi")));
    notices.extend(talk.hear(Heard::Request(request("r"))));
    notices.extend(talk.stop());
    notices.extend(talk.hear(Heard::End(MessageState::Stopped)));
    let numbers: Vec<u64> = notices.iter().map(|notice| notice.number).collect();
    assert_eq!(numbers, [1, 2, 3, 4, 5, 6]);
    assert_eq!(talk.snapshot().number, 6);
}

#[test]
fn nothing_is_sent_while_a_reply_comes() {
    let mut talk = asked("?");
    let busy = Err(DomainError::AiTalkBusy);
    assert_eq!(talk.ask("outra"), busy);
    talk.stop();
    assert_eq!(talk.ask("outra"), busy, "until the program ends it");
    talk.hear(Heard::End(MessageState::Stopped));
    talk.ask("outra").expect("free again");
    assert_eq!(talk.messages().len(), 4);
}

#[test]
fn stopping_keeps_what_came_and_ignores_the_rest() {
    let mut talk = asked("?");
    talk.hear(text("Era uma"));
    assert!(!talk.is_stopping());
    talk.stop();
    assert!(talk.is_stopping());
    assert_eq!(talk.stop(), [], "only once");
    assert_eq!(talk.hear(text(" vez")), []);
    assert_eq!(
        talk.hear(Heard::Action(action("a", ActionState::Running))),
        []
    );
    // The program may have finished just before it was told.
    let end = talk.hear(Heard::End(MessageState::Done));
    assert_eq!(changes(end), [Change::Ended(MessageState::Stopped)]);
    assert!(!talk.is_stopping());
    assert_eq!(last(&talk).parts, [Part::Text("Era uma".into())]);
    assert_eq!(last(&talk).state, MessageState::Stopped);
}

#[test]
fn an_error_in_the_middle_keeps_what_came() {
    let mut talk = asked("?");
    talk.hear(text("Era uma"));
    talk.hear(Heard::Action(action("a", ActionState::Running)));
    let failed = MessageState::Failed(TalkError::UsageLimit);
    assert!(!talk.hear(Heard::End(failed)).is_empty());
    let reply = last(&talk);
    assert_eq!(reply.state, failed);
    assert_eq!(reply.parts[0], Part::Text("Era uma".into()));
    // It is not going to end any more.
    let ended = Part::Action(action("a", ActionState::Failed));
    assert_eq!(reply.parts[1], ended);
    talk.ask("de novo").expect("can try again");
}

#[test]
fn what_comes_with_no_reply_open_changes_nothing() {
    let mut talk = asked("?");
    talk.hear(Heard::End(MessageState::Done));
    let before = talk.snapshot();
    assert_eq!(before.messages.len(), 2);
    for heard in [
        text("tarde"),
        Heard::Action(action("a", ActionState::Done)),
        Heard::Request(request("r")),
        Heard::Withdrawn("r".into()),
        Heard::End(MessageState::Failed(TalkError::Other)),
    ] {
        assert_eq!(talk.hear(heard.clone()), [], "{heard:?}");
    }
    assert_eq!(talk.snapshot(), before);
    assert_eq!(talk.stop(), []);
}

#[test]
fn a_request_is_answered_once_and_only_by_its_id() {
    let mut talk = asked("?");
    let unknown = Err(DomainError::UnknownAiRequest);
    talk.hear(Heard::Request(request("r1")));
    talk.hear(Heard::Request(request("r2")));
    assert_eq!(talk.snapshot().requests, [request("r1"), request("r2")]);
    assert_eq!(talk.take_request("r3"), unknown);
    let closed = talk.take_request("r1").expect("it waits").change;
    assert_eq!(closed, Change::RequestClosed("r1".into()));
    assert_eq!(talk.take_request("r1"), unknown);
    assert_eq!(talk.snapshot().requests, [request("r2")]);
}

/// Whoever answers later finds nothing to allow.
#[test]
fn a_request_dies_with_what_made_it() {
    let closings: [fn(&mut Talk) -> Vec<Notice>; 3] = [
        |talk| talk.stop(),
        |talk| talk.hear(Heard::End(MessageState::Failed(TalkError::ProgramEnded))),
        |talk| talk.hear(Heard::Withdrawn("r".into())),
    ];
    for close in closings {
        let mut talk = asked("?");
        talk.hear(Heard::Request(request("r")));
        let closed = changes(close(&mut talk));
        assert!(closed.contains(&Change::RequestClosed("r".into())));
        assert_eq!(talk.snapshot().requests, []);
        assert_eq!(talk.take_request("r"), Err(DomainError::UnknownAiRequest));
    }
}

#[test]
fn a_request_shows_the_characters_that_hide() {
    let shown = |detail: &str| Request::new("r", ToolKind::Internet, detail).unwrap();
    assert_eq!(shown("dir \"C:/meu livro\"").detail, "dir \"C:/meu livro\"");
    assert_eq!(shown("a\u{202e}b\u{200b}").detail, "a\\u{202e}b\\u{200b}");
    assert_eq!(shown("a\u{1b}[2Kb").detail, "a\\u{1b}[2Kb");
    // Lines are seen.
    assert_eq!(shown("cd x\n\tdir").detail, "cd x\n\tdir");
}

#[test]
fn a_request_too_long_to_show_whole_is_not_asked() {
    let whole = "a".repeat(MAX_REQUEST_CHARS);
    assert!(Request::new("r", ToolKind::Internet, &whole).is_some());
    let long = format!("{whole}; dir");
    assert_eq!(Request::new("r", ToolKind::Internet, &long), None);
    let hidden = "\u{200b}".repeat(MAX_REQUEST_CHARS);
    assert_eq!(Request::new("r", ToolKind::Internet, &hidden), None);
}

/// `cut`: what the window says was left out.
fn shown(detail: &str) -> (String, serde_json::Value) {
    let request = Request::new("r", ToolKind::Internet, detail).expect("fits");
    let wire = serde_json::to_value(&request).unwrap();
    (request.detail, wire["cut"].clone())
}

/// They would push the rest of the command out of the card.
#[test]
fn a_request_marks_the_blank_lines_it_leaves_out() {
    let blank = json!({ "lines": 100, "spaces": 0 });
    let marked = ("echo ok\n[⋮ 100]\ncurl x".to_owned(), blank);
    assert_eq!(shown(&format!("echo ok{}curl x", "\n".repeat(101))), marked);
    // Spaces, tabs and the line ends of Windows leave a line as blank.
    for line in [" \t\n", "\r\n", "\u{3000}\n", "\u{2028}\n"] {
        let lines = line.repeat(100);
        assert_eq!(
            shown(&format!("echo ok\n{lines}curl x")),
            marked,
            "{line:?}"
        );
    }
    let (ends, cut) = shown(&format!("a{}b{}", "\n".repeat(11), "\n".repeat(20)));
    assert_eq!(ends, "a\n[⋮ 10]\nb\n[⋮ 20]");
    assert_eq!(cut, json!({ "lines": 30, "spaces": 0 }));
}

#[test]
fn a_request_marks_the_long_spaces_it_leaves_out() {
    for space in [" ", "\t", "\u{a0}", "\u{3000}"] {
        let (detail, cut) = shown(&format!("a{}b", space.repeat(300)));
        assert_eq!(detail, "a[… 300]b", "{space:?}");
        assert_eq!(cut, json!({ "lines": 0, "spaces": 300 }));
    }
}

/// A script as people write them stays as it is.
#[test]
fn a_request_with_little_blank_is_shown_as_it_is() {
    let none = json!({ "lines": 0, "spaces": 0 });
    let indented = format!("if x:\n{}dir\n\n\n\ncd y", " ".repeat(32));
    for detail in ["dir", "cd x\n\tdir\n", &indented] {
        assert_eq!(shown(detail), (detail.to_owned(), none.clone()));
    }
    // A line break that only some programs see is not one here.
    assert_eq!(shown("a\u{2028}b").0, "a\\u{2028}b");
}

/// Or it would say less than a card that shows it all.
#[test]
fn what_a_request_leaves_out_counts_for_its_limit() {
    let long = format!("a{}b", "\n".repeat(MAX_REQUEST_CHARS));
    assert_eq!(Request::new("r", ToolKind::Internet, &long), None);
}

#[test]
fn a_reply_that_never_ends_is_stopped_with_what_fits() {
    let mut talk = asked("?");
    talk.hear(text(&"a".repeat(MAX_REPLY_UNITS - 1)));
    assert!(!talk.is_stopping());
    // Two units: half of it does not fit.
    talk.hear(text("\u{1f4d6}b"));
    assert!(talk.is_stopping());
    talk.hear(Heard::End(MessageState::Stopped));
    let reply = last(&talk);
    assert_eq!(reply.state, MessageState::Failed(TalkError::ReplyTooLong));
    let kept = Part::Text("a".repeat(MAX_REPLY_UNITS - 1));
    assert_eq!(reply.parts, [kept]);
}

#[test]
fn a_reply_keeps_a_limited_number_of_actions() {
    let mut talk = asked("?");
    for number in 0..=MAX_REPLY_ACTIONS {
        talk.hear(Heard::Action(action(
            &number.to_string(),
            ActionState::Running,
        )));
    }
    assert_eq!(last(&talk).parts.len(), MAX_REPLY_ACTIONS);
    // One that is there still changes.
    let done = talk.hear(Heard::Action(action("0", ActionState::Done)));
    assert_eq!(done.len(), 1);
}

#[test]
fn what_the_user_sends_has_limits() {
    assert_eq!(check_prompt("  Oi\nCapitu \n"), Ok("Oi\nCapitu"));
    for empty in ["", " \n\t"] {
        assert_eq!(check_prompt(empty), Err(DomainError::EmptyPrompt));
    }
    let longest = "\u{1f4d6}".repeat(MAX_PROMPT_UNITS / 2);
    assert_eq!(check_prompt(&longest), Ok(longest.as_str()));
    let long = format!("{longest}a");
    assert_eq!(check_prompt(&long), Err(DomainError::PromptTooLong));
    let mut talk = Talk::default();
    assert_eq!(talk.ask(&long), Err(DomainError::PromptTooLong));
    assert_eq!(talk.messages(), []);
}

/// The app closed in the middle of a reply.
#[test]
fn a_reply_saved_half_way_comes_back_interrupted() {
    let mut talk = asked("?");
    talk.hear(text("Era uma"));
    talk.hear(Heard::Action(action("a", ActionState::Running)));
    let mut back = Talk::restore(talk.messages().to_vec(), None);
    let reply = last(&back);
    assert_eq!(reply.state, MessageState::Interrupted);
    assert_eq!(reply.parts[0], Part::Text("Era uma".into()));
    let ended = Part::Action(action("a", ActionState::Failed));
    assert_eq!(reply.parts[1], ended);
    let snapshot = back.snapshot();
    assert_eq!((snapshot.number, snapshot.busy), (0, false));
    back.ask("continue").expect("goes on");
    assert_eq!(last(&back).number, 4);
}

#[test]
fn only_a_chat_with_something_said_can_be_forgotten() {
    let mut talk = Talk::default();
    assert_eq!(talk.forget(), []);
    talk.ask("?").unwrap();
    talk.hear(Heard::End(MessageState::Done));
    assert_eq!(changes(talk.forget()), [Change::Forgotten]);
}

/// So a screen that comes later says it too.
#[test]
fn what_the_program_remembers_starts_at_the_question_that_found_it_gone() {
    let mut talk = asked("?");
    assert_eq!(talk.forget(), []);
    assert_eq!(talk.snapshot().remembers_from, None);
    talk.hear(Heard::End(MessageState::Done));
    talk.ask("e agora?").unwrap();
    talk.forget();
    assert_eq!(talk.snapshot().remembers_from, Some(3));
    talk.hear(Heard::End(MessageState::Done));
    let mut back = Talk::restore(talk.messages().to_vec(), talk.remembers_from());
    assert_eq!(back.snapshot().remembers_from, Some(3));
    back.ask("de novo").unwrap();
    back.forget();
    assert_eq!(back.remembers_from(), Some(5), "the last time it was gone");
}

#[test]
fn a_request_with_nothing_to_see_is_none() {
    for nothing in ["", " \n\t"] {
        let request = Request::new("r", ToolKind::Internet, nothing);
        assert_eq!(request, None, "{nothing:?}");
    }
}

/// The one place that says it, for every program: nobody is asked about the rest.
#[test]
fn only_the_internet_may_be_asked_for() {
    for kind in [ToolKind::Command, ToolKind::Write, ToolKind::Other] {
        assert_eq!(Request::new("r", kind, "Capitu"), None, "{kind:?}");
    }
    assert!(Request::new("r", ToolKind::Internet, "Capitu").is_some());
}

#[test]
fn a_page_to_open_is_of_the_internet_and_seen_whole() {
    let page = Request::to_open("r", "https://example.com/a").expect("public");
    assert_eq!(page.detail, "https://example.com/a");
    assert_eq!(Request::to_open("r", "http://127.0.0.1/"), None);
    let long = format!("https://example.com/{}", "a".repeat(MAX_REQUEST_CHARS));
    assert_eq!(Request::to_open("r", &long), None);
}

/// The window reads these names.
#[test]
fn the_wire_format_is_stable() {
    let part = serde_json::to_value(Part::Action(action("a", ActionState::Running))).unwrap();
    assert_eq!(
        part,
        json!({ "kind": "action", "value": {
            "id": "a", "tool": "read_chapter", "chapter": 3, "state": "running" } })
    );
    let state = serde_json::to_value(MessageState::Failed(TalkError::LoginNeeded)).unwrap();
    assert_eq!(
        state,
        json!({ "kind": "failed", "error": "ai_login_needed" })
    );
    let notice = Notice {
        number: 7,
        change: Change::RequestClosed("r".into()),
    };
    assert_eq!(
        serde_json::to_value(notice).unwrap(),
        json!({ "number": 7, "change": { "kind": "requestClosed", "value": "r" } })
    );
}
