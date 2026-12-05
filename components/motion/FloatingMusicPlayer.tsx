'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

import { useMusicConfig } from '@/components/motion/MusicConfigContext';
import { parseTimestampToSeconds } from '@/lib/audio-timestamp';

function normalizeAudioUrl(url?: string | null): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '';
}

export default function FloatingMusicPlayer({
  url,
  isOpened,
  musicStartTime,
}: {
  url?: string | null;
  isOpened: boolean;
  musicStartTime?: number;
}) {
  const { startTime: contextStartTime } = useMusicConfig();
  const effectiveStartTime = useMemo(
    () => parseTimestampToSeconds(musicStartTime ?? contextStartTime),
    [musicStartTime, contextStartTime],
  );

  const validUrl = useMemo(() => normalizeAudioUrl(url), [url]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const userPausedRef = useRef(false);
  const pendingAutoplayRef = useRef(false);
  const hasAppliedInitialStartRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);

  const applyInitialStartTime = useCallback(
    (audio: HTMLAudioElement | null) => {
      if (!audio || hasAppliedInitialStartRef.current) return;
      if (effectiveStartTime <= 0) {
        hasAppliedInitialStartRef.current = true;
        return;
      }

      if (
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        effectiveStartTime < audio.duration &&
        audio.currentTime < 1
      ) {
        audio.currentTime = effectiveStartTime;
        hasAppliedInitialStartRef.current = true;
      }
    },
    [effectiveStartTime],
  );

  const attemptPlay = useCallback(
    async (fromUserGesture = false) => {
      const audio = audioRef.current;
      if (!audio || !validUrl) return false;

      try {
        applyInitialStartTime(audio);
        await audio.play();
        pendingAutoplayRef.current = false;
        setIsPlaying(true);
        return true;
      } catch (err) {
        setIsPlaying(false);

        const errorName = err instanceof Error ? err.name : '';
        if (!fromUserGesture && errorName === 'NotAllowedError') {
          pendingAutoplayRef.current = true;
        } else {
          pendingAutoplayRef.current = false;
          console.warn('[FloatingMusicPlayer] Gagal memutar audio:', err);
        }

        return false;
      }
    },
    [validUrl, applyInitialStartTime],
  );

  // Reset saat URL audio atau waktu mulai berubah & bersihkan saat unmount
  useEffect(() => {
    const audio = audioRef.current;
    userPausedRef.current = false;
    pendingAutoplayRef.current = false;
    hasAppliedInitialStartRef.current = false;
    setIsPlaying(false);

    if (audio && validUrl) {
      audio.load();
    }

    return () => {
      if (audio) {
        audio.pause();
      }
    };
  }, [validUrl, effectiveStartTime]);

  // Otomatis putar saat kado dibuka (isOpened = true)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !validUrl) return;

    if (isOpened && !userPausedRef.current && audio.paused) {
      void attemptPlay(false);
    }
  }, [isOpened, validUrl, attemptPlay]);

  // Fallback jika browser memblokir autoplay: putar pada interaksi pengguna pertama
  useEffect(() => {
    if (!isOpened || !validUrl) return;

    const handleFirstInteraction = () => {
      if (
        !pendingAutoplayRef.current ||
        userPausedRef.current ||
        !audioRef.current?.paused
      ) {
        return;
      }
      void attemptPlay(true);
    };

    window.addEventListener('pointerdown', handleFirstInteraction, {
      passive: true,
    });
    window.addEventListener('keydown', handleFirstInteraction, {
      passive: true,
    });

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, [isOpened, validUrl, attemptPlay]);

  const toggleMusic = async () => {
    const audio = audioRef.current;
    if (!audio || !validUrl) return;

    if (!audio.paused) {
      userPausedRef.current = true;
      pendingAutoplayRef.current = false;
      audio.pause();
      setIsPlaying(false);
    } else {
      userPausedRef.current = false;
      pendingAutoplayRef.current = false;
      await attemptPlay(true);
    }
  };

  if (!validUrl) return null;

  return (
    <>
      <audio
        ref={audioRef}
        src={validUrl}
        loop
        preload="auto"
        playsInline
        onLoadedMetadata={(event) => applyInitialStartTime(event.currentTarget)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          pendingAutoplayRef.current = false;
          setIsPlaying(false);
        }}
      />

      <AnimatePresence>
        {isOpened && (
          <motion.button
            type="button"
            onClick={() => void toggleMusic()}
            aria-label={isPlaying ? 'Jeda musik latar' : 'Putar musik latar'}
            aria-pressed={isPlaying}
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            style={{
              position: 'fixed',
              bottom: '30px',
              right: '30px',
              zIndex: 50,
              width: '50px',
              height: '50px',
              borderRadius: '50%',
              background: 'rgba(255, 255, 255, 0.75)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(142, 53, 74, 0.2)',
              boxShadow: '0 10px 25px rgba(142, 53, 74, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--wine)',
              cursor: 'pointer',
            }}
          >
            {isPlaying ? (
              <svg
                width="22"
                height="22"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg
                width="22"
                height="22"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
