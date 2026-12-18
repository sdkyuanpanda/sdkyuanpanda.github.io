// Editable site config and homepage copy.

export const SITE = {
  name: 'Samuel Yuan',
  title: 'Samuel Yuan - Computer Science at MIT',
  description:
    'Samuel Yuan, MIT Computer Science student researching local language models, Fast Weight External Memory, and diffusion models for superconductors.',

  // Canonical URL for SEO (<link rel="canonical">). Change this single value later if you move domains.
  canonicalBase: 'https://www.mit.edu/~sdkyuan',

  // Contact email
  emailDisplay: 'sdkyuan [at] mit [dot] edu',

  // Homepage heading and right-column intro (edit freely in your own voice)
  homeHeading: "Hello, I'm Samuel",
  bioLead:
    "I'm a sophomore studying CS at MIT. I'm from Sunnyvale, CA. And I think local models are cool!",

  // Right-hand vertical menu links
  navLinks: [
    { label: 'Stuff', href: '/stuff/', internal: true },
    { label: 'Photos', href: '/photos/', internal: true },
    {
      label: 'Google Scholar',
      href: 'https://scholar.google.com/citations?user=8RGyM2cAAAAJ&hl=en',
      internal: false,
    },
    {
      label: 'GitHub',
      href: 'https://github.com/sdkyuanpanda',
      internal: false,
    },
    {
      label: 'Hugging Face',
      href: 'https://huggingface.co/sdkyuan',
      internal: false,
    },
  ],

  // Other stuff links
  otherLinks: [
    {
      label: 'Photos',
      href: '/photos/',
      internal: true,
    },
    {
      label: 'The Tech',
      href: 'https://thetech.com/authors/samuel-yuan',
      internal: false,
    },
  ],

  sameAs: [
    'https://scholar.google.com/citations?user=8RGyM2cAAAAJ&hl=en',
    'https://github.com/sdkyuanpanda',
    'https://huggingface.co/sdkyuan',
    'https://thetech.com/authors/samuel-yuan',
  ],
} as const;

export function withBase(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (!path.startsWith('/')) return `${base}/${path}`;
  return `${base}${path}`;
}

export function canonicalUrl(pathname: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const stripped =
    base && (pathname === base || pathname.startsWith(`${base}/`))
      ? pathname.slice(base.length) || '/'
      : pathname;
  let normalized = stripped.startsWith('/') ? stripped : `/${stripped}`;
  const hasExt = /\/[^/]+\.[^/]+$/.test(normalized);
  if (!hasExt && !normalized.endsWith('/')) {
    normalized = `${normalized}/`;
  }
  return `${SITE.canonicalBase.replace(/\/$/, '')}${normalized}`;
}
