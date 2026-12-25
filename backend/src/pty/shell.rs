//! The user's default shell, started in the session folder of the book, with a
//! short prompt: the path of that folder is long and says nothing to the reader.

use std::{
    ffi::OsString,
    io::Read,
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use portable_pty::CommandBuilder;

use crate::agents::{end_tree, hide_window};

/// How long the files of the user's shell may take.
const ASK_TIMEOUT: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(20);
/// Before the value, to tell it from what those files print.
const MARK: &str = "readyomu=";

/// The value a variable has in the terminal's shell now, not in the app. On
/// Windows it comes from the registry; elsewhere the files of the user's login
/// shell may set it, so the shell itself is asked.
pub fn environment(key: &str) -> Option<OsString> {
    let command = command(Path::new("."));
    let asked = if cfg!(unix) {
        let shell = command.get_env("SHELL").map(Path::new);
        shell.and_then(|shell| ask_shell(shell, key, ASK_TIMEOUT))
    } else {
        None
    };
    asked.or_else(|| command.get_env(key).map(OsString::from))
}

/// What `shell`, a login shell with its files read, has in `key`: the name of a
/// variable, written in the script. `None` when it is empty or takes too long.
pub fn ask_shell(shell: &Path, key: &str, timeout: Duration) -> Option<OsString> {
    let script = format!("echo; echo \"{MARK}${key}\"");
    let mut command = Command::new(shell);
    command
        .args(["-l", "-i", "-c", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    hide_window(&mut command);
    let mut child = command.spawn().ok()?;
    let mut output = child.stdout.take()?;
    // Read apart, so waiting has a limit.
    let reader = thread::spawn(move || {
        let mut printed = Vec::new();
        let _ = output.read_to_end(&mut printed);
        printed
    });
    let start = Instant::now();
    let mut over = false;
    while !over && start.elapsed() < timeout {
        thread::sleep(POLL);
        over = reader.is_finished() && !matches!(child.try_wait(), Ok(None));
    }
    // What the files of the user leave running is theirs, unless it took too long.
    if !over {
        end_tree(&mut child);
    }
    let printed = reader.is_finished().then(|| reader.join().ok())??;
    let printed = String::from_utf8(printed).ok()?;
    let value = printed
        .lines()
        .rev()
        .find_map(|line| line.strip_prefix(MARK));
    value
        .map(str::trim_end)
        .filter(|value| !value.is_empty())
        .map(OsString::from)
}

/// The command line programs see a terminal with full colors.
pub(super) fn command(dir: &Path) -> CommandBuilder {
    let mut command = default_shell();
    command.cwd(dir);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    command
}

/// The `›` goes by its number, so the code page of the console cannot change it.
#[cfg(windows)]
const PROMPT: &str = "function prompt { 'ReadYomu ' + [char]0x203A + ' ' }";

/// PowerShell, by its full path: a `powershell.exe` in the folder or early in
/// the PATH is never the one started. Without the profile of the user, which the
/// default policy of Windows blocks with an error; the PATH does not come from it.
#[cfg(windows)]
fn default_shell() -> CommandBuilder {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let path = Path::new(&root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut command = CommandBuilder::new(path);
    command.args(["-NoLogo", "-NoProfile", "-NoExit", "-Command", PROMPT]);
    command
}

/// The user's login shell (`$SHELL`, or the one of the account), so the PATH
/// is the same as in their own terminal even when the app opened from a dock.
/// It reads the files of the user, then gives its place to the same shell without
/// them, which keeps the PATH and takes the prompt. A shell not known starts as it is.
#[cfg(unix)]
fn default_shell() -> CommandBuilder {
    let login = CommandBuilder::new_default_prog();
    let shell = login.get_shell();
    let Some(script) = short_prompt(&shell) else {
        return login;
    };
    let mut command = CommandBuilder::new(&shell);
    command.args(["-l", "-i", "-c", script, &shell]);
    command
}

/// The script gets the path of the shell as `$0`; nothing is written into its text.
#[cfg(unix)]
fn short_prompt(shell: &str) -> Option<&'static str> {
    match Path::new(shell).file_name()?.to_str()? {
        "bash" => Some(
            "unset PROMPT_COMMAND; export PS1='ReadYomu \u{203a} '; exec \"$0\" --noprofile --norc -i",
        ),
        "zsh" => Some("export PS1='ReadYomu \u{203a} '; exec \"$0\" -f -i"),
        "sh" | "dash" => Some("unset ENV; export PS1='ReadYomu \u{203a} '; exec \"$0\" -i"),
        _ => None,
    }
}
