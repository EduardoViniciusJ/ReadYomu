//! A chat with the user's AI program, as the app shows it: what was said, what the AI
//! did, what it asks permission for. The same for every program. Each change is a
//! numbered notice, so a screen knows when it lost one.

use serde::{Deserialize, Serialize};

use crate::DomainError;

mod address;
mod shown;

use address::is_public;
pub use shown::Cut;
use shown::{shortened, visible};

/// UTF-16 units of what the user sends at once.
pub const MAX_PROMPT_UNITS: usize = 10_000;
/// UTF-16 units of the text of one reply. A longer one is stopped.
pub const MAX_REPLY_UNITS: usize = 200_000;
/// Actions kept in one reply; the ones after are not shown.
pub const MAX_REPLY_ACTIONS: usize = 200;
/// Characters of what the AI asks permission for. A longer one cannot be shown whole.
pub const MAX_REQUEST_CHARS: usize = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Speaker {
    User,
    Ai,
}

impl Speaker {
    /// As kept in the database.
    pub const fn tag(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Ai => "ai",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::User, Self::Ai]
            .into_iter()
            .find(|speaker| speaker.tag() == tag)
    }
}

/// Why a reply failed. The wire format is a code the interface translates.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TalkError {
    #[serde(rename = "ai_login_needed")]
    LoginNeeded,
    #[serde(rename = "ai_usage_limit")]
    UsageLimit,
    /// The service has too much to do now.
    #[serde(rename = "ai_overloaded")]
    Overloaded,
    #[serde(rename = "ai_reply_too_long")]
    ReplyTooLong,
    /// It started and did not answer in time.
    #[serde(rename = "ai_not_answering")]
    NotAnswering,
    /// The program ended or stopped making sense.
    #[serde(rename = "ai_program_ended")]
    ProgramEnded,
    #[serde(rename = "ai_failed")]
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "error", rename_all = "lowercase")]
pub enum MessageState {
    /// Still coming.
    Writing,
    Done,
    /// The user stopped it.
    Stopped,
    /// The app or the book was closed before the end.
    Interrupted,
    Failed(TalkError),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ActionState {
    Running,
    Done,
    Failed,
}

/// Something the AI did. Never what the tool gave back: that is text of the book.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: String,
    /// A ReadYomu tool by its name; another one by its kind (`command`, `internet`...).
    pub tool: String,
    /// The chapter it was about, from 1.
    pub chapter: Option<u32>,
    pub state: ActionState,
}

/// In the order they came: text, an action, more text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
pub enum Part {
    Text(String),
    Action(Action),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    /// Its place in the chat, from 1.
    pub number: u32,
    pub speaker: Speaker,
    pub parts: Vec<Part>,
    pub state: MessageState,
}

/// What a tool does, outside the ones of ReadYomu.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolKind {
    Command,
    Write,
    Internet,
    Other,
}

/// To use the internet: it waits for "allow once" or "deny". Nothing else ever allows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub id: String,
    /// What is searched or the address, with no character the user would not see.
    pub detail: String,
    /// What `detail` leaves out, marked where it was.
    pub cut: Cut,
}

impl Request {
    /// The one rule for every program: a chat only works in ReadYomu, so the user is asked
    /// for the internet and for nothing else. `None` is denied unasked: any other kind, and
    /// what the user could not see whole, or that shows nothing.
    /// Characters that show nothing are written as `\u{202e}`, and too many blank lines or
    /// spaces as how many they are. They count for the limit.
    pub fn new(id: &str, kind: ToolKind, detail: &str) -> Option<Self> {
        if kind != ToolKind::Internet {
            return None;
        }
        let whole = visible(detail);
        let is_seen = !whole.trim().is_empty() && whole.chars().count() <= MAX_REQUEST_CHARS;
        let mut cut = Cut::default();
        is_seen.then(|| Self {
            id: id.to_owned(),
            detail: shortened(detail, &mut cut),
            cut,
        })
    }

    /// To open an address. `None` also for one that is not of the internet.
    pub fn to_open(id: &str, address: &str) -> Option<Self> {
        let asked = Self::new(id, ToolKind::Internet, address)?;
        is_public(address).then_some(asked)
    }
}

/// What the translator of a program heard from it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Heard {
    Text(String),
    /// New, or a new state of the one with the same id.
    Action(Action),
    Request(Request),
    /// The program no longer waits for the answer.
    Withdrawn(String),
    End(MessageState),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum Change {
    /// A whole new message; the one of the AI starts empty.
    Message(Message),
    /// Goes at the end of the last message.
    Text(String),
    /// In the last message: new, or in the place of the one with the same id.
    Action(Action),
    Request(Request),
    /// Answered, withdrawn or no longer possible.
    RequestClosed(String),
    /// The last message is over.
    Ended(MessageState),
    /// The program lost the conversation: it does not remember what is above the last
    /// message of the user.
    Forgotten,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    /// One more than the one before.
    pub number: u64,
    pub change: Change,
}

/// Everything so far. The next notice is `number` + 1.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub number: u64,
    pub messages: Vec<Message>,
    pub requests: Vec<Request>,
    /// A reply is coming: nothing can be sent yet.
    pub busy: bool,
    /// The program remembers only from the message with this number on.
    pub remembers_from: Option<u32>,
}

/// What the user sends, without the spaces around it.
pub fn check_prompt(text: &str) -> Result<&str, DomainError> {
    let text = text.trim();
    if text.is_empty() {
        Err(DomainError::EmptyPrompt)
    } else if units(text) > MAX_PROMPT_UNITS {
        Err(DomainError::PromptTooLong)
    } else {
        Ok(text)
    }
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum Phase {
    #[default]
    Idle,
    Writing,
    /// The program was told to stop, and the reply will end like this.
    Stopping(MessageState),
}

/// One chat. It says what changed; who listens and what runs is up to the app.
#[derive(Debug, Default)]
pub struct Talk {
    messages: Vec<Message>,
    requests: Vec<Request>,
    phase: Phase,
    /// Of the last notice.
    number: u64,
    /// UTF-16 units of the text of the reply that is coming.
    written: usize,
    remembers_from: Option<u32>,
}

impl Talk {
    /// As saved. A reply that was still coming was interrupted.
    pub fn restore(mut messages: Vec<Message>, remembers_from: Option<u32>) -> Self {
        for message in &mut messages {
            if message.state == MessageState::Writing {
                message.state = MessageState::Interrupted;
                for action in running(message) {
                    action.state = ActionState::Failed;
                }
            }
        }
        Self {
            messages,
            remembers_from,
            ..Self::default()
        }
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            number: self.number,
            messages: self.messages.clone(),
            requests: self.requests.clone(),
            busy: self.is_busy(),
            remembers_from: self.remembers_from(),
        }
    }

    /// The program remembers only from the message with this number on.
    pub fn remembers_from(&self) -> Option<u32> {
        self.remembers_from
    }

    pub fn messages(&self) -> &[Message] {
        &self.messages
    }

    /// A reply is coming, or is being stopped.
    pub fn is_busy(&self) -> bool {
        self.phase != Phase::Idle
    }

    /// The user's message and the reply that starts. Refused while another one comes.
    pub fn ask(&mut self, text: &str) -> Result<Vec<Notice>, DomainError> {
        let text = check_prompt(text)?;
        if self.is_busy() {
            return Err(DomainError::AiTalkBusy);
        }
        self.phase = Phase::Writing;
        self.written = 0;
        let said = vec![Part::Text(text.to_owned())];
        Ok(vec![
            self.add(Speaker::User, said, MessageState::Done),
            self.add(Speaker::Ai, Vec::new(), MessageState::Writing),
        ])
    }

    fn add(&mut self, speaker: Speaker, parts: Vec<Part>, state: MessageState) -> Notice {
        let message = Message {
            number: self.messages.last().map_or(1, |last| last.number + 1),
            speaker,
            parts,
            state,
        };
        self.messages.push(message.clone());
        self.notice(Change::Message(message))
    }

    /// What the program said. Nothing, when no reply is coming or it is being stopped,
    /// except its end.
    pub fn hear(&mut self, heard: Heard) -> Vec<Notice> {
        match (self.phase, heard) {
            (Phase::Idle, _) => Vec::new(),
            (_, Heard::End(state)) => self.end(state),
            (Phase::Stopping(_), _) => Vec::new(),
            (_, Heard::Text(text)) => self.write(&text),
            (_, Heard::Action(action)) => self.act(action).into_iter().collect(),
            (_, Heard::Request(request)) => {
                self.requests.push(request.clone());
                vec![self.notice(Change::Request(request))]
            }
            (_, Heard::Withdrawn(id)) => self.take_request(&id).into_iter().collect(),
        }
    }

    /// What fits of `text`. The first that does not fit stops the reply.
    fn write(&mut self, text: &str) -> Vec<Notice> {
        let mut fits = 0;
        for c in text.chars() {
            if self.written + c.len_utf16() > MAX_REPLY_UNITS {
                break;
            }
            self.written += c.len_utf16();
            fits += c.len_utf8();
        }
        let mut notices = Vec::new();
        let fitting = &text[..fits];
        if !fitting.is_empty() {
            self.append(fitting);
            notices.push(self.notice(Change::Text(fitting.to_owned())));
        }
        if fits < text.len() {
            notices.extend(self.begin_stop(MessageState::Failed(TalkError::ReplyTooLong)));
        }
        notices
    }

    fn append(&mut self, text: &str) {
        let Some(message) = self.messages.last_mut() else {
            return;
        };
        match message.parts.last_mut() {
            Some(Part::Text(there)) => there.push_str(text),
            _ => message.parts.push(Part::Text(text.to_owned())),
        }
    }

    fn act(&mut self, action: Action) -> Option<Notice> {
        let parts = &mut self.messages.last_mut()?.parts;
        let is_same = |part: &Part| matches!(part, Part::Action(there) if there.id == action.id);
        let part = Part::Action(action.clone());
        if let Some(at) = parts.iter().position(is_same) {
            parts[at] = part;
        } else if parts.iter().filter(|part| is_action(part)).count() < MAX_REPLY_ACTIONS {
            parts.push(part);
        } else {
            return None;
        }
        Some(self.notice(Change::Action(action)))
    }

    fn end(&mut self, state: MessageState) -> Vec<Notice> {
        let state = match self.phase {
            Phase::Stopping(state) => state,
            _ => state,
        };
        self.phase = Phase::Idle;
        let mut notices = self.close_requests();
        let Some(message) = self.messages.last_mut() else {
            return notices;
        };
        message.state = state;
        // Nothing more will be heard of them.
        let left: Vec<Action> = running(message)
            .map(|action| {
                action.state = ActionState::Failed;
                action.clone()
            })
            .collect();
        for action in left {
            notices.push(self.notice(Change::Action(action)));
        }
        notices.push(self.notice(Change::Ended(state)));
        notices
    }

    /// The user stopped the reply. What came stays; the program still has to end it.
    pub fn stop(&mut self) -> Vec<Notice> {
        if self.phase != Phase::Writing {
            return Vec::new();
        }
        self.begin_stop(MessageState::Stopped)
    }

    fn begin_stop(&mut self, state: MessageState) -> Vec<Notice> {
        self.phase = Phase::Stopping(state);
        self.close_requests()
    }

    /// The program must be told to stop: the user did, or the reply is too long.
    pub fn is_stopping(&self) -> bool {
        matches!(self.phase, Phase::Stopping(_))
    }

    /// The program does not have the conversation of the messages so far.
    pub fn forget(&mut self) -> Vec<Notice> {
        // The question and its reply alone: there was nothing to remember.
        let said = self.messages.len() - if self.is_busy() { 2 } else { 0 };
        if said == 0 {
            return Vec::new();
        }
        let mut last = self.messages.iter().rev();
        let question = last.find(|message| message.speaker == Speaker::User);
        self.remembers_from = question.map(|question| question.number);
        vec![self.notice(Change::Forgotten)]
    }

    /// Takes the request out, to answer it: only once, and only while it waits.
    pub fn take_request(&mut self, id: &str) -> Result<Notice, DomainError> {
        let at = self.requests.iter().position(|request| request.id == id);
        let request = self
            .requests
            .remove(at.ok_or(DomainError::UnknownAiRequest)?);
        Ok(self.notice(Change::RequestClosed(request.id)))
    }

    /// Whether the user can still answer it.
    pub fn waits_for(&self, id: &str) -> bool {
        self.requests.iter().any(|request| request.id == id)
    }

    fn close_requests(&mut self) -> Vec<Notice> {
        let requests = std::mem::take(&mut self.requests);
        let closed = requests.into_iter();
        closed
            .map(|request| self.notice(Change::RequestClosed(request.id)))
            .collect()
    }

    fn notice(&mut self, change: Change) -> Notice {
        self.number += 1;
        Notice {
            number: self.number,
            change,
        }
    }
}

fn is_action(part: &Part) -> bool {
    matches!(part, Part::Action(_))
}

fn running(message: &mut Message) -> impl Iterator<Item = &mut Action> {
    message.parts.iter_mut().filter_map(|part| match part {
        Part::Action(action) if action.state == ActionState::Running => Some(action),
        _ => None,
    })
}

#[cfg(test)]
mod tests;
