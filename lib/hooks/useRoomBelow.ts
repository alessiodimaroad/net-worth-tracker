'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Distance from the top of the page, scroll and entrance animations left out (a `getBoundingClientRect` has both). */
function pageTopOf(node: HTMLElement): number {
  let top = 0;
  for (let el: HTMLElement | null = node; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
  return top;
}

/**
 * The height a page opened at its top still has under an element's own top edge: what a drawing may take to be seen
 * whole without scrolling (D-CF52). Negative when the element starts below the window; `null` until it is measured
 * and while it is hidden. Kept current by the window's size and by whatever moves the element inside `<main>`.
 */
export function useRoomBelow(): [ref: (node: HTMLElement | null) => void, room: number | null] {
  const [room, setRoom] = useState<number | null>(null);
  const stop = useRef<(() => void) | null>(null);

  const ref = useCallback((node: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    if (!node) return;
    const measure = () => {
      if (node.offsetParent) setRoom(Math.round(window.innerHeight - pageTopOf(node)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (let el = node.parentElement; el && el.tagName !== 'MAIN'; el = el.parentElement) observer.observe(el);
    window.addEventListener('resize', measure);
    stop.current = () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  useEffect(() => () => stop.current?.(), []);

  return [ref, room];
}
