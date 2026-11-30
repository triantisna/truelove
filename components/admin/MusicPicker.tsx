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

  const selectedMusic = useMemo(
    () => musics.find((m) => m.id === value) ?? null,
    [musics, value],
  );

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
        {musics.map((m) => (
          <option key={m.id} value={m.id}>
            {m.title}
          </option>
        ))}
      </select>

      {selectedMusic?.url ? (
        <audio
          controls
          preload="none"
          src={selectedMusic.url}
          style={{ width: '100%', height: '36px' }}
        >
          Browser Anda tidak mendukung pemutar audio.
        </audio>
      ) : null}
    </div>
  );
}
