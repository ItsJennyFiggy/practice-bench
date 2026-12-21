//! Contract pin between the frontend IPC wire strings (`src/lib/api.ts`) and
//! the command names registered in the Tauri invoke handler
//! (`src-tauri/src/lib.rs`): every `invoke('<name>')` call must name a
//! registered command and every registered command must have a frontend
//! wrapper, so a rename on either side fails here instead of surfacing as a
//! runtime "command not found" rejection.

/// Extracts every `invoke('<wire>')` first argument from the api module source.
fn invoke_wire_strings(api_ts: &str) -> Vec<String> {
    const MARKER: &str = "invoke('";
    let mut wires = Vec::new();
    let mut rest = api_ts;
    while let Some(start) = rest.find(MARKER) {
        let after = &rest[start + MARKER.len()..];
        let end = after
            .find('\'')
            .expect("unterminated invoke wire string in src/lib/api.ts");
        wires.push(after[..end].to_string());
        rest = &after[end..];
    }
    wires
}

/// Extracts the command names registered in the `generate_handler!` block.
fn registered_commands(lib_rs: &str) -> Vec<String> {
    let start = lib_rs
        .find("generate_handler![")
        .expect("invoke handler block in src-tauri/src/lib.rs");
    let block = &lib_rs[start..];
    let end = block.find(']').expect("invoke handler block end");
    block[..end]
        .lines()
        .filter_map(|line| {
            let entry = line.trim().trim_end_matches(',');
            entry
                .strip_prefix("commands::")
                .and_then(|rest| rest.rsplit("::").next())
                .map(str::to_string)
        })
        .collect()
}

#[test]
fn frontend_invoke_wire_strings_match_the_registered_command_names() {
    let api_ts = include_str!("../../src/lib/api.ts");
    let lib_rs = include_str!("../src/lib.rs");

    let mut wires = invoke_wire_strings(api_ts);
    let mut registered = registered_commands(lib_rs);
    wires.sort();
    wires.dedup();
    registered.sort();
    registered.dedup();

    assert!(
        !wires.is_empty() && !registered.is_empty(),
        "extraction markers drifted: no invoke wire strings or no registered commands found"
    );
    assert_eq!(
        wires, registered,
        "frontend invoke wire strings diverged from the registered command names"
    );
}
