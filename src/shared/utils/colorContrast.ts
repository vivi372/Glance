/**
 * CSS 색상 파싱, 알파 검사, WCAG 상대 휘도 기반 전경색/핀 대비 자동 보정 유틸리티.
 */

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const MIN_OPAQUE_ALPHA = 0.85;
const LUMINANCE_THRESHOLD = 0.45;
const MIN_PIN_CONTRAST = 3.0;
export const COBALT_PIN_HEX = '#2563EB';
export const LIGHT_HEADER_BG = '#F6F6F4';
export const DARK_HEADER_BG = '#141413';

/** hex / rgb() / rgba() 문자열을 RGBA로 파싱한다. 유효하지 않으면 null 반환. */
export function parseCssColor(raw?: string | null): RgbaColor | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (!value || value === 'transparent') return null;

  // #RGB / #RGBA / #RRGGBB / #RRGGBBAA
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)
        ? null
        : { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)
        ? null
        : { r, g, b, a };
    }
    return null;
  }

  // rgb(r, g, b) / rgba(r, g, b, a)
  const match = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] !== undefined ? Number(match[4]) : 1;
  if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
  return {
    r: Math.min(255, Math.max(0, Math.round(r))),
    g: Math.min(255, Math.max(0, Math.round(g))),
    b: Math.min(255, Math.max(0, Math.round(b))),
    a: Math.min(1, Math.max(0, a)),
  };
}

/** WCAG 2.1 상대 휘도(0.0 ~ 1.0)를 계산한다. */
export function getRelativeLuminance(color: RgbaColor): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** 두 색상 간 WCAG 명암비(1.0 ~ 21.0)를 계산한다. */
export function getContrastRatio(a: RgbaColor, b: RgbaColor): number {
  const l1 = getRelativeLuminance(a);
  const l2 = getRelativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 어댑티브 28px 앱 헤더의 배경·전경·핀 색상을 계산한다.
 * - 내부 페이지(`glance://*`)이거나 알파 < 0.85 또는 비유효 색상이면 기본 L0 테마 톤으로 폴백한다.
 * - 상대 휘도 `L > 0.45` → `#141413`, `L <= 0.45` → `#F6F6F4`.
 * - `#2563EB` 코발트 핀 명암비가 `3.0:1` 미만이면 헤더 전경색으로 폴백한다.
 */
export function resolveAdaptiveHeaderColors(params: {
  themeColor?: string | null;
  darkMode: boolean;
  isInternalPage: boolean;
}): { backgroundColor: string; foregroundColor: string; pinColor: string } {
  const fallbackBg = params.darkMode ? DARK_HEADER_BG : LIGHT_HEADER_BG;
  const parsed = !params.isInternalPage ? parseCssColor(params.themeColor) : null;
  const usable = parsed && parsed.a >= MIN_OPAQUE_ALPHA ? parsed : null;
  const bgColor = usable ?? (parseCssColor(fallbackBg) as RgbaColor);
  const backgroundColor = usable
    ? `rgb(${usable.r}, ${usable.g}, ${usable.b})`
    : fallbackBg;
  const lum = getRelativeLuminance(bgColor);
  const foregroundColor = lum > LUMINANCE_THRESHOLD ? DARK_HEADER_BG : LIGHT_HEADER_BG;
  const cobalt = parseCssColor(COBALT_PIN_HEX) as RgbaColor;
  const pinColor = getContrastRatio(bgColor, cobalt) >= MIN_PIN_CONTRAST
    ? COBALT_PIN_HEX
    : foregroundColor;
  return { backgroundColor, foregroundColor, pinColor };
}
