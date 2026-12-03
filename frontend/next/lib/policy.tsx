import type { ReactNode } from 'react'
import { gql } from './graphql'

// Legal pages live in bom_markdown, the same rows the CRA's /about/:value renders.
export const POLICY_TITLES: Record<string, string> = {
  privacy: 'Privacy Policy',
  tos: 'Terms of Service',
}

export async function getPolicy(slug: string): Promise<string> {
  const data = await gql<{ markdown: Array<{ slug: string; markdown: string } | null> | null }>(
    `query ($slug: [String]) { markdown(slug: $slug) { slug markdown } }`,
    { slug: [slug] },
  )
  return data.markdown?.find((row) => row?.slug === slug)?.markdown ?? ''
}

const INLINE = /\[([^\]]+)\]\(((?:https?:\/\/|mailto:|\/(?!\/))[^\s)]+)\)|\*\*(.+?)\*\*|\*([^*\s][^*]*)\*|`([^`]+)`/g

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    out.push(text.slice(at, m.index))
    const key = m.index
    if (m[1]) out.push(<a key={key} href={m[2]}>{m[1]}</a>)
    else if (m[3]) out.push(<strong key={key}>{inline(m[3])}</strong>)
    else if (m[4]) out.push(<em key={key}>{m[4]}</em>)
    else out.push(<code key={key}>{m[5]}</code>)
    at = m.index! + m[0].length
  }
  out.push(text.slice(at))
  return out
}

// Headings, bullets and paragraphs are all the policies use. React escapes text.
export function renderPolicy(markdown: string): ReactNode[] {
  return markdown.replace(/\r\n?/g, '\n').split('\n').map((raw, i) => {
    const line = raw.trim()
    if (!line) return null
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const Tag = `h${heading[1].length}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
      return <Tag key={i}>{inline(heading[2])}</Tag>
    }
    const bullet = /^[*-]\s+(.*)$/.exec(line)
    if (bullet) return <p key={i}>• {inline(bullet[1])}</p>
    return <p key={i}>{inline(line)}</p>
  })
}
