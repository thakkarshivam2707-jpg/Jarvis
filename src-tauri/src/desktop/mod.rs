use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfoDto {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfoDto {
    pub hwnd: String,
    pub title: String,
    pub process_name: String,
    pub monitor_id: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub state: String,
    pub focused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDesktopRequest {
    pub action: String,
    pub params: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDesktopResult {
    pub executed: bool,
    pub driver: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWindowContextDto {
    pub hwnd: String,
    pub title: String,
    pub process_name: String,
    pub app_category: String,
    pub monitor_id: String,
    pub virtual_desktop_id: String,
    pub is_elevated: bool,
    pub is_lock_screen: bool,
    pub uia_available: bool,
    pub supported_contextual_actions: Vec<String>,
}

pub fn classify_app_category(process_name: &str, title: &str) -> &'static str {
    let proc_low = process_name.to_ascii_lowercase();
    let title_low = title.to_ascii_lowercase();
    if ["chrome", "msedge", "firefox", "brave", "opera", "safari"]
        .iter()
        .any(|k| proc_low.contains(k))
    {
        return "browser";
    }
    if ["excel", "scalc", "libreoffice"].iter().any(|k| proc_low.contains(k)) || title_low.contains("excel") {
        return "spreadsheet";
    }
    if ["code.exe", "devenv", "pycharm", "notepad"].iter().any(|k| proc_low.contains(k)) {
        return "editor";
    }
    if ["wt.exe", "powershell", "pwsh", "cmd.exe", "terminal"].iter().any(|k| proc_low.contains(k)) {
        return "terminal";
    }
    if proc_low.contains("explorer.exe") || title_low.contains("file explorer") {
        return "explorer";
    }
    if proc_low == "progman" || title_low == "program manager" || title_low == "desktop" {
        return "desktop";
    }
    "unknown"
}

fn supported_actions(category: &str) -> Vec<String> {
    let mut base: Vec<String> = vec![
        "window_switch_previous".to_string(),
        "desktop_next".to_string(),
        "desktop_previous".to_string(),
        "click".to_string(),
        "scroll".to_string(),
        "drag_drop".to_string(),
    ];
    let extra: &[&str] = match category {
        "spreadsheet" => &["select_current_column", "select_current_row", "new_sheet", "save_file"],
        "browser" => &["open_new_tab", "close_tab", "focus_address_bar", "switch_tab_next"],
        "editor" => &["open_integrated_terminal", "command_palette", "save_file", "find_in_file"],
        "terminal" => &["open_new_tab", "clear_terminal", "interrupt_process"],
        "explorer" => &["focus_address_bar", "parent_folder", "new_folder"],
        _ => &[],
    };
    let mut combined: Vec<String> = extra.iter().map(|s| (*s).to_string()).collect();
    combined.append(&mut base);
    combined
}

pub fn normalized_to_monitor_px(nx: f64, ny: f64, mon: &MonitorInfoDto) -> (i32, i32) {
    let cx = nx.clamp(0.0, 1.0);
    let cy = ny.clamp(0.0, 1.0);
    let px = mon.x + ((cx * (mon.width.saturating_sub(1)).max(1) as f64).round() as i32);
    let py = mon.y + ((cy * (mon.height.saturating_sub(1)).max(1) as f64).round() as i32);
    (px, py)
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
    };
    use windows_sys::Win32::System::StationsAndDesktops::{
        CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, DESKTOP_SWITCHDESKTOP, UOI_NAME,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_KEYUP,
        KEYEVENTF_UNICODE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN,
        MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN,
        MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT, VK_CONTROL,
        VK_DOWN, VK_ESCAPE, VK_LEFT, VK_LWIN, VK_MENU, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE,
        VK_TAB, VK_UP,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetSystemMetrics, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed,
        SetForegroundWindow, SetWindowPos, ShowWindow, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_NOZORDER, SW_MAXIMIZE, SW_MINIMIZE, SW_RESTORE,
    };

    const MONITORINFOF_PRIMARY: u32 = 1;
    const VK_OEM_3_GRAVE: u16 = 0xC0;

    pub fn is_lock_screen() -> bool {
        unsafe {
            let hdesk = OpenInputDesktop(0, 0, DESKTOP_SWITCHDESKTOP);
            if hdesk == 0 {
                return true;
            }
            let mut buf = [0u16; 128];
            let mut needed: u32 = 0;
            let ok = GetUserObjectInformationW(
                hdesk,
                UOI_NAME as i32,
                buf.as_mut_ptr() as *mut c_void,
                (buf.len() * 2) as u32,
                &mut needed,
            );
            let _ = CloseDesktop(hdesk);
            if ok != 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let name = String::from_utf16_lossy(&buf[..end]).to_ascii_lowercase();
                if !name.is_empty() && name != "default" {
                    return true;
                }
            }
            false
        }
    }

    fn query_process_name(hwnd: HWND) -> (String, bool) {
        unsafe {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return ("unknown.exe".to_string(), false);
            }
            let hproc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if hproc == 0 {
                return ("elevated_process.exe".to_string(), true);
            }
            let mut buf = [0u16; 512];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(hproc, 0, buf.as_mut_ptr(), &mut size);
            let _ = CloseHandle(hproc);
            if ok != 0 && size > 0 {
                let full = String::from_utf16_lossy(&buf[..size as usize]);
                let name = full
                    .rsplit(['\\', '/'])
                    .next()
                    .unwrap_or("unknown.exe")
                    .to_string();
                return (name, false);
            }
            ("unknown.exe".to_string(), false)
        }
    }

    fn make_mouse(flags: u32, dx: i32, dy: i32, mouse_data: i32) -> INPUT {
        INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx,
                    dy,
                    mouseData: mouse_data as u32,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn make_key(vk: u16, key_up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn send(inputs: &[INPUT]) {
        if inputs.is_empty() {
            return;
        }
        unsafe {
            SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32);
        }
    }

    fn virtual_abs(px: i32, py: i32) -> (i32, i32) {
        unsafe {
            let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(2);
            let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(2);
            let ax = (((px - vx) as f64 / (vw - 1) as f64).clamp(0.0, 1.0) * 65535.0).round() as i32;
            let ay = (((py - vy) as f64 / (vh - 1) as f64).clamp(0.0, 1.0) * 65535.0).round() as i32;
            (ax, ay)
        }
    }

    fn resolve_vk(raw: &str) -> Option<u16> {
        let up = raw.trim().to_ascii_uppercase();
        match up.as_str() {
            "ALT" | "MENU" => Some(VK_MENU),
            "CTRL" | "CONTROL" => Some(VK_CONTROL),
            "SHIFT" => Some(VK_SHIFT),
            "WIN" | "LWIN" | "META" => Some(VK_LWIN),
            "TAB" => Some(VK_TAB),
            "ENTER" | "RETURN" => Some(VK_RETURN),
            "ESC" | "ESCAPE" => Some(VK_ESCAPE),
            "SPACE" => Some(VK_SPACE),
            "LEFT" => Some(VK_LEFT),
            "RIGHT" => Some(VK_RIGHT),
            "UP" => Some(VK_UP),
            "DOWN" => Some(VK_DOWN),
            "+" | "PLUS" => Some(0xBB),
            "-" | "MINUS" => Some(0xBD),
            "`" | "~" | "GRAVE" | "BACKTICK" | "TILDE" => Some(VK_OEM_3_GRAVE),
            s if s.len() == 1 => {
                let b = s.as_bytes()[0];
                if b.is_ascii_alphanumeric() {
                    Some(b as u16)
                } else {
                    None
                }
            }
            s if s.starts_with('F') => {
                s[1..].parse::<u16>().ok().filter(|n| (1..=12).contains(n)).map(|n| 0x6F + n)
            }
            _ => None,
        }
    }

    unsafe extern "system" fn monitor_enum_cb(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data as *mut Vec<MonitorInfoDto>);
        let mut info: MONITORINFOEXW = zeroed();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info as *mut MONITORINFOEXW as *mut _) != 0 {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let scale = (dpi_x as f64 / 96.0).max(1.0);
            let idx = list.len() + 1;
            let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0;
            let r = info.monitorInfo.rcMonitor;
            let end = info.szDevice.iter().position(|&c| c == 0).unwrap_or(info.szDevice.len());
            let dev = String::from_utf16_lossy(&info.szDevice[..end]);
            list.push(MonitorInfoDto {
                id: format!("mon_{idx}"),
                name: if is_primary {
                    format!("Primary Display ({dev})")
                } else {
                    format!("Display {idx} ({dev})")
                },
                x: r.left,
                y: r.top,
                width: (r.right - r.left).max(320),
                height: (r.bottom - r.top).max(240),
                scale_factor: (scale * 100.0).round() / 100.0,
                is_primary,
            });
        }
        1
    }

    pub fn get_monitors() -> Vec<MonitorInfoDto> {
        let mut list: Vec<MonitorInfoDto> = Vec::new();
        unsafe {
            let ptr = (&mut list as *mut Vec<MonitorInfoDto>) as isize;
            let _ = EnumDisplayMonitors(0 as HDC, std::ptr::null(), Some(monitor_enum_cb), ptr);
        }
        if list.is_empty() {
            list.push(MonitorInfoDto {
                id: "mon_1".to_string(),
                name: "Primary Display".to_string(),
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
                scale_factor: 1.0,
                is_primary: true,
            });
        }
        list
    }

    struct WinEnumCtx {
        fg: HWND,
        monitors: Vec<MonitorInfoDto>,
        windows: Vec<WindowInfoDto>,
    }

    unsafe extern "system" fn window_enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut WinEnumCtx);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return 1;
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), len + 1);
        if copied <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize]).trim().to_string();
        if title.is_empty() {
            return 1;
        }
        let mut rect: RECT = zeroed();
        let _ = GetWindowRect(hwnd, &mut rect);
        let state = if IsIconic(hwnd) != 0 {
            "minimized"
        } else if IsZoomed(hwnd) != 0 {
            "maximized"
        } else {
            "normal"
        };
        let mon_id = ctx
            .monitors
            .iter()
            .find(|m| rect.left >= m.x && rect.left < m.x + m.width && rect.top >= m.y && rect.top < m.y + m.height)
            .or_else(|| ctx.monitors.first())
            .map(|m| m.id.clone())
            .unwrap_or_else(|| "mon_1".to_string());

        let (process_name, _) = query_process_name(hwnd);
        ctx.windows.push(WindowInfoDto {
            hwnd: format!("0x{:X}", hwnd as usize),
            title,
            process_name,
            monitor_id: mon_id,
            x: rect.left,
            y: rect.top,
            width: (rect.right - rect.left).max(1),
            height: (rect.bottom - rect.top).max(1),
            state: state.to_string(),
            focused: hwnd == ctx.fg,
        });
        if ctx.windows.len() >= 24 {
            0
        } else {
            1
        }
    }

    pub fn get_windows() -> Vec<WindowInfoDto> {
        let monitors = get_monitors();
        let fg = unsafe { GetForegroundWindow() };
        let mut ctx = WinEnumCtx {
            fg,
            monitors,
            windows: Vec::new(),
        };
        unsafe {
            let ptr = (&mut ctx as *mut WinEnumCtx) as isize;
            let _ = EnumWindows(Some(window_enum_cb), ptr);
        }
        ctx.windows
    }

    pub fn get_active_context() -> ActiveWindowContextDto {
        let locked = is_lock_screen();
        if locked {
            return ActiveWindowContextDto {
                hwnd: "0x0".to_string(),
                title: "Windows Lock Screen".to_string(),
                process_name: "lockapp.exe".to_string(),
                app_category: "unknown".to_string(),
                monitor_id: "mon_1".to_string(),
                virtual_desktop_id: "vd_1".to_string(),
                is_elevated: false,
                is_lock_screen: true,
                uia_available: false,
                supported_contextual_actions: Vec::new(),
            };
        }
        let fg = unsafe { GetForegroundWindow() };
        let windows = get_windows();
        let active = windows.iter().find(|w| w.focused).cloned();
        let (proc_name, is_elevated) = if fg != 0 {
            query_process_name(fg)
        } else {
            (
                active
                    .as_ref()
                    .map(|w| w.process_name.clone())
                    .unwrap_or_else(|| "explorer.exe".to_string()),
                false,
            )
        };
        let title = active
            .as_ref()
            .map(|w| w.title.clone())
            .unwrap_or_else(|| "Windows Desktop".to_string());
        let category = classify_app_category(&proc_name, &title);
        ActiveWindowContextDto {
            hwnd: active.as_ref().map(|w| w.hwnd.clone()).unwrap_or_else(|| format!("0x{:X}", fg as usize)),
            title,
            process_name: proc_name,
            app_category: category.to_string(),
            monitor_id: active.map(|w| w.monitor_id).unwrap_or_else(|| "mon_1".to_string()),
            virtual_desktop_id: "vd_1".to_string(),
            is_elevated,
            is_lock_screen: false,
            uia_available: true,
            supported_contextual_actions: supported_actions(category),
        }
    }

    pub fn release_all_inputs() {
        let inputs = [
            make_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0),
            make_mouse(MOUSEEVENTF_RIGHTUP, 0, 0, 0),
            make_mouse(MOUSEEVENTF_MIDDLEUP, 0, 0, 0),
            make_key(VK_MENU, true),
            make_key(VK_CONTROL, true),
            make_key(VK_SHIFT, true),
            make_key(VK_LWIN, true),
        ];
        send(&inputs);
    }

    pub fn execute_native(req: &NativeDesktopRequest) -> Result<NativeDesktopResult, String> {
        if is_lock_screen() && req.action.as_str() != "mouse.up" {
            release_all_inputs();
            return Err("ERR_LOCK_SCREEN_ACTIVE: Desktop input blocked while Windows is locked.".to_string());
        }
        let monitors = get_monitors();
        let primary = monitors
            .iter()
            .find(|m| m.is_primary)
            .or_else(|| monitors.first())
            .cloned()
            .unwrap();
        let target_mon_id = req.params.get("monitorId").and_then(|v| v.as_str()).unwrap_or("primary");
        let mon = if target_mon_id == "primary" {
            primary
        } else {
            monitors
                .iter()
                .find(|m| m.id == target_mon_id)
                .cloned()
                .unwrap_or(primary)
        };

        let move_flags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;

        match req.action.as_str() {
            "mouse.move" | "mouse.click" | "mouse.double_click" | "mouse.right_click" | "mouse.down" | "mouse.up" => {
                let nx = req.params.get("x").and_then(|v| v.as_f64()).unwrap_or(0.5);
                let ny = req.params.get("y").and_then(|v| v.as_f64()).unwrap_or(0.5);
                let button = req.params.get("button").and_then(|v| v.as_str()).unwrap_or("left");
                let (px, py) = normalized_to_monitor_px(nx, ny, &mon);
                let (ax, ay) = virtual_abs(px, py);
                let mut inputs = vec![make_mouse(move_flags, ax, ay, 0)];
                match req.action.as_str() {
                    "mouse.down" => {
                        inputs.push(make_mouse(if button == "right" { MOUSEEVENTF_RIGHTDOWN } else { MOUSEEVENTF_LEFTDOWN }, 0, 0, 0));
                    }
                    "mouse.up" => {
                        inputs.push(make_mouse(if button == "right" { MOUSEEVENTF_RIGHTUP } else { MOUSEEVENTF_LEFTUP }, 0, 0, 0));
                    }
                    "mouse.click" => {
                        inputs.push(make_mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0));
                        inputs.push(make_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0));
                    }
                    "mouse.double_click" => {
                        for _ in 0..2 {
                            inputs.push(make_mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0));
                            inputs.push(make_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0));
                        }
                    }
                    "mouse.right_click" => {
                        inputs.push(make_mouse(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0));
                        inputs.push(make_mouse(MOUSEEVENTF_RIGHTUP, 0, 0, 0));
                    }
                    _ => {}
                }
                send(&inputs);
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("{} at ({}, {}) on {}", req.action, px, py, mon.name),
                })
            }
            "mouse.drag_drop" => {
                let fx = req.params.get("fromX").and_then(|v| v.as_f64()).unwrap_or(0.3);
                let fy = req.params.get("fromY").and_then(|v| v.as_f64()).unwrap_or(0.4);
                let tx = req.params.get("toX").and_then(|v| v.as_f64()).unwrap_or(0.7);
                let ty = req.params.get("toY").and_then(|v| v.as_f64()).unwrap_or(0.4);
                let p1 = normalized_to_monitor_px(fx, fy, &mon);
                let p2 = normalized_to_monitor_px(tx, ty, &mon);
                let (ax1, ay1) = virtual_abs(p1.0, p1.1);
                let (ax2, ay2) = virtual_abs(p2.0, p2.1);
                send(&[
                    make_mouse(move_flags, ax1, ay1, 0),
                    make_mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0),
                    make_mouse(move_flags, ax2, ay2, 0),
                    make_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0),
                ]);
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("mouse.drag_drop {:?} -> {:?}", p1, p2),
                })
            }
            "mouse.scroll" => {
                let raw_dy = req.params.get("deltaY").and_then(|v| v.as_f64()).unwrap_or(-120.0);
                let raw_dx = req.params.get("deltaX").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let dy = if raw_dy != 0.0 && raw_dy.abs() < 1.0 {
                    (-raw_dy * 1400.0).round() as i32
                } else {
                    raw_dy.round() as i32
                };
                let dx = if raw_dx != 0.0 && raw_dx.abs() < 1.0 {
                    (raw_dx * 1400.0).round() as i32
                } else {
                    raw_dx.round() as i32
                };
                let mut inputs = Vec::new();
                if dy != 0 {
                    inputs.push(make_mouse(MOUSEEVENTF_WHEEL, 0, 0, dy));
                }
                if dx != 0 {
                    inputs.push(make_mouse(MOUSEEVENTF_HWHEEL, 0, 0, dx));
                }
                send(&inputs);
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("mouse.scroll dx={} dy={}", dx, dy),
                })
            }
            "keyboard.hotkey" => {
                let keys = req
                    .params
                    .get("keys")
                    .and_then(|v| v.as_array())
                    .ok_or_else(|| "keyboard.hotkey requires keys array".to_string())?;
                let vks: Vec<u16> = keys
                    .iter()
                    .filter_map(|v| v.as_str())
                    .filter_map(resolve_vk)
                    .collect();
                if vks.is_empty() {
                    return Err("No recognized virtual keys in hotkey".to_string());
                }
                let mut inputs: Vec<INPUT> = vks.iter().map(|&vk| make_key(vk, false)).collect();
                for &vk in vks.iter().rev() {
                    inputs.push(make_key(vk, true));
                }
                send(&inputs);
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("keyboard.hotkey ({} keys)", vks.len()),
                })
            }
            "keyboard.type" => {
                let text = req.params.get("text").and_then(|v| v.as_str()).unwrap_or("");
                let mut inputs: Vec<INPUT> = Vec::with_capacity(text.len() * 2);
                for code in text.encode_utf16() {
                    inputs.push(INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: 0,
                                wScan: code,
                                dwFlags: KEYEVENTF_UNICODE,
                                time: 0,
                                dwExtraInfo: 0,
                            },
                        },
                    });
                    inputs.push(INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: 0,
                                wScan: code,
                                dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                                time: 0,
                                dwExtraInfo: 0,
                            },
                        },
                    });
                }
                send(&inputs);
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("keyboard.type ({} chars)", text.len()),
                })
            }
            "window.focus" | "window.minimize" | "window.maximize" | "window.resize" => {
                let hwnd_str = req.params.get("hwnd").and_then(|v| v.as_str()).unwrap_or("");
                let hwnd_val = usize::from_str_radix(hwnd_str.trim_start_matches("0x"), 16)
                    .map_err(|_| "Invalid hwnd".to_string())?;
                let hwnd = hwnd_val as *mut c_void as HWND;
                unsafe {
                    match req.action.as_str() {
                        "window.focus" => {
                            if IsIconic(hwnd) != 0 {
                                ShowWindow(hwnd, SW_RESTORE);
                            }
                            SetForegroundWindow(hwnd);
                        }
                        "window.minimize" => {
                            ShowWindow(hwnd, SW_MINIMIZE);
                        }
                        "window.maximize" => {
                            ShowWindow(hwnd, SW_MAXIMIZE);
                        }
                        "window.resize" => {
                            let w = req.params.get("width").and_then(|v| v.as_i64()).unwrap_or(1200) as i32;
                            let h = req.params.get("height").and_then(|v| v.as_i64()).unwrap_or(800) as i32;
                            SetWindowPos(hwnd, 0 as HWND, 0, 0, w.clamp(320, 3840), h.clamp(240, 2160), SWP_NOZORDER | 0x0002);
                        }
                        _ => {}
                    }
                }
                Ok(NativeDesktopResult {
                    executed: true,
                    driver: "tauri_win32_sendinput".to_string(),
                    detail: format!("{} on {}", req.action, hwnd_str),
                })
            }
            _ => Err(format!("Native action '{}' handled via sidecar policy engine", req.action)),
        }
    }
}

#[cfg(not(windows))]
mod win32 {
    use super::*;

    pub fn get_monitors() -> Vec<MonitorInfoDto> {
        vec![MonitorInfoDto {
            id: "mon_1".to_string(),
            name: "Primary Display (Dry-Run)".to_string(),
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            scale_factor: 1.0,
            is_primary: true,
        }]
    }

    pub fn get_windows() -> Vec<WindowInfoDto> {
        Vec::new()
    }

    pub fn get_active_context() -> ActiveWindowContextDto {
        ActiveWindowContextDto {
            hwnd: "0x0".to_string(),
            title: "JARVIS Command Center".to_string(),
            process_name: "jarvis.exe".to_string(),
            app_category: "unknown".to_string(),
            monitor_id: "mon_1".to_string(),
            virtual_desktop_id: "vd_1".to_string(),
            is_elevated: false,
            is_lock_screen: false,
            uia_available: false,
            supported_contextual_actions: supported_actions("unknown"),
        }
    }

    pub fn release_all_inputs() {}

    pub fn execute_native(req: &NativeDesktopRequest) -> Result<NativeDesktopResult, String> {
        Ok(NativeDesktopResult {
            executed: false,
            driver: "non_windows_stub".to_string(),
            detail: format!("Win32 SendInput unavailable on non-Windows host for {}", req.action),
        })
    }
}

pub fn get_monitors_native() -> Vec<MonitorInfoDto> {
    win32::get_monitors()
}

pub fn get_windows_native() -> Vec<WindowInfoDto> {
    win32::get_windows()
}

pub fn get_active_context_native() -> ActiveWindowContextDto {
    win32::get_active_context()
}

pub fn release_all_inputs_native() {
    win32::release_all_inputs();
}

pub fn execute_native_action(req: &NativeDesktopRequest) -> Result<NativeDesktopResult, String> {
    win32::execute_native(req)
}
