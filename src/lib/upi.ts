export type UpiAppId = 'gpay' | 'phonepe' | 'paytm'

export interface UpiAppConfig {
  id: UpiAppId
  name: string
  shortName: string
  brandColor: string
  textColor: string
  bgLight: string
  logoText: string
  androidUrl: string
  iosUrl: string
  fallbackUrl: string
}

export const UPI_APPS: UpiAppConfig[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    shortName: 'GPay',
    brandColor: '#EA4335',
    textColor: '#EA4335',
    bgLight: 'rgba(234, 67, 53, 0.1)',
    logoText: 'G',
    androidUrl: 'intent://#Intent;package=com.google.android.apps.nbu.paisa.user;end',
    iosUrl: 'gpay://',
    fallbackUrl: 'https://pay.google.com/',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    shortName: 'PhonePe',
    brandColor: '#5f259f',
    textColor: '#5f259f',
    bgLight: 'rgba(95, 37, 159, 0.1)',
    logoText: 'Pe',
    androidUrl: 'intent://#Intent;package=com.phonepe.app;scheme=phonepe;end',
    iosUrl: 'phonepe://',
    fallbackUrl: 'https://www.phonepe.com/',
  },
  {
    id: 'paytm',
    name: 'Paytm',
    shortName: 'Paytm',
    brandColor: '#00b9f5',
    textColor: '#00b9f5',
    bgLight: 'rgba(0, 185, 245, 0.1)',
    logoText: '₹',
    androidUrl: 'intent://#Intent;package=net.one97.paytm;scheme=paytmmp;end',
    iosUrl: 'paytmmp://',
    fallbackUrl: 'https://paytm.com/',
  },
]

/**
 * Direct launch of a specific UPI application.
 */
export function openUpiApp(appId: UpiAppId): void {
  const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)
  const app = UPI_APPS.find((a) => a.id === appId)
  if (!app) return

  const targetUrl = isAndroid ? app.androidUrl : isIOS ? app.iosUrl : app.fallbackUrl
  window.location.href = targetUrl
}

/**
 * Opens the mobile device's native UPI app picker (e.g. FamPay, BHIM, CRED, etc.).
 * Includes payee address and name if available, omitting amount to avoid bank risk warnings.
 */
export function openNativeUpiPicker(upiId?: string | null, payeeName?: string | null): void {
  const base = 'upi://pay'
  const query = upiId
    ? `?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent((payeeName || 'Friend').trim())}`
    : ''
  window.location.href = `${base}${query}`
}
