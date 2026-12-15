import { useEffect, useRef, useState } from 'react';

export default function SurvivalTipsPage() {
  const frameRef = useRef(null);
  const observerRef = useRef(null);
  const [height, setHeight] = useState(900);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  const fitContent = () => {
    observerRef.current?.disconnect();
    const body = frameRef.current?.contentDocument?.body;
    if (!body) return;
    const resize = () => setHeight(Math.ceil(body.scrollHeight) + 2);
    resize();
    observerRef.current = new ResizeObserver(resize);
    observerRef.current.observe(body);
  };

  return <section aria-labelledby="survival-title">
    <h1 id="survival-title" className="text-2xl font-bold tracking-tight text-navy sm:text-3xl">Survival tips</h1>
    <iframe
      ref={frameRef}
      src={`${import.meta.env.BASE_URL}survival-preview.html?embedded=1`}
      title="20 survival skills with animated steps and instructions"
      onLoad={fitContent}
      style={{ height }}
      className="mt-4 block w-full border-0"
    />
  </section>;
}
