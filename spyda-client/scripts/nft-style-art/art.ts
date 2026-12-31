/**
 * The NFT Maker's sample character in each art style. Used by record.html only:
 * the app plays the recordings in public/nft-styles. Two passes: the first builds and lights the
 * character, the second makes it ink, paint or pixels.
 */

export type DrawnStyle = 'Sculpture' | 'Illustration' | 'Fine art' | 'Pixel art'
export type Pose = { turn?: number; look?: number }
export const DRAWN_STYLES: readonly DrawnStyle[] = ['Sculpture', 'Illustration', 'Fine art', 'Pixel art']

const VERTEX = `#version 300 es
void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }`

const SCENE = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT; uniform int uMode; uniform float uTurn; uniform int uLook;
out vec4 o;
// Every movement repeats after six seconds, so a recording loops without a seam.
const float W=6.2831853/6.;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float ball(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/max(length(p/(r*r)),1e-3);}
float ring(vec3 p,float r,float t){return length(vec2(length(p.xz)-r,p.y))-t;}
vec3 headSpace(vec3 p){
  p.y-=.04*sin(uT*2.*W);
  p-=vec3(0.,-.5,0.);
  p.xy*=rot(.09*sin(uT*W+uTurn));
  p.yz*=rot(.1*sin(uT*2.*W+.7)-.04);
  p.xz*=rot(.55*sin(uT*W)+uTurn);
  return p-vec3(0.,.56,0.);
}
vec2 near(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  // 1 hoodie, 2 fur, 3 pale fur, 4 cords, 5 gold, 6 nose, 7 eyes, 8 headphones, 9 cushions
  vec3 b=p; b.xz*=rot(.12*sin(uT*W)+uTurn*.4);
  float hoodie=ball(b-vec3(0.,-1.32,0.),vec3(.98,.72,.6));
  hoodie=smin(hoodie,ring((b-vec3(0.,-.68,-.06)),.42,.17),.16);
  vec2 d=vec2(hoodie,1.);
  vec3 c=b-vec3(0.,-.8,.16); c.yz*=rot(-.5);
  d=near(d,vec2(ring(c,.5,.045),5.));
  d=near(d,vec2(length(b-vec3(0.,-1.02,.62))-.11,5.));
  vec3 q=headSpace(p), m=vec3(abs(q.x),q.y,q.z);
  float head=ball(q,vec3(.74,.62,.62));
  head=smin(head,ball(m-vec3(.34,-.22,.2),vec3(.34,.27,.34)),.18);
  vec3 e=m-vec3(.47,.55,.0); e.xy*=rot(.42+.06*sin(uT*3.*W)*step(0.,q.x));
  float ear=max(ball(e,vec3(.24,.42,.15)),-e.y-.3);
  head=smin(head,ear,.1);
  d=near(d,vec2(head,2.));
  d=near(d,vec2(ball(e-vec3(0.,.02,.09),vec3(.135,.27,.09)),3.));
  d=near(d,vec2(smin(ball(m-vec3(.12,-.24,.55),vec3(.19,.15,.16)),ball(q-vec3(0.,-.36,.48),vec3(.16,.1,.14)),.06),3.));
  d=near(d,vec2(ball(q-vec3(0.,-.13,.7),vec3(.085,.06,.06)),6.));
  d=near(d,vec2(ball(m-vec3(.28,.06,.5),vec3(.165,.185,.12)),7.));
  vec3 h=q-vec3(0.,.02,-.04);
  float band=max(length(vec2(length(h.xy)-.83,h.z))-.06,-h.y);
  d=near(d,vec2(band,8.));
  vec3 u=m-vec3(.78,.0,-.02);
  float cup=max(length(u.yz)-.25,abs(u.x-.04)-.085)-.035;
  d=near(d,vec2(cup,8.));
  d=near(d,vec2(max(length(u.yz)-.24,abs(u.x+.1)-.05)-.03,9.));
  return d;
}
vec3 normalAt(vec3 p){vec2 e=vec2(.004,-.004);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
float shade(vec3 p,vec3 l){float s=1.,t=.06;for(int i=0;i<12;i++){float d=map(p+l*t).x;s=min(s,9.*d/t);t+=clamp(d,.05,.25);if(s<.01||t>2.2)break;}return clamp(s,0.,1.);}
vec3 coat(){return uLook==1?vec3(1.,.42,.2):uLook==2?vec3(.12,.66,.58):vec3(.98,.76,.2);}
vec3 colourOf(float id,vec3 q){
  if(id<1.5)return coat();
  if(id<2.5)return vec3(.36,.24,.72);
  if(id<3.5)return vec3(.93,.72,.86);
  if(id<5.5)return vec3(1.,.72,.25);
  if(id<6.5)return vec3(.16,.08,.2);
  if(id<7.5){
    vec2 a=vec2(abs(q.x)-.27,q.y-.06);
    float blink=smoothstep(.965,.985,sin(uT*W+.6));
    if(a.y>.2-.42*blink)return vec3(.3,.19,.62);
    vec2 g=vec2(q.x-sign(q.x)*.27-.02*sin(uT*W),a.y);
    if(length(g-vec2(-.035,.055))<.032)return vec3(1.);
    if(length(g*vec2(1.5,1.))<.088)return vec3(.05,.03,.1);
    return length(g)<.132?vec3(.25,.98,.78):vec3(1.);
  }
  if(id<8.5)return vec3(.95,.95,.98);
  return vec3(.15,.14,.2);
}
vec3 backdrop(vec2 v){
  float r=length(v-vec2(0.,.05));
  if(uMode==0){vec3 c=uLook==1?vec3(.45,.72,.86):uLook==2?vec3(.96,.72,.5):vec3(.96,.66,.62);return mix(c*1.12,c*.62,smoothstep(.2,1.9,r))-.1*smoothstep(-.45,-.8,v.y);}
  if(uMode==1){
    float a=atan(v.y+.15,v.x)+uT*W*2./9.;
    vec3 x=uLook==1?vec3(.1,.45,.95):uLook==2?vec3(1.,.36,.42):vec3(.05,.72,.75);
    vec3 c=mix(x,x*.62+vec3(.02,.0,.12),step(0.,sin(a*9.)));
    return r<.62?mix(c,vec3(1.,.95,.8),.9):c;
  }
  if(uMode==2){
    float n=noise(v*2.6+.35*vec2(cos(uT*W),sin(uT*W)))*.6+noise(v*6.+.3*vec2(sin(uT*W),cos(uT*W)))*.4;
    vec3 c=mix(vec3(.1,.17,.27),vec3(.77,.42,.17),smoothstep(.25,.75,n+.25-r*.35));
    return mix(c,vec3(.95,.76,.42),smoothstep(.55,.0,length(v-vec2(.55,.45)))*.8);
  }
  vec3 c=mix(vec3(.95,.35,.5),vec3(.14,.09,.33),smoothstep(-.45,.55,v.y));
  if(length(v-vec2(.5,.35))<.27)c=vec3(1.,.82,.45);
  float col=mod(floor(v.x*7.+uT),6.);
  float top=-.38+.42*hash(vec2(col,3.));
  if(v.y<top){c=vec3(.1,.07,.22);vec2 w=fract(vec2(v.x*7.+uT,v.y*9.)*vec2(2.,1.));vec2 k=floor(vec2(mod(v.x*7.+uT,6.),v.y*9.)*vec2(2.,1.));if(hash(k)>.55&&w.x>.3&&w.y>.4)c=vec3(.98,.8,.35);}
  else if(hash(floor(v*26.))>.985)c=vec3(1.);
  return c;
}
void main(){
  vec2 v=(gl_FragCoord.xy*2.-uRes)/uRes.y;
  vec3 ro=vec3(0.,-.08,5.2),rd=normalize(vec3(v*1.29,-5.2));
  vec3 col=backdrop(v); float id=0.,t=4.;
  // Only rays near the character are followed.
  float bb=dot(ro-vec3(0.,-.25,0.),rd),cc=dot(ro-vec3(0.,-.25,0.),ro-vec3(0.,-.25,0.))-3.4;
  if(bb*bb-cc>0.){
    t=-bb-sqrt(bb*bb-cc);
    for(int i=0;i<56;i++){vec2 h=map(ro+rd*t);if(h.x<.003){id=h.y;break;}t+=h.x*.9;if(t>7.4)break;}
  }
  if(id>.5){
    vec3 p=ro+rd*t,n=normalAt(p),q=headSpace(p),base=colourOf(id,q);
    vec3 key=normalize(vec3(-.6,.8,.75)),rim=normalize(vec3(.8,.35,-.55));
    float dif=max(dot(n,key),0.),edge=pow(1.-max(dot(n,-rd),0.),3.);
    float spec=max(dot(reflect(rd,n),key),0.);
    if(uMode==0){
      float sh=dif>0.?shade(p,key):0.,ao=clamp(map(p+n*.14).x/.14,0.,1.)*.55+.45;
      vec3 r=reflect(rd,n);
      float gloss=id>4.5?1.:.55;
      float box=smoothstep(.72,.86,dot(r,normalize(vec3(-.55,.62,.6))))*.55+smoothstep(.93,.96,dot(r,normalize(vec3(.75,.35,.5))))*.35;
      vec3 b=base*base;
      col=b*(dif*sh*vec3(1.5,1.38,1.25)+ao*(.34+.22*n.y)*vec3(.95,.9,1.15))+b*.12*ao;
      col+=box*gloss*ao+edge*vec3(.9,.75,.85)*.38*ao+max(dot(n,rim),0.)*.35*b;
      if(id>4.5&&id<5.5)col+=vec3(1.,.7,.3)*pow(spec,8.)*.8+.12;
      col=sqrt(clamp(col/(1.+col*.22),0.,1.));
    } else if(uMode==1){
      float sh=dif>.02?step(.35,shade(p,key)):0.;
      float band=dif*sh>.42?1.:dif*sh>.1?.8:.56;
      col=mix(base*vec3(.72,.62,1.05),base*1.08,(band-.56)/.44)*mix(.82,1.,band);
      if(id!=7.)col+=step(.965,spec)*.7;
      col+=step(.5,max(dot(n,rim),0.))*vec3(.35,.3,.4)*(id==7.?0.:1.);
    } else if(uMode==2){
      col=base*(dif*vec3(1.35,1.05,.72)+vec3(.3,.34,.5)*(.75+.4*n.y))+max(dot(n,rim),0.)*vec3(.95,.5,.22)*.75+pow(spec,14.)*.4;
      if(id==7.)col=base*.95;
      col=mix(col,vec3(dot(col,vec3(.3,.59,.11))),.12);
    } else {
      col=base*(.42+.8*dif)+max(dot(n,rim),0.)*vec3(.6,.25,.45)*.8;
      if(id==7.)col=base;
    }
  }
  o=vec4(clamp(col,0.,1.),id/10.);
}`

const FINISH = `#version 300 es
precision highp float;
uniform sampler2D uPic; uniform vec2 uRes; uniform int uMode;
out vec4 o;
vec2 hash2(vec2 p){vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));a+=dot(a,a.yzx+33.33);return fract((a.xx+a.yz)*a.zy);}
float hash(vec2 p){return hash2(p).x;}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
vec4 at(vec2 p){return texture(uPic,p/uRes);}
float idAt(vec2 p){return floor(at(p).a*10.+.5);}
void main(){
  vec2 p=gl_FragCoord.xy; vec4 c=at(p); vec3 col=c.rgb;
  if(uMode==1){
    float w=uRes.y/150.,e=0.,m=idAt(p);
    for(int i=0;i<8;i++){float a=float(i)*.7854;if(idAt(p+vec2(cos(a),sin(a))*w)!=m)e+=1.;}
    col=mix(col,vec3(.07,.04,.13),smoothstep(.5,2.5,e));
  } else if(uMode==2){
    // Strokes from broad to fine, each one colour, with bristles.
    for(int k=0;k<3;k++){
      float s=uRes.y/(k==0?13.:k==1?26.:54.);
      vec2 g=floor(p/s);
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        vec2 cell=g+vec2(x,y),r=hash2(cell+float(k)*17.),mid=(cell+r)*s;
        float ang=noise(mid/uRes.y*3.5+float(k))*5.+(r.x-.5)*.9;
        vec2 d=p-mid; d=vec2(cos(ang)*d.x+sin(ang)*d.y,-sin(ang)*d.x+cos(ang)*d.y)/s;
        float bristle=hash(vec2(floor(d.y*11.),cell.x*7.+cell.y));
        float mask=smoothstep(1.05,.8,abs(d.x)+bristle*.25)*smoothstep(.46,.34,abs(d.y));
        vec4 pick=at(mid);
        if(k==2)mask*=step(.5,pick.a*10.);
        col=mix(col,pick.rgb*(.88+.24*bristle)+(r.y-.5)*.07,mask*.94);
      }
    }
    vec2 v=p/uRes-.5;
    col*=.94+.08*sin(p.x*2.1)*sin(p.y*2.1); col*=1.-dot(v,v)*.5;
  } else if(uMode==3){
    float m=idAt(p),e=0.;
    if(m<.5){e=max(max(idAt(p+vec2(1,0)),idAt(p-vec2(1,0))),max(idAt(p+vec2(0,1)),idAt(p-vec2(0,1))));if(e>.5)col=vec3(.07,.04,.15);}
    ivec2 b=ivec2(p)&1;
    float dither=(float(b.x*2+b.y*3-4*b.x*b.y)/4.-.375)*(m<.5?.12:.3);
    if(e<.5&&m!=7.)col=floor(col*4.+.5+dither)/4.;
  }
  o=vec4(col,1.);
}`

/** Draws the character in one style. Every picture shares this one canvas. */
export class StyleArtist {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext
  private programs: WebGLProgram[]
  private places = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()
  private texture: WebGLTexture
  private buffer: WebGLFramebuffer
  private parallel: { COMPLETION_STATUS_KHR: number } | null
  private checked = false
  lost = false

  constructor() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('WebGL2 is not available.')
    this.gl = gl
    this.canvas.addEventListener('webglcontextlost', () => { this.lost = true }, { once: true })
    this.parallel = gl.getExtension('KHR_parallel_shader_compile')
    this.programs = [SCENE, FINISH].map(source => {
      const program = gl.createProgram()!
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader); gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      return program
    })
    this.texture = gl.createTexture()!
    this.buffer = gl.createFramebuffer()!
    gl.bindVertexArray(gl.createVertexArray())
  }

  /** False while the browser still prepares the shaders in the background. */
  ready() {
    if (this.checked) return true
    const { gl, parallel } = this
    if (parallel && !this.programs.every(program => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) return false
    for (const program of this.programs) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('A style preview could not be prepared. ' + (gl.getProgramInfoLog(program) ?? ''))
    }
    return this.checked = true
  }

  private place(program: WebGLProgram, name: string) {
    let known = this.places.get(program)
    if (!known) this.places.set(program, known = new Map())
    if (!known.has(name)) known.set(name, this.gl.getUniformLocation(program, name))
    return known.get(name)!
  }

  /** Returns the canvas, sized for this style: pixel art is drawn tiny, to be enlarged without smoothing. */
  draw(style: DrawnStyle, seconds: number, width: number, height: number, { turn = 0, look = 0 }: Pose = {}) {
    const { gl } = this
    const mode = DRAWN_STYLES.indexOf(style), pixels = mode === 3
    const h = pixels ? 56 : height, w = Math.round(pixels ? 56 * width / height : width)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST)
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0)
    }
    gl.viewport(0, 0, w, h)
    this.programs.forEach((program, pass) => {
      gl.useProgram(program)
      gl.bindFramebuffer(gl.FRAMEBUFFER, pass ? null : this.buffer)
      gl.uniform2f(this.place(program, 'uRes'), w, h)
      gl.uniform1i(this.place(program, 'uMode'), mode)
      if (!pass) {
        // Pixel art moves frame by frame, like a sprite.
        gl.uniform1f(this.place(program, 'uT'), pixels ? Math.floor(seconds * 10) / 10 : seconds)
        gl.uniform1f(this.place(program, 'uTurn'), turn)
        gl.uniform1i(this.place(program, 'uLook'), look)
      } else gl.uniform1i(this.place(program, 'uPic'), 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    })
    return this.canvas
  }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
