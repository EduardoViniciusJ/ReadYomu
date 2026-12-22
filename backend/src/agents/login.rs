//! Whether a program has a login, by the exit code of its own check. What it
//! prints is never read: it may hold details of the user's account.

use std::{
    path::Path,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

/// A check that takes longer is ended, and the state stays unknown.
pub const LOGIN_TIMEOUT: Duration = Duration::from_secs(10);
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
    let mut command = Command::new(program);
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
            Ok(Some(status)) if status.success() => return Login::Ready,
            Ok(Some(_)) => return Login::NeedsLogin,
            Ok(None) if start.elapsed() < timeout => thread::sleep(POLL),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Login::Unknown;
            }
        }
    }
}

/// A console program started by the app would open a window of its own. And a
/// script (`.cmd`) would look for the programs it calls in the current folder
/// before the PATH, unless told not to.
#[cfg(windows)]
fn hide_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
    command.env("NoDefaultCurrentDirectoryInExePath", "1");
}

#[cfg(unix)]
fn hide_window(_command: &mut Command) {}
