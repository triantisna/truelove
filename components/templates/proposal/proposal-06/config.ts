import schema from './schema.json';
import type { TemplateDefinition, TemplateSchema } from '@/types/template';

const typedSchema = schema as unknown as TemplateSchema;

const mockData: Record<string, unknown> = {
  senderName: 'Dimas',
  receiverName: 'Nadia',
  heroTitle: 'Satu Janji di Bawah Bintang',
  eventDate: '2026-12-20',
  openingMessage:
    'Di antara sekian banyak hari biasa yang kita lalui bersama, ada satu malam yang sejak lama ingin kusimpan rapi untukmu—malam di mana aku akhirnya berani mengucap janji yang paling sungguh-sungguh dalam hidupku.',
  heroPhoto:
    'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
  memoryPhotoOne:
    'https://images.unsplash.com/photo-1529333166437-7750a6dd5a70?auto=format&fit=crop&w=1000&q=80',
  memoryPhotoTwo:
    'https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=1000&q=80',
  memoryCaptionOne:
    'Dari percakapan sederhana yang tiba-tiba membuat waktu lupa berjalan.',
  memoryCaptionTwo:
    'Setiap langkah berdua selalu terasa seperti rumah yang paling hangat.',
  memoryCaptionThree:
    'Di bawah langit malam mana pun, kamu selalu jadi bintang yang paling ingin kutuju.',
  vowMessage:
    'Nadia, sejak kamu hadir, hal-hal kecil dalam hidupku terasa jauh lebih utuh. Aku belajar bahwa bahagia tidak selalu datang dari rencana besar, melainkan dari duduk tenang di sebelahmu setelah hari yang panjang.\n\nAku tidak menjanjikan perjalanan yang selalu tanpa hujan, tetapi aku berjanji untuk selalu menggenggam tanganmu di setiap cuaca—mendengarkan ceritamu dengan sabar, menjaga hatimu dengan lembut, dan bertumbuh bersamamu dari tahun ke tahun.\n\nJika kamu bersedia, izinkan aku berhenti hanya sekadar berjalan di sampingmu sementara waktu, dan mulai menua bersamamu untuk selamanya.',
  confirmQuestion: 'Maukah kamu jadi teman hidupku?',
  backgroundMusic: '',
};

const config: TemplateDefinition = {
  id: 'proposal-06',
  name: 'Velvet Starlight Vow',
  category: 'proposal',
  tier: 'premium',
  description:
    'Template proposal premium bernuansa Midnight Velvet & Champagne Gold dengan amplop bersegel lilin emas, galeri kenangan berbinar, surat janji mendalam, dan segel lilin permanen "JANJI TERIKAT".',
  previewImage: '/placeholders/proposal-06.svg',
  active: true,
  schema: typedSchema,
  mockData,
};

export default config;
export { config, mockData };
