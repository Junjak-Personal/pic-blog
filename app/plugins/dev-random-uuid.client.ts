/**
 * 개발 서버를 폰(http://<맥>.local)으로 열 때만 필요한 보충.
 *
 * crypto.randomUUID 는 «보안 컨텍스트»(https·localhost)에서만 있다. 폰의 개발용 껍데기는
 * 맥을 http + .local 이름으로 부르므로 이 함수가 없고, 소비 추가처럼 새 id 를 만드는 동작이
 * 「crypto.randomUUID is not a function」으로 조용히 멈췄다(시트가 안 뜬다).
 * 운영은 https 라 해당 없음 — 그래서 개발 빌드에서만, 없을 때만 채운다.
 * getRandomValues 는 보안 컨텍스트가 아니어도 있다.
 */
export default defineNuxtPlugin(() => {
  if (!import.meta.dev || typeof crypto.randomUUID === 'function') return
  crypto.randomUUID = () => {
    const b = crypto.getRandomValues(new Uint8Array(16))
    b[6] = (b[6]! & 0x0f) | 0x40 // 버전 4
    b[8] = (b[8]! & 0x3f) | 0x80 // RFC 4122 변형
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` as `${string}-${string}-${string}-${string}-${string}`
  }
})
