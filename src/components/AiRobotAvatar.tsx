"use client";

import { useEffect, useRef, useState } from "react";
import { Bot } from "lucide-react";
import { removeRobotBackdrop } from "@/lib/robot-transparency";

export function AiRobotAvatar({ className = "" }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!video || !canvas || !context || failed) return;
    let frame = 0, lastFrame = -Infinity;
    const draw = (time: number) => {
      if (!document.hidden && video.readyState >= 2 && time - lastFrame >= 1000 / 24) {
        lastFrame = time;
        try {
          const size = canvas.width;
          const scale = Math.min(size / video.videoWidth, size / video.videoHeight);
          const width = video.videoWidth * scale, height = video.videoHeight * scale;
          context.fillStyle = "white";
          context.fillRect(0, 0, size, size);
          context.drawImage(video, (size - width) / 2, (size - height) / 2, width, height);
          const image = context.getImageData(0, 0, size, size);
          removeRobotBackdrop(image.data, size, size);
          context.putImageData(image, 0, 0);
        } catch {
          setFailed(true);
          return;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [failed]);
  return (
    <span aria-hidden="true" className={`block overflow-hidden rounded-full bg-transparent ${className}`}>
      {failed ? <Bot className="h-full w-full p-2 text-primary" /> : (
        <><video ref={videoRef} src="/ai/robot-assistant.mp4" autoPlay loop muted playsInline preload="auto" tabIndex={-1}
          disablePictureInPicture onError={() => setFailed(true)}
          className="pointer-events-none absolute h-px w-px opacity-0" />
          <canvas ref={canvasRef} width={128} height={128} className="pointer-events-none h-full w-full" /></>
      )}
    </span>
  );
}
