use crate::domains::security::repository::{BlockedDomainDto, SecurityRepository};
use crate::shared::error::{AppError, AppResult};

pub struct SecurityService {
    repo: SecurityRepository,
}

impl SecurityService {
    pub fn new(repo: SecurityRepository) -> Self {
        Self { repo }
    }

    pub async fn list_blocked_domains(&self) -> AppResult<Vec<BlockedDomainDto>> {
        self.repo.list_blocked_domains().await
    }

    pub async fn upsert_blocked_domain(
        &self,
        domain_pattern: &str,
        is_enabled: bool,
    ) -> AppResult<BlockedDomainDto> {
        let normalized = normalize_domain_pattern(domain_pattern)?;
        self.repo
            .upsert_blocked_domain(&normalized, is_enabled)
            .await
    }

    pub async fn delete_blocked_domain(&self, id: &str) -> AppResult<bool> {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            return Err(AppError::security_validation_failed(
                "삭제할 차단 도메인 식별자가 비어 있습니다.",
            ));
        }
        self.repo.delete_blocked_domain(trimmed).await
    }

    /// 주어진 호스트가 활성화된 차단 도메인 패턴에 해당하는지 판별합니다(후속 Unit 연동용).
    pub async fn is_host_blocked(&self, host: &str) -> AppResult<bool> {
        let normalized_host = host.trim().to_ascii_lowercase();
        if normalized_host.is_empty() {
            return Ok(false);
        }
        let items = self.repo.list_blocked_domains().await?;
        Ok(items.into_iter().filter(|d| d.is_enabled).any(|d| {
            let pattern = d.domain_pattern.to_ascii_lowercase();
            if let Some(suffix) = pattern.strip_prefix("*.") {
                normalized_host == suffix || normalized_host.ends_with(&format!(".{suffix}"))
            } else {
                normalized_host == pattern || normalized_host.ends_with(&format!(".{pattern}"))
            }
        }))
    }
}

fn normalize_domain_pattern(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed.contains(' ') {
        return Err(AppError::security_validation_failed(
            "올바른 도메인 패턴을 입력해 주세요.",
        ));
    }
    Ok(trimmed)
}

#[cfg(test)]
mod tests {
    use super::SecurityService;
    use crate::domains::security::repository::SecurityRepository;
    use crate::shared::db::init_in_memory_pool;

    #[tokio::test]
    async fn 차단_도메인_crud_및_매칭이_정상_동작한다() {
        let pool = init_in_memory_pool().await;
        assert!(pool.is_ok());
        let Ok(pool) = pool else { return };

        let service = SecurityService::new(SecurityRepository::new(pool));
        let created = service.upsert_blocked_domain("*.bank.example.com", true).await;
        assert!(created.is_ok());
        let Ok(created) = created else { return };

        assert_eq!(created.domain_pattern, "*.bank.example.com");
        assert!(created.is_enabled);
        assert_eq!(service.is_host_blocked("login.bank.example.com").await, Ok(true));
        assert_eq!(service.is_host_blocked("news.example.com").await, Ok(false));

        let list = service.list_blocked_domains().await;
        assert_eq!(list.map(|v| v.len()), Ok(1));

        let deleted = service.delete_blocked_domain(&created.id).await;
        assert_eq!(deleted, Ok(true));
        assert_eq!(service.list_blocked_domains().await.map(|v| v.len()), Ok(0));
    }
}
