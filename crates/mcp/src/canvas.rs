//! The tools of the canvas of the open book (T40). There is none to delete, edit or move a
//! card of the user.

use readyomu_protocol::Tool;
use rmcp::{
    handler::server::wrapper::Parameters, model::CallToolResult, schemars::JsonSchema, tool,
    tool_router,
};
use serde::Deserialize;

use crate::server::{Cursor, ReadYomu};

#[derive(Debug, Deserialize, JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
pub struct NewCard {
    /// The id of the open book, as `get_current_book` gives it.
    book_id: String,
    /// What the card says: one idea in your own words, up to 1,000 characters of plain
    /// text. Shorter is better.
    text: String,
    /// The passage the card leads to, copied exactly from the book (`read_chapter` or
    /// `search_book`): one sentence is enough. Leave out only for a card with no place in
    /// the book, such as the topic of a map.
    quote: Option<String>,
    /// A chapter number from 1, as `get_current_position` lists it: where to look for
    /// `quote`.
    chapter: Option<u32>,
    /// A page number from 1, only in a PDF: where to look for `quote`.
    page: Option<u32>,
    /// Which of the places to use, from 1, when the answer said the quote is repeated.
    /// Send the other arguments again as they were.
    occurrence: Option<u32>,
    /// The id of a card: an arrow goes from it to the new one.
    from: Option<String>,
    /// A few words on that arrow, up to 200 characters; leave out for none.
    label: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
pub struct NewArrow {
    /// The id of the open book, as `get_current_book` gives it.
    book_id: String,
    /// The id of the card it comes from, as `read_canvas` or `create_canvas_card` gives it.
    from: String,
    /// The id of the card it goes to.
    to: String,
    /// A few words on the arrow, up to 200 characters; leave out for none.
    label: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
pub struct Board {
    /// The id of the open book, as `get_current_book` gives it.
    book_id: String,
}

#[tool_router(router = canvas_router, vis = "pub(crate)")]
impl ReadYomu {
    #[tool(
        description = "What is on the canvas of the open book, the board where the user puts cards: first the cards and groups, then the arrows (`kind` arrow, `from` one id `to` another). `source` tells who made each card, user or ai. More: call again with `cursor` set to `next`."
    )]
    async fn read_canvas(&self, Parameters(args): Parameters<Cursor>) -> CallToolResult {
        self.ask(Tool::ReadCanvas {
            cursor: args.cursor,
        })
        .await
    }

    #[tool(
        description = "Puts a card on the canvas of the open book, with your text and a button to the passage you quote. ReadYomu chooses a free place. The user sees it at once. `created` false made none: with `reason` repeated, the quote is in `total` places, so choose one of `places` by its `occurrence`. `placed` false: the card has no button. One at a time. Only when the user asks for it."
    )]
    async fn create_canvas_card(&self, Parameters(args): Parameters<NewCard>) -> CallToolResult {
        let tool = Tool::CreateCanvasCard {
            book_id: args.book_id,
            text: args.text,
            quote: args.quote,
            chapter: args.chapter,
            page: args.page,
            occurrence: args.occurrence,
            from: args.from,
            label: args.label,
        };
        self.ask(tool).await
    }

    #[tool(
        description = "Draws an arrow from a card of the canvas to another one, whoever made them. If `created` is false, it was already there and nothing changed. Only when the user asks for it."
    )]
    async fn link_canvas_cards(&self, Parameters(args): Parameters<NewArrow>) -> CallToolResult {
        let tool = Tool::LinkCanvasCards {
            book_id: args.book_id,
            from: args.from,
            to: args.to,
            label: args.label,
        };
        self.ask(tool).await
    }

    #[tool(
        description = "Puts the cards you made on the canvas of the open book in order, following their arrows from left to right. It never moves a card of the user, nor one of yours that the user moved. `moved` says how many changed place. Call it once, after the last card."
    )]
    async fn arrange_canvas(&self, Parameters(args): Parameters<Board>) -> CallToolResult {
        let tool = Tool::ArrangeCanvas {
            book_id: args.book_id,
        };
        self.ask(tool).await
    }
}
