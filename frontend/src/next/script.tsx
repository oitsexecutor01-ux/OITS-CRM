import { useEffect, useRef } from "react";
const scripts = new Map<string, Promise<void>>();
export default function Script({ src, onReady }: { src: string; strategy?: string; onReady?: () => void }) {
  const callback = useRef(onReady);
  useEffect(() => { callback.current = onReady; }, [onReady]);
  useEffect(() => {
    let active = true;
    let pending = scripts.get(src);
    if (!pending) {
      pending = new Promise<void>((resolve, reject) => {
        const element = document.createElement("script"); element.src = src; element.async = true;
        element.onload = () => resolve(); element.onerror = () => { scripts.delete(src); element.remove(); reject(new Error("Script failed")); };
        document.head.appendChild(element);
      });
      scripts.set(src, pending);
    }
    void pending.then(() => { if (active) callback.current?.(); }).catch(() => {});
    return () => { active = false; };
  }, [src]);
  return null;
}
