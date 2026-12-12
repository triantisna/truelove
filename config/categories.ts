import type { OccasionSlug } from '@/types/template';

export const categories: Array<{
  slug: OccasionSlug;
  emoji: string;
  name: string;
  description: string;
}> = [
  {
    slug: 'anniversary',
    emoji: '❤️',
    name: 'Anniversary',
    description:
      'Abadikan setiap detik dan kenangan manis yang sudah kalian lewati bersama.',
  },
  {
    slug: 'love-letter',
    emoji: '💌',
    name: 'Surat Cinta',
    description:
      'Ubah ungkapan perasaan yang sulit terucap langsung menjadi kejutan interaktif.',
  },
  {
    slug: 'apology',
    emoji: '🥺',
    name: 'Permintaan Maaf',
    description:
      'Luluhkan hatinya dan tunjukkan kesungguhanmu lewat cara yang lebih berkesan.',
  },
  {
    slug: 'birthday',
    emoji: '🌹',
    name: 'Kejutan Ulang Tahun',
    description:
      'Berikan ucapan ulang tahun personal lengkap dengan foto dan lagu favoritnya.',
  },
  {
    slug: 'our-story',
    emoji: '📖',
    name: 'Kisah Kita',
    description:
      'Rangkai perjalanan hubungan kalian dari awal bertemu hingga hari ini.',
  },
  {
    slug: 'date-invitation',
    emoji: '☕',
    name: 'Ajakan Kencan',
    description:
      'Ajak dia jalan dengan cara manis dan interaktif yang bikin susah nolak.',
  },
  {
    slug: 'proposal',
    emoji: '💍',
    name: 'Lamaran',
    description:
      'Bangun suasana romantis sebelum menyampaikan satu pertanyaan paling penting untuknya.',
  },
];
