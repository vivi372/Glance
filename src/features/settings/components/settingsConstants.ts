import {
  Camera,
  Mic,
  MapPin,
  Bell,
  Sparkles,
  Shield,
  Sliders,
  Layers,
  Keyboard,
} from 'lucide-react';
import type { ProviderType, SitePermissionType } from '../../../shared/types/ipc';

export type SettingsSectionId = 'general' | 'ai' | 'boosts' | 'security' | 'shortcuts';

export const NAV_SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: any }> = [
  { id: 'general', label: '일반', icon: Sliders },
  { id: 'ai', label: 'AI 모델', icon: Sparkles },
  { id: 'boosts', label: '방해 요소 · Boosts', icon: Layers },
  { id: 'security', label: '보안 · 권한', icon: Shield },
  { id: 'shortcuts', label: '단축키', icon: Keyboard },
];

export const PROVIDER_OPTIONS: Array<{ value: ProviderType; label: string }> = [
  { value: 'openai_compat', label: 'OpenAI 호환' },
  { value: 'ollama', label: '로컬 Ollama' },
  { value: 'gemini', label: 'Google Gemini' },
];

export const MODEL_PRESETS: Record<ProviderType, string[]> = {
  openai_compat: ['k-exaone-2.5', 'gpt-4o', 'claude-3.7-sonnet', 'gpt-4.1-mini'],
  ollama: ['llama3.3:70b', 'qwen2.5-coder:32b', 'gemma3:12b', 'deepseek-r1:14b'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
};

export const VISION_PRESETS: Record<ProviderType, string[]> = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  openai_compat: ['gpt-4o', 'claude-3.7-sonnet', 'gpt-4.1-mini'],
  ollama: ['llama3.2-vision:11b', 'gemma3:12b', 'llava:13b'],
};

export const SEARCH_ENGINE_OPTIONS = [
  { value: 'google', label: 'Google', domain: 'google.com' },
  { value: 'naver', label: 'Naver', domain: 'naver.com' },
  { value: 'duckduckgo', label: 'DuckDuckGo', domain: 'duckduckgo.com' },
  { value: 'perplexity', label: 'Perplexity', domain: 'perplexity.ai' },
  { value: 'kagi', label: 'Kagi', domain: 'kagi.com' },
];

export const PERMISSION_META: Array<{ key: SitePermissionType; label: string; icon: any }> = [
  { key: 'camera', label: '카메라', icon: Camera },
  { key: 'microphone', label: '마이크', icon: Mic },
  { key: 'geolocation', label: '위치', icon: MapPin },
  { key: 'notifications', label: '알림', icon: Bell },
];

export const SHORTCUT_GROUPS = [
  {
    group: '탐색',
    items: [
      { label: '주소 입력 및 인라인 자동완성', keys: ['Ctrl', 'L'] },
      { label: '미니 팝업 프리뷰로 열기', keys: ['Shift', 'Click'] },
      { label: '페이지 새로고침', keys: ['Ctrl', 'R'] },
    ],
  },
  {
    group: 'AI 오버레이',
    items: [
      { label: '플로팅 커맨드 바 호출', keys: ['Ctrl', 'K'] },
      { label: '커맨드 바에서 AI 모드 전환', keys: ['Tab'] },
      { label: 'AI 에디터 줄바꿈', keys: ['Ctrl', 'Enter'] },
      { label: '오버레이 · 작업 즉시 중단', keys: ['Esc'] },
    ],
  },
  {
    group: '창 · 탭 관리',
    items: [
      { label: '비주얼 탭 스위처 (2축 스택 탐색)', keys: ['Ctrl', 'Tab'] },
      { label: '새 탭 열기', keys: ['Ctrl', 'T'] },
      { label: '현재 탭 · 설정 닫기', keys: ['Ctrl', 'W'] },
      { label: '닫은 탭 복구', keys: ['Ctrl', 'Shift', 'T'] },
    ],
  },
];
