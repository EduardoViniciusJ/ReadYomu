//! Whether a program has a login, by the exit code of its own check. What it
//! prints is never read: it may hold details of the user's account.

use std::{
    ffi::OsStr,
    path::Path,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

/// A check that takes longer is ended, and the state stays unknown.
pub const LOGIN_TIMEOUT: Duration = Duration::from_secs(10);
/// The exit code of `claude auth status` and `codex login status` when signed out.
const SIGNED_OUT: i32 = 1;
/// Between two looks at the check.
const POLL: Duration = Duration::from_millis(50);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Login {
    /// The check ended with 0.
    Ready,
    /// The check ended with another code.
    NeedsLogin,
    /// The check could not run, or took too long.
    Unknown,
}

/// Runs `program` with `args`, with no input and its output thrown away.
pub fn login_status(program: &Path, args: &[&str], timeout: Duration) -> Login {
    login_status_in(program, args, None, timeout)
}

/// The same, with `path` as its PATH (`None`: the one of the app). A script
/// installed after the app started needs it to find what it calls.
pub fn login_status_in(
    program: &Path,
    args: &[&str],
    path: Option<&OsStr>,
    timeout: Duration,
) -> Login {
    let mut command = Command::new(program);
    if let Some(path) = path {
        command.env("PATH", path);
    }
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // In its own folder, not where the app started: what it calls by name is
    // never taken from a folder nobody chose.
    if let Some(dir) = program.parent().filter(|dir| dir.is_dir()) {
        command.current_dir(dir);
    }
    hide_window(&mut command);
    match command.spawn() {
        Ok(child) => wait(child, timeout),
        Err(_) => Login::Unknown,
    }
}

fn wait(mut child: Child, timeout: Duration) -> Login {
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return from_code(status.code()),
            Ok(None) if start.elapsed() < timeout => thread::sleep(POLL),
            _ => {
                end_tree(&mut child);
                return Login::Unknown;
            }
        }
    }
}

/// 0 is signed in; 1 is what both checks give when signed out (measured with
/// empty settings folders). Anything else says nothing about the login.
fn from_code(code: Option<i32>) -> Login {
    match code {
        Some(0) => Login::Ready,
        Some(SIGNED_OUT) => Login::NeedsLogin,
        _ => Login::Unknown,
    }
}

/// Ends the check and every program it started: a script (`.cmd`) runs the
/// real program as its child, which killing the script alone leaves running.
#[cfg(windows)]
pub(super) fn end_tree(child: &mut Child) {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let mut taskkill = Command::new(Path::new(&root).join(r"System32\taskkill.exe"));
    taskkill
        .args(["/T", "/F", "/PID", &child.id().to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_window(&mut taskkill);
    let ended = taskkill.status().is_ok_and(|status| status.success());
    if !ended {
        let _ = child.kill();
    }
    let _ = child.wait();
}

/// The check runs in a process group of its own (`hide_window`), ended whole.
#[cfg(unix)]
pub(super) fn end_tree(child: &mut Child) {
    let group = format!("-{}", child.id());
    let _ = Command::new("kill").args(["-KILL", "--", &group]).status();
    let _ = child.kill();
    let _ = child.wait();
}

/// A console program started by the app would open a window of its own. And a
/// script (`.cmd`) would look for the programs it calls in the current folder
/// before the PATH, unless told not to.
#[cfg(windows)]
pub(super) fn hide_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
    command.env("NoDefaultCurrentDirectoryInExePath", "1");
}

/// Its own process group, so a check that takes too long is ended whole.
#[cfg(unix)]
pub(super) fn hide_window(command: &mut Command) {
    use std::os::unix::process::CommandExt;
    command.process_group(0);
}
