import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { buildMetadata } from '@/lib/seo'
import { getPolicy, POLICY_TITLES, renderPolicy } from '@/lib/policy'

interface Props {
  params: Promise<{ value: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { value } = await params
  if (!Object.hasOwn(POLICY_TITLES, value)) notFound()
  return buildMetadata({
    title: POLICY_TITLES[value],
    description: `${POLICY_TITLES[value]} for Book of Mormon Online.`,
    path: `/about/${value}`,
    surface: 'website',
  })
}

export default async function PolicyPage({ params }: Props) {
  const { value } = await params
  if (!Object.hasOwn(POLICY_TITLES, value)) notFound()
  const markdown = await getPolicy(value)
  if (!markdown) notFound()
  return (
    <>
      {/^\s*#\s/.test(markdown) ? null : <h1>{POLICY_TITLES[value]}</h1>}
      {renderPolicy(markdown)}
      <p><a href="/">Book of Mormon Online</a></p>
    </>
  )
}
