use super::resolve_vision_slot;
use crate::clients::llm::ProviderType;
use crate::domains::settings::service::{ProviderConfigDto, ProviderRole};

#[test]
fn 비전_전환_비활성화_시_항상_none을_반환한다() {
    let default_slot = ProviderConfigDto {
        provider_type: ProviderType::Google,
        model: "gemini-2.5-flash".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let vision_slot = ProviderConfigDto {
        provider_type: ProviderType::Anthropic,
        model: "claude-sonnet-4-20250514".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    assert!(resolve_vision_slot(false, false, &default_slot, &vision_slot, true).is_none());
}

#[test]
fn 동일_모델_사용_시_default_슬롯을_공유한다() {
    let default_slot = ProviderConfigDto {
        provider_type: ProviderType::Exaone,
        model: "k-exaone".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let vision_slot = ProviderConfigDto {
        provider_type: ProviderType::Google,
        model: "gemini-2.5-flash".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let res = resolve_vision_slot(true, true, &default_slot, &vision_slot, false);
    assert_eq!(
        res,
        Some((
            ProviderRole::Default,
            ProviderType::Exaone,
            "k-exaone".to_string(),
        ))
    );
}

#[test]
fn 별도_비전_슬롯에_키가_있으면_vision_슬롯으로_전환한다() {
    let default_slot = ProviderConfigDto {
        provider_type: ProviderType::Exaone,
        model: "k-exaone".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let vision_slot = ProviderConfigDto {
        provider_type: ProviderType::Anthropic,
        model: "claude-sonnet-4-20250514".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let res = resolve_vision_slot(true, false, &default_slot, &vision_slot, false);
    assert_eq!(
        res,
        Some((
            ProviderRole::Vision,
            ProviderType::Anthropic,
            "claude-sonnet-4-20250514".to_string(),
        ))
    );
}

#[test]
fn 별도_비전_슬롯_키_미등록이고_구형_google_키가_있으면_폴백한다() {
    let default_slot = ProviderConfigDto {
        provider_type: ProviderType::Exaone,
        model: "k-exaone".to_string(),
        has_api_key: true,
        last_latency_ms: None,
    };
    let vision_slot = ProviderConfigDto {
        provider_type: ProviderType::Google,
        model: "gemini-2.5-flash".to_string(),
        has_api_key: false,
        last_latency_ms: None,
    };
    let res = resolve_vision_slot(true, false, &default_slot, &vision_slot, true);
    assert_eq!(
        res,
        Some((
            ProviderRole::Vision,
            ProviderType::Google,
            "gemini-2.5-flash".to_string(),
        ))
    );
}
