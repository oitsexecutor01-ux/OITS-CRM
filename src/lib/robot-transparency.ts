// Remove only near-white pixels connected to the frame edge. White details
// enclosed by the robot's outline remain opaque.
export function removeRobotBackdrop(pixels: Uint8ClampedArray, width: number, height: number) {
  const visited = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  let head = 0, tail = 0;
  const visit = (index: number) => {
    if (visited[index]) return;
    visited[index] = 1;
    const offset = index * 4;
    const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
    if (Math.min(red, green, blue) < 220 || Math.max(red, green, blue) - Math.min(red, green, blue) > 25) return;
    pixels[offset + 3] = 0;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) { visit(x); visit((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
  while (head < tail) {
    const index = queue[head++];
    if (index % width > 0) visit(index - 1);
    if (index % width < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < width * (height - 1)) visit(index + width);
  }
}
