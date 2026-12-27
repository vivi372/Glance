use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OsTheme {
    Light,
    Dark,
}

#[async_trait]
pub trait OsClient: Send + Sync {
    async fn detect_system_theme(&self) -> OsTheme;
    async fn open_default_browser_settings(&self) -> AppResult<bool>;
}

/// Windows OS 테마 감지 및 기본 앱 설정(`ms-settings:defaultapps`) 호출 클라이언트입니다.
#[derive(Default)]
pub struct WindowsOsClient;

#[async_trait]
impl OsClient for WindowsOsClient {
    async fn detect_system_theme(&self) -> OsTheme {
        #[cfg(windows)]
        {
            read_windows_apps_theme().unwrap_or(OsTheme::Light)
        }
        #[cfg(not(windows))]
        {
            OsTheme::Light
        }
    }

    async fn open_default_browser_settings(&self) -> AppResult<bool> {
        #[cfg(windows)]
        {
            let status = std::process::Command::new("cmd")
                .args(["/C", "start", "", "ms-settings:defaultapps"])
                .spawn();
            match status {
                Ok(_) => Ok(true),
                Err(_) => Err(AppError::internal_toast(
                    "Windows 기본 앱 설정 창을 열 수 없습니다.",
                )),
            }
        }
        #[cfg(not(windows))]
        {
            Err(AppError::internal_toast(
                "Windows 환경에서만 기본 브라우저 설정 열기를 지원합니다.",
            ))
        }
    }
}

#[cfg(windows)]
fn read_windows_apps_theme() -> Option<OsTheme> {
    use std::ptr::null_mut;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD,
    };

    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\0"
        .encode_utf16()
        .collect();
    let value_name: Vec<u16> = "AppsUseLightTheme\0".encode_utf16().collect();

    let mut hkey: HKEY = null_mut();
    // SAFETY: 읽기 전용으로 개인화 레지스트리 키를 조회하고 즉시 핸들을 닫습니다.
    let open_res = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_READ,
            &mut hkey,
        )
    };
    if open_res != 0 {
        return None;
    }

    let mut data: u32 = 1;
    let mut data_size: u32 = std::mem::size_of::<u32>() as u32;
    let mut reg_type: u32 = REG_DWORD;
    let query_res = unsafe {
        RegQueryValueExW(
            hkey,
            value_name.as_ptr(),
            null_mut(),
            &mut reg_type,
            (&mut data as *mut u32).cast::<u8>(),
            &mut data_size,
        )
    };
    unsafe {
        RegCloseKey(hkey);
    }

    if query_res != 0 {
        return None;
    }

    if data == 0 {
        Some(OsTheme::Dark)
    } else {
        Some(OsTheme::Light)
    }
}

/// 단위 테스트용 Mock OS 클라이언트입니다.
pub struct MockOsClient {
    theme: Mutex<OsTheme>,
    open_should_succeed: bool,
}

impl MockOsClient {
    pub fn new(theme: OsTheme, open_should_succeed: bool) -> Self {
        Self {
            theme: Mutex::new(theme),
            open_should_succeed,
        }
    }

    pub fn set_theme(&self, theme: OsTheme) {
        if let Ok(mut guard) = self.theme.lock() {
            *guard = theme;
        }
    }
}

#[async_trait]
impl OsClient for MockOsClient {
    async fn detect_system_theme(&self) -> OsTheme {
        self.theme.lock().map(|g| *g).unwrap_or(OsTheme::Light)
    }

    async fn open_default_browser_settings(&self) -> AppResult<bool> {
        if self.open_should_succeed {
            Ok(true)
        } else {
            Err(AppError::internal_toast(
                "기본 브라우저 설정 창을 열 수 없습니다.",
            ))
        }
    }
}
