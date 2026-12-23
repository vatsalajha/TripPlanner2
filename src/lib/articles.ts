import type { FoundPlace } from "./types";

type Page = { title: string; missing?: boolean; extract?: string; fullurl?: string; thumbnail?: { source: string }; pageviews?: Record<string, number | null> };
type Pairs = { from: string; to: string }[];
type Answer = { query?: { pages: Page[]; normalized?: Pairs; redirects?: Pairs } };

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function ask<T>(host: string, q: Record<string, string>): Promise<T | null> {
  try {
    const r = await fetch(`https://${host}/w/api.php?${new URLSearchParams({ format: "json", origin: "*", ...q })}`, { signal: AbortSignal.timeout(8000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * A photo, two sentences and last month's readership from Wikipedia, by place id.
 * Runs in the browser: Wikimedia limits each address, and one server would use up the limit for everyone.
 * Sights still list without it.
 */
export async function findArticles(places: FoundPlace[]): Promise<Map<string, NonNullable<FoundPlace["about"]>>> {
  const title = new Map(places.flatMap((p) => (p.wiki ? [[p.id, p.wiki] as const] : [])));
  const need = places.filter((p) => !p.wiki && p.qid && /^Q\d+$/.test(p.qid)).slice(0, 100);
  await Promise.all(chunk(need, 50).map(async (group) => {
    const r = await ask<{ entities?: Record<string, { sitelinks?: { enwiki?: { title: string } } }> }>("www.wikidata.org", { action: "wbgetentities", props: "sitelinks", sitefilter: "enwiki", ids: group.map((p) => p.qid).join("|") });
    for (const p of group) {
      const t = r?.entities?.[p.qid!]?.sitelinks?.enwiki?.title;
      if (t) title.set(p.id, t);
    }
  }));
  const out = new Map<string, NonNullable<FoundPlace["about"]>>();
  await Promise.all(chunk([...title].slice(0, 100), 20).map(async (group) => {
    const r = await ask<Answer>("en.wikipedia.org", {
      action: "query", formatversion: "2", redirects: "1", prop: "pageimages|extracts|pageviews|info", inprop: "url", exintro: "1", explaintext: "1", exsentences: "2", exlimit: "20",
      piprop: "thumbnail", pithumbsize: "480", pilimit: "20", pvipdays: "30", titles: group.map(([, t]) => t).join("|"),
    });
    const step = (t: string, list?: Pairs) => list?.find((x) => x.from === t)?.to ?? t;
    for (const [id, t] of group) {
      const name = step(step(t, r?.query?.normalized), r?.query?.redirects);
      const page = r?.query?.pages.find((x) => x.title === name.replaceAll("_", " ") && !x.missing);
      if (!page?.fullurl || !page.extract) continue;
      const image = page.thumbnail?.source;
      out.set(id, { text: page.extract.trim(), url: page.fullurl, image: image?.startsWith("https://upload.wikimedia.org/") ? image : undefined, views: Object.values(page.pageviews ?? {}).reduce<number>((s, v) => s + (v ?? 0), 0) });
    }
  }));
  return out;
}
