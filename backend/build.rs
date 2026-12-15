fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Custom commands must take part in ACL checks, just like core commands.
    // Every new command goes in this list and in a capability.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_state",
            "set_ui_language",
            "set_ui_theme",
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
        ]),
    ))?;
    Ok(())
}
