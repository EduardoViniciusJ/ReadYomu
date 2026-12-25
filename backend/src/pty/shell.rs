//! The user's default shell, started in the session folder of the book, with a
//! short prompt: the path of that folder is long and says nothing to the reader.

use std::{ffi::OsString, path::Path, time::Duration};

use portable_pty::CommandBuilder;

/// The value a variable has in the terminal's shell.
pub fn environment(key: &str) -> Option<OsString> {
    std::env::var_os(key)
}

/// What `shell`, a login shell with its files read, has in `key`.
pub fn ask_shell(_shell: &Path, _key: &str, _timeout: Duration) -> Option<OsString> {
    None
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
