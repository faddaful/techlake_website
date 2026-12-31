function e(e,t,n){let r=e.createProgram();if(!r)return null;for(let[i,a]of[[e.VERTEX_SHADER,t],[e.FRAGMENT_SHADER,n]]){let t=e.createShader(i);if(!t)return null;e.shaderSource(t,a),e.compileShader(t),e.attachShader(r,t)}if(e.linkProgram(r),!e.getProgramParameter(r,e.LINK_STATUS))return null;let i=new Map,a=new Map;return{p:r,u:t=>(i.has(t)||i.set(t,e.getUniformLocation(r,t)),i.get(t)??null),a:t=>(a.has(t)||a.set(t,e.getAttribLocation(r,t)),a.get(t)??-1)}}var t=(e,t,n)=>(n=Math.min(1,Math.max(0,(n-e)/(t-e))),n*n*(3-2*n));function n(n){let{stage:r,canvas:i,mock:a,labels:o,small:s}=n,c=i.getContext(`webgl`,{antialias:!1,alpha:!1,powerPreference:`high-performance`});if(!c)return null;let l=c,u=e(l,`
attribute vec2 a;
varying vec2 v;
void main() { v = a; gl_Position = vec4(a, 0., 1.); }
`,`
precision highp float;
varying vec2 v;
uniform vec2 R;
uniform float T, h, F, tr, tx, ts, fl, grow;
uniform vec4 box;
uniform vec3 rp[6];
const float D = 7.;

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 q = p - a, d = b - a;
  return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.));
}

// a circuit line with a ring on top, like the logo
float trace(vec2 p, float x, float t, float j) {
  float d = seg(p, vec2(x, -.3), vec2(x, t * .5));
  d = min(d, seg(p, vec2(x, t * .5), vec2(x + j, t * .5 + abs(j))));
  d = min(d, seg(p, vec2(x + j, t * .5 + abs(j)), vec2(x + j, t - .13)));
  return min(d, abs(length(p - vec2(x + j, t)) - .13));
}

// things standing at the far plane
vec3 wall(vec2 q, float rf) {
  vec3 c = vec3(0.);
  if (tr > .01) {
    vec2 p = vec2((q.x - tx) / ts, q.y / ts);
    if (abs(p.x) < 3.2 && p.y < 4.6) {
      float g = grow;
      float d = trace(p, 0., 3.5 * g, 0.);
      d = min(d, trace(p, -.55, 2.7 * g, -.45 * g));
      d = min(d, trace(p, .55, 2.7 * g, .45 * g));
      d = min(d, trace(p, -1.1, 1.55 * g, -.75 * g));
      d = min(d, trace(p, 1.1, 1.55 * g, .75 * g));
      vec3 k = mix(vec3(.05, .5, .95), vec3(0., .95, .88), clamp(p.x * .3 + .5, 0., 1.));
      float m = tr * smoothstep(-.3, .1, q.y);
      c += k * (smoothstep(.055, .03, d) * 1.15 + .2 * exp(-d * 7.) + .1 * exp(-d * 2.2)) * m;
    }
  }
  if (fl * rf > .01) {
    vec2 e = abs(q - box.xy) - box.zw;
    float d = max(e.x, e.y);
    c += fl * vec3(.8, .92, .95) * (smoothstep(.5, -.6, d) * .5 * smoothstep(4.6, .2, q.y) + .05 * exp(-max(d, 0.) * 1.4));
  }
  return c;
}

float n1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return mix(fract(sin(i * 91.7) * 4375.5), fract(sin((i + 1.) * 91.7) * 4375.5), f);
}

// s is the view slope (x/z, y/z); the dark band at the bottom is the far treeline
vec3 sky(vec2 s) {
  float y = max(s.y, 0.);
  vec3 c = mix(vec3(.03, .2, .33), vec3(.008, .043, .094), smoothstep(0., .42, y));
  c += vec3(0., .22, .27) * exp(-y * 13.) * (.35 + .65 * exp(-pow((s.x - .16) * 1.6, 2.)));
  float t = .018 + .03 * n1(s.x * 9.) + .022 * n1(s.x * 31.) * n1(s.x * 4. + 3.) + .012 * n1(s.x * 95.);
  t *= smoothstep(.02, .5, abs(s.x - .1) + .12);
  return mix(c, vec3(.006, .05, .085), smoothstep(t + .003, t - .003, s.y));
}

void main() {
  float A = R.x / R.y;
  vec3 r = vec3(v.x * A * F, (v.y - h) * F, 1.);
  vec3 c;
  if (r.y >= 0.) {
    c = sky(r.xy);
    vec2 g = floor(gl_FragCoord.xy / 3.);
    float st = fract(sin(dot(g, vec2(12.9, 78.2))) * 43758.5);
    // copy sits over the sky and a star can land behind any letter, so its brightness
    // is capped: --text-lead stays near 5:1 on the cap wherever the star falls
    float tw = step(.9988, st) * .4 * smoothstep(.08, .4, r.y) * (.6 + .4 * sin(T + st * 9e3));
    c = min(c + tw, max(c, vec3(.26, .32, .4)));
    c += wall(vec2(r.x * D, 1. + r.y * D), 0.);
  } else {
    float z = 1. / -r.y;
    vec2 P = vec2(r.x * z, z);
    vec2 w = P;
    // fine waves fade with distance or they shimmer
    float f = 1. / (1. + z * z * .018);
    vec2 n = vec2(0.);
    n += vec2(.25, 1.) * cos(dot(w, vec2(.5, 1.9)) + T * .9) * .026;
    n += vec2(-.7, 1.) * cos(dot(w, vec2(-1.9, 2.6)) + T * 1.2) * .018;
    n += vec2(.9, .8) * cos(dot(w, vec2(4.3, 3.9)) - T * 1.5) * .014 * f;
    n += vec2(-.4, 1.) * cos(dot(w, vec2(-3.1, 8.7)) + T * 2.1) * .013 * f;
    n += vec2(.6, 1.) * cos(dot(w, vec2(7.9, 13.)) - T * 2.6) * .01 * f;
    for (int i = 0; i < 6; i++) {
      float a = T - rp[i].z;
      if (a < 5.) {
        vec2 q = P - rp[i].xy;
        float l = length(q), k = l - a * 1.5;
        n += q / (l + .05) * sin(k * 9.) * exp(-k * k * 3. - a * .9) * .13;
      }
    }
    vec3 N = normalize(vec3(-n.x, 1., -n.y)), I = normalize(r), O = reflect(I, N);
    O.y = abs(O.y) + .002;
    float fr = .06 + .94 * pow(1. - max(dot(-I, N), 0.), 4.);
    vec3 s = sky(O.xy / max(O.z, .08));
    if (z < D && O.z > 0.) {
      float t = (D - z) / O.z;
      s += wall(vec2(P.x + O.x * t, O.y * t), 1.) * (.5 + .4 * z / D);
    }
    c = mix(vec3(.004, .045, .085), s, clamp(fr + .12, 0., 1.));
    c = mix(c, sky(vec2(r.x, .02)), smoothstep(14., 60., z) * .6);
    if (z > D) c += wall(vec2(r.x * D, 1. + r.y * D), 0.);
  }
  c *= 1. - .22 * dot(v * .8, v * .8);
  gl_FragColor = vec4(pow(c, vec3(.94)), 1.);
}
`),d=e(l,`
attribute vec3 a;
attribute vec2 b, c;
attribute float s;
uniform vec2 R;
uniform float T, h, F, u, w, al, px;
varying vec3 k;

float e(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }

void main() {
  vec3 p = a;
  p.x += sin(T * .23 + s * 40.) * .22;
  p.y += sin(T * .5 + s * 70.) * .09;
  p.z += cos(T * .19 + s * 55.) * .2;
  vec2 A = vec2(p.x / (p.z * F * R.x / R.y), h + (p.y - 1.) / (p.z * F));
  // s staggers each point so they don't all leave the water at once
  float d = s * .4;
  float ey = e((u - d) / .5), ex = e((u - d - .12) / .48);
  vec2 B = b + vec2(sin(T * .8 + s * 60.), cos(T * .7 + s * 90.)) * .006 * (1. - w);
  vec2 q = vec2(mix(A.x, B.x, ex), mix(A.y, B.y, ey));
  float g = e((w - s * .45) / .55);
  q = mix(q, c, g);
  gl_Position = vec4(q, 0., 1.);
  float near = clamp(5. / p.z, .5, 2.6);
  gl_PointSize = px * mix(near * 2.1, mix(2.6, 1.9, g), ey);
  float tw = .55 + .45 * sin(T * 1.3 + s * 200.);
  k = mix(vec3(0., .42, .55) * tw * .9, mix(vec3(.1, .55, .95), vec3(0., .9, .85), fract(s * 7.)), ey) * al;
}
`,`
precision mediump float;
varying vec3 k;
void main() {
  float d = length(gl_PointCoord - .5);
  gl_FragColor = vec4(k * smoothstep(.5, .12, d), 1.);
}
`);if(!u||!d)return null;let f=u,p=d,m=s?3600:8e3,h=new Float32Array(m*3),g=new Float32Array(m*2),_=new Float32Array(m*2),v=new Float32Array(m);for(let e=0;e<m;e++){let t=1.6+Math.random()**1.3*11;h[e*3]=(Math.random()*2-1)*(1.2+t*(s?.5:1.15)),h[e*3+1]=-.08-Math.random()*1.1,h[e*3+2]=t,v[e]=Math.random()}let y=e=>{let t=l.createBuffer();return l.bindBuffer(l.ARRAY_BUFFER,t),l.bufferData(l.ARRAY_BUFFER,e,l.STATIC_DRAW),t},b=y(new Float32Array([-1,-1,3,-1,-1,3])),x=y(h),ee=y(v),te=y(g),S=y(_),C=.62,w=Math.min(devicePixelRatio||1,2),T=s?Math.min(w,1.25):Math.min(w,1.5),E=.7,D=1,O=1,k=[0,0,0,0],A=0,j=0,ne=0,re=1,M=0,N=performance.now(),P=new Float32Array(18).fill(-99),ie=0,F=0,I=e=>e/D*2-1,L=e=>1-e/O*2,R=()=>j+(A-j)*t(.08,.3,M);function z(){D=r.clientWidth,O=r.clientHeight,i.width=Math.round(D*T),i.height=Math.round(O*T),l.viewport(0,0,i.width,i.height);let e=a.style.getPropertyValue(`--e`);a.style.setProperty(`--e`,`0`);let t=r.getBoundingClientRect(),n=a.getBoundingClientRect(),s=D<761&&O>520,c=D/O,u=n.left-t.left,d=n.top-t.top;k=[u,d,n.width,n.height],j=s?-.42:-.3,A=L(d+n.height)-.05+1/(C*7),ne=(s?0:.5)*c*C*7,re=s?Math.min(O<700?.46:.62,c*C*7/2.5):Math.min(1.12,c*.6);let f=[...a.querySelectorAll(`[data-w]`)].map(e=>e.getBoundingClientRect()).filter(e=>e.width&&e.top<n.bottom&&e.bottom<=n.bottom+2),p=a.querySelector(`[data-o]`)?.getBoundingClientRect(),h=f.map(e=>(e.width+e.height)*2),v=p?p.width/2*.85:0;p&&h.push(v*6.28*2);let y=h.reduce((e,t)=>e+t,0)||1,b=[[.2,.33],[.53,.62],[.82,.27]],x=Math.min(n.width*.15,n.height*.25);for(let e=0;e<m;e++){let r=e%3,i=Math.random()**.8*x*(e%11?1:1.5),a=Math.random()*6.283;g[e*2]=I(u+b[r][0]*n.width+Math.cos(a)*i),g[e*2+1]=L(d+b[r][1]*n.height+Math.sin(a)*i);let o=Math.random()*y,s=0;for(;o>h[s]&&s<h.length-1;)o-=h[s++];let c,l;if(s===f.length&&p){let e=Math.random()*6.283;c=p.left+p.width/2+Math.cos(e)*v,l=p.top+p.height/2+Math.sin(e)*v}else{let e=f[s];o<e.width?(c=e.left+o,l=e.top):(o-=e.width)<e.height?(c=e.right,l=e.top+o):(o-=e.height)<e.width?(c=e.left+o,l=e.bottom):(c=e.left,l=e.top+o-e.width)}_[e*2]=I(c-t.left+Math.random()-.5),_[e*2+1]=L(l-t.top+Math.random()-.5)}o.forEach((e,t)=>{b[t]&&(e.style.left=`${u+b[t][0]*n.width}px`,e.style.top=`${d+b[t][1]*n.height+x+8}px`)}),l.bindBuffer(l.ARRAY_BUFFER,te),l.bufferData(l.ARRAY_BUFFER,g,l.STATIC_DRAW),l.bindBuffer(l.ARRAY_BUFFER,S),l.bufferData(l.ARRAY_BUFFER,_,l.STATIC_DRAW),a.style.setProperty(`--e`,e||`0`)}let B=e=>{let t=performance.now();if(t-F<130)return;let n=r.getBoundingClientRect(),i=(L(e.clientY-n.top)-R())*C;if(i>-.03)return;F=t;let a=-1/i,o=ie++%6*3;P[o]=I(e.clientX-n.left)*(D/O)*C*a,P[o+1]=a,P[o+2]=(t-N)/1e3};r.addEventListener(`pointermove`,B,{passive:!0}),r.addEventListener(`pointerdown`,B,{passive:!0});let V=(e,t,n,r)=>{let i=e.a(t);return i<0||(l.bindBuffer(l.ARRAY_BUFFER,n),l.enableVertexAttribArray(i),l.vertexAttribPointer(i,r,l.FLOAT,!1,0,0)),i},H=0,U=!1,W=!0,G=!1,K=0,q=0,J=0,Y=0;function X(e){if(!U)return;H=requestAnimationFrame(X);let r=Math.max(0,e-J);J=e;let i=performance.now(),a=i-Y;Y=i,q=a>=400?q+1:0;let o=q>1?10:+(r>45&&r<400);if(o&&e-N>2500){if(K+=o,K>50){if(K=0,T>E)T=q>1?E:T*.8,z();else{le(`slow`);return}}}else K=Math.max(0,K-1);M=n.progress(r);let s=Math.max(0,e-N)/1e3,c=R(),u=D/O,d=t(.52,.58,M),h=t(.75,.83,M),g=t(.06,.25,M)*1.02;l.disable(l.BLEND),l.useProgram(f.p),V(f,`a`,b,2);let _=f.u;l.uniform2f(_(`R`),D,O),l.uniform1f(_(`T`),s),l.uniform1f(_(`h`),c),l.uniform1f(_(`F`),C),l.uniform1f(_(`tr`),1-t(.06,.16,M)),l.uniform1f(_(`tx`),ne),l.uniform1f(_(`ts`),re),l.uniform1f(_(`fl`),d*(1-h*.45)),l.uniform1f(_(`grow`),1-Math.exp(-s*1.7)*(1-t(0,2.4,s))),l.uniform4f(_(`box`),(e=>I(e)*u*C*7)(k[0]+k[2]/2),(e=>1+(L(e)-c)*C*7)(k[1]+k[3]/2),k[2]/D*u*C*7,k[3]/O*C*7),l.uniform3fv(_(`rp`),P),l.drawArrays(l.TRIANGLES,0,3);let v=1-t(.52,.57,M);if(v>.01){l.enable(l.BLEND),l.blendFunc(l.ONE,l.ONE),l.useProgram(p.p),V(p,`a`,x,3);let e=V(p,`b`,te,2),n=V(p,`c`,S,2),r=V(p,`s`,ee,1),i=p.u;l.uniform2f(i(`R`),D,O),l.uniform1f(i(`T`),s),l.uniform1f(i(`h`),c),l.uniform1f(i(`F`),C),l.uniform1f(i(`u`),g),l.uniform1f(i(`w`),t(.3,.43,M)),l.uniform1f(i(`al`),v),l.uniform1f(i(`px`),T),l.drawArrays(l.POINTS,0,m);for(let t of[e,n,r])t>=0&&l.disableVertexAttribArray(t)}}let Z=()=>{G||U||!W||document.hidden||(U=!0,J=Y=performance.now(),q=0,H=requestAnimationFrame(X))},Q=()=>{U=!1,cancelAnimationFrame(H)},ae=new IntersectionObserver(e=>{W=e[e.length-1].isIntersecting,W?Z():Q()});ae.observe(r);let oe=()=>{document.hidden?Q():Z()};document.addEventListener(`visibilitychange`,oe);let se=new ResizeObserver(()=>{(r.clientWidth!==D||Math.abs(r.clientHeight-O)>1)&&z()});se.observe(r);function ce(){G||(G=!0,Q(),ae.disconnect(),se.disconnect(),document.removeEventListener(`visibilitychange`,oe),r.removeEventListener(`pointermove`,B),r.removeEventListener(`pointerdown`,B),i.removeEventListener(`webglcontextlost`,$))}function le(e){ce(),n.fail(e),e!==`lost`&&l.getExtension(`WEBGL_lose_context`)?.loseContext()}let $=()=>le(`lost`);return i.addEventListener(`webglcontextlost`,$),z(),document.fonts?.ready.then(()=>{G||z()}),Z(),{layout:z,stop:ce}}export{n as startLake};