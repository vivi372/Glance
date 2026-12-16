use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use async_trait::async_trait;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use crate::clients::filesystem::PathGuard;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::log_warn;

const SERVICE_NAME: &str = "com.glance.browser";
const FALLBACK_FILE_NAME: &str = "secrets.enc";

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StorageBackend {
    #[default]
    CredentialManager,
    EncryptedFile,
}

#[async_trait]
pub trait KeyringClient: Send + Sync {
    async fn check_availability(&self) -> AppResult<()>;
    async fn save_secret(
        &self,
        account: &str,
        secret: &str,
        trace_id: &str,
    ) -> AppResult<StorageBackend>;
    async fn get_secret(&self, account: &str) -> AppResult<Option<String>>;
    async fn delete_secret(&self, account: &str) -> AppResult<()>;
}

/// Windows Credential Manager를 우선 사용하고, 불가 시 DPAPI + AES-256-GCM 암호화 로컬 파일로 폴백하는 클라이언트입니다.
pub struct HybridKeyringClient {
    path_guard: PathGuard,
    force_fallback: bool,
    file_lock: Mutex<()>,
}

impl HybridKeyringClient {
    pub fn new(path_guard: PathGuard) -> Self {
        Self {
            path_guard,
            force_fallback: false,
            file_lock: Mutex::new(()),
        }
    }

    /// 테스트용: Credential Manager 실패를 시뮬레이션해 암호화 파일 폴백 경로를 검증합니다.
    pub fn new_with_forced_fallback(path_guard: PathGuard) -> Self {
        Self {
            path_guard,
            force_fallback: true,
            file_lock: Mutex::new(()),
        }
    }

    fn try_credential_manager_save(&self, account: &str, secret: &str) -> Result<(), String> {
        if self.force_fallback {
            return Err("forced fallback for test".to_string());
        }
        let entry = keyring::Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        entry.set_password(secret).map_err(|e| e.to_string())
    }

    fn try_credential_manager_get(&self, account: &str) -> Result<Option<String>, String> {
        if self.force_fallback {
            return Err("forced fallback for test".to_string());
        }
        let entry = keyring::Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(pw) => Ok(Some(pw)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn try_credential_manager_delete(&self, account: &str) -> Result<(), String> {
        if self.force_fallback {
            return Err("forced fallback for test".to_string());
        }
        let entry = keyring::Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }

    fn read_fallback_map(&self) -> AppResult<HashMap<String, String>> {
        let path = self
            .path_guard
            .ensure_app_data_path(Path::new(FALLBACK_FILE_NAME))?;
        if !path.exists() {
            return Ok(HashMap::new());
        }

        let raw = std::fs::read(&path).map_err(|_| {
            AppError::internal_toast("암호화된 자격 증명 파일을 읽을 수 없습니다.")
        })?;
        if raw.is_empty() {
            return Ok(HashMap::new());
        }

        let decrypted = decrypt_blob(&raw, self.path_guard.app_data_dir())?;
        serde_json::from_slice(&decrypted)
            .map_err(|_| AppError::internal_toast("암호화된 자격 증명 형식이 올바르지 않습니다."))
    }

    fn write_fallback_map(&self, map: &HashMap<String, String>) -> AppResult<()> {
        let path = self
            .path_guard
            .ensure_app_data_path(Path::new(FALLBACK_FILE_NAME))?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| {
                AppError::internal_toast("자격 증명 저장 디렉토리를 생성할 수 없습니다.")
            })?;
        }

        let plaintext = serde_json::to_vec(map)
            .map_err(|_| AppError::internal_toast("자격 증명 데이터를 준비할 수 없습니다."))?;
        let encrypted = encrypt_blob(&plaintext, self.path_guard.app_data_dir())?;
        std::fs::write(&path, encrypted)
            .map_err(|_| AppError::internal_toast("암호화된 자격 증명 저장에 실패했습니다."))?;
        Ok(())
    }
}

#[async_trait]
impl KeyringClient for HybridKeyringClient {
    async fn check_availability(&self) -> AppResult<()> {
        match self.try_credential_manager_get("__glance_probe__") {
            Ok(_) => Ok(()),
            Err(_) => Err(AppError::keychain_unavailable()),
        }
    }

    async fn save_secret(
        &self,
        account: &str,
        secret: &str,
        trace_id: &str,
    ) -> AppResult<StorageBackend> {
        if self.try_credential_manager_save(account, secret).is_ok() {
            return Ok(StorageBackend::CredentialManager);
        }

        log_warn(
            trace_id,
            "clients::keyring",
            "Credential Manager 저장 불가로 암호화 로컬 파일 폴백으로 전환합니다.",
        );

        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소 잠금 획득에 실패했습니다."))?;
        let mut map = self.read_fallback_map()?;
        map.insert(account.to_string(), secret.to_string());
        self.write_fallback_map(&map)?;
        Ok(StorageBackend::EncryptedFile)
    }

    async fn get_secret(&self, account: &str) -> AppResult<Option<String>> {
        if let Ok(Some(secret)) = self.try_credential_manager_get(account) {
            return Ok(Some(secret));
        }

        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소 잠금 획득에 실패했습니다."))?;
        let map = self.read_fallback_map()?;
        Ok(map.get(account).cloned())
    }

    async fn delete_secret(&self, account: &str) -> AppResult<()> {
        let _ = self.try_credential_manager_delete(account);

        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소 잠금 획득에 실패했습니다."))?;
        let mut map = self.read_fallback_map()?;
        if map.remove(account).is_some() {
            self.write_fallback_map(&map)?;
        }
        Ok(())
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct EncryptedEnvelope {
    mode: String,
    nonce_b64: Option<String>,
    cipher_b64: String,
}

fn encrypt_blob(plaintext: &[u8], app_data_dir: &Path) -> AppResult<Vec<u8>> {
    #[cfg(windows)]
    if let Ok(dpapi_bytes) = dpapi_protect(plaintext) {
    let env = EncryptedEnvelope {
        mode: "dpapi".to_string(),
        nonce_b64: None,
        cipher_b64: BASE64.encode(dpapi_bytes),
    };
    return serde_json::to_vec(&env)
        .map_err(|_| AppError::internal_toast("자격 증명을 암호화하여 저장할 수 없습니다."));
}

let key = derive_aes_key(app_data_dir);
let cipher = Aes256Gcm::new_from_slice(&key)
    .map_err(|_| AppError::internal_toast("암호화 키를 준비할 수 없습니다."))?;
let mut nonce_bytes = [0u8; 12];
rand::thread_rng().fill_bytes(&mut nonce_bytes);
let nonce = Nonce::from_slice(&nonce_bytes);
let ciphertext = cipher
    .encrypt(nonce, plaintext)
    .map_err(|_| AppError::internal_toast("자격 증명 암호화에 실패했습니다."))?;

let env = EncryptedEnvelope {
    mode: "aes256gcm".to_string(),
    nonce_b64: Some(BASE64.encode(nonce_bytes)),
    cipher_b64: BASE64.encode(ciphertext),
};
serde_json::to_vec(&env)
    .map_err(|_| AppError::internal_toast("자격 증명을 암호화하여 저장할 수 없습니다."))
}

fn decrypt_blob(blob: &[u8], app_data_dir: &Path) -> AppResult<Vec<u8>> {
    let env: EncryptedEnvelope = serde_json::from_slice(blob)
        .map_err(|_| AppError::internal_toast("저장된 자격 증명 형식이 올바르지 않습니다."))?;
    let cipher_bytes = BASE64
        .decode(&env.cipher_b64)
        .map_err(|_| AppError::internal_toast("저장된 자격 증명을 읽을 수 없습니다."))?;

    if env.mode == "dpapi" {
        #[cfg(windows)]
        {
            return dpapi_unprotect(&cipher_bytes);
        }
        #[cfg(not(windows))]
        {
            return Err(AppError::internal_toast(
                "현재 환경에서는 저장된 자격 증명을 복호화할 수 없습니다.",
            ));
        }
    }

    let nonce_b64 = env
        .nonce_b64
        .ok_or_else(|| AppError::internal_toast("저장된 자격 증명 형식이 올바르지 않습니다."))?;
    let nonce_bytes = BASE64
        .decode(nonce_b64)
        .map_err(|_| AppError::internal_toast("저장된 자격 증명을 읽을 수 없습니다."))?;
    if nonce_bytes.len() != 12 {
        return Err(AppError::internal_toast(
            "저장된 자격 증명 형식이 손상되어 읽을 수 없습니다.",
        ));
    }
    let key = derive_aes_key(app_data_dir);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| AppError::internal_toast("복호화 키를 준비할 수 없습니다."))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    cipher
        .decrypt(nonce, cipher_bytes.as_ref())
        .map_err(|_| AppError::internal_toast("자격 증명 복호화에 실패했습니다."))
}

fn derive_aes_key(app_data_dir: &Path) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(SERVICE_NAME.as_bytes());
    hasher.update(app_data_dir.to_string_lossy().as_bytes());
    let digest = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest[..32]);
    key
}

#[cfg(windows)]
fn dpapi_protect(plaintext: &[u8]) -> Result<Vec<u8>, ()> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let mut input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(plaintext.len()).map_err(|_| ())?,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    // SAFETY: Windows DPAPI 표준 호출이며 반환된 output.pbData는 LocalFree로 즉시 해제합니다.
    let ok = unsafe {
        CryptProtectData(
            &mut input,
            null(),
            null(),
            null_mut(),
            null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err(());
    }

    let result = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(result)
}

#[cfg(windows)]
fn dpapi_unprotect(cipher: &[u8]) -> AppResult<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let mut input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(cipher.len())
            .map_err(|_| AppError::internal_toast("암호문 크기가 너무 큽니다."))?,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    // SAFETY: Windows DPAPI 표준 호출이며 반환된 output.pbData는 LocalFree로 즉시 해제합니다.
    let ok = unsafe {
        CryptUnprotectData(
            &mut input,
            null_mut(),
            null(),
            null_mut(),
            null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err(AppError::internal_toast("자격 증명 복호화에 실패했습니다."));
    }

    let result = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(result)
}

/// 단위 테스트용 인메모리 Keyring 테스트 더블입니다.
#[derive(Default)]
pub struct InMemoryKeyringClient {
    secrets: Mutex<HashMap<String, String>>,
    backend: Mutex<StorageBackend>,
}

impl InMemoryKeyringClient {
    pub fn new(backend: StorageBackend) -> Self {
        Self {
            secrets: Mutex::new(HashMap::new()),
            backend: Mutex::new(backend),
        }
    }
}

#[async_trait]
impl KeyringClient for InMemoryKeyringClient {
    async fn check_availability(&self) -> AppResult<()> {
        let backend = self
            .backend
            .lock()
            .map(|b| *b)
            .unwrap_or(StorageBackend::CredentialManager);
        if backend == StorageBackend::EncryptedFile {
            Err(AppError::keychain_unavailable())
        } else {
            Ok(())
        }
    }

    async fn save_secret(
        &self,
        account: &str,
        secret: &str,
        _trace_id: &str,
    ) -> AppResult<StorageBackend> {
        let mut guard = self
            .secrets
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소에 접근할 수 없습니다."))?;
        guard.insert(account.to_string(), secret.to_string());
        let backend = self
            .backend
            .lock()
            .map(|b| *b)
            .unwrap_or(StorageBackend::CredentialManager);
        Ok(backend)
    }

    async fn get_secret(&self, account: &str) -> AppResult<Option<String>> {
        let guard = self
            .secrets
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소에 접근할 수 없습니다."))?;
        Ok(guard.get(account).cloned())
    }

    async fn delete_secret(&self, account: &str) -> AppResult<()> {
        let mut guard = self
            .secrets
            .lock()
            .map_err(|_| AppError::internal_toast("자격 증명 저장소에 접근할 수 없습니다."))?;
        guard.remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{HybridKeyringClient, KeyringClient, StorageBackend};
    use crate::clients::filesystem::PathGuard;

    #[tokio::test]
    async fn 크리덴셜_매니저_불가시_암호화_로컬_파일_폴백으로_저장_조회된다() {
        let temp_dir = std::env::temp_dir().join(format!("glance-keyring-test-{}", uuid::Uuid::new_v4()));
        let guard = PathGuard::new(temp_dir.clone(), None);
        let client = HybridKeyringClient::new_with_forced_fallback(guard);

        let backend = client
            .save_secret("provider:openai_compat", "sk-test-secret-123456", "test-trace")
            .await;
        assert_eq!(backend, Ok(StorageBackend::EncryptedFile));
        assert_eq!(
            client.check_availability().await.err().map(|e| e.code),
            Some("SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE".to_string())
        );

        let loaded = client.get_secret("provider:openai_compat").await;
        assert_eq!(loaded, Ok(Some("sk-test-secret-123456".to_string())));

        let enc_file = temp_dir.join("secrets.enc");
        assert!(enc_file.exists());
        let raw_text = std::fs::read_to_string(&enc_file).unwrap_or_default();
        assert!(!raw_text.contains("sk-test-secret-123456"));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn 잘못된_길이_논스_복호화시_패닉없이_에러를_반환한다() {
        let bad_blob = br#"{"mode":"aes256gcm","nonce_b64":"AAAA","cipher_b64":"AAAA"}"#;
        let res = super::decrypt_blob(bad_blob, std::path::Path::new("C:/temp"));
        assert!(res.is_err());
    }
}
