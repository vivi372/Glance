import { describe, expect, it } from 'vitest';
import { classifyErrorUx, normalizeAppError } from '../errorClassifier';

describe('errorClassifier', () => {
  it('표준 에러 코드의 UX 태그를 MODAL / TOAST / INLINE으로 정확히 분류한다', () => {
    expect(classifyErrorUx('SYSTEM_MODAL_DB_INIT_FAILED')).toBe('MODAL');
    expect(classifyErrorUx('SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE')).toBe('MODAL');
    expect(classifyErrorUx('SETTINGS_TOAST_CONNECTION_FAILED')).toBe('TOAST');
    expect(classifyErrorUx('SECURITY_TOAST_BLOCKED_DOMAIN')).toBe('TOAST');
    expect(classifyErrorUx('AI_INLINE_TIMEOUT')).toBe('INLINE');
    expect(classifyErrorUx('UNKNOWN_CODE')).toBe('UNKNOWN');
  });

  it('객체·JSON 문자열·알 수 없는 오류를 AppErrorDto로 정규화한다', () => {
    expect(
      normalizeAppError({ code: 'SETTINGS_TOAST_CONNECTION_FAILED', message: '연결에 실패했습니다.' }),
    ).toEqual({
      code: 'SETTINGS_TOAST_CONNECTION_FAILED',
      message: '연결에 실패했습니다.',
    });

    expect(
      normalizeAppError('{"code":"SYSTEM_MODAL_DB_INIT_FAILED","message":"데이터베이스를 열 수 없습니다."}'),
    ).toEqual({
      code: 'SYSTEM_MODAL_DB_INIT_FAILED',
      message: '데이터베이스를 열 수 없습니다.',
    });

    expect(normalizeAppError(null)).toEqual({
      code: 'SYSTEM_TOAST_UNKNOWN',
      message: '요청을 처리하는 중 문제가 발생했습니다.',
    });
  });
});
