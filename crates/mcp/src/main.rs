//! readyomu-mcp: MCP sidecar over stdio. See the library for the tools.

use std::{env, ffi::OsString, process::ExitCode};

use readyomu_mcp::args::{USAGE, data_dir_arg, default_data_dir};

fn main() -> ExitCode {
    let args: Vec<OsString> = env::args_os().skip(1).collect();
    let given = match data_dir_arg(&args) {
        Ok(given) => given,
        Err(_) => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    let Some(data_dir) =
        given.or_else(|| default_data_dir(env::consts::OS, |name| env::var_os(name)))
    else {
        eprintln!("readyomu-mcp: the data folder is unknown; pass --data-dir.");
        return ExitCode::from(2);
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build();
    let Ok(runtime) = runtime else {
        return ExitCode::FAILURE;
    };
    let (stdin, stdout) = rmcp::transport::stdio();
    match runtime.block_on(readyomu_mcp::serve(data_dir, stdin, stdout)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE,
    }
}
