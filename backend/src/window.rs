use readyomu_domain::UiTheme;
use tauri::{AppHandle, Manager, Runtime, WebviewWindowBuilder, window::Color};

/// Same as `--color-base-100` of each theme in `frontend/src/styles.css`.
const DARK_BACKGROUND: Color = Color(0x02, 0x02, 0x05, 0xFF);
const LIGHT_BACKGROUND: Color = Color(0xF7, 0xF7, 0xF8, 0xFF);

/// Opens the window described in `tauri.conf.json`. The page has no background
/// until it knows the theme, so this color avoids a flash of the wrong one.
pub fn open_main<R: Runtime>(app: &AppHandle<R>, theme: UiTheme) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    WebviewWindowBuilder::from_config(app, config)?
        .background_color(background(theme))
        .build()?;
    Ok(())
}

/// Brings the window to the front. Best effort: the system may refuse the focus.
pub fn focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn background(theme: UiTheme) -> Color {
    match theme {
        UiTheme::Dark => DARK_BACKGROUND,
        UiTheme::Light => LIGHT_BACKGROUND,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_background_matches_the_css_themes() {
        let css = include_str!("../../frontend/src/styles.css");
        for theme in [UiTheme::Dark, UiTheme::Light] {
            let Color(r, g, b, _) = background(theme);
            let token = format!("--color-base-100: #{r:02X}{g:02X}{b:02X};");
            assert!(css.contains(&token), "{token} is not in styles.css");
        }
    }
}
