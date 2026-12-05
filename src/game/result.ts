/** 명령의 결과. 거부 사유는 표시 문자열이 아니라 코드다(화면이 strings.ko.json으로 옮긴다). */
export type Result<T> = { ok: true; state: T } | { ok: false; error: string };

export function ok<T>(state: T): Result<T> {
  return { ok: true, state };
}

export function fail<T>(error: string): Result<T> {
  return { ok: false, error };
}
