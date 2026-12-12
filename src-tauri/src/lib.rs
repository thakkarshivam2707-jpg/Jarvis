pub mod desktop;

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
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub struct HostState {
    pub emergency_stop: Arc<AtomicBool>,
}

#[tauri::command]
fn system_trigger_emergency_stop(state: State<'_, HostState>) -> bool {
    state.emergency_stop.store(true, Ordering::SeqCst);
    desktop::release_all_inputs_native();
    true
}

#[tauri::command]
fn system_reset_emergency_stop(state: State<'_, HostState>) -> bool {
    state.emergency_stop.store(false, Ordering::SeqCst);
    false
}

#[tauri::command]
fn desktop_get_monitors() -> Vec<desktop::MonitorInfoDto> {
    desktop::get_monitors_native()
}

#[tauri::command]
fn desktop_get_windows() -> Vec<desktop::WindowInfoDto> {
    desktop::get_windows_native()
}

#[tauri::command]
fn desktop_get_active_context() -> desktop::ActiveWindowContextDto {
    desktop::get_active_context_native()
}

#[tauri::command]
fn desktop_release_all_inputs() -> bool {
    desktop::release_all_inputs_native();
    true
}

#[tauri::command]
fn desktop_execute_native(
    state: State<'_, HostState>,
    req: desktop::NativeDesktopRequest,
) -> Result<desktop::NativeDesktopResult, String> {
    if state.emergency_stop.load(Ordering::SeqCst) {
        desktop::release_all_inputs_native();
        return Err("ERR_EMERGENCY_STOP_ACTIVE: Native desktop input blocked.".to_string());
    }
    desktop::execute_native_action(&req)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let emergency_stop_arc = Arc::new(AtomicBool::new(false));
    let estop_shortcut_arc = Arc::clone(&emergency_stop_arc);

    let state = HostState {
        emergency_stop: Arc::clone(&emergency_stop_arc),
    };

    tauri::Builder::default()
        .manage(state)
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |_app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        estop_shortcut_arc.store(true, Ordering::SeqCst);
                        desktop::release_all_inputs_native();
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Register global Ctrl+Shift+X emergency stop shortcut if available
            let _ = app.global_shortcut().register("CommandOrControl+Shift+X");

            // Configure background system tray for global voice & gesture control outside JARVIS window
            if let (Ok(show_item), Ok(hide_item), Ok(estop_item), Ok(quit_item)) = (
                MenuItem::with_id(app, "show", "Show JARVIS Dashboard", true, None::<&str>),
                MenuItem::with_id(app, "hide", "Minimize to Background Tray (Keep Voice & Gesture Active)", true, None::<&str>),
                MenuItem::with_id(app, "estop", "Emergency Stop (Release Inputs & Halt Services)", true, None::<&str>),
                MenuItem::with_id(app, "quit", "Quit & Shutdown All Hardware", true, None::<&str>),
            ) {
                if let Ok(menu) = Menu::with_items(app, &[&show_item, &hide_item, &estop_item, &quit_item]) {
                    let estop_menu = Arc::clone(&emergency_stop_arc);
                    let mut builder = TrayIconBuilder::new()
                        .menu(&menu)
                        .tooltip("JARVIS Desktop Operating Agent")
                        .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                            "show" => {
                                if let Some(win) = app_handle.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                            "hide" => {
                                if let Some(win) = app_handle.get_webview_window("main") {
                                    let _ = win.hide();
                                }
                            }
                            "estop" => {
                                estop_menu.store(true, Ordering::SeqCst);
                                desktop::release_all_inputs_native();
                            }
                            "quit" => {
                                desktop::release_all_inputs_native();
                                app_handle.exit(0);
                            }
                            _ => {}
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                ..
                            } = event
                            {
                                let app_handle = tray.app_handle();
                                if let Some(win) = app_handle.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                        });

                    if let Some(icon) = app.default_window_icon() {
                        builder = builder.icon(icon.clone());
                    }
                    let _ = builder.build(app);
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // Keep background tray gesture control running when main window is closed
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            system_trigger_emergency_stop,
            system_reset_emergency_stop,
            desktop_get_monitors,
            desktop_get_windows,
            desktop_get_active_context,
            desktop_release_all_inputs,
            desktop_execute_native
        ])
        .run(tauri::generate_context!())
        .expect("error while running JARVIS Tauri host");
}
