'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

export type MusicOption = {
  id: string;
  title: string;
  url: string;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSelectMusic?: (music: MusicOption | null) => void;
  required: boolean;
};

export default function MusicPicker({
  value,
  onChange,
  onSelectMusic,
  required,
}: Props) {
  const [musics, setMusics] = useState<MusicOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [audioError, setAudioError] = useState('');
  const onSelectMusicRef = useRef(onSelectMusic);
  onSelectMusicRef.current = onSelectMusic;

  useEffect(() => {
    let active = true;

    async function fetchMusic() {
      try {
        const res = await fetch('/api/music');
        if (res.ok && active) {
          const data = (await res.json()) as MusicOption[];
          setMusics(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        console.error('Failed to fetch music:', error);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void fetchMusic();

    return () => {
      active = false;
    };
  }, []);

  const isDirectUrl = /^https?:\/\//i.test(value.trim());

  const selectedMusic = useMemo(() => {
    const foundById = musics.find((m) => m.id === value);
    if (foundById) return foundById;
    if (isDirectUrl) {
      const foundByUrl = musics.find((m) => m.url === value.trim());
      if (foundByUrl) return foundByUrl;
      return {
        id: value.trim(),
        title: 'Lagu Pilihan Pembeli (AudioAsset)',
        url: value.trim(),
      };
    }
    return null;
  }, [musics, value, isDirectUrl]);

  useEffect(() => {
    setAudioError('');
  }, [selectedMusic?.url]);

  useEffect(() => {
    if (!loading) {
      onSelectMusicRef.current?.(selectedMusic);
    }
  }, [loading, selectedMusic]);

  if (loading) {
    return (
      <div className="slug-input" style={{ padding: '12px', color: '#999' }}>
        Memuat lagu...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <select
        value={value}
        required={required}
        onChange={(e) => {
          const nextId = e.target.value;
          onChange(nextId);
          const nextMusic = musics.find((m) => m.id === nextId) ?? null;
          onSelectMusicRef.current?.(nextMusic);
        }}
        style={{
          width: '100%',
          padding: '12px',
          borderRadius: '12px',
          border: '1px solid var(--line)',
          background: 'transparent',
          color: 'inherit',
        }}
      >
        <option value="">-- Pilih Lagu Pengiring --</option>
        {isDirectUrl && !musics.some((m) => m.id === value || m.url === value.trim()) ? (
          <option value={value.trim()}>
            Lagu Pilihan Pembeli (AudioAsset)
          </option>
        ) : null}
        {musics.map((m) => (
          <option key={m.id} value={m.id}>
            {m.title}
          </option>
        ))}
      </select>

      {selectedMusic?.url ? (
        <>
          <audio
            key={selectedMusic.url}
            controls
            preload="metadata"
            src={selectedMusic.url}
            onLoadedMetadata={() => setAudioError('')}
            onError={() => {
              console.warn(
                '[MusicPicker] Gagal memuat preview audio:',
                selectedMusic.url,
              );
              setAudioError(
                'Preview audio gagal dimuat. Coba pilih ulang atau periksa endpoint /api/audio/stream.',
              );
            }}
            style={{ width: '100%', height: '36px' }}
          >
            Browser Anda tidak mendukung pemutar audio.
          </audio>
          {audioError ? (
            <small role="alert" style={{ color: '#b42318', fontSize: '0.78rem' }}>
              {audioError}
            </small>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
