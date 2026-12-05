export type WebsiteStatus =
  'draft' | 'preview' | 'published' | 'expired' | 'archived';

export interface WebsiteRecord {
  id: string;
  slug: string;
  templateId: string;
  packageId: string;
  senderName: string;
  receiverName: string;
  title: string;
  message: string;
  eventDate?: string;
  musicId?: string;
  music?: {
    url: string;
  };
  musicUrl?: string;
  musicStartTime?: number;
  theme?: string;
  status: WebsiteStatus;
  expiresAt?: string;
  createdAt: string;
  content?: Record<string, unknown>;
  receiverResponse?: Record<string, unknown> | null;
  media?: WebsiteMedia[];
}

export interface WebsiteMedia {
  id: string;
  websiteId: string;
  type: 'image' | 'video' | 'audio';
  url: string;
  publicId?: string | null;
  caption?: string;
  sortOrder: number;
}
