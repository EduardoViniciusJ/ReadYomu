//! The conversation of a chat tab: only its id in the AI program, so the tab can
//! go back to it. The text stays with the program; the app never reads it.

use super::{
    AiAgent, McpPaths, ProgramRef, Shell,
    line::{call, quote, started},
};
use crate::DomainError;

/// Longest OpenCode id, after `ses_`.
const MAX_OPENCODE_ID: usize = 64;

/// The id of a conversation, checked: it goes in a line typed in the terminal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conversation {
    agent: AiAgent,
    id: String,
}

impl Conversation {
    /// A UUID for Claude Code and Codex; `ses_` with letters and digits for OpenCode.
    pub fn new(agent: AiAgent, id: &str) -> Result<Self, DomainError> {
        let fits = match agent {
            AiAgent::Claude | AiAgent::Codex => is_uuid(id),
            AiAgent::Opencode => is_opencode_id(id),
        };
        fits.then(|| Self {
            agent,
            id: id.to_owned(),
        })
        .ok_or(DomainError::InvalidValue)
    }

    pub fn agent(&self) -> AiAgent {
        self.agent
    }

    pub fn id(&self) -> &str {
        &self.id
    }
}

fn is_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(at, byte)| match at {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

fn is_opencode_id(id: &str) -> bool {
    id.strip_prefix("ses_").is_some_and(|rest| {
        (1..=MAX_OPENCODE_ID).contains(&rest.len())
            && rest.bytes().all(|byte| byte.is_ascii_alphanumeric())
    })
}

/// Which conversation a program starts with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Chat<'a> {
    /// A new one, whose id the app does not know.
    Untracked,
    /// A new one, with this id.
    New(&'a Conversation),
    /// This one, which the program already has.
    Resume(&'a Conversation),
}

/// The line that starts the program with the ReadYomu server, in a conversation.
pub fn chat_line(
    agent: AiAgent,
    program: ProgramRef,
    paths: &McpPaths,
    chat: Chat,
    shell: Shell,
) -> Result<String, DomainError> {
    let call = call(agent, program, shell)?;
    let (talk, is_new) = match chat {
        Chat::Untracked => return started(agent, call, paths, shell),
        Chat::New(talk) => (talk, true),
        Chat::Resume(talk) => (talk, false),
    };
    if talk.agent != agent {
        return Err(DomainError::InvalidValue);
    }
    let id = quote(&talk.id, shell)?;
    match agent {
        AiAgent::Claude => {
            let option = if is_new { "--session-id" } else { "--resume" };
            started(agent, format!("{call} {option} {id}"), paths, shell)
        }
        // Codex already has it: the app asked for it before (`agents::conversation`).
        AiAgent::Codex => started(agent, format!("{call} resume {id}"), paths, shell),
        // It creates the conversation when it does not have it.
        AiAgent::Opencode => {
            let line = started(agent, call, paths, shell)?;
            Ok(format!("{line} --session {id}"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{AiAction, start_line};
    use super::*;

    const UUID: &str = "01a2aa98-bce4-7b53-9153-03075cea5469";
    const SES: &str = "ses_01a2aa98bce47b53915303075cea5469";

    const PATHS: McpPaths = McpPaths {
        sidecar: r"C:\App\readyomu-mcp.exe",
        data_dir: r"C:\Data",
        config: r"C:\Data\sessions\b1\readyomu-mcp.json",
        session: r"C:\Data\sessions\b1",
    };

    fn conversation(agent: AiAgent) -> Conversation {
        let id = if agent == AiAgent::Opencode {
            SES
        } else {
            UUID
        };
        Conversation::new(agent, id).unwrap()
    }

    fn line(agent: AiAgent, chat: Chat, shell: Shell) -> String {
        chat_line(agent, ProgramRef::OnPath, &PATHS, chat, shell).unwrap()
    }

    #[test]
    fn each_program_has_its_kind_of_id() {
        for (agent, id) in [
            (AiAgent::Claude, UUID),
            (AiAgent::Codex, UUID),
            (AiAgent::Opencode, SES),
            (AiAgent::Opencode, "ses_4Fz9kQ"),
        ] {
            let conversation = Conversation::new(agent, id).unwrap();
            assert_eq!(conversation.id(), id);
            assert_eq!(conversation.agent(), agent);
        }
        for (agent, id) in [
            (AiAgent::Claude, SES),
            (AiAgent::Codex, SES),
            (AiAgent::Opencode, UUID),
        ] {
            assert_eq!(
                Conversation::new(agent, id),
                Err(DomainError::InvalidValue),
                "{agent:?} {id}"
            );
        }
    }

    /// The id comes from the database or from a program: never trusted.
    #[test]
    fn an_id_that_could_break_the_line_is_refused() {
        for id in [
            "",
            "01a2aa98",
            "01a2aa98bce47b53915303075cea5469",
            "01a2aa98-bce4-7b53-9153-03075cea546g",
            "01a2aa98-bce4-7b53-9153-03075cea5469 ",
            "01a2aa98-bce4-7b53-9153-03075cea5469\n",
            "01a2aa98-bce4-7b53-9153-03075cea54'9",
            "--dangerously-skip-permissions-now-1",
            "01a2aa98-bce4-7b53-9153-03075cea54\u{e9}",
        ] {
            for agent in [AiAgent::Claude, AiAgent::Codex] {
                let refused = Conversation::new(agent, id);
                assert_eq!(refused, Err(DomainError::InvalidValue), "{id:?}");
            }
        }
        let long = format!("ses_{}", "a".repeat(65));
        for id in [
            "",
            "ses_",
            "ses",
            "x_123",
            "ses_a b",
            "ses_a;b",
            "ses_a'b",
            "ses_a\r",
            "ses_--auto",
            long.as_str(),
        ] {
            let refused = Conversation::new(AiAgent::Opencode, id);
            assert_eq!(refused, Err(DomainError::InvalidValue), "{id:?}");
        }
    }

    #[test]
    fn claude_starts_with_the_id_and_goes_back_with_resume() {
        let talk = conversation(AiAgent::Claude);
        for shell in [Shell::PowerShell, Shell::Posix] {
            let new = line(AiAgent::Claude, Chat::New(&talk), shell);
            assert!(
                new.starts_with(&format!("claude --session-id '{UUID}' --mcp-config ")),
                "{new}"
            );
            let back = line(AiAgent::Claude, Chat::Resume(&talk), shell);
            assert!(
                back.starts_with(&format!("claude --resume '{UUID}' --mcp-config ")),
                "{back}"
            );
        }
    }

    /// The app asks Codex for the conversation first, so the line is the same.
    #[test]
    fn codex_goes_to_the_conversation_new_or_not() {
        let talk = conversation(AiAgent::Codex);
        for chat in [Chat::New(&talk), Chat::Resume(&talk)] {
            let line = line(AiAgent::Codex, chat, Shell::PowerShell);
            assert!(
                line.starts_with(&format!(
                    "codex resume '{UUID}' -c 'mcp_servers.readyomu.command="
                )),
                "{line}"
            );
        }
    }

    #[test]
    fn opencode_creates_or_opens_with_the_same_line() {
        let talk = conversation(AiAgent::Opencode);
        for chat in [Chat::New(&talk), Chat::Resume(&talk)] {
            assert_eq!(
                line(AiAgent::Opencode, chat, Shell::PowerShell),
                format!(
                    r"Set-Location -LiteralPath 'C:\Data\sessions\b1'; opencode --standalone --session '{SES}'"
                )
            );
        }
    }

    /// The conversation changes nothing else: same server, same approved tools.
    #[test]
    fn the_rest_of_the_line_stays() {
        for agent in AiAgent::ALL {
            let talk = conversation(agent);
            let plain = start_line(agent, ProgramRef::OnPath, &PATHS, Shell::PowerShell).unwrap();
            assert_eq!(line(agent, Chat::Untracked, Shell::PowerShell), plain);
            let argument = match agent {
                AiAgent::Claude => format!(" --resume '{UUID}'"),
                AiAgent::Codex => format!(" resume '{UUID}'"),
                AiAgent::Opencode => format!(" --session '{SES}'"),
            };
            let back = line(agent, Chat::Resume(&talk), Shell::PowerShell);
            assert_eq!(back.replacen(&argument, "", 1), plain);
            assert!(back.contains(&argument), "{back}");
        }
    }

    #[test]
    fn a_conversation_of_another_program_is_refused() {
        let talk = conversation(AiAgent::Claude);
        let line = chat_line(
            AiAgent::Codex,
            ProgramRef::OnPath,
            &PATHS,
            Chat::Resume(&talk),
            Shell::PowerShell,
        );
        assert_eq!(line, Err(DomainError::InvalidValue));
    }

    #[test]
    fn continuing_has_a_stable_tag() {
        assert_eq!(AiAction::from_tag("continue"), Ok(AiAction::Continue));
    }
}
