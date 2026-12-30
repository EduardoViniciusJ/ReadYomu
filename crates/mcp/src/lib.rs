//! readyomu-mcp: the MCP server the user's AI CLI starts over stdio. Every tool
//! asks the ReadYomu app through its local channel; this program keeps no data.

pub mod app;
pub mod args;
mod canvas;
mod prompts;
mod server;

pub use server::{ReadYomu, message, serve};
