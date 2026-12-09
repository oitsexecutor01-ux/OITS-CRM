"use client";

import { useState } from "react";
import { Bot } from "lucide-react";

export function AiRobotAvatar({ className = "" }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden="true" className={`block overflow-hidden rounded-full bg-white ${className}`}>
      {failed ? <Bot className="h-full w-full p-2 text-primary" /> : (
        <video src="/ai/robot-assistant.mp4" autoPlay loop muted playsInline preload="auto" tabIndex={-1}
          disablePictureInPicture onError={() => setFailed(true)}
          className="pointer-events-none h-full w-full object-contain" />
      )}
    </span>
  );
}
