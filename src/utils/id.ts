/**
 * 生成唯一 ID。
 * crypto.randomUUID 只在安全上下文（https / localhost）可用，
 * 手机通过局域网 IP（http://192.168.x.x）访问 H5 时会缺失，因此需要降级。
 */
export function uid(): string {
  const cryptoRef = globalThis.crypto as Crypto | undefined

  if (cryptoRef?.randomUUID) {
    return cryptoRef.randomUUID()
  }

  if (cryptoRef?.getRandomValues) {
    const bytes = cryptoRef.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0'))
    return [
      hex.slice(0, 4).join(''),
      hex.slice(4, 6).join(''),
      hex.slice(6, 8).join(''),
      hex.slice(8, 10).join(''),
      hex.slice(10, 16).join('')
    ].join('-')
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
