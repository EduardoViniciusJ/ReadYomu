#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if readyomu_lib::run().is_err() {
        // Startup errors carry no book content or file paths.
        eprintln!("ReadYomu: não foi possível iniciar a janela.");
        std::process::exit(1);
    }
}
