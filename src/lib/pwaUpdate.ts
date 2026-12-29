/**
 * Tự cập nhật bản mới cho PWA.
 *
 * Vấn đề: service worker cũ phục vụ index.html + asset đã cache, nên sau khi
 * build lại, trình duyệt vẫn hiện bản cũ cho tới khi SW mới kích hoạt.
 *
 * Cách xử lý:
 *  - Đăng ký SW với updateViaCache: 'none' để trình duyệt luôn hỏi sw.js mới.
 *  - Chủ động gọi registration.update() định kỳ và khi tab được focus lại.
 *  - Khi SW mới nắm quyền (controllerchange), tải lại trang đúng một lần.
 */

let reloading = false

export function setupPwaUpdate(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      })

      // Có SW mới đang chờ → bảo nó kích hoạt ngay.
      const activateWaiting = () => {
        registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
      }
      activateWaiting()
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing
        if (!installing) return
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            activateWaiting()
          }
        })
      })

      // Tải lại một lần khi SW mới nắm quyền, để trang dùng asset mới.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return
        reloading = true
        window.location.reload()
      })

      // Hỏi bản mới định kỳ và khi quay lại tab.
      const check = () => {
        void registration.update().catch(() => {})
      }
      window.setInterval(check, 30_000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
      window.addEventListener('focus', check)
    } catch {
      /* không chặn ứng dụng nếu trình duyệt không hỗ trợ SW */
    }
  }

  if (document.readyState === 'complete') void register()
  else window.addEventListener('load', () => void register(), { once: true })
}
