use readyomu_domain::UiTheme;
use tauri::{
    AppHandle, Manager, Runtime, Theme, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    window::Color,
};

use crate::ipc::Controller;

/// Same as `--background` of each theme in `frontend/src/styles.css`.
const DARK_BACKGROUND: Color = Color(0x0A, 0x0A, 0x0A, 0xFF);
const LIGHT_BACKGROUND: Color = Color(0xFF, 0xFF, 0xFF, 0xFF);
const BLUE_BACKGROUND: Color = Color(0x0D, 0x11, 0x17, 0xFF);

/// Opens the window described in `tauri.conf.json`. The page has no background
/// until it knows the theme, so this color avoids a flash of the wrong one.
pub fn open_main<R: Runtime>(app: &AppHandle<R>, theme: UiTheme) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    // Only a window can tell the theme of the system: it shows up after that.
    let follows_system = theme == UiTheme::System;
    let window = WebviewWindowBuilder::from_config(app, config)?
        .background_color(background(theme, Theme::Dark))
        .visible(config.visible && !follows_system)
        .build()?;
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::ThemeChanged(system) = event {
            follow_system(&handle, *system);
        }
    });
    if follows_system {
        paint(&window, theme);
        window.show()?;
    }
    Ok(())
}

/// Paints what is behind the page. Best effort: the page covers it once loaded.
pub fn paint<R: Runtime>(window: &WebviewWindow<R>, theme: UiTheme) {
    let system = window.theme().unwrap_or(Theme::Dark);
    let _ = window.set_background_color(Some(background(theme, system)));
}

/// The system changed its theme: only who follows it is painted again.
fn follow_system<R: Runtime>(window: &WebviewWindow<R>, system: Theme) {
    let Ok(snapshot) = window.state::<Controller>().snapshot() else {
        return;
    };
    if snapshot.ui_theme == UiTheme::System {
        let _ = window.set_background_color(Some(background(UiTheme::System, system)));
    }
}

/// Brings the window to the front. Best effort: the system may refuse the focus.
pub fn focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn background(theme: UiTheme, system: Theme) -> Color {
    match theme {
        UiTheme::Dark => DARK_BACKGROUND,
        UiTheme::Light => LIGHT_BACKGROUND,
        UiTheme::Blue => BLUE_BACKGROUND,
        UiTheme::System if system == Theme::Light => LIGHT_BACKGROUND,
        UiTheme::System => DARK_BACKGROUND,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_background_matches_the_css_themes() {
        let css = include_str!("../../frontend/src/styles.css");
        for theme in ["dark", "light", "blue"] {
            let theme_of_the_user = UiTheme::from_tag(theme).expect(theme);
            let Color(r, g, b, _) = background(theme_of_the_user, Theme::Light);
            assert_eq!(
                background(theme_of_the_user, Theme::Dark),
                Color(r, g, b, 0xFF),
                "{theme} does not depend on the system"
            );
            let block = css
                .split_once(&format!(":root[data-theme=\"readyomu-{theme}\"] {{"))
                .and_then(|(_, rest)| rest.split_once('}'))
                .unwrap_or_else(|| panic!("{theme} is not in styles.css"))
                .0;
            let token = format!("--background: #{r:02X}{g:02X}{b:02X};");
            assert!(block.contains(&token), "{token} is not in {theme}");
        }
    }

    #[test]
    fn the_theme_of_the_system_is_the_light_or_the_dark_one() {
        let system = UiTheme::from_tag("system").expect("system");
        assert_eq!(background(system, Theme::Light), LIGHT_BACKGROUND);
        assert_eq!(background(system, Theme::Dark), DARK_BACKGROUND);
    }
}
