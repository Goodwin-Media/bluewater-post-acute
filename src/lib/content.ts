import {sanityClient} from 'sanity:client'
import imageUrlBuilder from '@sanity/image-url'
import {stegaClean} from '@sanity/client/stega'
import * as d from '../data/defaults'

export const previewMode = import.meta.env.PUBLIC_SANITY_VISUAL_EDITING_ENABLED === 'true'
// Read at request time (not import.meta.env, which Astro inlines into the bundle at build time)
const token = typeof process !== 'undefined' ? process.env.SANITY_API_READ_TOKEN : undefined

const builder = imageUrlBuilder(sanityClient)

// A field from Sanity can be an image object; defaults are plain paths.
export function img(src: any, width = 1600): string {
  if (!src) return ''
  if (typeof src === 'string') return src
  if (src.asset) return builder.image(src).width(width).auto('format').quality(78).url()
  return ''
}

async function q<T>(query: string, params: Record<string, unknown> = {}): Promise<T | null> {
  try {
    if (previewMode) {
      if (!token) throw new Error('SANITY_API_READ_TOKEN is required for preview')
      return await sanityClient.fetch<T>(query, params, {
        perspective: 'drafts',
        stega: true,
        resultSourceMap: 'withKeyArraySelector',
        token,
        useCdn: false,
      } as any)
    }
    return await sanityClient.fetch<T>(query, params)
  } catch (e) {
    console.warn('[sanity] falling back to starter content:', (e as Error).message)
    return null
  }
}

const pick = <T,>(v: T | undefined | null, fallback: T): T =>
  v === undefined || v === null || (Array.isArray(v) && v.length === 0) || v === '' ? fallback : v

let siteCache: typeof d.site | null = null
export async function getSite() {
  if (siteCache && !previewMode) return siteCache
  const s = stegaClean(await q<any>(`*[_id=="siteSettings"][0]`))
  const out = {...d.site}
  if (s) for (const k of Object.keys(out) as (keyof typeof out)[]) (out as any)[k] = pick(s[k], out[k])
  siteCache = out
  return out
}

export async function getHome() {
  const h = await q<any>(`*[_id=="homePage"][0]{..., "videoUrls": heroVideos[].asset->url}`)
  const x = d.home
  return {
    heroTitle: pick(h?.heroTitle, x.heroTitle),
    heroText: pick(h?.heroText, x.heroText),
    heroProof: pick(h?.heroProof, x.heroProof),
    heroVideos: pick<string[]>(stegaClean(h?.videoUrls)?.filter(Boolean), x.heroVideos),
    heroPoster: img(pick(h?.heroPoster, x.heroPoster), 1920),
    payers: pick(h?.payers, x.payers),
    plans: (h?.plans || []).map((p: any) => ({name: p.name, logo: img(p.logo, 300)})),
    introTitle: pick(h?.introTitle, x.introTitle),
    introText: pick(h?.introText, x.introText),
    introPoints: pick(h?.introPoints, x.introPoints),
    introImage: img(pick(h?.introImage, x.introImage)),
    chapterTitle: pick(h?.chapterTitle, x.chapterTitle),
    chapterText: pick(h?.chapterText, x.chapterText),
    steps: pick(h?.steps, x.steps),
    gallery: pick(h?.gallery, x.gallery).map((g: any) => ({caption: g.caption, image: img(g.image, 900)})),
    lifeImage: img(pick(h?.lifeImage, x.lifeImage)),
    activities: pick(h?.activities, x.activities),
    stats: pick(h?.stats, x.stats),
    faqs: (() => {
      const base = pick(h?.faqs, x.faqs) as {q: string; a: string}[]
      const seen = new Set(base.map((f) => stegaClean(f.q)?.toLowerCase()))
      return [...base, ...d.extraFaqs.filter((f) => !seen.has(f.q.toLowerCase()))]
    })(),
  }
}

export type ServiceView = d.Service & {imageUrl: string}
export async function getServices(): Promise<ServiceView[]> {
  const s = await q<any[]>(`*[_type=="service"]|order(order asc){..., "slug": slug.current}`)
  const list = s && s.length ? s : d.services
  return list.map((v: any) => {
    const extra = !stegaClean(v.hasPage) && !(v.sections || []).length ? d.extraServicePages[stegaClean(v.slug)] : undefined
    return extra ? {...v, hasPage: true, intro: v.intro || extra.intro, sections: extra.sections} : v
  }).map((v: any) => ({...v, slug: stegaClean(v.slug), hasPage: stegaClean(v.hasPage), showOnHome: stegaClean(v.showOnHome), sections: v.sections || [], imageUrl: img(v.image, 1200)}))
}

export async function getLeaders() {
  const l = await q<any[]>(`*[_type=="leader"]|order(order asc)`)
  const list = l && l.length ? l : d.leaders
  return list.map((v: any) => ({...v, photoUrl: img(v.photo, 300)}))
}

export async function getReviews() {
  return (await q<any[]>(`*[_type=="testimonial"]|order(date desc)[0...6]`)) || []
}

export async function getPage(slug: string) {
  const p = await q<any>(`*[_type=="page" && slug.current==$slug][0]`, {slug})
  if (p?.body?.length) return {title: p.title, blocks: p.body, lines: null as string[] | null}
  const f = d.legalPages.find((x) => x.slug === slug)!
  return {title: f.title, blocks: null, lines: f.body}
}

// Articles kept in the repo (src/data/posts/*.md). The file name is the slug.
// A Sanity post with the same slug replaces the repo version.
const repoPosts = Object.entries(import.meta.glob<any>('../data/posts/*.md', {eager: true})).map(([file, m]) => ({
  ...m.frontmatter,
  slug: file.split('/').pop()!.replace(/\.md$/, ''),
  html: m.compiledContent,
}))

export async function getPosts() {
  const posts = (await q<any[]>(`*[_type=="post" && defined(slug.current)]|order(publishedAt desc){..., "slug": slug.current}`)) || []
  const cms = posts.map((p: any) => ({...p, slug: stegaClean(p.slug)}))
  const taken = new Set(cms.map((p) => p.slug))
  const repo = await Promise.all(repoPosts.filter((p) => !taken.has(p.slug)).map(async (p) => ({...p, html: await p.html()})))
  return [...cms, ...repo].sort((a, b) => Date.parse(stegaClean(b.publishedAt) || 0) - Date.parse(stegaClean(a.publishedAt) || 0))
}
