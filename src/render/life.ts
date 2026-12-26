import * as THREE from 'three';
import type { Race } from '../sim/race';
import type { CoursePoint } from '../sim/course';
import type { Lighting } from './look';
import { box, merge, paint } from './geo';

/** Things that move by themselves: camera drone, ravens and smoke from the cabins. */
export class Life {
  readonly group = new THREE.Group();
  private time = { value: 0 }; private birds: THREE.Mesh; private birdMat: THREE.ShaderMaterial; private smokeMat: THREE.ShaderMaterial; private smoke: THREE.Points;
  private drone = new THREE.Group(); private at = new THREE.Vector3(0, 14, 8); private want = new THREE.Vector3(); private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }; private rotors: THREE.Mesh; private flying = true;

  constructor(chimneys: [number, number, number][]) {
    const body: THREE.BufferGeometry[] = [paint(new THREE.SphereGeometry(0.17, 12, 8).scale(1, 0.5, 1.5), '#2b323c'), paint(new THREE.SphereGeometry(0.08, 10, 8).translate(0, -0.13, 0.12), '#0c0f13'), paint(box(0.03, 0.03, 0.03, 0, 0.02, 0.27), '#ff3b1f')], discs: THREE.BufferGeometry[] = [];
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { body.push(paint(box(0.05, 0.035, 0.5).rotateY(Math.atan2(x, z)).translate(x * 0.19, 0.02, z * 0.19), '#39424e'), paint(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 8).translate(x * 0.38, 0.06, z * 0.38), '#1a1f27')); discs.push(new THREE.CircleGeometry(0.25, 20).rotateX(-Math.PI / 2).translate(x * 0.38, 0.12, z * 0.38)); }
    const b = new THREE.Mesh(merge(body), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })); b.castShadow = true;
    this.rotors = new THREE.Mesh(merge(discs), new THREE.MeshBasicMaterial({ color: '#aeb8c6', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })); this.drone.add(b, this.rotors);
    // Each bird is a body and two wings that beat in the shader.
    const pos: number[] = [], id: number[] = []; const N = 18;
    for (let i = 0; i < N; i++) for (const t of [[0, 0, 0.26, 0.05, 0, -0.1, -0.05, 0, -0.1], [0, 0, 0.12, 0.5, 0, -0.02, 0, 0, -0.1], [0, 0, 0.12, 0, 0, -0.1, -0.5, 0, -0.02], [0.5, 0, -0.02, 0.28, 0, -0.12, 0, 0, -0.1], [-0.5, 0, -0.02, 0, 0, -0.1, -0.28, 0, -0.12], [0, 0, -0.08, 0.07, 0, -0.27, -0.07, 0, -0.27]]) { pos.push(...t); id.push(i, i, i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('id', new THREE.Float32BufferAttribute(id, 1));
    this.birdMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: this.time, fog: { value: new THREE.Color() } },
      vertexShader: `attribute float id; uniform float t; varying float f; void main(){ float r=fract(sin(id*91.7)*4375.5), q=fract(r*57.3), g=step(9.5,id); vec2 c=mix(vec2(70.,60.),vec2(-95.,95.),g); float R=16.+r*26., a=t*(.16+.05*q)*(g>.5?-1.:1.)+id*.7; vec3 w=vec3(c.x+cos(a)*R,31.+q*13.+sin(t*.4+id)*2.,c.y+sin(a)*R); float s=g>.5?1.:-1.; float h=a+(s>0.?3.1416:0.);
        float glide=smoothstep(-.2,.5,sin(t*.7+id*2.1)); float flap=sin(t*(8.+q*3.)+id*3.)*(1.-glide*.85); vec3 p=position; p.y+=abs(p.x)*(flap*.9+.18); p*=1.5; float cs=cos(h),sn=sin(h); p=vec3(p.x*cs-p.z*sn,p.y,p.x*sn+p.z*cs); vec4 v=viewMatrix*vec4(w+p,1.); f=1.-exp(-length(v.xyz)*.004); gl_Position=projectionMatrix*v; }`,
      fragmentShader: 'uniform vec3 fog; varying float f; void main(){ gl_FragColor=vec4(mix(vec3(.02,.022,.03),fog,f),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.birds = new THREE.Mesh(g, this.birdMat); this.birds.frustumCulled = false;
    const sp: number[] = [], sd: number[] = [], P = 16; chimneys.forEach((c, i) => { for (let k = 0; k < P; k++) { sp.push(...c); sd.push((k + (i * 0.37) % 1) / P, i); } });
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('d', new THREE.Float32BufferAttribute(sd, 2));
    this.smokeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: this.time, wind: { value: 0 }, h: { value: 900 }, col: { value: new THREE.Color() } },
      vertexShader: 'attribute vec2 d; uniform float t,wind,h; varying float a; void main(){ float k=fract(d.x+t*.075); vec3 p=position; p.y+=k*6.5; p.x+=wind*k*k*3.+sin(k*5.+d.y*2.+t*.4)*.35*k; p.z+=cos(k*4.+d.y+t*.3)*.3*k; vec4 v=modelViewMatrix*vec4(p,1.); a=smoothstep(0.,.08,k)*pow(1.-k,1.6)*.34; gl_Position=projectionMatrix*v; gl_PointSize=min(220.,(.45+k*2.6)*h*projectionMatrix[1][1]*.5/-v.z); }',
      fragmentShader: 'uniform vec3 col; varying float a; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(col,a*smoothstep(1.,.1,r));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.smoke = new THREE.Points(sg, this.smokeMat); this.smoke.frustumCulled = false; this.smoke.renderOrder = 3; this.group.add(this.drone, this.birds, this.smoke);
  }
  setLight(L: Lighting): void { this.birds.visible = L.birds; this.flying = L.snow[2] < 3; this.drone.visible = this.flying; (this.birdMat.uniforms.fog!.value as THREE.Color).set(L.fog); (this.smokeMat.uniforms.col!.value as THREE.Color).set(L.mountainLit).multiplyScalar(0.55 + L.sun * 0.06).lerp(new THREE.Color(L.fog), 0.35); }
  update(dt: number, race: Race, wind: number, height: number, cut: boolean): void {
    this.time.value += dt; this.smokeMat.uniforms.wind!.value = wind; this.smokeMat.uniforms.h!.value = height; if (!this.flying) return;
    // The drone films the skier from ahead, and waits over the finish while they shoot.
    const a = race.player, t = this.time.value, p = this.p; if (a && (a.phase === 'ski' || a.phase === 'approach' || a.phase === 'leave')) { race.course.point(a.s + 30, -7.5, p); this.want.set(p.x, p.y + 7.2, p.z); } else this.want.set(-14, 13, 15);
    this.want.y += Math.sin(t * 0.9) * 0.4; if (cut) this.at.copy(this.want); const vx = this.want.x - this.at.x, vz = this.want.z - this.at.z, k = 1 - Math.exp(-dt * 1.1); this.at.lerp(this.want, k);
    this.drone.position.copy(this.at); this.drone.rotation.set(Math.min(0.35, Math.hypot(vx, vz) * 0.02), a ? Math.atan2(vx, vz) + Math.PI : t * 0.2, 0, 'YXZ'); this.rotors.rotation.y = 0; (this.rotors.material as THREE.MeshBasicMaterial).opacity = 0.22 + 0.08 * Math.sin(t * 90);
  }
}
