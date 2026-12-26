use readyomu_domain::UiTheme;
use tauri::{AppHandle, Manager, Runtime, WebviewWindowBuilder, window::Color};

/// Same as `--background` of each theme in `frontend/src/styles.css`.
const DARK_BACKGROUND: Color = Color(0x0A, 0x0A, 0x0A, 0xFF);
const LIGHT_BACKGROUND: Color = Color(0xFF, 0xFF, 0xFF, 0xFF);
const BLUE_BACKGROUND: Color = Color(0x0D, 0x11, 0x17, 0xFF);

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
        UiTheme::Blue => BLUE_BACKGROUND,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_background_matches_the_css_themes() {
        let css = include_str!("../../frontend/src/styles.css");
        for theme in ["dark", "light", "blue"] {
            let Color(r, g, b, _) = background(UiTheme::from_tag(theme).expect(theme));
            let block = css
                .split_once(&format!(":root[data-theme=\"readyomu-{theme}\"] {{"))
                .and_then(|(_, rest)| rest.split_once('}'))
                .unwrap_or_else(|| panic!("{theme} is not in styles.css"))
                .0;
            let token = format!("--background: #{r:02X}{g:02X}{b:02X};");
            assert!(block.contains(&token), "{token} is not in {theme}");
        }
    }
}
