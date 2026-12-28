use super::ReadingSettings;

impl ReadingSettings {
    /// The default letter and page. The width of the side panel and the speed of
    /// the speed reading stay: no setting shows them.
    pub(crate) fn restored(&self) -> Self {
        Self {
            side_panel_width: self.side_panel_width,
            speed_reading_wpm: self.speed_reading_wpm,
            ..Self::default()
        }
    }
}
