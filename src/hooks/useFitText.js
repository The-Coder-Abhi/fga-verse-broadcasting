import { useEffect, useRef } from 'react';

const useFitText = (text, maxFontSize = 140, minFontSize = 16) => {
  const textRef = useRef(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;

    let frameId = null;

    const resizeText = () => {
      if (frameId) cancelAnimationFrame(frameId);

      // 1. Hide while measuring
      el.style.opacity = '0';

      frameId = requestAnimationFrame(() => {
        let low = minFontSize;
        let high = maxFontSize;
        let best = minFontSize;

        // 2. Binary search for the largest font size that fits (~7 checks instead of 100+)
        while (low <= high) {
          const mid = Math.floor((low + high) / 2);
          el.style.fontSize = `${mid}px`;

          const overflows =
            el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;

          if (overflows) {
            high = mid - 1;
          } else {
            best = mid;
            low = mid + 1;
          }
        }

        // 3. Apply best size and show
        el.style.fontSize = `${best}px`;
        el.style.opacity = '1';
      });
    };

    resizeText();

    // Re-fit if the container itself changes size (e.g., footer/controls/body2 changes)
    const observer = new ResizeObserver(resizeText);
    observer.observe(el);

    return () => {
      if (frameId) cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, [text, maxFontSize, minFontSize]);

  return textRef;
};

export default useFitText;