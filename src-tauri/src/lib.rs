pub mod security {
    pub mod audit_logger;
    pub mod dpapi_vault;
    pub mod permission_engine;
}

pub mod sidecar {
    pub mod bridge;
}

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::State;

pub struct HostState {
    pub emergency_stop: Arc<AtomicBool>,
}

#[tauri::command]
fn system_trigger_emergency_stop(state: State<'_, HostState>) -> bool {
    state.emergency_stop.store(true, Ordering::SeqCst);
    true
}

#[tauri::command]
fn system_reset_emergency_stop(state: State<'_, HostState>) -> bool {
    state.emergency_stop.store(false, Ordering::SeqCst);
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = HostState {
        emergency_stop: Arc::new(AtomicBool::new(false)),
    };

    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            system_trigger_emergency_stop,
            system_reset_emergency_stop
        ])
        .run(tauri::generate_context!())
        .expect("error while running JARVIS Tauri host");
}
