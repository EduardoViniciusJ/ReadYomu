//! The study skills as MCP prompts. They only ask the AI to use the tools: listing or
//! getting one never talks to the app.

use readyomu_domain::{DomainError, StudyRequest, StudySkill, study_prompt};
use rmcp::{
    ErrorData,
    handler::server::wrapper::Parameters,
    model::{PromptMessage, Role},
    prompt, prompt_router,
    schemars::JsonSchema,
};
use serde::Deserialize;

use crate::server::ReadYomu;

/// Text, as every argument of a prompt: the user types it.
#[derive(Debug, Deserialize, JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct QuizArgs {
    /// The chapter number, from 1; leave out for the chapter being read.
    chapter: Option<String>,
    /// How many questions, from 1 to 10; leave out for 5.
    questions: Option<String>,
}

/// Text too.
#[derive(Debug, Deserialize, JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct MindMapArgs {
    /// The chapter number, from 1; leave out for the chapter being read.
    chapter: Option<String>,
}

#[prompt_router(vis = "pub(crate)")]
impl ReadYomu {
    #[prompt(description = StudySkill::ExplainSelection.about())]
    async fn explain_selection(&self) -> Vec<PromptMessage> {
        asked(StudyRequest::ExplainSelection)
    }

    #[prompt(description = StudySkill::RecapSinceLastSession.about())]
    async fn recap_since_last_session(&self) -> Vec<PromptMessage> {
        asked(StudyRequest::RecapSinceLastSession)
    }

    #[prompt(description = StudySkill::ChapterQuiz.about())]
    async fn chapter_quiz(
        &self,
        Parameters(args): Parameters<QuizArgs>,
    ) -> Result<Vec<PromptMessage>, ErrorData> {
        let request = StudyRequest::quiz(args.chapter.as_deref(), args.questions.as_deref());
        request.map(asked).map_err(|error| {
            refused(
                error,
                "The chapter is a number from 1, and the questions go from 1 to 10.",
            )
        })
    }

    #[prompt(description = StudySkill::ChapterMindMap.about())]
    async fn chapter_mind_map(
        &self,
        Parameters(args): Parameters<MindMapArgs>,
    ) -> Result<Vec<PromptMessage>, ErrorData> {
        let request = StudyRequest::mind_map(args.chapter.as_deref());
        request
            .map(asked)
            .map_err(|error| refused(error, "The chapter is a number from 1."))
    }
}

fn asked(request: StudyRequest) -> Vec<PromptMessage> {
    vec![PromptMessage::new_text(Role::User, study_prompt(request))]
}

/// Never repeats what came in the arguments.
fn refused(error: DomainError, text: &str) -> ErrorData {
    ErrorData::invalid_params(format!("{text} ({})", error.code()), None)
}
