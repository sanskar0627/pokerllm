import { INDEXNOW_KEY, PAGES, SITE_URL } from '../lib/site'

const live = await fetch(`${SITE_URL}/${INDEXNOW_KEY}.txt`)
if (!live.ok || (await live.text()).trim() !== INDEXNOW_KEY) {
  console.error(`The key file is not on the live site yet (${live.status}).`)
  process.exit(1)
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: new URL(SITE_URL).host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
    urlList: Object.values(PAGES).map(p => `${SITE_URL}${p.path}`),
  }),
})
console.log(`IndexNow answered ${res.status} ${await res.text()}`)
process.exit(res.ok ? 0 : 1)
