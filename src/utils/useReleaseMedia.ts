import { useEffect, type RefObject } from 'react';

/**
 * Lets a preview <video> or <audio> go of its file and decoder as soon as it leaves the page or changes file, instead of whenever the
 * memory is next collected; over a long day of previews that adds up. `src` is the element's own src prop.
 *
 * Under StrictMode React mounts, cleans up and mounts again in development. The cleanup took the src away, and React does not set an
 * unchanged prop again, so the second mount puts it back.
 */
export function useReleaseMedia(ref: RefObject<HTMLMediaElement | null>, src: string) {
  useEffect(() => {
    const media = ref.current;
    if (!media) return;
    if (media.getAttribute('src') !== src) media.setAttribute('src', src);
    return () => {
      media.pause();
      media.removeAttribute('src');
      media.load();
    };
  }, [ref, src]);
}
