export function clampAiLauncher(position: { x: number; y: number }, width: number, height: number) {
  const margin = 12;
  const maxX = Math.max(margin, width - 64 - margin);
  const maxY = Math.max(margin, height - 64 - (width < 1024 ? 104 : margin));
  return { x: Math.min(Math.max(margin, position.x), maxX), y: Math.min(Math.max(margin, position.y), maxY) };
}
