//! The settings files that give a program the ReadYomu server, shaped as each
//! one reads them. They go in the session folder of the book, never in the
//! program's global settings.

use std::collections::BTreeMap;

use serde::Serialize;

use super::{AiAgent, MCP_SERVER};

/// One settings file, written as JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum McpConfig {
    Claude {
        #[serde(rename = "mcpServers")]
        mcp_servers: BTreeMap<&'static str, ClaudeServer>,
    },
    Opencode {
        #[serde(rename = "$schema")]
        schema: &'static str,
        mcp: BTreeMap<&'static str, OpencodeServer>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClaudeServer {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub command: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpencodeServer {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub command: Vec<String>,
    pub enabled: bool,
}

/// The settings file of the program that reads one.
pub fn mcp_config(agent: AiAgent, sidecar: &str, data_dir: &str) -> Option<McpConfig> {
    let args = vec!["--data-dir".to_owned(), data_dir.to_owned()];
    match agent {
        AiAgent::Claude => Some(McpConfig::Claude {
            mcp_servers: BTreeMap::from([(
                MCP_SERVER,
                ClaudeServer {
                    kind: "stdio",
                    command: sidecar.to_owned(),
                    args,
                },
            )]),
        }),
        AiAgent::Opencode => Some(McpConfig::Opencode {
            schema: "https://opencode.ai/config.json",
            mcp: BTreeMap::from([(
                MCP_SERVER,
                OpencodeServer {
                    kind: "local",
                    command: [sidecar.to_owned()].into_iter().chain(args).collect(),
                    enabled: true,
                },
            )]),
        }),
        AiAgent::Codex => None,
    }
}
