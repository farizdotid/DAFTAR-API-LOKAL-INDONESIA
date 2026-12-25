import https from 'https'
import fetch from 'node-fetch'
import { CategoryType } from './types'
import { getFiles, isBlacklisted } from './utils'

const crawled: string[] = []
// URLs that returned 404 or could not be opened, listed at the end
const unreachable = new Set<string>()
const agent = new https.Agent({ rejectUnauthorized: false })

for await (const file of await getFiles()) {
  const json: CategoryType = await Bun.file(file).json()

  // cegah duplikat: URL dokumentasi yang sama tidak boleh muncul dua kali
  // dalam satu file kategori (mengabaikan fragment #anchor)
  const seen = new Set<string>()

  for (const api of json.apis) {
    const url = api.documentationUrl?.split('#')[0]

    if (url && seen.has(url)) {
      console.error(`Duplikat documentationUrl di ${file}: ${url}`)
      process.exit(1)
    }

    seen.add(url)
  }

  for await (const api of json.apis) {
    if (!('documentationUrl' in api) || !api.documentationUrl) {
      console.error('documentationUrl is required.')
      process.exit(1)
    }

    api.documentationUrl = api.documentationUrl.split('#')[0]

    if (crawled.includes(api.documentationUrl)) {
      console.log(`[ cache ] => ${api.documentationUrl}`)
      continue
    }

    try {
      console.log(`[  ...  ] => ${api.documentationUrl}`)

      const response = await fetch(api.documentationUrl, {
        headers: { 'Accept-Encoding': 'zlib, gzip' },
        agent,
        redirect: 'follow',
        follow: 10,
        signal: AbortSignal.timeout(10_000),
      })
      const body = await response.text()

      if (isBlacklisted(body)) {
        console.error('Sorry, the NSFW API is not allowed here :)')
        process.exit(1)
      }

      crawled.push(api.documentationUrl)
      console.log(`[  ${response.status}  ] => ${api.documentationUrl}`)
      if (response.status === 404) unreachable.add(`${api.documentationUrl} (404)`)
    } catch (error: any) {
      console.log(`[  ERR  ] => ${api.documentationUrl}`)
      unreachable.add(`${api.documentationUrl} (${error.code ?? error.name})`)
    }
  }
}

if (unreachable.size > 0) {
  console.warn(`\nTidak bisa dibuka (${unreachable.size}), cek lagi sebelum kirim PR:`)
  for (const line of unreachable) console.warn(`- ${line}`)
}
