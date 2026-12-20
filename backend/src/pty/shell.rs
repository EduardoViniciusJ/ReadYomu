//! The user's default shell, started in the session folder of the book.

use std::path::Path;

use portable_pty::CommandBuilder;

/// The command line programs see a terminal with full colors.
pub(super) fn command(dir: &Path) -> CommandBuilder {
    let mut command = default_shell();
    command.cwd(dir);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    command
}

/// PowerShell, by its full path: a `powershell.exe` in the folder or early in
/// the PATH is never the one started.
#[cfg(windows)]
fn default_shell() -> CommandBuilder {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let path = Path::new(&root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut command = CommandBuilder::new(path);
    command.arg("-NoLogo");
    command
}

/// The user's login shell (`$SHELL`, or the one of the account), so the PATH
/// is the same as in their own terminal even when the app opened from a dock.
#[cfg(unix)]
fn default_shell() -> CommandBuilder {
    CommandBuilder::new_default_prog()
}
