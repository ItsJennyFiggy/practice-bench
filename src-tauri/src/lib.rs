/// Builds the compiled Tauri application context from `tauri.conf.json`.
pub fn build_context() -> tauri::Context {
    tauri::generate_context!()
}

/// Launches the PracticeBench Tauri application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(build_context())
        .expect("error while running PracticeBench application");
}

#[cfg(test)]
mod tests {
    use super::build_context;

    #[test]
    fn tauri_context_embeds_valid_package_metadata() {
        let context = build_context();
        assert_eq!(context.package_info().name, "PracticeBench");
    }
}
