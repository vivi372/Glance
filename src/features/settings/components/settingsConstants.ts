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

export type SettingsSectionId = 'general' | 'ai' | 'skills' | 'boosts' | 'security' | 'shortcuts';

export const NAV_SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: any }> = [
  { id: 'general', label: '일반', icon: Sliders },
  { id: 'ai', label: 'AI 모델', icon: Sparkles },
  { id: 'skills', label: '스킬 관리', icon: Sparkles },
  { id: 'boosts', label: '방해 요소 · Boosts', icon: Layers },
  { id: 'security', label: '보안 · 권한', icon: Shield },
  { id: 'shortcuts', label: '단축키', icon: Keyboard },
];

export const PROVIDER_OPTIONS: Array<{ value: ProviderType; label: string }> = [
  { value: 'google', label: 'Google (Gemini)' },
  { value: 'anthropic', label: 'Anthropic (Claude)' },
  { value: 'exaone', label: 'EXAONE' },
];

export const EXAONE_FIXED_MODEL = 'k-exaone';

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
      { label: '북마크 추가 / 해제', keys: ['Ctrl', 'D'] },
      { label: '영역 캡처 (복사 · 저장 · AI)', keys: ['Alt', 'X'] },
    ],
  },
  {
    group: 'AI 오버레이',
    items: [
      { label: '플로팅 커맨드 바 호출', keys: ['Ctrl', 'K'] },
      { label: '커맨드 바 모드 전환 (일반 ↔ AI)', keys: ['Tab'] },
      { label: '커맨드 바에서 명령만 검색', keys: ['>'] },
      { label: '커맨드 바에서 북마크만 검색', keys: ['*'] },
      { label: '커맨드 바에서 열린 탭만 검색', keys: ['#'] },
      { label: '커맨드 바에서 방문기록만 검색', keys: ['!'] },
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
