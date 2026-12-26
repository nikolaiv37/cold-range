/** Visual constants: colours, light and quality levels. Gameplay numbers live in data/tuning.ts. */
type RGB = string;
export interface Lighting {
  label: string;
  /** direction towards the main light */ sunDir: [number, number, number]; sunColor: RGB; sun: number;
  skyLight: RGB; groundLight: RGB; hemi: number; env: number;
  zenith: RGB; horizon: RGB; glow: RGB; /** brightness of the sun or moon itself */ disc: number; /** 0 clear to 1 closed */ cover: number; cloudLit: RGB; cloudDark: RGB; stars: number;
  fog: RGB; density: number; exposure: number;
  /** falling snow: share of the flakes, size, sideways speed in m/s */ snow: [number, number, number]; /** snow blowing over the ground, 0 to 1 */ drift: number; sparkle: number;
  mountainLit: RGB; mountainShade: RGB; /** share of haze on the mountains */ haze: number;
  /** 0 by day, 1 when the floodlights are on */ lamps: number; /** brightness of spray, breath and flakes */ dust: number;
  /** final colour balance */ tint: [number, number, number]; birds: boolean; /** degrees Celsius shown on screen */ temperature: number;
}
export type Light = 'morning' | 'golden' | 'overcast' | 'storm' | 'night';
export const LIGHTS: Record<Light, Lighting> = {
  morning: {
    label: 'Clear morning', sunDir: [-0.6, 0.46, 0.62], sunColor: '#fff4e6', sun: 5.6, skyLight: '#9dbcec', groundLight: '#d6e0f2', hemi: 0.34, env: 0.62,
    zenith: '#0c3f96', horizon: '#8fbdec', glow: '#fff0d4', disc: 9, cover: 0.13, cloudLit: '#ffffff', cloudDark: '#93a8c8', stars: 0,
    fog: '#bcd4ee', density: 0.00125, exposure: 1.16, snow: [0.12, 0.8, 0], drift: 0.25, sparkle: 1, mountainLit: '#fff6e8', mountainShade: '#5c82c4', haze: 0.8, lamps: 0, dust: 1, tint: [1, 1, 1], birds: true, temperature: -9,
  },
  golden: {
    label: 'Golden hour', sunDir: [-0.74, 0.17, 0.42], sunColor: '#ffb46a', sun: 5.2, skyLight: '#8aa0dc', groundLight: '#d9c3c8', hemi: 0.42, env: 0.6,
    zenith: '#31539c', horizon: '#f3c09a', glow: '#ff9d4a', disc: 10, cover: 0.36, cloudLit: '#ffd3a4', cloudDark: '#8a7fa6', stars: 0,
    fog: '#e2bfae', density: 0.0019, exposure: 1.08, snow: [0.2, 0.8, 0], drift: 0.3, sparkle: 1.5, mountainLit: '#ffb983', mountainShade: '#5a69ae', haze: 0.95, lamps: 0, dust: 0.95, tint: [1.02, 0.995, 0.97], birds: true, temperature: -11,
  },
  overcast: {
    label: 'Overcast', sunDir: [-0.4, 0.95, 0.4], sunColor: '#e9eef6', sun: 1.35, skyLight: '#c4d0e0', groundLight: '#d3dae4', hemi: 0.85, env: 0.85,
    zenith: '#8495ab', horizon: '#c6d0dc', glow: '#dfe5ec', disc: 0, cover: 0.95, cloudLit: '#dbe2ea', cloudDark: '#8996a8', stars: 0,
    fog: '#c3cdd9', density: 0.0032, exposure: 1.02, snow: [0.5, 0.9, 0.3], drift: 0.2, sparkle: 0.1, mountainLit: '#cdd6e1', mountainShade: '#8a9bb4', haze: 1.15, lamps: 0, dust: 0.88, tint: [0.99, 1, 1.01], birds: true, temperature: -4,
  },
  storm: {
    label: 'Snowstorm', sunDir: [-0.4, 0.95, 0.4], sunColor: '#dde6f0', sun: 0.95, skyLight: '#bccadb', groundLight: '#c6d0dd', hemi: 1.0, env: 0.85,
    zenith: '#8b99ab', horizon: '#b3bfcd', glow: '#c5ced9', disc: 0, cover: 1, cloudLit: '#bcc7d4', cloudDark: '#94a1b2', stars: 0,
    fog: '#b4c0ce', density: 0.0088, exposure: 1.02, snow: [1, 2.1, 5.5], drift: 1, sparkle: 0, mountainLit: '#bac5d2', mountainShade: '#98a6b8', haze: 1.6, lamps: 0.35, dust: 0.86, tint: [0.98, 1, 1.02], birds: false, temperature: -13,
  },
  night: {
    label: 'Floodlit night', sunDir: [-0.32, 0.9, 0.36], sunColor: '#f3f5ff', sun: 2.7, skyLight: '#37518f', groundLight: '#2a3a63', hemi: 0.36, env: 0.55,
    zenith: '#04081a', horizon: '#142548', glow: '#1f3768', disc: 0, cover: 0.3, cloudLit: '#1d2c50', cloudDark: '#0b1329', stars: 1,
    fog: '#0e1a35', density: 0.0024, exposure: 1.12, snow: [0.3, 0.8, 0.2], drift: 0.25, sparkle: 0.9, mountainLit: '#33466f', mountainShade: '#111c39', haze: 0.7, lamps: 1, dust: 0.6, tint: [0.98, 1, 1.03], birds: false, temperature: -16,
  },
};
export const LIGHT_NAMES = Object.keys(LIGHTS) as Light[];

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY: Record<Quality, { dpr: number; shadow: number; bloom: boolean; ao: boolean; msaa: number; treeNear: number; crowd: number; crowdNear: number; flakes: number }> = {
  low: { dpr: 1, shadow: 1024, bloom: false, ao: false, msaa: 0, treeNear: 4, crowd: 0.5, crowdNear: 14, flakes: 2400 },
  medium: { dpr: 1.5, shadow: 2048, bloom: true, ao: false, msaa: 4, treeNear: 34, crowd: 1, crowdNear: 34, flakes: 5200 },
  high: { dpr: 2, shadow: 4096, bloom: true, ao: true, msaa: 4, treeNear: 60, crowd: 1, crowdNear: 42, flakes: 7000 },
};
