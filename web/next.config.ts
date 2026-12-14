import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

const nextConfig: NextConfig = {
  output: 'standalone',
}

export default withNextIntl(nextConfig)

// `next dev` 에서도 Cloudflare 바인딩(D1 등)을 쓸 수 있게 합니다(OpenNext 안내).
initOpenNextCloudflareForDev()
