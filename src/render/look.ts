/** Visual constants: colours, light and quality levels. Gameplay numbers live in data/tuning.ts. */
export const LOOK = {
  sunDir: [-0.62, 0.34, 0.60] as [number, number, number],
  sunColor: '#fff0dd', sunIntensity: 4.9,
  skyLight: '#8fb2ea', groundLight: '#c9d8f2', hemiIntensity: 0.35, envIntensity: 0.62,
  zenith: '#2a72d4', horizon: '#cfe2f7', glow: '#ffdcae',
  fog: '#c4d8f0', fogDensity: 0.00165,
  exposure: 1.12,
  accent: '#ff5a1f',
};

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY: Record<Quality, { dpr: number; shadow: number; bloom: boolean; ao: boolean; msaa: number; treeNear: number; crowd: number; flakes: number }> = {
  low: { dpr: 1, shadow: 1024, bloom: false, ao: false, msaa: 0, treeNear: 4, crowd: 0.45, flakes: 900 },
  medium: { dpr: 1.5, shadow: 2048, bloom: true, ao: false, msaa: 4, treeNear: 34, crowd: 0.8, flakes: 1800 },
  high: { dpr: 2, shadow: 4096, bloom: true, ao: true, msaa: 4, treeNear: 60, crowd: 1, flakes: 2600 },
};
