import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Compact screen-space ambient occlusion for the High preset. Reads the depth of the scene pass. */
export class AoPass extends ShaderPass {
  constructor(private cam: THREE.PerspectiveCamera) {
    super({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, inv: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() }, amount: { value: 0.75 } },
      vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse,tDepth; uniform mat4 inv,proj; uniform float amount;
        vec3 at(vec2 q){ vec4 c=inv*vec4(q*2.-1.,texture2D(tDepth,q).x*2.-1.,1.); return c.xyz/c.w; }
        void main(){ vec4 col=texture2D(tDiffuse,u); vec3 p=at(u); float z=-p.z; if(z>90.||amount<.01){ gl_FragColor=col; return; }
          vec3 n=normalize(cross(dFdx(p),dFdy(p))); float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); float occ=0.; const float R=.55;
          for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float a=(f*5.+noise)*6.2832; vec3 q=p+vec3(cos(a),sin(a),0.)*R*sqrt(f); vec4 s=proj*vec4(q,1.); vec2 uv2=s.xy/s.w*.5+.5; vec3 d=at(uv2)-p; float l=length(d)+1e-4; occ+=max(0.,dot(n,d)/l-.12)*(1.-smoothstep(R*.6,R*2.,l)); }
          float ao=1.-amount*clamp(occ/14.*2.1,0.,.8)*(1.-smoothstep(45.,90.,z)); gl_FragColor=vec4(col.rgb*mix(vec3(.55,.68,1.)*ao,vec3(ao),ao),col.a); }`,
    });
  }
  override render(r: THREE.WebGLRenderer, w: THREE.WebGLRenderTarget, rd: THREE.WebGLRenderTarget, dt: number, mask: boolean): void {
    this.uniforms.tDepth!.value = rd.depthTexture; (this.uniforms.inv!.value as THREE.Matrix4).copy(this.cam.projectionMatrixInverse); (this.uniforms.proj!.value as THREE.Matrix4).copy(this.cam.projectionMatrix);
    this.uniforms.amount!.value = this.cam.fov < 20 ? 0 : 0.75;
    super.render(r, w, rd, dt, mask);
  }
}
