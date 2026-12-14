pub mod audio;
pub mod library;
pub mod midi;

/// Launches the PracticeBench Tauri application.
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running PracticeBench application");
}
