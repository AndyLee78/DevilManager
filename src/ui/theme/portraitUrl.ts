/** 초상 그림 주소. tools/portraits.ts가 public/portraits/{id}.webp에 둔다. */
export function portraitUrl(id: string): string {
  return `${import.meta.env.BASE_URL}portraits/${id}.webp`;
}
