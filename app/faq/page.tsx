import Link from 'next/link'
import { JsonLd } from '@/components/JsonLd'
import { FAQ } from '@/lib/faq'
import { pageGraph, publicPage } from '@/lib/seo'
import { PAGES, REPO_URL, SITE_URL } from '@/lib/site'

export const metadata = publicPage(PAGES.faq)

const questions = [{
  '@type': 'FAQPage',
  '@id': `${SITE_URL}/faq#faq`,
  mainEntity: FAQ.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
}]

const link = 'text-[#FFD700] underline underline-offset-4 hover:text-white transition-colors'

export default function FaqPage() {
  return (
    <main className="min-h-screen bg-[#0e0a1e] text-white/85 px-5 py-12 sm:py-20">
      <JsonLd graph={[...pageGraph(PAGES.faq), ...questions]} />
      <article className="mx-auto max-w-[680px] text-[16px] leading-[1.65]">
        <Link href="/" className={link}>PokerLLM</Link>
        <h1 className="mt-6 text-[30px] sm:text-[38px] leading-[1.15] font-bold text-white text-balance">Playing poker against AI models</h1>
        <p className="mt-4">
          Short answers about how PokerLLM works, what it costs and what the AI players can see.
        </p>
        {FAQ.map(({ question, answer }) => (
          <section key={question} className="mt-9">
            <h2 className="text-[19px] sm:text-[21px] leading-snug font-semibold text-[#FFD700]">{question}</h2>
            <p className="mt-2">{answer}</p>
          </section>
        ))}
        <p className="mt-12 border-t border-white/15 pt-6">
          <Link href="/signup" className={link}>Create a free account</Link>, see <Link href="/architecture" className={link}>how the system works</Link> or read <a href={REPO_URL} className={link}>the code on GitHub</a>.
        </p>
      </article>
    </main>
  )
}
