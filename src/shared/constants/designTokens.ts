import type { CSSProperties } from 'react';

/**
 * 탭 그룹 생성/편집 시 사용하는 기본 색상 팔레트.
 */
export const GROUP_COLORS = [
  { name: '코발트', value: '#2563EB' },
  { name: '에메랄드', value: '#059669' },
  { name: '앰버', value: '#D97706' },
  { name: '로즈', value: '#E11D48' },
  { name: '슬레이트', value: '#52525B' },
];

/**
 * 라이트/다크 모드별 Glance 디자인 토큰 CSS 변수를 반환한다.
 */
export function getThemeVars(darkMode: boolean): CSSProperties {
  return (
    darkMode
      ? {
          '--bg-frame': '#0D0D0C',
          '--bg-sidebar': '#151514',
          '--bg-surface': '#1F1F1D',
          '--bg-subtle': '#282826',
          '--bg-dock': '#F4F4F2',
          '--bg-reader-sepia': '#1E1B18',
          '--text-primary': '#F4F4F2',
          '--text-on-dock': '#141413',
          '--text-muted': '#8E8E8A',
          '--ring-subtle': 'rgba(244, 244, 242, 0.09)',
          '--accent-signal': '#3B82F6',
          '--status-danger': '#EF4444',
        }
      : {
          '--bg-frame': '#ECECE9',
          '--bg-sidebar': '#F6F6F4',
          '--bg-surface': '#FFFFFF',
          '--bg-subtle': '#EAEAE6',
          '--bg-dock': '#141413',
          '--bg-reader-sepia': '#F5EFE6',
          '--text-primary': '#141413',
          '--text-on-dock': '#F4F4F2',
          '--text-muted': '#71716E',
          '--ring-subtle': 'rgba(20, 20, 19, 0.08)',
          '--accent-signal': '#2563EB',
          '--status-danger': '#DC2626',
        }
  ) as CSSProperties;
}
