import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { countryByCode } from '../data/countries';
import type { Athlete } from '../sim/athlete';
import { clamp } from '../sim/math';
import { BONE, BONES, FORE, SHIN, THIGH } from './body';

/** Standard names, without prefix, as used by Mixamo. Other rigs often use the aliases. */
const NAMES = {
  hips: ['hips', 'pelvis'], spine: ['spine', 'spine01'], spine1: ['spine1', 'spine02'], spine2: ['spine2', 'chest', 'upperchest', 'spine03'], neck: ['neck', 'neck01'], head: ['head'],
  armL: ['leftarm', 'leftupperarm', 'upperarml'], armR: ['rightarm', 'rightupperarm', 'upperarmr'], foreL: ['leftforearm', 'leftlowerarm', 'lowerarml'], foreR: ['rightforearm', 'rightlowerarm', 'lowerarmr'], handL: ['lefthand', 'handl'], handR: ['righthand', 'handr'],
  thighL: ['leftupleg', 'leftupperleg', 'thighl'], thighR: ['rightupleg', 'rightupperleg', 'thighr'], shinL: ['leftleg', 'leftlowerleg', 'calfl', 'shinl'], shinR: ['rightleg', 'rightlowerleg', 'calfr', 'shinr'], footL: ['leftfoot', 'footl'], footR: ['rightfoot', 'footr'],
} as const;
type Key = keyof typeof NAMES;
const NEEDED: Key[] = ['hips', 'spine', 'head', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
/** Files a player may add, and the situation in which each clip is mixed in. */
export const CLIPS = ['idle', 'skate', 'tuck', 'aim', 'prone', 'celebrate', 'fall'] as const;
type ClipName = (typeof CLIPS)[number];
const CLIP_FOR: Record<string, ClipName> = { wait: 'idle', skate: 'skate', tuck: 'tuck', glide: 'tuck', ready: 'idle', finish: 'celebrate', crash: 'fall' };
/** Share of the clip in hips, back and head. Hands and feet always stay on the poles, the rifle and the skis. */
const CLIP_SHARE = 0.55, FADE = 4, MAX_RIGS = 6;

const plain = (n: string): string => n.toLowerCase().replace(/^.*mixamorig\d*[:_]?/, '').replace(/[^a-z0-9]/g, '');
function find(root: THREE.Object3D): Partial<Record<Key, THREE.Object3D>> {
  const out: Partial<Record<Key, THREE.Object3D>> = {}; root.traverse((o) => { const n = plain(o.name); for (const k of Object.keys(NAMES) as Key[]) if (!out[k] && (NAMES[k] as readonly string[]).includes(n)) out[k] = o; }); return out;
}
interface Source { root: THREE.Object3D; bones: Partial<Record<Key, THREE.Object3D>>; rest: Map<Key, THREE.Quaternion>; mixer: THREE.AnimationMixer; length: number }
interface Rig { group: THREE.Group; bones: Partial<Record<Key, THREE.Bone>>; order: THREE.Object3D[]; tint: THREE.MeshStandardMaterial[]; id: number; weight: number; clip: ClipName | null; used: boolean }

/** Optional: a rigged character dropped into public/models replaces the built-in body close to the camera. */
export class Models {
  readonly group = new THREE.Group(); ready = false; readonly facing = new THREE.Vector3(); /** what was loaded, or why not */ status = 'No imported character: using built-in athletes';
  private base: THREE.Object3D | null = null; private rigs: Rig[] = []; private clips = new Map<ClipName, Source>(); private scale = 1;
  private rest = new Map<Key, THREE.Quaternion>(); private frame = new Map<Key, THREE.Quaternion>(); private len = { upper: 1, fore: 1, thigh: 1, shin: 1 };
  private q = Array.from({ length: 8 }, () => new THREE.Quaternion()); private v = Array.from({ length: 14 }, () => new THREE.Vector3()); private m = new THREE.Matrix4(); private world = new Map<THREE.Object3D, THREE.Quaternion>();

  /** Never throws. Without files, or with an unusable file, the built-in athletes stay. */
  async load(url = 'models/'): Promise<void> {
    try {
      const res = await fetch(`${url}models.json`); if (!res.ok) return; const files = ((await res.json()) as { files: string[] }).files, pick = (n: string): string | undefined => files.find((f) => f.toLowerCase().replace(/\.(glb|gltf|fbx)$/, '') === n);
      const body = pick('athlete'); if (!body) return; const c = await this.read(url + body); this.prepare(c.root);
      for (const k of CLIPS) { const f = pick(k); if (!f) continue; try { const s = await this.read(url + f), clip = s.clips[0]; if (!clip) throw new Error('no animation inside'); s.root.updateMatrixWorld(true); const bones = find(s.root), rest = new Map<Key, THREE.Quaternion>(); for (const [n, b] of Object.entries(bones)) rest.set(n as Key, b.getWorldQuaternion(new THREE.Quaternion())); if (!bones.hips) throw new Error('no hips bone'); const mixer = new THREE.AnimationMixer(s.root); mixer.clipAction(clip).play(); this.clips.set(k, { root: s.root, bones, rest, mixer, length: Math.max(0.1, clip.duration) }); } catch (e) { console.info(`Clip ${f} skipped: ${(e as Error).message}`); } }
      this.ready = true; this.status = `Imported character ${body}, clips: ${[...this.clips.keys()].join(', ') || 'none'}`;
    } catch (e) { this.ready = false; this.status = `Imported character not usable, using built-in athletes: ${(e as Error).message}`; console.info(this.status); }
  }
  private async read(file: string): Promise<{ root: THREE.Object3D; clips: THREE.AnimationClip[] }> {
    if (/\.fbx$/i.test(file)) { const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js'), g = await new FBXLoader().loadAsync(file); return { root: g, clips: g.animations }; }
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js'), g = await new GLTFLoader().loadAsync(file); return { root: g.scene, clips: g.animations };
  }
  /** Measures the character in its rest pose, so that any size and any bone orientation works. */
  private prepare(root: THREE.Object3D): void {
    root.updateMatrixWorld(true); const b = find(root), miss = NEEDED.filter((k) => !b[k]); if (miss.length) throw new Error(`bones not found: ${miss.join(', ')}`); let skins = 0; root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins++; }); if (!skins) throw new Error('no skinned mesh');
    const at = (k: Key): THREE.Vector3 => b[k]!.getWorldPosition(new THREE.Vector3()), dist = (x: Key, y: Key): number => at(x).distanceTo(at(y));
    this.len = { upper: dist('armL', 'foreL'), fore: dist('foreL', 'handL'), thigh: dist('thighL', 'shinL'), shin: dist('shinL', 'footL') }; this.scale = (THIGH + SHIN) / (this.len.thigh + this.len.shin); for (const k of Object.keys(this.len) as (keyof typeof this.len)[]) this.len[k] *= this.scale;
    // Which way does it face? The left side tells, whatever the file format says.
    const side = at('armL').sub(at('armR')), up = at('head').sub(at('hips')), front = new THREE.Vector3().crossVectors(side, up).normalize();
    const basis = (y: THREE.Vector3): THREE.Quaternion => { const cy = y.clone().normalize(), cx = new THREE.Vector3().crossVectors(cy, front).normalize(), cz = new THREE.Vector3().crossVectors(cx, cy); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(cx, cy, cz)); };
    const chain: [Key, THREE.Vector3][] = [['hips', up], ['spine', up], ['spine1', up], ['spine2', up], ['neck', up], ['head', up], ['footL', up], ['footR', up], ['armL', at('foreL').sub(at('armL'))], ['armR', at('foreR').sub(at('armR'))], ['foreL', at('handL').sub(at('foreL'))], ['foreR', at('handR').sub(at('foreR'))], ['thighL', at('shinL').sub(at('thighL'))], ['thighR', at('shinR').sub(at('thighR'))], ['shinL', at('footL').sub(at('shinL'))], ['shinR', at('footR').sub(at('shinR'))]];
    // For every bone: from the direction frame used by the pose code to the bone's own orientation.
    for (const [k, y] of chain) if (b[k]) { const r = b[k]!.getWorldQuaternion(new THREE.Quaternion()); this.rest.set(k, r); this.frame.set(k, basis(y).invert().multiply(r)); }
    this.base = root;
  }
  private make(): Rig {
    const copy = cloneSkinned(this.base!); copy.updateMatrixWorld(true); const bones = find(copy) as Rig['bones'], group = new THREE.Group(), hips = bones.hips!, tint: THREE.MeshStandardMaterial[] = []; group.add(copy); this.group.add(group);
    group.attach(hips); hips.scale.multiplyScalar(this.scale); const order: THREE.Object3D[] = []; hips.traverse((o) => { order.push(o); });
    copy.traverse((o) => { const s = o as THREE.SkinnedMesh; if (!s.isSkinnedMesh) return; s.frustumCulled = false; s.receiveShadow = true; const list = (Array.isArray(s.material) ? s.material : [s.material]).map((x) => { const p = x as THREE.MeshStandardMaterial, n = new THREE.MeshStandardMaterial({ map: p.map ?? null, normalMap: p.normalMap ?? null, color: p.color ?? '#ffffff', roughness: 0.55, vertexColors: p.vertexColors, side: p.side, transparent: p.transparent, opacity: p.opacity, alphaTest: p.alphaTest }); n.name = p.name; n.userData.base = n.color.clone(); tint.push(n); return n; }); s.material = Array.isArray(s.material) ? list : list[0]!; });
    // Our boots with their bindings are drawn instead of the character's shoes.
    for (const k of ['footL', 'footR'] as const) bones[k]!.scale.setScalar(0.02);
    return { group, bones, order, tint, id: -1, weight: 0, clip: null, used: false };
  }
  begin(): void { for (const r of this.rigs) r.used = false; }
  end(): void { for (const r of this.rigs) { r.group.visible = r.used; if (!r.used) r.id = -1; } }

  /** Poses one character from the athlete's bone matrices. Returns false when all characters are taken. */
  draw(a: Athlete, mats: Float32Array, mode: string, since: number, yaw: THREE.Vector3, boots: THREE.InstancedMesh, gear: number, dt: number, time: number): boolean {
    let r = this.rigs.find((x) => x.id === a.id) ?? this.rigs.find((x) => x.id < 0 && !x.used); if (!r) { if (this.rigs.length >= MAX_RIGS) return false; r = this.make(); this.rigs.push(r); }
    if (r.id !== a.id) { r.id = a.id; r.weight = 0; const [p] = countryByCode(a.country).suit; for (const m of r.tint) if (/suit|cloth|body|top|shirt|bottom|pants/i.test(m.name)) m.color.copy(m.userData.base as THREE.Color).multiply(this.color.set(p)); }
    r.used = true; const { q, v } = this, B = r.bones, base = a.id * BONES * 12;
    const pos = (bone: number, out: THREE.Vector3): THREE.Vector3 => out.set(mats[base + bone * 12 + 3]!, mats[base + bone * 12 + 7]!, mats[base + bone * 12 + 11]!), axis = (bone: number, c: number, out: THREE.Vector3): THREE.Vector3 => out.set(mats[base + bone * 12 + c]!, mats[base + bone * 12 + 4 + c]!, mats[base + bone * 12 + 8 + c]!).normalize();
    const turn = (bone: number, out: THREE.Quaternion): THREE.Quaternion => out.setFromRotationMatrix(this.m.makeBasis(v[0]!.crossVectors(axis(bone, 1, v[1]!), axis(bone, 2, v[2]!)).normalize(), v[1]!, v[2]!));
    // Clip: only its change against its own rest pose is used, so skeletons may differ.
    const want = CLIP_FOR[mode] ?? (mode === 'shoot' ? (a.shoot.standing ? 'aim' : 'prone') : null), has = want && this.clips.has(want) ? want : null; if (has && r.clip !== has && r.weight < 0.05) r.clip = has; r.weight = clamp(r.weight + (has && has === r.clip ? dt : -dt) * FADE, 0, 1);
    const clip = r.clip ? this.clips.get(r.clip)! : null, w = r.weight * CLIP_SHARE; if (clip && w > 0) { const t = r.clip === 'skate' ? (((a.strokeCount % 2) + a.stroke) / 2) * clip.length : r.clip === 'fall' ? Math.min(since, clip.length - 0.01) : (time + a.id * 0.7) % clip.length; clip.mixer.setTime(t); clip.root.updateMatrixWorld(true); }
    const face = q[7]!.setFromAxisAngle(this.up, Math.atan2(yaw.x, yaw.z)), set = (k: Key, dirFrame: THREE.Quaternion, share: number): void => {
      const f = this.frame.get(k); if (!f || !B[k]) return; const out = this.goal(k).copy(dirFrame).multiply(f), s = clip?.bones[k], rest = clip?.rest.get(k);
      if (share > 0 && s && rest) { const d = s.getWorldQuaternion(q[6]!).multiply(q[5]!.copy(rest).invert()); out.slerp(d.premultiply(face).multiply(this.rest.get(k)!), share); }
    };
    this.goals.clear(); const pel = turn(BONE.pelvis, q[0]!), tor = turn(BONE.torso, q[1]!), mid = q[2]!; set('hips', pel, w); set('spine', mid.slerpQuaternions(pel, tor, 0.45), w); set('spine1', mid.slerpQuaternions(pel, tor, 0.8), w); set('spine2', tor, w); const head = turn(BONE.head, q[3]!); set('neck', mid.slerpQuaternions(tor, head, 0.5), w); set('head', head, w * 0.6);
    for (let i = 0; i < 2; i++) { const e = boots.instanceMatrix.array, o = (gear + i) * 16; set(i ? 'footR' : 'footL', q[4]!.setFromRotationMatrix(this.m.makeBasis(v[0]!.set(e[o]!, e[o + 1]!, e[o + 2]!).normalize(), v[1]!.set(e[o + 4]!, e[o + 5]!, e[o + 6]!).normalize(), v[2]!.set(e[o + 8]!, e[o + 9]!, e[o + 10]!).normalize())), 0); }
    // Hips stand at the pose's hip joints. Then parents before children.
    const hips = B.hips!, H = pos(BONE.pelvis, v[3]!).addScaledVector(axis(BONE.pelvis, 1, v[0]!), -0.02), W = hips.scale.x; hips.position.copy(H); this.world.clear(); this.at.clear();
    for (const o of r.order) {
      const P = o === hips ? null : o.parent!, pq = P ? this.world.get(P)! : this.one, here = this.spot(o); if (P) here.copy(o.position).multiplyScalar(W).applyQuaternion(pq).add(this.at.get(P)!); else here.copy(H);
      for (let i = 0; i < 2; i++) { if (o === B[i ? 'thighR' : 'thighL']) this.reach(i ? 'thighR' : 'thighL', i ? 'shinR' : 'shinL', here, pos(BONE.shin + i, v[4]!), axis(BONE.shin + i, 1, v[5]!), SHIN, this.len.thigh, this.len.shin, axis(BONE.thigh + i, 2, v[6]!)); else if (o === B[i ? 'armR' : 'armL']) this.reach(i ? 'armR' : 'armL', i ? 'foreR' : 'foreL', here, pos(BONE.fore + i, v[4]!), axis(BONE.fore + i, 1, v[5]!), FORE, this.len.upper, this.len.fore, axis(BONE.upper + i, 2, v[6]!)); }
      const key = this.keyOf(r, o), g = key ? this.goals.get(key) : undefined, wq = this.turnOf(o); if (g) { wq.copy(g); o.quaternion.copy(pq).invert().multiply(g); } else wq.copy(pq).multiply(o.quaternion);
    }
    return true;
  }
  /** Contact correction: two bones of the character's own length end exactly at the ski binding or on the grip. */
  private reach(k1: Key, k2: Key, from: THREE.Vector3, joint: THREE.Vector3, dir2: THREE.Vector3, l2pose: number, l1: number, l2: number, front: THREE.Vector3): void {
    const v = this.v, end = v[7]!.copy(joint).addScaledVector(dir2, l2pose), d = v[8]!.subVectors(end, from), len = clamp(d.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999); d.normalize(); const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const pole = v[9]!.subVectors(joint, from); pole.addScaledVector(d, -pole.dot(d)); if (pole.lengthSq() < 1e-6) pole.copy(front).addScaledVector(d, -front.dot(d)); pole.normalize(); const knee = v[10]!.copy(from).addScaledVector(d, x).addScaledVector(pole, y), tip = v[11]!.copy(from).addScaledVector(d, len);
    for (const [k, y0] of [[k1, v[12]!.subVectors(knee, from)], [k2, v[13]!.subVectors(tip, knee)]] as const) { const cy = y0.normalize(), cx = v[0]!.crossVectors(cy, front).normalize(), cz = v[1]!.crossVectors(cx, cy); this.goal(k).setFromRotationMatrix(this.m.makeBasis(cx, cy, cz)).multiply(this.frame.get(k)!); }
  }
  // Small pools, so that posing allocates nothing once a character exists.
  private up = new THREE.Vector3(0, 1, 0); private one = new THREE.Quaternion(); private color = new THREE.Color(); private goals = new Map<Key, THREE.Quaternion>(); private goalPool = new Map<Key, THREE.Quaternion>(); private at = new Map<THREE.Object3D, THREE.Vector3>(); private keys = new WeakMap<THREE.Object3D, Key | 0>();
  private goal(k: Key): THREE.Quaternion { let g = this.goalPool.get(k); if (!g) { g = new THREE.Quaternion(); this.goalPool.set(k, g); } this.goals.set(k, g); return g; }
  private spot(o: THREE.Object3D): THREE.Vector3 { const p = (o.userData.at ??= new THREE.Vector3()) as THREE.Vector3; this.at.set(o, p); return p; }
  private turnOf(o: THREE.Object3D): THREE.Quaternion { const w = (o.userData.turn ??= new THREE.Quaternion()) as THREE.Quaternion; this.world.set(o, w); return w; }
  private keyOf(r: Rig, o: THREE.Object3D): Key | null { let k = this.keys.get(o); if (k === undefined) { k = ((Object.keys(r.bones) as Key[]).find((x) => r.bones[x] === o) ?? 0) as Key | 0; this.keys.set(o, k); } return k || null; }
}
