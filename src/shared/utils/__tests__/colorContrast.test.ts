import { describe, expect, it } from 'vitest';
import {
  COBALT_PIN_HEX,
  DARK_HEADER_BG,
  LIGHT_HEADER_BG,
  resolveAdaptiveHeaderColors,
} from '../colorContrast';

describe('colorContrast (28px 어댑티브 앱 헤더)', () => {
  it('내부 페이지(glance://*)에서는 theme-color를 무시하고 L0 기본 톤을 강제한다', () => {
    expect(
      resolveAdaptiveHeaderColors({
        themeColor: '#000000',
        darkMode: false,
        isInternalPage: true,
      }).backgroundColor,
    ).toBe(LIGHT_HEADER_BG);

    expect(
      resolveAdaptiveHeaderColors({
        themeColor: '#FFFFFF',
        darkMode: true,
        isInternalPage: true,
      }).backgroundColor,
    ).toBe(DARK_HEADER_BG);
  });

  it('알파 0.85 미만 또는 잘못된 색상은 기본 테마 배경으로 폴백한다', () => {
    expect(
      resolveAdaptiveHeaderColors({
        themeColor: 'rgba(10, 20, 30, 0.5)',
        darkMode: false,
        isInternalPage: false,
      }).backgroundColor,
    ).toBe(LIGHT_HEADER_BG);

    expect(
      resolveAdaptiveHeaderColors({
        themeColor: 'not-a-color',
        darkMode: true,
        isInternalPage: false,
      }).backgroundColor,
    ).toBe(DARK_HEADER_BG);
  });

  it('유효한 밝은/어두운 배경에 맞춰 전경색과 코발트 핀 대비 폴백을 계산한다', () => {
    const onWhite = resolveAdaptiveHeaderColors({
      themeColor: '#FFFFFF',
      darkMode: false,
      isInternalPage: false,
    });
    expect(onWhite.foregroundColor).toBe(DARK_HEADER_BG);
    expect(onWhite.pinColor).toBe(COBALT_PIN_HEX);

    // 코발트와 유사한 파란 배경에서는 명암비 < 3.0이므로 전경색으로 폴백해야 한다.
    const onCobalt = resolveAdaptiveHeaderColors({
      themeColor: '#2563EB',
      darkMode: false,
      isInternalPage: false,
    });
    expect(onCobalt.foregroundColor).toBe(LIGHT_HEADER_BG);
    expect(onCobalt.pinColor).toBe(LIGHT_HEADER_BG);
  });
});
