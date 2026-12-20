export interface PublicationLink {
  label: string;
  href: string;
}

export interface Publication {
  title: string;
  authors: { name: string; isSelf?: boolean; equalContrib?: boolean }[];
  venue: string;
  date: string;
  isoDate?: string;
  arxivId?: string;
  doi?: string;
  publisher?: string;
  codeName?: string;
  codeRepo?: string;
  sameAs?: string[];
  links: PublicationLink[];
}

export const PUBLICATIONS: Publication[] = [
  {
    title: 'Fast Weight External Memory',
    authors: [
      { name: 'S Yuan', isSelf: true, equalContrib: true },
      { name: 'H Wang', equalContrib: true },
      { name: 'K Benti', equalContrib: true },
    ],
    venue: 'arXiv',
    date: 'Dec 2026',
    isoDate: '2026-12',
    arxivId: '2612.27029',
    codeName: 'FWEM',
    codeRepo: 'https://github.com/sdkyuanpanda/FWEM',
    sameAs: ['https://www.alphaxiv.org/abs/2612.27029'],
    links: [
      { label: 'arXiv', href: 'https://arxiv.org/abs/2612.27029' },
      { label: 'code', href: 'https://github.com/sdkyuanpanda/FWEM' },
      { label: 'weights', href: 'https://huggingface.co/sdkyuan/FWEM-Qwen3.5-4B-v1' },
    ],
  },
  {
    title:
      'Diffusion Models for Conditional Generation of Hypothetical New Families of Superconductors',
    authors: [
      { name: 'S Yuan', isSelf: true },
      { name: 'SV Dordevic' },
    ],
    venue: 'Scientific Reports',
    date: 'May 2024',
    isoDate: '2024-05',
    doi: '10.1038/s41598-024-61040-3',
    arxivId: '2402.00198',
    publisher: 'Nature Portfolio',
    codeName: 'SuperDiff',
    codeRepo: 'https://github.com/sdkyuanpanda/SuperDiff',
    sameAs: [
      'https://arxiv.org/abs/2402.00198',
      'https://doi.org/10.1038/s41598-024-61040-3',
    ],
    links: [
      { label: 'paper', href: 'https://www.nature.com/articles/s41598-024-61040-3' },
      { label: 'arXiv', href: 'https://arxiv.org/abs/2402.00198' },
      { label: 'code', href: 'https://github.com/sdkyuanpanda/SuperDiff' },
    ],
  },
];
