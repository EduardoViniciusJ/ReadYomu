fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Custom commands must take part in ACL checks, just like core commands.
    // Every new command goes in this list and in a capability.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_state",
            "set_ui_language",
            "set_ui_theme",
            "set_reading_settings",
            "import_files",
            "search_book",
            "list_books",
            "open_book",
            "remove_book",
            "list_book_files",
            "read_book_file",
            "read_book_range",
            "get_reading_position",
            "save_reading_position",
            "list_highlights",
            "create_highlight",
            "set_highlight_color",
            "set_highlight_note",
            "move_highlight",
            "mark_highlight_orphan",
            "delete_highlight",
            "list_notes",
            "create_note",
            "edit_note",
            "delete_note",
        ]),
    ))?;
    Ok(())
}
