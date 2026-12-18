import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '../data/site';

export async function GET(_context: APIContext) {
  const notes = (await getCollection('notes', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf()
  );

  const canonicalBase = SITE.canonicalBase.replace(/\/$/, '');
  const customDataParts = [
    '<language>en-us</language>',
    `<atom:link href="${canonicalBase}/rss.xml" rel="self" type="application/rss+xml" />`,
  ];
  if (notes.length > 0) {
    customDataParts.push(`<lastBuildDate>${notes[0].data.pubDate.toUTCString()}</lastBuildDate>`);
  }

  return rss({
    title: `${SITE.name} Stuff`,
    description: SITE.description,
    site: `${canonicalBase}/`,
    xmlns: {
      atom: 'http://www.w3.org/2005/Atom',
    },
    customData: customDataParts.join(''),
    items: notes.map((note) => ({
      title: note.data.title,
      description: note.data.description,
      pubDate: note.data.pubDate,
      link: `${canonicalBase}/stuff/${note.id}/`,
      categories: note.data.tags,
    })),
  });
}
