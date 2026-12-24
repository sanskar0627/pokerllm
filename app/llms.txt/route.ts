import { FAQ } from '@/lib/faq'
import { PAGES, REPO_URL, SITE_NAME, SITE_URL } from '@/lib/site'

export const dynamic = 'force-static'

const page = ({ path, title, description }: { path: string; title: string; description: string }) => `- [${title}](${SITE_URL}${path}): ${description}`

const TEXT = `# ${SITE_NAME}

> ${FAQ[0].answer}

Made by Sanskar Shukla (https://www.sanskarshukla.com).

## Pages

${Object.values(PAGES).map(page).join('\n')}
- [Source code](${REPO_URL}): TypeScript, Next.js, Bun and Socket.io.

## Questions and answers

${FAQ.slice(1).map(({ question, answer }) => `### ${question}\n\n${answer}`).join('\n\n')}
`

export function GET() {
  return new Response(TEXT, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
