//! "Explain with AI" in a new chat: the program starts with the request on its own line,
//! so nothing is typed in a conversation that is open.

use super::{
    AiAgent, Chat, MCP_SERVER, McpPaths, ProgramRef, Shell, StudySkill, conversation::chat_line,
    line::quote,
};
use crate::DomainError;

/// The line that starts the program in a conversation, with `skill` as its first message.
pub fn ask_line(
    agent: AiAgent,
    program: ProgramRef,
    paths: &McpPaths,
    chat: Chat,
    skill: StudySkill,
    shell: Shell,
) -> Result<String, DomainError> {
    let line = chat_line(agent, program, paths, chat, shell)?;
    let request = quote(&first_message(agent, skill), shell)?;
    Ok(match agent {
        // Without `--`, the list of allowed tools would take it.
        AiAgent::Claude => format!("{line} -- {request}"),
        AiAgent::Codex => format!("{line} {request}"),
        AiAgent::Opencode => format!("{line} --prompt {request}"),
    })
}

/// How the user calls the skill in the program. All of it is fixed text.
fn first_message(agent: AiAgent, skill: StudySkill) -> String {
    match agent {
        AiAgent::Claude => format!("/mcp__{MCP_SERVER}__{}", skill.prompt_name()),
        AiAgent::Codex => format!("${}", skill.skill_name()),
        // It leaves a command of an MCP server written and not sent; a sentence goes.
        AiAgent::Opencode => format!("Use the skill {}.", skill.skill_name()),
    }
}

#[cfg(test)]
mod tests {
    use super::super::Conversation;
    use super::*;

    const PATHS: McpPaths = McpPaths {
        sidecar: r"C:\App\readyomu-mcp.exe",
        data_dir: r"C:\Data",
        config: r"C:\Data\sessions\b1\readyomu-mcp.json",
        session: r"C:\Data\sessions\b1",
    };

    fn request(agent: AiAgent, skill: StudySkill, shell: Shell) -> String {
        let id = match agent {
            AiAgent::Opencode => "ses_01a2",
            _ => "01a2aa98-bce4-7b53-9153-03075cea5469",
        };
        let talk = Conversation::new(agent, id).unwrap();
        let chat = Chat::New(&talk);
        let plain = chat_line(agent, ProgramRef::OnPath, &PATHS, chat, shell).unwrap();
        let line = ask_line(agent, ProgramRef::OnPath, &PATHS, chat, skill, shell).unwrap();
        let request = line.strip_prefix(&plain);
        request
            .expect("the usual line, then the request")
            .to_owned()
    }

    #[test]
    fn each_program_gets_the_request_its_own_way() {
        for shell in [Shell::PowerShell, Shell::Posix] {
            for (agent, expected) in [
                (AiAgent::Claude, " -- '/mcp__readyomu__explain_selection'"),
                // Quoted, `$` is text to both shells.
                (AiAgent::Codex, " '$readyomu-explain-selection'"),
                (
                    AiAgent::Opencode,
                    " --prompt 'Use the skill readyomu-explain-selection.'",
                ),
            ] {
                let request = request(agent, StudySkill::ExplainSelection, shell);
                assert_eq!(request, expected, "{agent:?} {shell:?}");
            }
        }
    }

    #[test]
    fn the_request_names_the_skill_asked_for() {
        for skill in StudySkill::ALL {
            let claude = request(AiAgent::Claude, skill, Shell::PowerShell);
            assert!(claude.contains(skill.prompt_name()), "{claude}");
            for agent in [AiAgent::Codex, AiAgent::Opencode] {
                let request = request(agent, skill, Shell::PowerShell);
                assert!(request.contains(skill.skill_name()), "{request}");
            }
        }
    }
}
