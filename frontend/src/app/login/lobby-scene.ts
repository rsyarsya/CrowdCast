type Position = [x: number, y: number, z: number];
type Point = { position: Position; tone: number };

const TONES = ["#3e5e73", "#6289a1", "#9bbfd6", "#d3e8fa", "#78b9ef"];
const OPACITY = [0.54, 0.76, 0.76, 0.77, 0.95];

export function createLobbyPoints(): Point[] {
  const points: Point[] = [];
  let seed = 11937;

  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function scatter(count: number, sample: (a: number, b: number, face: number) => Position,
    tone: number) {
    for (let i = 0; i < count; i += 1) {
      points.push({ position: sample(random(), random(), random()), tone });
    }
  }

  function box(x: number, y: number, z: number, width: number, height: number, depth: number,
    count: number, tone: number) {
    scatter(count, (a, b, face) => {
      if (face < 0.25) return [x + a * width, y + height, z + b * depth];
      if (face < 0.5) return [x + a * width, y + b * height, z + depth];
      if (face < 0.75) return [x + a * width, y + b * height, z];
      return [face < 0.875 ? x : x + width, y + a * height, z + b * depth];
    }, tone);
  }

  function person(x: number, z: number, stride: number) {
    box(x - 0.15, 0, z - 0.09, 0.1, 0.83, 0.15, 136, 2);
    box(x + 0.04, 0, z + stride, 0.1, 0.83, 0.15, 136, 2);
    scatter(320, (a, b) => {
      const angle = a * Math.PI * 2;
      return [x + Math.cos(angle) * 0.235 * (0.72 + b * 0.28),
        0.78 + b * 0.57, z + Math.sin(angle) * 0.137];
    }, 3);
    scatter(160, (a, b) => {
      const angle = a * Math.PI * 2;
      const height = b * 2 - 1;
      const radius = Math.sqrt(1 - height * height) * 0.135;
      return [x + Math.cos(angle) * radius, 1.53 + height * 0.16, z + Math.sin(angle) * radius];
    }, 3);
    box(x - 0.28, 0.73, z - 0.055, 0.075, 0.52, 0.09, 76, 2);
    box(x + 0.21, 0.76, z - 0.03, 0.075, 0.52, 0.09, 76, 2);
  }

  // Floor slab, lobby walls and the two entrance openings.
  scatter(2420, (a, b) => [a * 10.8 - 5.4, 0, b * 7.3 - 3.65], 0);
  box(-5.4, -0.17, -3.65, 10.8, 0.17, 7.3, 660, 1);
  box(-5.4, 0, -3.5, 0.14, 2.65, 7, 940, 0);
  box(-5.4, 0, -3.5, 3.52, 2.65, 0.14, 725, 1);
  box(1.88, 0, -3.5, 3.52, 2.65, 0.14, 725, 1);
  box(-1.9, 2.1, -3.5, 3.8, 0.55, 0.14, 500, 2);
  for (const x of [-1.9, 0, 1.83]) box(x, 0, -3.5, 0.085, 2.55, 0.18, 350, 2);

  // Columns, turnstiles, benches and visitors.
  for (const x of [-3.4, 3.4]) {
    box(x, 0, 0.95, 0.27, 2.6, 0.28, 430, 1);
    box(x - 0.35, 2.58, -0.55, 0.97, 0.15, 2.3, 325, 1);
  }
  for (const x of [-1.65, -0.55, 0.55, 1.65]) box(x, 0, -1.2, 0.18, 0.85, 0.82, 315, 2);
  for (const z of [1.55, 2.55]) {
    box(-4.7, 0, z, 0.34, 0.48, 0.42, 170, 1);
    box(3.75, 0, z, 0.91, 0.38, 0.42, 205, 1);
  }
  const visitors = [[-0.9, 0.55, 0.11], [0.38, 1.72, -0.12], [2.27, 0.35, 0.16],
    [0.75, -2.52, 0.08], [-2.52, 1.85, -0.12]];
  for (const [x, z, stride] of visitors) person(x, z, stride);
  return points;
}

export function drawLobby(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D,
  points: Point[], progress: number) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;

  const density = Math.min(window.devicePixelRatio || 1, 1.6);
  const pixelWidth = Math.round(width * density);
  const pixelHeight = Math.round(height * density);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);

  const angle = -0.65 + 0.36 * (progress * progress * (3 - 2 * progress));
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const sweep = -5.9 + progress * 11.8;
  const size = Math.min(width / 13.4, (height - 45) / 8.5);
  const layers = TONES.map(() => new Path2D());

  for (const { position: [px, py, pz], tone } of points) {
    const x = px * cosine - pz * sine;
    const z = px * sine + pz * cosine;
    const depth = 1 + z * 0.021;
    const u = width * 0.5 + x * size * depth;
    const v = height * 0.55 + (z * 0.68 - py * 0.86) * size * depth;
    const dot = (tone >= 2 ? 1.24 : 0.84) * depth;
    const lit = progress < 1 && Math.abs(px - sweep) < 0.24;
    layers[lit ? 4 : tone].rect(u, v, dot, dot);
  }

  layers.forEach((layer, index) => {
    context.globalAlpha = OPACITY[index];
    context.fillStyle = TONES[index];
    context.fill(layer);
  });
  context.globalAlpha = 1;
}
