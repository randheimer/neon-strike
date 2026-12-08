import {defaultGameplay,getGameplaySettings,sensitivity as normalizeSensitivity,setGameplaySettings} from './gameplay-settings';
// Compatibility types for the dynamic, imported single-file browser game.
// The shared catalog and real-time networking have their own strict types.
type LegacyValue = any;
type LegacyXYZ = [number, number, number];
type LegacyPlayer = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  [property: string]: LegacyValue;
};
type LegacyDOM = Omit<
  HTMLElement,
  "style" | "textContent" | "onclick" | "onchange"
> & {
  style: CSSStyleDeclaration & Record<string, LegacyValue>;
  textContent: string | number | null;
  onclick: ((event: MouseEvent & { target: HTMLElement }) => void) | null;
  onchange:
    | ((
        event: Event & { target: HTMLInputElement & HTMLSelectElement },
      ) => void)
    | null;
  width: number;
  height: number;
  value: string;
  checked: boolean;
  disabled: boolean;
  getContext: HTMLCanvasElement["getContext"];
};
import {
  maps,
  weapons,
  types,
  bossType,
  guardType,
  weaponDamage,
  mapGeometry,
  ISLAND_SIZE,
  TILE,
  towns,
  terrain,
  biome,
  tileHeights,
} from "../shared/catalog";
import { gameKey, mountKeys } from "./keys";
import { weaponVisuals, visualPalette } from "./weapon-visuals";
import { characterWGSL, makeCharacterRenderer } from "./character-mesh";
import { characterHit, onlineActorHeight } from "../shared/character-hitbox";
import { Online } from "./online";
import { LocalMotionHistory, PoseBuffer, SnapshotClock, stepLocalMotion } from "./online-motion";
import { landing } from "./home";
import { mapGallery } from "./map-gallery";
import { findArenaSpawn } from "../shared/arena-revision";
(async () => {
  "use strict";
  const $ = (id: string) => document.getElementById(id) as unknown as LegacyDOM;
  let canvas = $("world") as unknown as HTMLCanvasElement,
    gl: LegacyValue;
  const defaults = {
    backend: "auto",
    preset: "high",
    scale: 1,
    shadows: true,
    rays: true,
    materials: true,
    fog: true,
    showFPS: true,
    fov: 72,
    sun: "day",
    fpsLimit: 0,
    aa: true,
    viewDistance: 1,
    textureQuality: "high",
  };
  let gfx: LegacyValue = { ...defaults };
  try {
    Object.assign(
      gfx,
      JSON.parse(localStorage.getItem("ns-graphics-v6") || "{}"),
    );
  } catch {}
  const saveGfx = () => {
    try {
      localStorage.setItem("ns-graphics-v6", JSON.stringify(gfx));
    } catch {}
  };
  const gpuRecoveryKey = "ns-webgpu-recovery";
  let rendererLabel = "Initialisierung",
    gpuFailure = "",
    gpuRecovery = "";
  try {
    gpuRecovery = sessionStorage.getItem(gpuRecoveryKey) || "";
  } catch {}
  if (gpuRecovery) gpuFailure = gpuRecovery;
  function sunlight(): LegacyXYZ {
    return gfx.sun === "golden" ? [-0.66, 0.35, -0.66] : [-0.43, 0.73, -0.53];
  }
  function sunTint(): LegacyXYZ {
    return gfx.sun === "golden" ? [1.0, 0.73, 0.43] : [1.0, 0.94, 0.81];
  }
  function graphicsSettings() {
    return `<button data-act="graphics">Grafik & Anzeige</button><span class="rendererTag">${rendererLabel}</span>`;
  }
  let settingsFrom = "menu";
  function graphicsMenu() {
    settingsFrom = mode === "pause" ? "pause" : "menu";
    mode = "graphics";
    $("menu").innerHTML =
      `<header class="menuhead"><div class="brand"><i class="brandmark"></i> NEON STRIKE <span>ARENA</span></div><div class="headright"><button data-act="graphicsBack">Zurück</button></div></header><section class="gfxpage"><div class="eyebrow">Video / Performance</div><h1>Grafikeinstellungen</h1><p>Aktiver Renderer: <strong>${rendererLabel}</strong>${gpuFailure ? " · WebGPU nicht verfügbar" : ""}. Rendererwechsel startet das Spiel neu.</p><div class="gfxgrid"><div><h2>Anzeige</h2><label>Renderer<select id="gBackend"><option value="auto">Automatisch (WebGPU bevorzugt)</option><option value="webgpu">WebGPU</option><option value="webgl">WebGL2</option><option value="software">Software</option></select></label><label>FPS-Limit<select id="gFPS"><option value="0">Unbegrenzt (Standard)</option><option value="30">30 FPS</option><option value="60">60 FPS</option><option value="90">90 FPS</option><option value="120">120 FPS</option><option value="144">144 FPS</option><option value="165">165 FPS</option><option value="240">240 FPS</option><option value="360">360 FPS</option></select></label><label>Qualität<select id="gPreset"><option value="low">Niedrig</option><option value="medium">Mittel</option><option value="high">Hoch</option><option value="ultra">Ultra</option><option value="custom">Benutzerdefiniert</option></select></label><label>Renderauflösung <output id="scaleValue"></output><input id="gScale" type="range" min="0.5" max="1.5" step="0.1"></label><label>Sichtweite<select id="gDistance"><option value="0.7">Nah</option><option value="1">Standard</option><option value="1.25">Weit</option></select></label><label>Materialqualität<select id="gTexture"><option value="low">Einfach</option><option value="high">Detailliert</option></select></label><label class="gfxcheck">Kantenglättung (WebGL2 · Neustart)<input type="checkbox" id="gAA"></label><label>Sichtfeld <output id="fovValue"></output><input id="gFov" type="range" min="55" max="100" step="1"></label></div><div><h2>Beleuchtung & Effekte</h2><label>Tageszeit<select id="gSun"><option value="day">Tageslicht</option><option value="golden">Goldene Stunde</option></select></label>${[
        ["shadows", "Schatten (WebGPU / Software)"],
        ["rays", "Sonne & Lens Flare"],
        ["materials", "Materialdetails (GPU)"],
        ["fog", "Atmosphärischer Nebel (GPU)"],
        ["showFPS", "FPS-Anzeige"],
      ]
        .map(
          ([k, t]) =>
            `<label class="gfxcheck">${t}<input type="checkbox" id="g_${k}"></label>`,
        )
        .join(
          "",
        )}</div></div><div class="actions"><button class="primary" data-act="graphicsBack">Übernehmen & zurück</button><button data-act="gfxReset">Standard</button><button data-act="gfxRestart">Renderer wechseln / Neustart</button></div><p class="small">Schatten: WebGPU mit Shadow Mapping; Software mit projizierten Bodenschatten. WebGL2 nutzt dynamisches Licht, Nebel und Materialdetails; projizierte Schatten bleiben WebGPU und Software vorbehalten. Einstellungen werden lokal gespeichert.</p></section>`;
    function sync() {
      for (let [id, k] of [
        ["gBackend", "backend"],
        ["gPreset", "preset"],
        ["gScale", "scale"],
        ["gFov", "fov"],
        ["gSun", "sun"],
        ["gFPS", "fpsLimit"],
        ["gDistance", "viewDistance"],
        ["gTexture", "textureQuality"],
      ])
        $(id).value = gfx[k];
      $("gAA").checked = gfx.aa;
      for (let k of ["shadows", "rays", "materials", "fog", "showFPS"])
        $("g_" + k).checked = (gfx as LegacyValue)[k];
      $("scaleValue").textContent = Math.round(gfx.scale * 100) + " %";
      $("fovValue").textContent = gfx.fov + "°";
      saveGfx();
    }
    sync();
    $("gDistance").onchange = (e) => {
      gfx.viewDistance = +e.target.value;
      gfx.preset = "custom";
      sync();
    };
    $("gTexture").onchange = (e) => {
      gfx.textureQuality = e.target.value;
      gfx.preset = "custom";
      sync();
    };
    $("gAA").onchange = (e) => {
      gfx.aa = e.target.checked;
      gfx.preset = "custom";
      sync();
    };
    $("gFPS").onchange = (e) => {
      gfx.fpsLimit = +e.target.value;
      saveGfx();
    };
    $("gBackend").onchange = (e) => {
      gfx.backend = e.target.value;
      saveGfx();
    };
    $("gPreset").onchange = (e) => {
      let p = e.target.value;
      gfx.preset = p;
      if (p !== "custom")
        Object.assign(gfx, {
          scale: { low: 0.6, medium: 0.8, high: 1, ultra: 1.5 }[p],
          viewDistance: { low: 0.7, medium: 1, high: 1, ultra: 1.25 }[p],
          textureQuality: p === "low" ? "low" : "high",
          shadows: p !== "low",
          rays: p !== "low",
          materials: p !== "low",
          fog: p !== "low",
        });
      sync();
    };
    for (let [id, k] of [
      ["gScale", "scale"],
      ["gFov", "fov"],
      ["gSun", "sun"],
    ])
      $(id).oninput = (e) => {
        (gfx as LegacyValue)[k] =
          k === "sun"
            ? (e.target! as LegacyValue).value
            : +(e.target! as LegacyValue).value;
        if (k === "scale") gfx.preset = "custom";
        sync();
      };
    for (let k of ["shadows", "rays", "materials", "fog", "showFPS"])
      $("g_" + k).onchange = (e) => {
        (gfx as LegacyValue)[k] = e.target.checked;
        if (k !== "showFPS") gfx.preset = "custom";
        sync();
      };
  }
  const gpuCode = `
struct Camera { vp:mat4x4<f32>, lightVP:mat4x4<f32>, eye:vec4<f32>, sun:vec4<f32>, tint:vec4<f32>, opt:vec4<f32>, sky:vec4<f32> };
@group(0) @binding(0) var<uniform> cam:Camera;
@group(0) @binding(1) var shadowTex:texture_depth_2d;
@group(0) @binding(2) var shadowSampler:sampler_comparison;
struct In { @location(0) pos:vec3<f32>, @location(1) normal:vec3<f32>, @location(2) center:vec4<f32>, @location(3) size:vec4<f32>, @location(4) color:vec4<f32>, @location(5) flags:vec4<f32> };
struct Out { @builtin(position) pos:vec4<f32>, @location(0) world:vec3<f32>, @location(1) n:vec3<f32>, @location(2) col:vec4<f32>, @location(3) grid:f32 };
fn world(i:In)->vec3<f32>{var p=i.pos*i.size.xyz;let slope=i.flags.y;if(slope==2.0){let xx=i.pos.x+.5;let zz=i.pos.z+.5;let hh=mix(mix(i.center.y,i.center.w,xx),mix(i.size.y,i.size.w,xx),zz);return vec3<f32>(p.x+i.center.x,select(-2.0,hh,i.pos.y>0.0),p.z+i.center.z);}if(abs(slope)>0.01){p.y=(i.pos.y+0.5)*i.size.y*clamp(0.5+i.pos.z*slope,0.0,1.0)-i.size.y*0.5;}let c=cos(i.flags.x);let s=sin(i.flags.x);return vec3<f32>(c*p.x+s*p.z,p.y,-s*p.x+c*p.z)+i.center.xyz;}
fn gpuClip(v:vec4<f32>)->vec4<f32>{return vec4<f32>(v.xy,(v.z+v.w)*0.5,v.w);}
@vertex fn vertex(i:In)->Out{var o:Out;o.world=world(i);var n=i.normal;if(i.flags.y==2.0 && n.y>0.5){let xx=i.pos.x+.5;let zz=i.pos.z+.5;let dx=mix(i.center.w-i.center.y,i.size.w-i.size.y,zz)/i.size.x;let dz=mix(i.size.y-i.center.y,i.size.w-i.center.w,xx)/i.size.z;n=normalize(vec3<f32>(-dx,1,-dz));}else if(abs(i.flags.y)>0.01 && n.y>0.5){n=normalize(vec3<f32>(0,1,-i.flags.y*i.size.y/i.size.z));}let c=cos(i.flags.x);let s=sin(i.flags.x);o.n=vec3<f32>(c*n.x+s*n.z,n.y,-s*n.x+c*n.z);o.pos=gpuClip(cam.vp*vec4<f32>(o.world,1));o.col=i.color;o.grid=i.flags.z;return o;}
@vertex fn shadowVertex(i:In)->@builtin(position) vec4<f32>{return gpuClip(cam.lightVP*vec4<f32>(world(i),1));}
fn hash(p:vec3<f32>)->f32{return fract(sin(dot(p,vec3<f32>(127.1,311.7,74.7)))*43758.5453);}
fn seg(p:vec2<f32>,a:vec2<f32>,b:vec2<f32>)->f32{let d=b-a;return 1.0-smoothstep(0.035,0.075,length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.0,1.0)));}
fn six(p:vec2<f32>)->f32{return max(max(max(seg(p,vec2<f32>(.1,.1),vec2<f32>(.65,.1)),seg(p,vec2<f32>(.1,.1),vec2<f32>(.1,.9))),max(seg(p,vec2<f32>(.1,.5),vec2<f32>(.65,.5)),seg(p,vec2<f32>(.65,.5),vec2<f32>(.65,.9)))),seg(p,vec2<f32>(.1,.9),vec2<f32>(.65,.9)));}
@fragment fn fragment(i:Out)->@location(0) vec4<f32>{let n=normalize(i.n);let sun=normalize(cam.sun.xyz);let nd=max(0.0,dot(n,sun));let lc=gpuClip(cam.lightVP*vec4<f32>(i.world+n*.025,1));let q=lc.xyz/lc.w;let uv=vec2<f32>(q.x*.5+.5,.5-q.y*.5);var shadow=1.0;if(cam.opt.x>0.5 && all(uv>vec2<f32>(0)) && all(uv<vec2<f32>(1)) && q.z>0 && q.z<1){shadow=0.0;let step=1.0/f32(textureDimensions(shadowTex).x);for(var x:i32=-1;x<=1;x++){for(var y:i32=-1;y<=1;y++){shadow+=textureSampleCompareLevel(shadowTex,shadowSampler,uv+vec2<f32>(f32(x),f32(y))*step,q.z-.0015);}}shadow/=9.0;}
var base=i.col.rgb;let an=abs(n);var p=i.world.xy;if(an.y>.65){p=i.world.xz;}else if(an.x>an.z){p=i.world.zy;}
if(cam.opt.y>0.0){let broad=hash(floor(i.world*3.0));let fade=1.0-clamp(length(cam.eye.xyz-i.world)*.018,0.0,1.0);let grain=hash(floor(i.world*38.0));base*=.97+broad*.06+(grain-.5)*.10*fade*cam.opt.y;}
if(i.grid>.5){let g=abs(fract(p+.5)-.5);let g2=abs(fract(p/3.0+.5)-.5);let ln=1.0-smoothstep(.012,.036,min(g.x,g.y));let major=1.0-smoothstep(.009,.025,min(g2.x,g2.y));base=mix(base,vec3<f32>(.96,.91,.80),max(ln*.16,major*.40));let text=(fract(p/3.0)-vec2<f32>(.035,.82))*vec2<f32>(16,10);if(text.x>=0 && text.x<2.6 && text.y>=0 && text.y<1){let lab=max(max(six(text),six(text-vec2<f32>(1.65,0))),max(seg(text,vec2<f32>(.95,.3),vec2<f32>(1.4,.7)),seg(text,vec2<f32>(.95,.7),vec2<f32>(1.4,.3))));base=mix(base,vec3<f32>(.98,.94,.85),lab*.75);}}
let hemi=mix(vec3<f32>(.33,.33,.36),vec3<f32>(.48,.57,.70),n.y*.5+.5);let halfv=normalize(sun+normalize(cam.eye.xyz-i.world));let spec=pow(max(0.0,dot(n,halfv)),32.0)*.10*shadow*cam.opt.y;var col=base*(hemi+cam.tint.rgb*nd*shadow*.76)+cam.tint.rgb*spec;col=mix(col,base,i.col.a);let fog=(1.0-exp(-length(cam.eye.xyz-i.world)*select(.009,.00035,cam.opt.w>0.5)))*cam.opt.z;col=mix(col,cam.sky.rgb,fog);return vec4<f32>(clamp(col,vec3<f32>(0),vec3<f32>(1)),1);}
struct SkyOut{@builtin(position) pos:vec4<f32>,@location(0) uv:vec2<f32>};
@vertex fn skyVertex(@builtin(vertex_index) ix:u32)->SkyOut{var p=array<vec2<f32>,3>(vec2<f32>(-1,-1),vec2<f32>(3,-1),vec2<f32>(-1,3));var o:SkyOut;o.pos=vec4<f32>(p[ix],.9999,1);o.uv=p[ix];return o;}
@fragment fn skyFragment(i:SkyOut)->@location(0) vec4<f32>{let h=clamp((i.uv.y+1.0)*.5,0.0,1.0);let top=mix(vec3<f32>(.20,.43,.70),vec3<f32>(.33,.35,.47),1.0-cam.tint.b);let horizon=cam.sky.rgb;let c=mix(horizon,top,pow(h,.70));return vec4<f32>(c,1);}
`;
  async function makeGPU(cv: HTMLCanvasElement) {
    if (!navigator.gpu) throw Error("WebGPU API nicht verfügbar");
    let adapter: LegacyValue = await Promise.race([
      navigator.gpu.requestAdapter({ powerPreference: "high-performance" }),
      new Promise((resolve) => setTimeout(() => resolve(null), 4500)),
    ]);
    if (!adapter) throw Error("Kein WebGPU-Adapter");
    let dev = await adapter.requestDevice(),
      fmt = navigator.gpu.getPreferredCanvasFormat();
    let module = dev.createShaderModule({ code: gpuCode });
    let info = await module.getCompilationInfo();
    let errs = info.messages.filter(
      (x: number) => (x as LegacyValue).type === "error",
    );
    if (errs.length)
      throw Error(
        errs.map((x: number) => (x as LegacyValue).message).join("; "),
      );
    const bgl = dev.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "depth" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "comparison" },
        },
      ],
    });
    const shadowLayout = dev.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "uniform" },
        },
      ],
    });
    let layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] }),
      sl = dev.createPipelineLayout({ bindGroupLayouts: [shadowLayout] });
    let buffers = [
      {
        arrayStride: 24,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x3" },
          { shaderLocation: 1, offset: 12, format: "float32x3" },
        ],
      },
      {
        arrayStride: 64,
        stepMode: "instance",
        attributes: [2, 3, 4, 5].map((shaderLocation, i) => ({
          shaderLocation,
          offset: i * 16,
          format: "float32x4",
        })),
      },
    ];
    let primitive = { topology: "triangle-list", cullMode: "none" },
      depthStencil = {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less",
      };
    let pipeline = await dev.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: "vertex", buffers },
      fragment: { module, entryPoint: "fragment", targets: [{ format: fmt }] },
      primitive,
      depthStencil,
    });
    let shadowPipeline = await dev.createRenderPipelineAsync({
      layout: sl,
      vertex: { module, entryPoint: "shadowVertex", buffers },
      primitive,
      depthStencil: {
        format: "depth32float",
        depthWriteEnabled: true,
        depthCompare: "less",
        depthBias: 2,
        depthBiasSlopeScale: 2,
      },
    });
    let skyPipeline = await dev.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: "skyVertex" },
      fragment: {
        module,
        entryPoint: "skyFragment",
        targets: [{ format: fmt }],
      },
      primitive,
      depthStencil: {
        ...depthStencil,
        depthWriteEnabled: false,
        depthCompare: "always",
      },
    });
    const characterRenderer = await (async () => {
      const actorModule = dev.createShaderModule({ code: gpuCode + characterWGSL });
      const diagnostics = await actorModule.getCompilationInfo();
      if (diagnostics.messages.some((m: GPUCompilationMessage) => m.type === "error"))
        throw Error(diagnostics.messages.map((m: GPUCompilationMessage) => m.message).join("; "));
      return makeCharacterRenderer(dev, actorModule, bgl, shadowLayout, fmt);
    })().catch((error) => {
      console.warn("Skeletal renderer unavailable; retaining legacy models", error);
      return null;
    });
    let ctx = cv.getContext("webgpu");
    if (!ctx) throw Error("Canvas WebGPU nicht verfügbar");
    ctx.configure({ device: dev, format: fmt, alphaMode: "opaque" });
    let vertexBuffer: LegacyValue,
      instance = dev.createBuffer({
        size: 65536 * 64,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      }),
      uniforms = [0, 1].map(() =>
        dev.createBuffer({
          size: 208,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
      );
    let sampler = dev.createSampler({
      compare: "less-equal",
      magFilter: "linear",
      minFilter: "linear",
    });
    let shadow: LegacyValue,
      depth: LegacyValue,
      dim = 0,
      dw = 0,
      dh = 0,
      groups: LegacyValue[] = [],
      shadowGroup = dev.createBindGroup({
        layout: shadowLayout,
        entries: [{ binding: 0, resource: { buffer: uniforms[0] } }],
      });
    let u: Record<string, LegacyValue> = {},
      lists: number[][] = [[], []],
      cams = [null, null],
      phase = 0,
      bg = [0.57, 0.72, 0.86],
      noop = () => {};
    function resize() {
      let size =
        gfx.preset === "ultra" ? 2048 : gfx.preset === "low" ? 512 : 1024;
      if (!shadow || size !== dim) {
        shadow?.destroy();
        dim = size;
        shadow = dev.createTexture({
          size: [dim, dim],
          format: "depth32float",
          usage:
            GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        groups = uniforms.map((buffer) =>
          dev.createBindGroup({
            layout: bgl,
            entries: [
              { binding: 0, resource: { buffer } },
              { binding: 1, resource: shadow.createView() },
              { binding: 2, resource: sampler },
            ],
          }),
        );
      }
      if (!depth || dw !== cv.width || dh !== cv.height) {
        depth?.destroy();
        dw = cv.width;
        dh = cv.height;
        depth = dev.createTexture({
          size: [dw, dh],
          format: "depth24plus",
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
      }
    }
    function camera() {
      return {
        vp: Array.from(u.uVP),
        eye: Array.from((u as LegacyValue).uEye),
      };
    }
    function capture() {
      if (!cams[phase] && (u as LegacyValue).uVP && (u as LegacyValue).uEye)
        cams[phase] = camera() as LegacyValue;
    }
    const api: LegacyValue = {
      isGPU: true,
      isSoftware: false,
      characterRenderer,
      ARRAY_BUFFER: 1,
      STATIC_DRAW: 2,
      FLOAT: 3,
      TRIANGLES: 4,
      DEPTH_TEST: 5,
      COLOR_BUFFER_BIT: 16,
      DEPTH_BUFFER_BIT: 32,
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getAttribLocation: () => 0,
      getUniformLocation: (_: LegacyValue, n: LegacyValue) => n,
      uniform4f: (n: LegacyValue, ...v: LegacyValue[]) =>
        ((u as LegacyValue)[n] = v),
      uniform3f: (n: LegacyValue, ...v: LegacyValue[]) =>
        ((u as LegacyValue)[n] = v),
      uniform3fv: (n: LegacyValue, v: LegacyValue) =>
        ((u as LegacyValue)[n] = Array.from(v)),
      uniform1f: (n: LegacyValue, v: LegacyValue) =>
        ((u as LegacyValue)[n] = v),
      uniformMatrix4fv: (n: LegacyValue, _: LegacyValue, v: LegacyValue) =>
        ((u as LegacyValue)[n] = Array.from(v)),
      clearColor(r: LegacyValue, g: LegacyValue, b: LegacyValue) {
        bg = [r, g, b];
      },
      bufferData(_: LegacyValue, v: LegacyValue) {
        vertexBuffer = dev.createBuffer({
          size: v.byteLength,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        dev.queue.writeBuffer(vertexBuffer, 0, v);
      },
      clear(bits: LegacyValue) {
        if (bits & 16) {
          lists = [[], []];
          characterRenderer?.reset();
          cams = [null, null];
          phase = 0;
        } else if (bits & 32) {
          phase = 1;
        }
      },
      captureViewModelCamera: capture,
      drawArrays() {
        capture();
        if ((u as LegacyValue).uSlope === 2) {
          let [a, b, c, d] = (u as LegacyValue).uTerrain;
          lists[phase].push(
            (u as LegacyValue).uCenter[0],
            a,
            (u as LegacyValue).uCenter[2],
            b,
            (u as LegacyValue).uSize[0],
            c,
            (u as LegacyValue).uSize[2],
            d,
            ...(u as LegacyValue).uColor,
            (u as LegacyValue).uGlow || 0,
            0,
            2,
            0,
            0,
          );
        } else
          lists[phase].push(
            ...(u as LegacyValue).uCenter,
            0,
            ...(u as LegacyValue).uSize,
            0,
            ...(u as LegacyValue).uColor,
            (u as LegacyValue).uGlow || 0,
            (u as LegacyValue).uAngle || 0,
            (u as LegacyValue).uSlope || 0,
            (u as LegacyValue).uGrid || 0,
            0,
          );
      },
      flush() {
        resize();
        if (!cams[0]) return;
        let sun = sunlight(),
          tint = sunTint(),
          len = Math.hypot(...sun),
          v = sun.map((x) => x / len),
          lp = mul(
            new Float32Array([
              1 / 31,
              0,
              0,
              0,
              0,
              1 / 31,
              0,
              0,
              0,
              0,
              -2 / 100,
              0,
              0,
              0,
              -1.02,
              1,
            ]),
            view(
              (cams[0] as LegacyValue).eye[0] + v[0] * 45,
              (cams[0] as LegacyValue).eye[1] + v[1] * 45,
              (cams[0] as LegacyValue).eye[2] + v[2] * 45,
              Math.atan2(-v[0], v[2]),
              -Math.asin(v[1]),
            ),
          );
        let sky =
          gfx.sun === "golden"
            ? [0.79, 0.65, 0.49]
            : bg.map((x, i) => Math.min(1, x + [0.08, 0.08, 0.04][i]));
        for (let i = 0; i < 2; i++) {
          let c: LegacyValue = cams[i] || cams[0];
          dev.queue.writeBuffer(
            uniforms[i],
            0,
            new Float32Array([
              ...c.vp,
              ...lp,
              ...(c as LegacyValue).eye,
              0,
              ...sun,
              0,
              ...tint,
              0,
              i === 0 && gfx.shadows ? 1 : 0,
              gfx.materials ? (gfx.textureQuality === "low" ? 0.55 : 1) : 0,
              i === 0 && gfx.fog ? 1 : 0,
              maps[mapIndex].royale ? 1 : 0,
              ...sky,
              0,
            ]),
          );
        }
        let a = new Float32Array(lists[0]),
          b = new Float32Array(lists[1]);
        if (a.byteLength + b.byteLength > instance.size) {
          let capacity = instance.size;
          while (capacity < a.byteLength + b.byteLength) capacity *= 2;
          const oldInstance = instance;
          instance = dev.createBuffer({
            size: capacity,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
          });
          dev.queue.onSubmittedWorkDone().then(
            () => oldInstance.destroy(),
            () => oldInstance.destroy(),
          );
        }
        dev.queue.writeBuffer(instance, 0, a);
        if (b.length) dev.queue.writeBuffer(instance, a.byteLength, b);
        characterRenderer?.upload();
        let enc = dev.createCommandEncoder();
        let sp = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: shadow.createView(),
            depthClearValue: 1,
            depthLoadOp: "clear",
            depthStoreOp: "store",
          },
        });
        if (gfx.shadows) {
          sp.setPipeline(shadowPipeline);
          sp.setBindGroup(0, shadowGroup);
          sp.setVertexBuffer(0, vertexBuffer);
          sp.setVertexBuffer(1, instance);
          sp.draw(36, a.length / 16);
          characterRenderer?.draw(sp, shadowGroup, true);
        }
        sp.end();
        let target = ctx.getCurrentTexture().createView();
        function pass(i: LegacyValue) {
          let p = enc.beginRenderPass({
            label: i ? "first-person-viewmodel" : "world",
            colorAttachments: [
              {
                view: target,
                clearValue: { r: sky[0], g: sky[1], b: sky[2], a: 1 },
                loadOp: i ? "load" : "clear",
                storeOp: "store",
              },
            ],
            depthStencilAttachment: {
              view: depth.createView(),
              depthClearValue: 1,
              depthLoadOp: "clear",
              depthStoreOp: "store",
            },
          });
          if (!i) {
            p.setPipeline(skyPipeline);
            p.setBindGroup(0, groups[0]);
            p.draw(3);
          }
          p.setPipeline(pipeline);
          p.setBindGroup(0, groups[i]);
          p.setVertexBuffer(0, vertexBuffer);
          p.setVertexBuffer(1, instance);
          p.draw(36, (i ? b : a).length / 16, 0, i ? a.length / 16 : 0);
          characterRenderer?.draw(p, groups[i], false, !!i);
          p.end();
        }
        pass(0);
        if (b.length || characterRenderer?.hasViewModels()) pass(1);
        dev.queue.submit([enc.finish()]);
      },
    };
    for (let k of [
      "shaderSource",
      "compileShader",
      "attachShader",
      "linkProgram",
      "useProgram",
      "bindBuffer",
      "enableVertexAttribArray",
      "vertexAttribPointer",
      "enable",
      "viewport",
    ])
      api[k] = noop;
    let pageLeaving = false;
    window.addEventListener(
      "pagehide",
      () => {
        pageLeaving = true;
      },
      { once: true },
    );
    dev.lost.then((error: LegacyValue) => {
      if (pageLeaving) return;
      gpuFailure = error.message || "WebGPU-Gerät verloren";
      console.warn("WebGPU Gerät verloren, Wechsel zu WebGL2:", gpuFailure);
      document.getElementById("fpsLabel")!.textContent =
        "WebGPU-Gerät verloren";
      try {
        sessionStorage.setItem(gpuRecoveryKey, gpuFailure);
        location.reload();
      } catch {}
    });
    return api;
  }

  if (!gpuRecovery && (gfx.backend === "auto" || gfx.backend === "webgpu")) {
    try {
      gl = await makeGPU(canvas);
      rendererLabel = "WebGPU";
    } catch (e: LegacyValue) {
      gpuFailure = String(e.message || e);
      console.warn("WebGPU fallback:", gpuFailure);
      let replacement = canvas.cloneNode();
      canvas.replaceWith(replacement);
      (canvas as LegacyValue) = replacement;
    }
  }
  if (!gl && gfx.backend !== "software") {
    gl = canvas.getContext("webgl2", { antialias: !!gfx.aa, alpha: true });
    if (gl) {
      gl = instancedWebGL2(gl);
      rendererLabel = "WebGL2";
    }
  }
  if (!gl) {
    gl = softwareGL(canvas);
    rendererLabel = "Software";
  }

  const clamp = (v: LegacyValue, a: LegacyValue, b: LegacyValue) =>
      Math.max(a, Math.min(b, v)),
    rand = (a: LegacyValue, b: LegacyValue) => a + Math.random() * (b - a),
    dist = Math.hypot;
  let mode = "menu",
    sound = true,
    sens = 1,
    audio: LegacyValue,
    best = 0;
  try {
    best = +localStorage.getItem("neon-strike-3d-best")! || 0;
  } catch (e: LegacyValue) {}
  let settingsProfile:string|undefined;
  let pauseSettingsOpen=false;
  function switchGameplaySettings(id?:string){
    settingsProfile=id;
    let value={sensitivity:Number(defaultGameplay.sensitivity),sound:Boolean(defaultGameplay.sound)};
    try{value=getGameplaySettings(localStorage,id);}catch{}
    sound=value.sound;
    sens=value.sensitivity;
    syncGameplaySettings();
  }
  function saveGameplaySettings(){
    try{setGameplaySettings(localStorage,{sensitivity:sens,sound},settingsProfile);}catch{}
  }
  function syncGameplaySettings(){
    const slider=document.querySelector<HTMLInputElement>('#sense');
    if(slider&&Number(slider.value)!==sens)slider.value=String(sens);
    const out=$('senseValue');
    if(out)out.textContent=sens.toLocaleString('de-DE',{minimumFractionDigits:1,maximumFractionDigits:1})+'×';
    const button=document.querySelector<HTMLElement>('#menu [data-act="sound"]');
    if(button){
      button.setAttribute('aria-pressed',String(sound));
      const badge=button.querySelector('[data-sound-value]');
      if(badge)badge.textContent=sound?'An':'Aus';
      else button.textContent='Sound: '+(sound?'AN':'AUS');
    }
  }
  switchGameplaySettings();
  let homePage = "home";
  function menu(kind: LegacyValue) {
    closeWheel(false);
    mode = kind;
    fire = false;
    aim = false;
    keys.clear();
    if (kind !== "playing") {
      netChatOpen = netScoreOpen = false;
      onlinePanels();
    }
    $("overlay").hidden = false;
    $("hud").hidden = true;
    $("brHUD").hidden = true;
    $("bigMap").hidden = true;
    $("damage").style.opacity = 0 as LegacyValue;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    let m = maps[mapIndex];
    let title =
      kind === "pause"
        ? "Match pausiert"
        : kind === "help"
          ? "Steuerung"
          : won
            ? "Match gewonnen"
            : "Match beendet";
    let body =
      kind === "pause"
        ? "Du kannst direkt weiterspielen oder ein neues Match starten."
        : kind === "help"
          ? "WASD – Bewegen · Maus – Umschauen · Linksklick – Feuern · Rechtsklick – Zielen · Mausrad beim Zielfernrohr – Zoom · R – Nachladen · TAB – Waffenmenü öffnen · Kategorie anklicken · Waffe anklicken · 1–6 – Kategorie · Shift (halten) – Sprinten · Q – Dash (Arena) · T – Dash (Battle Royale) · Leertaste – Springen · Esc – Pause. Battle Royale: Q – Baumodus/Waffe · Z (Y auf DE-Tastatur) / F1 – Wand · X / F2 – Boden · C / F3 – Rampe · V / F4 – Dach · E – Loot · F – Spitzhacke/Waffe · Linksklick – Abbauen · M – Karte."
          : "Eliminierungen: " + kills + " · Punkte: " + score + " · " + m.name;
    let header = `<header class="menuhead"><div class="brand"><i class="brandmark"></i> NEON STRIKE <span>ARENA</span></div><div class="headright"><span><i class="online"></i>${online.joinedGame ? "Server · Mehrspieler" : "Einzel- und Mehrspieler"}</span><button data-act="${kind === "menu" ? "help" : "menu"}">${kind === "menu" ? "Steuerung" : "Hauptmenü"}</button></div></header>`;
    let settings = `<div class="setting"><label for="sense">Maus</label><input id="sense" type="range" min="0.3" max="2.5" step="0.1" value="${sens}"><button data-act="sound">Sound: ${sound ? "AN" : "AUS"}</button>${graphicsSettings()}</div><div id="error" class="small"></div>`;
    if(kind==='pause'){
      settings='<details id="pauseSettings" class="pauseSettings"'+(pauseSettingsOpen?' open':'')+'>'
        + '<summary>Einstellungen <span>Maus, Ton und Anzeige</span></summary>'
        + '<div class="pauseSettingsBody">'
        + '<div class="pauseSettingRow"><div class="pauseSettingText"><label for="sense">Mausempfindlichkeit</label><small>Reaktion beim Umsehen</small></div><div class="pauseRange"><input id="sense" type="range" min="0.3" max="2.5" step="0.1" value="'+sens+'" aria-describedby="senseValue"><output id="senseValue" for="sense"></output></div></div>'
        + '<div class="pauseSettingRow"><div class="pauseSettingText"><strong>Spielton</strong><small>Effekte und Umgebung</small></div><button type="button" aria-pressed="'+sound+'" data-act="sound" aria-label="Spielton"><span data-sound-value></span></button></div>'
        + '<div class="pauseSettingRow"><div class="pauseSettingText"><strong>Grafik und Anzeige</strong><small>Renderer, Auflösung und FPS</small></div>'+graphicsSettings()+'</div></div></details><div id="error" class="small" role="status"></div>';
    }
    let footer = `<footer class="menufoot"><span>NEON STRIKE ARENA &nbsp; / &nbsp; BUN EDITION / ROYALE 100</span><span>Persönlicher Rekord &nbsp; <strong style="color:#e2dfd8">${best.toLocaleString("de-DE")}</strong></span></footer>`;
    let selection = `<div class="matchset"><label>Spielmodus<select id="modeSelect"><option value="royale" ${matchType === "royale" ? "selected" : ""}>Battle Royale · 100 Teilnehmer</option><option value="gun" ${matchType === "gun" ? "selected" : ""}>Gun Game · 60 Eliminierungen</option><option value="survival" ${matchType === "survival" ? "selected" : ""}>Survival · Bosskämpfe & Loot</option><option value="elimination" ${matchType === "elimination" ? "selected" : ""}>Elimination · Alle Bots besiegen</option><option value="timed" ${matchType === "timed" ? "selected" : ""}>Blitz · 3 Minuten / 35 Kills</option><option value="boss" ${matchType === "boss" ? "selected" : ""}>Boss Rush · 3 Omega-Bosse</option></select></label><label>${matchType === "royale" ? "Teilnehmer" : "Gegner"}<select id="botSelect" ${matchType === "royale" ? "disabled" : ""}>${matchType === "royale" ? '<option value="99">100 (Du + 99 Bots)</option>' : [6, 10, 16, 24, 32, 40].map((n) => `<option value="${n}" ${botCount === n ? "selected" : ""}>${n} Bots</option>`).join("")}</select></label><label>Schwierigkeit<select id="diffSelect">${["Entspannt", "Normal", "Schwer"].map((n, i) => `<option value="${i}" ${difficulty === i ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>`;
    $("menu").innerHTML =
      kind === "menu"
        ? header +
          `<nav class="homeNav"><button data-home="home" class="${homePage === "home" ? "current" : ""}">Startseite</button><button data-home="play" class="${homePage === "play" ? "current" : ""}">Spielen</button><button data-home="weapons" class="${homePage === "weapons" ? "current" : ""}">Waffen</button><button data-home="maps" class="${homePage === "maps" ? "current" : ""}">Karten <small>${maps.length}</small></button><button data-home="online" class="${homePage === "online" ? "current" : ""}">Multiplayer</button><button data-act="graphics">Grafik</button><button data-home="controls" class="${homePage === "controls" ? "current" : ""}">Tastatur</button></nav>` +
          (homePage === "online"
            ? '<main id="onlineMount"></main><div hidden>' +
              selection +
              settings +
              "</div>"
            : homePage === "home"
              ? landing()
              : homePage === "controls"
                ? '<main id="keySettingsMount"></main>'
                : homePage === "weapons"
                  ? `<section class="armory"><div class="mapPageTitle"><div class="eyebrow">AUSRÜSTUNG</div><h1>Waffenbibliothek</h1></div><div class="armoryGrid">${weapons.map((w, i) => `<article><div class="armoryIcon">${weaponIcon(i)}</div><h2>${w.name}</h2><div class="armoryMeta"><span>Magazin <b>${w.max}</b></span><span>Nachladen <b>${w.reload.toFixed(2)} s</b></span><span>Schaden <b>${w.dmg}</b></span></div></article>`).join("")}</div></section><div hidden>${selection}${settings}</div>`
                  : homePage === "play"
                    ? `<main class="homeMain"><section class="homeIntro"><div class="eyebrow">SINGLEPLAYER / OFFLINE</div><h1>NEON<br>STRIKE<span>.</span></h1><p>Dein Match. Deine Regeln.</p><div class="homeModes"><button data-quick="arena" class="${!m.royale ? "chosen" : ""}"><b>Arena</b><small>5 Spielmodi · 20 Karten</small></button><button data-quick="royale" class="${m.royale ? "chosen" : ""}"><b>Battle Royale</b><small>Frontier Island · 100 Teilnehmer</small></button></div><div class="homeConfig">${selection}<div class="actions"><button class="primary" data-act="start">Match starten <span>→</span></button></div>${settings}</div></section><section class="homeFeature"><div class="featureTop"><span>AKTIVER SCHAUPLATZ</span><span>${m.royale ? "BATTLE ROYALE" : m.size <= 56 ? "STANDARD" : "XL"}</span></div><div class="featureImage">${mapPreview(m)}</div><div class="featureBottom"><div><h2>${m.name}</h2><p>${m.subtitle} · ${m.size} × ${m.size}</p></div><button data-home="maps">Karte wechseln</button></div></section></main>`
                    : mapGallery(mapIndex, mapFilter, mapPreview)) +
          footer
        : header +
          `<div class="dialog"><div class="eyebrow">${m.name}</div><h1>${title}</h1><p>${body}</p><div class="actions">${online.joinedGame ? (kind === "pause" ? '<button class="primary" data-act="resume">Weiterspielen</button>' : "") + '<button data-act="onlineLobby">Zur Lobby</button>' : (kind === "help" ? "" : `<button class="primary" data-act="${kind === "pause" ? "resume" : "start"}">${kind === "pause" ? "Weiterspielen" : "Revanche"} <span>→</span></button>`) + '<button data-act="menu">Hauptmenü</button>' + (kind === "pause" ? '<button data-act="start">Neu starten</button>' : "")}</div>${settings}</div>` +
          footer;
    if (kind === "menu" && homePage === "controls")
      mountKeys($("keySettingsMount") as LegacyValue);
    const sensitivity = $("sense");
    const disclosure=document.querySelector<HTMLDetailsElement>('#pauseSettings');
    if(disclosure)disclosure.addEventListener('toggle',()=>{pauseSettingsOpen=disclosure.open;});
    syncGameplaySettings();
    if (sensitivity)
      sensitivity.oninput = (e) => {
        sens=normalizeSensitivity(Number((e.currentTarget as HTMLInputElement).value));
        syncGameplaySettings();
        saveGameplaySettings();
      };
    if (kind === "menu") {
      if (homePage === "online")
        online.mount(
          $("onlineMount") as LegacyValue,
          maps.map((m) => m.name),
          mapIndex,
          matchType,
          startOnline,
          undefined,
          mapPreview,
        );
      const modeSelection = $("modeSelect");
      if (!modeSelection) return;
      modeSelection.onchange = (e) => {
        matchType = e.target.value;
        if (matchType === "royale") {
          mapIndex = maps.length - 1;
          mapFilter = "br";
        } else if (maps[mapIndex].royale) {
          mapIndex = 10;
          mapFilter = "all";
        }
        applyMap();
        menu("menu");
      };
      $("botSelect").onchange = (e) => {
        if (matchType !== "royale") botCount = +e.target.value;
      };
      $("diffSelect").onchange = (e) => (difficulty = +e.target.value);
    }
  }
  let keys = new Set(),
    fire = false,
    player: LegacyPlayer = { x: 0, z: 13, y: 1.65, yaw: 0, pitch: 0 },
    enemies: LegacyValue[] = [],
    pickups: LegacyValue[] = [],
    sparks: LegacyValue[] = [],
    traces: LegacyValue[] = [],
    wave = 0,
    score = 0,
    kills = 0,
    queue = 0,
    spawnTimer = 0,
    between = 0,
    damage = 0,
    notice = 0,
    hit = 0,
    elapsed = 0;
  if (!gl) {
    throw Error(
      "Kein Grafik-Backend verfügbar. Aktiviere die Hardwarebeschleunigung oder verwende einen anderen Browser.",
    );
  }
  const VS = `attribute vec3 aPos;attribute vec3 aNormal;uniform mat4 uVP;uniform vec3 uCenter,uSize;uniform vec4 uTerrain;uniform float uAngle,uSlope;varying vec3 vNormal,vWorld;void main(){float c=cos(uAngle),s=sin(uAngle);vec3 p=aPos*uSize;vec3 n=aNormal;if(uSlope==2.){float xx=aPos.x+.5,zz=aPos.z+.5;float hh=mix(mix(uTerrain.x,uTerrain.y,xx),mix(uTerrain.z,uTerrain.w,xx),zz);p.y=aPos.y>0.?hh:-2.;if(n.y>.5){float dx=mix(uTerrain.y-uTerrain.x,uTerrain.w-uTerrain.z,zz)/uSize.x;float dz=mix(uTerrain.z-uTerrain.x,uTerrain.w-uTerrain.y,xx)/uSize.z;n=normalize(vec3(-dx,1.,-dz));}}else if(uSlope!=0.){float t=clamp(.5+aPos.z*uSlope,0.,1.);p.y=(aPos.y+.5)*uSize.y*t-uSize.y*.5;if(n.y>.5)n=normalize(vec3(0.,1.,-uSlope*uSize.y/uSize.z));}vWorld=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z)+uCenter;vNormal=vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z);gl_Position=uVP*vec4(vWorld,1.);}`;
  const FS = `precision highp float;uniform vec3 uColor,uEye,uSun,uTint;uniform float uGlow,uGrid,uDetails,uFog;varying vec3 vNormal,vWorld;float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return 1.-smoothstep(.035,.075,length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.)));}float six(vec2 p){return max(max(max(seg(p,vec2(.1,.1),vec2(.65,.1)),seg(p,vec2(.1,.1),vec2(.1,.9))),max(seg(p,vec2(.1,.5),vec2(.65,.5)),seg(p,vec2(.65,.5),vec2(.65,.9)))),seg(p,vec2(.1,.9),vec2(.65,.9)));}void main(){vec3 n=normalize(vNormal);float nd=max(0.,dot(n,normalize(uSun)));float fog=(1.-exp(-length(vWorld-uEye)*.009*min(uFog,1.)))*step(.001,uFog);vec3 hemi=mix(vec3(.33,.33,.36),vec3(.48,.57,.70),n.y*.5+.5);float grain=fract(sin(dot(floor(vWorld*32.),vec3(127.1,311.7,74.7)))*43758.5453);vec3 h=normalize(normalize(uSun)+normalize(uEye-vWorld));float spec=pow(max(0.,dot(n,h)),32.)*.09*uDetails;float materialFade=1.-clamp(length(vWorld-uEye)*.018,0.,1.);vec3 col=mix(uColor*(hemi+uTint*nd*.76)*(1.+(grain-.5)*.12*uDetails*materialFade)+uTint*spec,uColor,uGlow);if(uGrid>0.5){vec3 a=abs(n);vec2 uv=a.y>.65?vWorld.xz:(a.x>a.z?vWorld.zy:vWorld.xy);vec2 g=abs(fract(uv+.5)-.5);float ln=1.-smoothstep(.012,.035,min(g.x,g.y));vec2 g2=abs(fract(uv/3.+.5)-.5);float major=1.-smoothstep(.009,.021,min(g2.x,g2.y));col=mix(col,vec3(.96,.91,.80),max(ln*.18,major*.42));vec2 tile=fract(uv/3.);vec2 p=(tile-vec2(.035,.82))*vec2(16.,10.);float lab=0.;if(p.x>=0.&&p.x<2.6&&p.y>=0.&&p.y<1.){lab=max(six(p),six(p-vec2(1.65,0.)));lab=max(lab,max(seg(p,vec2(.95,.3),vec2(1.4,.7)),seg(p,vec2(.95,.7),vec2(1.4,.3))));}col=mix(col,vec3(.98,.94,.85),lab*.75);}gl_FragColor=vec4(mix(col,mix(vec3(.66,.77,.84),vec3(.79,.65,.49),1.-uTint.b),fog),1.);}`;

  function instancedWebGL2(raw: LegacyValue) {
    const perBox = new Set([
      "uCenter",
      "uSize",
      "uTerrain",
      "uColor",
      "uAngle",
      "uSlope",
      "uGlow",
      "uGrid",
    ]);
    const u: LegacyValue = {
      uCenter: [0, 0, 0],
      uSize: [1, 1, 1],
      uTerrain: [0, 0, 0, 0],
      uColor: [1, 1, 1],
      uAngle: [0],
      uSlope: [0],
      uGlow: [0],
      uGrid: [0],
    };
    const stride = 17;
    let queue = new Float32Array(stride * 2048),
      used = 0,
      capacity = queue.byteLength,
      instances: LegacyValue = null;
    function flush() {
      if (!used || !instances) return;
      raw.bindBuffer(raw.ARRAY_BUFFER, instances);
      if (capacity !== queue.byteLength) {
        capacity = queue.byteLength;
        raw.bufferData(raw.ARRAY_BUFFER, capacity, raw.DYNAMIC_DRAW);
      }
      raw.bufferSubData(raw.ARRAY_BUFFER, 0, queue, 0, used);
      raw.drawArraysInstanced(raw.TRIANGLES, 0, 36, used / stride);
      used = 0;
    }
    function initBatch(program: LegacyValue) {
      instances = raw.createBuffer();
      if (!instances) throw Error("WebGL2: kein Instanzpuffer");
      raw.bindBuffer(raw.ARRAY_BUFFER, instances);
      raw.bufferData(raw.ARRAY_BUFFER, capacity, raw.DYNAMIC_DRAW);
      for (const [name, count, offset] of [
        ["iCenter", 3, 0],
        ["iSize", 3, 3],
        ["iColor", 3, 6],
        ["iTerrain", 4, 9],
        ["iFlags", 4, 13],
      ]) {
        const location = raw.getAttribLocation(program, name);
        if (location < 0) continue;
        raw.enableVertexAttribArray(location);
        raw.vertexAttribPointer(
          location,
          count,
          raw.FLOAT,
          false,
          stride * 4,
          (offset as LegacyValue) * 4,
        );
        raw.vertexAttribDivisor(location, 1);
      }
    }
    return new Proxy(raw, {
      get(ctx, name) {
        if (name === "flush") return flush;
        if (name === "initBatch") return initBatch;
        if (name === "getUniformLocation")
          return (program: LegacyValue, uniform: LegacyValue) =>
            perBox.has(uniform)
              ? uniform
              : raw.getUniformLocation(program, uniform);
        if (
          name === "uniform1f" ||
          name === "uniform3f" ||
          name === "uniform4f" ||
          name === "uniform3fv"
        ) {
          return (loc: LegacyValue, ...v: LegacyValue[]) =>
            typeof loc === "string"
              ? (u[loc] = name === "uniform3fv" ? v[0] : v)
              : raw[name](loc, ...v);
        }
        if (name === "clear")
          return (bits: LegacyValue) => {
            flush();
            raw.clear(bits);
          };
        if (name === "drawArrays")
          return () => {
            if (used + stride > queue.length) {
              const grown = new Float32Array(queue.length * 2);
              grown.set(queue);
              queue = grown;
            }
            queue.set(u.uCenter, used);
            queue.set(u.uSize, used + 3);
            queue.set(u.uColor, used + 6);
            queue.set(u.uTerrain, used + 9);
            queue[used + 13] = u.uAngle[0];
            queue[used + 14] = u.uSlope[0];
            queue[used + 15] = u.uGrid[0];
            queue[used + 16] = u.uGlow[0];
            used += stride;
          };
        const value = Reflect.get(ctx, name, ctx);
        return typeof value === "function" ? value.bind(ctx) : value;
      },
    });
  }
  function glslForBackend(type: LegacyValue, src: LegacyValue) {
    if (rendererLabel !== "WebGL2") return src;
    const vertex = type === gl.VERTEX_SHADER;
    if (vertex) {
      src = src
        .replace(
          "uniform vec3 uCenter,uSize;uniform vec4 uTerrain;uniform float uAngle,uSlope;",
          "in vec3 iCenter,iSize,iColor;in vec4 iTerrain,iFlags;flat out vec3 vPaint,vFlags;flat out float vGlow;",
        )
        .replace(
          "void main(){",
          "void main(){vec3 uCenter=iCenter,uSize=iSize;vec4 uTerrain=iTerrain;float uAngle=iFlags.x,uSlope=iFlags.y;vPaint=iColor;vFlags=iFlags.xyz;vGlow=iFlags.w;",
        );
    } else {
      src = src
        .replace(
          "uniform vec3 uColor,uEye,uSun,uTint;uniform float uGlow,uGrid,uDetails,uFog;",
          "uniform vec3 uEye,uSun,uTint;uniform float uDetails,uFog;flat in vec3 vPaint,vFlags;flat in float vGlow;",
        )
        .replace(
          "void main(){",
          "void main(){vec3 uColor=vPaint;float uGlow=vGlow,uGrid=vFlags.z;",
        );
    }
    const converted = src
      .replace(/\battribute\b/g, "in")
      .replace(/\bvarying\b/g, vertex ? "out" : "in")
      .replace(/\bgl_FragColor\b/g, "outColor");
    return (
      "#version 300 es\n" +
      (vertex ? "" : "precision highp float;\nout vec4 outColor;\n") +
      converted
    );
  }
  function shader(type: LegacyValue, src: LegacyValue) {
    let s = gl.createShader(type);
    gl.shaderSource(s, glslForBackend(type, src));
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  function makeProgram() {
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    return program;
  }
  let prog;
  try {
    prog = makeProgram();
  } catch (error: LegacyValue) {
    if (rendererLabel !== "WebGL2") throw error;
    console.warn("WebGL2 fallback:", error);
    const replacement = canvas.cloneNode();
    canvas.replaceWith(replacement);
    (canvas as LegacyValue) = replacement;
    gl = softwareGL(canvas);
    rendererLabel = "Software";
    if (!gl) throw error;
    prog = makeProgram();
  }
  let verts: LegacyValue[] = [];
  function face(
    n: LegacyValue,
    a: LegacyValue,
    b: LegacyValue,
    c: LegacyValue,
    d: LegacyValue,
  ) {
    for (let p of [a, b, c, a, c, d]) verts.push(...p, ...n);
  }
  let A = -0.5,
    B = 0.5;
  face([0, 0, 1], [A, A, B], [B, A, B], [B, B, B], [A, B, B]);
  face([0, 0, -1], [B, A, A], [A, A, A], [A, B, A], [B, B, A]);
  face([1, 0, 0], [B, A, B], [B, A, A], [B, B, A], [B, B, B]);
  face([-1, 0, 0], [A, A, A], [A, A, B], [A, B, B], [A, B, A]);
  face([0, 1, 0], [A, B, B], [B, B, B], [B, B, A], [A, B, A]);
  face([0, -1, 0], [A, A, A], [B, A, A], [B, A, B], [A, A, B]);
  let buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  for (let [name, offset] of [
    ["aPos", 0],
    ["aNormal", 12],
  ]) {
    let loc = gl.getAttribLocation(prog, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, offset);
  }
  let U: Record<string, LegacyValue> = {};
  for (let n of [
    "uVP",
    "uCenter",
    "uSize",
    "uAngle",
    "uColor",
    "uEye",
    "uGlow",
    "uGrid",
    "uSlope",
    "uSun",
    "uTint",
    "uDetails",
    "uFog",
    "uTerrain",
  ])
    U[n] = gl.getUniformLocation(prog, n);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.075, 0.105, 0.15, 1);
  gl.initBatch?.(prog);
  function mul(a: LegacyValue, b: LegacyValue) {
    let r = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let row = 0; row < 4; row++)
        for (let k = 0; k < 4; k++)
          r[c * 4 + row] += a[k * 4 + row] * b[c * 4 + k];
    return r;
  }
  function perspective(
    f: LegacyValue,
    aspect: LegacyValue,
    near: LegacyValue,
    far: LegacyValue,
  ) {
    let t = 1 / Math.tan(f / 2);
    return new Float32Array([
      t / aspect,
      0,
      0,
      0,
      0,
      t,
      0,
      0,
      0,
      0,
      (far + near) / (near - far),
      -1,
      0,
      0,
      (2 * far * near) / (near - far),
      0,
    ]);
  }
  function view(x: number, y: number, z: number, yaw: number, pitch: number) {
    let r = [Math.cos(yaw), 0, Math.sin(yaw)],
      f = [
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        -Math.cos(yaw) * Math.cos(pitch),
      ],
      u = [
        -Math.sin(yaw) * Math.sin(pitch),
        Math.cos(pitch),
        Math.cos(yaw) * Math.sin(pitch),
      ],
      b = f.map((v) => -v),
      dot = (v: LegacyValue) => v[0] * x + v[1] * y + v[2] * z;
    return new Float32Array([
      r[0],
      u[0],
      b[0],
      0,
      r[1],
      u[1],
      b[1],
      0,
      r[2],
      u[2],
      b[2],
      0,
      -dot(r),
      -dot(u),
      -dot(b),
      1,
    ]);
  }
  const palette = {
    floor: [0.17, 0.23, 0.29],
    wall: [0.25, 0.33, 0.41],
    dark: [0.09, 0.14, 0.19],
    steel: [0.37, 0.46, 0.51],
    teal: [0.21, 0.95, 0.79],
    orange: [1, 0.52, 0.24],
  };
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: LegacyValue,
    c: LegacyValue,
    rot = 0,
    glow = 0,
    grid = 0,
    slope = 0,
  ) {
    gl.uniform3f(U.uCenter, x, y, z);
    gl.uniform3f(U.uSize, w, h, d);
    gl.uniform1f(U.uAngle, rot);
    gl.uniform3fv(U.uColor, c);
    gl.uniform1f(U.uGlow, glow);
    gl.uniform1f(U.uGrid, grid);
    gl.uniform1f(U.uSlope, slope);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
  }
  const ROYALE_BOTS = 99;
  let br: LegacyValue = null,
    navOriginX = 0,
    navOriginZ = 0,
    navCell = 2,
    navHeight: LegacyValue[] = [],
    navNext: LegacyValue[] = [],
    navGoal = -1,
    navReady = false;
  let mapFilter = "all";
  let bossKills = 0,
    goal = 0,
    roundTime = 0;
  let mapIndex = 10,
    matchType = "survival",
    botCount = 16,
    difficulty = 1,
    aim = false,
    won = false,
    feed: LegacyValue[] = [],
    gunStep = 0,
    nav: LegacyValue[] = [],
    navTime = 0;
  let HALF = 64,
    NAVSIZE = 64;
  const NAVCELL = 2;
  let navPass: LegacyValue[] = [];
  const PR = 0.2,
    PH = 1.48,
    EYE = 1.42,
    STEP = 0.27;
  let blocks: LegacyValue[] = [],
    ramps: LegacyValue[] = [],
    extra: LegacyValue[] = [],
    solids: LegacyValue[] = [];
  function applyMap() {
    let m = maps[mapIndex];
    if (mode === "menu") {
      br = null;
      enemies = [];
      pickups = [];
    }
    HALF = m.size / 2;
    NAVSIZE = m.royale ? 41 : Math.ceil(m.size / NAVCELL);
    navCell = NAVCELL;
    navOriginX = navOriginZ = -HALF;
    navReady = false;
    navGoal = -1;
    ({ blocks, ramps, extra } = mapGeometry(m, mapIndex));
    solids = blocks.concat(extra);
    navPass = [];
    palette.floor = m.floor;
    palette.wall = m.wall;
    palette.teal = m.accent;
    gl.clearColor(
      ...({
        industry: [0.56, 0.6, 0.61],
        town: [0.8, 0.82, 0.78],
        port: [0.57, 0.65, 0.68],
        city: [0.64, 0.7, 0.73],
        snow: [0.72, 0.79, 0.83],
        matrix: [0.57, 0.72, 0.86],
        forest: [0.61, 0.71, 0.67],
      }[m.style] || [0.65, 0.73, 0.8]),
      1,
    );
    navTime = 0;
  }
  applyMap();
  const previewCache = new WeakMap<object, string>();
  function mapPreview(m: LegacyValue) {
    const saved = previewCache.get(m);
    if (saved) return saved;
    const markup = renderMapPreview(m);
    previewCache.set(m, markup);
    return markup;
  }
  function renderMapPreview(m: LegacyValue) {
    if (m.royale) return islandPreview();
    let h = m.size / 2,
      { blocks, ramps } = mapGeometry(m, maps.indexOf(m));
    const rgb = (a: LegacyValue) =>
      "rgb(" + a.map((v: LegacyValue) => Math.round(v * 255)).join(",") + ")";
    return `<svg viewBox="0 0 ${m.size} ${m.size}" preserveAspectRatio="xMidYMid meet" aria-label="Kartenplan"><rect width="${m.size}" height="${m.size}" fill="${rgb(m.floor)}"/><path d="M0 ${h}H${m.size}M${h} 0V${m.size}" stroke="#ffffff18" stroke-width="${m.size * 0.065}"/>${blocks.map((b) => `<rect x="${h + b.x - b.w / 2}" y="${h + b.z - b.d / 2}" width="${b.w}" height="${b.d}" fill="${b.mat === "tree" ? "#43563a" : m.style === "matrix" && b.mat === "gray" ? "#514c49" : rgb(m.wall)}" stroke="#1119" stroke-width="${m.size * 0.004}"/>`).join("")}${ramps
      .filter((b) => !b.roof)
      .map(
        (b) =>
          `<rect x="${h + b.x - b.w / 2}" y="${h + b.z - b.d / 2}" width="${b.w}" height="${b.d}" fill="#caa36b"/>`,
      )
      .join(
        "",
      )}<circle cx="${h + m.spawn[0]}" cy="${h + m.spawn[1]}" r="${m.size * 0.014}" fill="#fff"/></svg>`;
  }
  function inside(b: LegacyValue, x: number, z: number, r = 0) {
    let dx = Math.max(0, Math.abs(x - b.x) - b.w / 2),
      dz = Math.max(0, Math.abs(z - b.z) - b.d / 2);
    return r
      ? dx * dx + dz * dz < r * r
      : Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2;
  }
  function rampTop(b: LegacyValue, z: number, x = b.x) {
    return (
      b.base +
      b.h *
        clamp(
          0.5 + (b.axis === "x" ? (x - b.x) / b.w : (z - b.z) / b.d) * b.slope,
          0,
          1,
        )
    );
  }
  function surface(x: number, z: number, feet = 0, step = STEP, r = 0) {
    let floor = maps[mapIndex].royale
      ? terrain(x, z) <= feet + step
        ? terrain(x, z)
        : 0
      : 0;
    for (let b of nearby(x, z, solids)) {
      let top = b.base + b.h;
      if (inside(b, x, z, r) && top <= feet + step + 1e-5)
        floor = Math.max(floor, top);
    }
    for (let b of nearby(x, z, ramps)) {
      let top = rampTop(b, z, x);
      if (inside(b, x, z, r) && top <= feet + step + 1e-5)
        floor = Math.max(floor, top);
    }
    return floor;
  }
  function blocked(
    x: number,
    z: number,
    r: LegacyValue,
    feet = 0,
    height = PH,
  ) {
    if (Math.abs(x) > HALF - 0.57 - r || Math.abs(z) > HALF - 0.57 - r)
      return true;
    return (
      nearby(x, z, solids).some(
        (b: LegacyValue) =>
          inside(b, x, z, r) &&
          b.base + b.h > feet + 0.035 &&
          b.base < feet + height - 0.015,
      ) ||
      nearby(x, z, ramps).some(
        (b: LegacyValue) =>
          inside(b, x, z, r) &&
          rampTop(b, z, x) > feet + 0.035 &&
          b.base < feet + height - 0.015,
      )
    );
  }
  function move(o: LegacyValue, dx: number, dz: number, r: LegacyValue) {
    let isP = o === player,
      feet = isP ? o.y - EYE : o.floor || 0,
      height = isP ? PH : 1.75 * o.type.scale;
    let count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.075));
    for (let i = 0; i < count; i++)
      for (let axis of ["x", "z"]) {
        let x = o.x + (axis === "x" ? dx / count : 0),
          z = o.z + (axis === "z" ? dz / count : 0);
        if (
          maps[mapIndex].royale &&
          Math.abs(feet - terrain(o.x, o.z)) < 0.08 &&
          (isP ? o.vy <= 0 : o.airV === undefined)
        ) {
          let g = terrain(x, z);
          if (!blocked(x, z, r, g, height) && Math.abs(g - feet) < STEP) {
            feet = g;
            o.x = x;
            o.z = z;
            if (isP) o.y = g + EYE;
            else o.floor = g;
            continue;
          }
        }
        if (maps[mapIndex].royale && terrain(x, z) > feet + STEP) continue;
        let grounded =
            Math.abs(feet - surface(o.x, o.z, feet, 0.025, r)) < 0.055,
          next = surface(x, z, feet, grounded ? STEP : 0.02, r),
          candidate = Math.max(feet, next);
        if (!blocked(x, z, r, candidate, height)) {
          o.x = x;
          o.z = z;
          if (candidate > feet) {
            feet = candidate;
            if (isP) {
              o.y = feet + EYE;
              o.vy = Math.max(0, o.vy);
            } else o.floor = feet;
          }
        }
      }
    if (!isP) o.floor = feet;
  }
  function vertical(p: LegacyValue, dt: number) {
    let old = p.y - EYE;
    p.vy -= 15 * dt;
    let next = old + p.vy * dt;
    if (p.vy > 0) {
      for (let b of nearby(p.x, p.z, solids).concat(nearby(p.x, p.z, ramps)))
        if (
          inside(b, p.x, p.z, PR) &&
          old + PH <= b.base + 0.025 &&
          next + PH >= b.base
        ) {
          next = Math.min(next, b.base - PH);
          p.vy = 0;
        }
    } else {
      let ground = Math.max(
        maps[mapIndex].royale ? terrain(p.x, p.z) : 0,
        surface(p.x, p.z, old, 0.025, PR),
      );
      if (next <= ground) {
        next = ground;
        p.vy = 0;
      }
    }
    p.y = next + EYE;
  }
  function safeSpawn(x: number, z: number) {
    return (
      findArenaSpawn([x, z], HALF, (px, pz) => !blocked(px, pz, PR, 0, PH)) ??
      maps[mapIndex].spawn
    );
  }

  function matrixWorld() {
    const gray = [0.38, 0.33, 0.32],
      orange = [0.96, 0.65, 0.16],
      dark = [0.28, 0.25, 0.25];
    box(0, -0.18, 0, HALF * 2, 0.35, HALF * 2, gray, 0, 0, 1);
    if (gl.isSoftware) {
      gl.flush();
      gl.groundShadows();
    }
    for (let side of [-1, 1]) {
      box(side * HALF, 2.3, 0, 1, 4.6, HALF * 2 + 1, orange, 0, 0, 1);
      box(0, 2.3, side * HALF, HALF * 2 + 1, 4.6, 1, orange, 0, 0, 1);
      box(side * HALF, 4.8, 0, 1, 0.4, HALF * 2 + 1, gray, 0, 0, 1);
      box(0, 4.8, side * HALF, HALF * 2 + 1, 0.4, 1, gray, 0, 0, 1);
    }
    for (let b of blocks) {
      let c = b.mat === "gray" ? gray : orange;
      box(b.x, b.base + b.h / 2, b.z, b.w, b.h, b.d, c, 0, 0, 1);
    }
    for (let b of ramps)
      box(
        b.x,
        b.base + b.h / 2,
        b.z,
        b.w,
        b.h,
        b.d,
        b.roof ? dark : orange,
        0,
        0,
        1,
        b.slope,
      );
    // pitched roof above the main building

    // open steel lattice towers and handrail details
    for (let [x, z] of [
      [11.2, 4.2],
      [15.9, 4.2],
      [-1.2, -4.25],
    ]) {
      for (let dx of [-0.26, 0.26])
        for (let dz of [-0.26, 0.26])
          box(x + dx, 2.8, z + dz, 0.1, 5.6, 0.1, dark);
      for (let y = 0.35; y < 5.6; y += 0.65) {
        for (let dz of [-0.26, 0.26]) box(x, y, z + dz, 0.62, 0.09, 0.08, dark);
        for (let dx of [-0.26, 0.26]) box(x + dx, y, z, 0.08, 0.09, 0.62, dark);
        for (let j = 0; j < 5; j++)
          for (let dz of [-0.26, 0.26])
            box(
              x - 0.22 + j * 0.11,
              y + j * 0.12,
              z + dz,
              0.12,
              0.17,
              0.08,
              dark,
            );
      }
    }
  }
  function world() {
    if (maps[mapIndex].royale) {
      islandWorld();
      return;
    }
    let p = palette,
      m = maps[mapIndex],
      st = m.style;
    if (st === "matrix") {
      matrixWorld();
      return;
    }
    box(0, -0.18, 0, HALF * 2, 0.35, HALF * 2, p.floor);
    if (gl.isSoftware) {
      gl.flush();
      gl.groundShadows();
    }
    if (st === "port") {
      box(0, 0.01, 0, 16, 0.028, HALF * 2 - 1, [0.18, 0.21, 0.23]);
      for (const x of [-10.8, 10.8]) {
        box(x, 0.035, 0, 0.17, 0.011, HALF * 2 - 2, p.teal);
        for (let z = -HALF + 6; z < HALF - 4; z += 8)
          box(x * 0.78, 0.035, z, 0.18, 0.012, 3.8, [0.58, 0.59, 0.56]);
      }
      if (m.name === "Docklands")
        for (const z of [-34, 34])
          for (let i = -6; i <= 6; i++)
            box(
              i * 2.15,
              0.036,
              z,
              1.05,
              0.015,
              4.0,
              i % 2 ? [0.27, 0.28, 0.25] : [0.67, 0.51, 0.21],
            );
    } else if (st === "industry") {
      for (let i = -HALF + 4; i <= HALF - 4; i += 6) {
        box(i, 0.006, 0, 0.035, 0.012, HALF * 2 - 1, p.steel);
        box(0, 0.006, i, HALF * 2 - 1, 0.012, 0.035, p.steel);
      }
    } else if (st === "city") {
      box(0, 0.01, 0, 9, 0.025, HALF * 2 - 1, [0.17, 0.19, 0.22]);
      box(0, 0.015, 0, HALF * 2 - 1, 0.025, 8, [0.17, 0.19, 0.22]);
      for (let i = -HALF + 4; i < HALF - 3; i += 5) {
        box(0, 0.035, i, 0.1, 0.01, 2.4, p.teal);
        box(i, 0.035, 0, 2.4, 0.01, 0.1, p.teal);
      }
    } else {
      for (let i = -HALF + 8; i < HALF - 3; i += 8)
        box(
          i,
          0.005,
          0,
          0.035,
          0.01,
          HALF * 2 - 1,
          m.floor.map((v) => v * 0.87),
        );
    }
    for (let s of [-1, 1]) {
      box(s * HALF, 2.5, 0, 1, 5, HALF * 2 + 1, p.wall);
      box(0, 2.5, s * HALF, HALF * 2 + 1, 5, 1, p.wall);
      box(s * (HALF - 0.52), 1, 0, 0.08, 0.08, HALF * 2 - 1, p.teal, 0, 0);
      box(0, 1, s * (HALF - 0.52), HALF * 2 - 1, 0.08, 0.08, p.teal, 0, 0);
      for (let i = -HALF + 8; i <= HALF - 8; i += 8) {
        box(s * (HALF - 0.7), 2.5, i, 0.45, 5, 0.65, p.dark);
        box(i, 2.5, s * (HALF - 0.7), 0.65, 5, 0.45, p.dark);
      }
    }
    if (m.name === "Crossroads") {
      for (const x of [-5.2, 5.2])
        for (const z of [-5.2, 5.2])
          for (let i = -2; i <= 2; i++)
            box(
              x + (x < 0 ? -0.47 : 0.47) + i * 0.68,
              0.043,
              z,
              0.43,
              0.014,
              2.4,
              [0.7, 0.69, 0.63],
            );
      for (const z of [-26, 34])
        for (const x of [-7, 7])
          box(x, 0.032, z, 4.55, 0.026, 6.15, [0.25, 0.25, 0.23]);
    }
    const colors: Record<string, number[]> = {
      "cargo-red": [0.68, 0.22, 0.15],
      "cargo-blue": [0.15, 0.42, 0.52],
      "cargo-rust": [0.72, 0.44, 0.17],
      gantry: [0.91, 0.56, 0.14],
      warehouse: [0.38, 0.43, 0.45],
      glass: [0.3, 0.42, 0.49],
      brick: [0.51, 0.34, 0.3],
      concrete: [0.56, 0.54, 0.48],
      planter: [0.25, 0.34, 0.29],
      barrier: [0.53, 0.5, 0.4],
      generator: [0.3, 0.39, 0.39],
      parking: [0.42, 0.45, 0.46],
    };
    for (let [i, b] of blocks.entries()) {
      if (st === "forest" && b.mat === "tree") {
        box(b.x, 3.5, b.z, b.w, 7, b.d, [0.26, 0.19, 0.12]);
        for (let k = 0; k < 4; k++)
          box(
            b.x,
            4.7 + k * 1.1,
            b.z,
            5.5 - k,
            1.6,
            5.5 - k,
            [0.17 + k * 0.025, 0.29 + k * 0.02, 0.16],
            Math.PI / 4,
          );
        continue;
      }
      const special = b.mat ? colors[b.mat] : undefined;
      const d = Math.hypot(b.x - player.x, b.z - player.z);
      let c =
        special ??
        (st === "port"
          ? [
              [0.72, 0.25, 0.17],
              [0.15, 0.42, 0.55],
              [0.66, 0.47, 0.2],
            ][i % 3]
          : p.wall);
      if (b.base === 0 && special && d < 105)
        box(
          b.x + 0.2,
          0.065,
          b.z - 0.26,
          b.w + 0.38,
          0.012,
          b.d + 0.4,
          [0.11, 0.14, 0.15],
        );
      box(
        b.x,
        b.base + b.h / 2,
        b.z,
        b.w,
        b.h,
        b.d,
        c,
        0,
        b.mat === "gantry" ? 0.075 : 0,
      );

      if (b.mat === "gantry") {
        const tall = b.h > 8;
        if (tall) {
          for (let t = 1; t < b.h - 1; t += 1.46)
            box(
              b.x,
              b.base + t,
              b.z,
              b.w + 0.1,
              0.12,
              b.d + 0.1,
              [0.34, 0.34, 0.28],
            );
          box(
            b.x,
            b.base + b.h - 0.6,
            b.z,
            b.w + 0.09,
            0.44,
            b.d + 0.09,
            [0.96, 0.79, 0.43],
            0,
            0.09,
          );
        } else if (b.w > 10) {
          box(
            b.x,
            b.base + b.h - 0.2,
            b.z,
            b.w,
            0.17,
            b.d + 0.12,
            [0.98, 0.7, 0.3],
            0,
            0.13,
          );
          for (let t = -b.w / 2 + 1; t < b.w / 2 - 1; t += 3)
            box(
              b.x + t,
              b.base + b.h / 2,
              b.z,
              0.15,
              b.h * 0.82,
              b.d + 0.13,
              [0.32, 0.32, 0.28],
            );
        }
        continue;
      }

      if (b.mat === "planter" || b.mat === "barrier" || b.mat === "generator") {
        box(
          b.x,
          b.base + b.h + 0.025,
          b.z,
          b.w + 0.08,
          0.07,
          b.d + 0.08,
          b.mat === "planter" ? [0.27, 0.43, 0.31] : [0.23, 0.27, 0.25],
        );
        if (b.mat !== "planter")
          for (const dz of [-b.d / 2 - 0.022, b.d / 2 + 0.022])
            for (let k = -1; k <= 1; k++)
              box(
                b.x + k * b.w * 0.23,
                b.base + b.h * 0.71,
                b.z + dz,
                b.w * 0.098,
                0.115,
                0.045,
                p.teal,
                0,
                0.22,
              );
        continue;
      }

      if (b.mat?.startsWith("cargo-") && d < 105) {
        const shade = c.map((v) => v * 0.68);
        for (let q = -b.w / 2 + 0.26; q < b.w / 2 - 0.16; q += 0.54)
          for (const j of [-1, 1])
            box(
              b.x + q,
              b.base + b.h / 2,
              b.z + j * (b.d / 2 + 0.027),
              0.075,
              b.h * 0.84,
              0.054,
              shade,
            );
        for (let q = -b.d / 2 + 0.3; q < b.d / 2 - 0.25; q += 0.65)
          for (const j of [-1, 1])
            box(
              b.x + j * (b.w / 2 + 0.023),
              b.base + b.h / 2,
              b.z + q,
              0.05,
              b.h * 0.84,
              0.07,
              shade,
            );
        for (const y of [b.base + 0.105, b.base + b.h - 0.11])
          box(
            b.x,
            y,
            b.z,
            b.w + 0.06,
            0.1,
            b.d + 0.06,
            c.map((v) => v * 0.56),
          );
        continue;
      }
      if (b.base > 0) continue;
      box(
        b.x,
        b.h + 0.03,
        b.z,
        b.w + 0.12,
        0.12,
        b.d + 0.12,
        st === "snow"
          ? [0.86, 0.94, 0.98]
          : st === "town"
            ? [0.63, 0.43, 0.27]
            : p.dark,
      );
      if (Math.hypot(b.x - player.x, b.z - player.z) > 46) continue;
      if (st === "city" || st === "town" || st === "snow" || st === "forest") {
        if (b.h > 2) {
          let wc =
            st === "town"
              ? [0.24, 0.39, 0.43]
              : b.mat === "glass"
                ? [0.19, 0.33, 0.41]
                : [0.16, 0.27, 0.36];
          for (let x = -b.w / 2 + 0.7; x < b.w / 2 - 0.2; x += 1.5)
            for (let y = 1.6; y < b.h - 0.5; y += 1.65)
              for (let k of [-1, 1])
                box(
                  b.x + x,
                  y,
                  b.z + k * (b.d / 2 + 0.025),
                  0.72,
                  0.82,
                  0.055,
                  wc,
                );
          if (b.mat === "glass" || b.mat === "brick") {
            for (let z = -b.d / 2 + 1; z < b.d / 2 - 0.5; z += 2.1)
              for (let y = 2; y < b.h - 1; y += 2.15)
                for (const k of [-1, 1])
                  box(
                    b.x + k * (b.w / 2 + 0.026),
                    y,
                    b.z + z,
                    0.054,
                    1.05,
                    0.92,
                    wc,
                  );
            for (const y of [1.35, b.h - 0.18])
              box(b.x, y, b.z, b.w + 0.1, 0.12, b.d + 0.1, p.dark);
          }
          for (let k of [-1, 1])
            box(b.x, 0.9, b.z + k * (b.d / 2 + 0.03), 0.9, 1.8, 0.07, p.dark);
        }
      } else if (st === "port") {
        for (let x = -b.w / 2 + 0.25; x < b.w / 2; x += 0.65)
          for (let k of [-1, 1])
            box(
              b.x + x,
              b.h / 2,
              b.z + k * (b.d / 2 + 0.025),
              0.08,
              b.h * 0.92,
              0.07,
              c.map((v) => v * 0.72),
            );
      } else {
        box(b.x, b.h * 0.25, b.z, b.w + 0.05, 0.14, b.d + 0.05, p.dark);
        for (let k of [-1, 1])
          box(
            b.x,
            b.h - 0.3,
            b.z + k * (b.d / 2 + 0.03),
            b.w * 0.7,
            0.07,
            0.07,
            p.teal,
            0,
            0.0,
          );
      }
    }
    for (let b of ramps)
      box(b.x, b.base + b.h / 2, b.z, b.w, b.h, b.d, p.wall, 0, 0, 0, b.slope);
    for (let x of [-17, 17])
      for (let z of [-17, 17]) {
        box(x, 0.025, z, 2, 0.04, 2, p.dark);
        box(x, 0.055, z, 1.5, 0.035, 0.1, p.teal, 0, 0.0);
      }
    if (st === "snow") {
      for (let x of [-17, 17])
        for (let z of [-12, 0, 12]) {
          box(x, 0.7, z, 0.3, 1.4, 0.3, [0.27, 0.2, 0.14]);
          for (let j = 0; j < 3; j++)
            box(
              x,
              1.3 + j * 0.48,
              z,
              1.3 - j * 0.35,
              0.6,
              1.3 - j * 0.35,
              [0.2, 0.36, 0.33],
              Math.PI / 4,
            );
        }
    }
  }
  let precisionShots: LegacyValue[] = [],
    zoomIndex = 0,
    opticReadAt = -1;
  function scoped() {
    return (
      mode === "playing" &&
      aim &&
      !wheelOpen &&
      !!weapons[player.weapon]?.zooms &&
      !br?.build &&
      !br?.pickaxe &&
      (!br || (br.phase === "ground" && $("bigMap").hidden))
    );
  }
  function currentZoom() {
    let w = weapons[player.weapon];
    return w.zooms?.[Math.min(zoomIndex, w.zooms.length - 1)] || 1;
  }
  function cameraFov() {
    let base = (gfx.fov * Math.PI) / 180;
    return scoped()
      ? 2 * Math.atan(Math.tan(base / 2) / currentZoom())
      : aim
        ? Math.PI / 3.6
        : player.sprint
          ? Math.PI / 2.43
          : base;
  }
  function opticHUD() {
    let active = scoped(),
      dot =
        mode === "playing" &&
        aim &&
        !active &&
        !wheelOpen &&
        !br?.build &&
        !br?.pickaxe &&
        (!br || (br.phase === "ground" && $("bigMap").hidden));
    $("optic").hidden = !active;
    $("dotSight").hidden = !dot;
    $("hud").classList.toggle("optic-active", active);
    $("hud").classList.toggle("dot-active", dot);
    if (!active) {
      opticReadAt = -1;
      return;
    }
    let w = weapons[player.weapon];
    $("opticZoom").textContent = currentZoom() + "×";
    $("opticStatus").textContent =
      player.reload > 0 ? "NACHLADEN" : player.cool > 0 ? "ZYKLUS" : "BEREIT";
    if (elapsed >= opticReadAt) {
      opticReadAt = elapsed + 0.22;
      let p = player,
        o = [p.x, p.y, p.z],
        d = [
          Math.sin(p.yaw) * Math.cos(p.pitch),
          Math.sin(p.pitch),
          -Math.cos(p.yaw) * Math.cos(p.pitch),
        ];
      let h = precisionImpact(o, d, w.reach as LegacyValue);
      $("opticRange").textContent =
        "DIST " + (h.t < w.reach! ? Math.round(h.t) + " u" : "—");
    }
  }
  let damageEvents: LegacyValue[] = [],
    lastWeapon = -1;
  let wheelOpen = false,
    bossClock = 24,
    bossAt = 12,
    bossSerial = 0,
    headFlash = 0;
  function selectWeapon(i: LegacyValue) {
    if (online.joinedGame) {
      if (
        i >= 0 &&
        i < weapons.length &&
        (!br || br.unlocked.has(i)) &&
        matchType !== "gun"
      )
        netWeapon = i;
      return;
    }
    if (matchType === "royale" && br && !br.unlocked.has(i)) {
      note("WAFFE ZUERST IN EINER KISTE FINDEN", 1.8);
      return;
    }
    if (i < 0 || i >= weapons.length || matchType === "gun") return;
    if (matchType === "royale" && br && (br.build || br.pickaxe))
      setBuild("weapon");
    player.weapon = i;
    zoomIndex = 0;
    opticReadAt = -1;
    aim = false;
    player.reload = 0;
    player.cool = 0.18;
    player.bloom = 0;
  }
  const categories = [
    { name: "PISTOLEN", short: "Pistole", ids: [4, 5, 11] },
    { name: "SMGs", short: "SMG", ids: [1, 9, 12] },
    { name: "KARABINER", short: "Karabiner", ids: [0, 10] },
    { name: "PRÄZISION", short: "Sniper / DMR", ids: [3, 7, 14] },
    { name: "SCHROTFLINTEN", short: "Shotgun", ids: [2, 8] },
    { name: "MASCHINENGEWEHRE", short: "LMG", ids: [6, 13] },
    { name: "SPEZIALWAFFEN", short: "Spezial", ids: [15, 16, 17, 18, 19, 20] },
  ];
  let wheelCat = 0;
  let wheelLevel = 0;
  function weaponIcon(id: LegacyValue) {
    let w = weapons[id],
      c = categories.find((c) => c.ids.includes(id))!.short,
      short = c === "Pistole",
      long = c === "Sniper / DMR",
      heavy = c === "LMG" || c === "Spezial";
    let end = short
      ? 91
      : long
        ? 205
        : heavy
          ? 188
          : [1, 9, 12].includes(id)
            ? [141, 151, 158][[1, 9, 12].indexOf(id)]
            : 164;
    if (id === 5) end = 111;
    if (id === 11) end = 125;
    if (id === 10) end = 178;
    if (id === 8) end = 184;
    return `<svg class="gunIcon" viewBox="0 0 220 70" aria-hidden="true"><g fill="currentColor"><path d="M${short ? 38 : 9} 27H${end - 24}V39H${short ? 38 : 9}Z"/><rect x="${end - 24}" y="30" width="29" height="5" rx="1"/><path d="M67 39H83L78 61H66Z"/>${short ? "" : `<path d="M11 28L36 22H60V39H36L13 48Z"/><path d="M96 39H111L118 57H100Z"/>`}${long ? '<rect x="88" y="17" width="52" height="8" rx="2"/><rect x="100" y="24" width="27" height="4"/>' : ""}${heavy ? '<rect x="96" y="39" width="26" height="20" rx="3"/>' : ""}</g></svg>`;
  }
  function wheelDraw() {
    let cx = 320,
      cy = 320,
      items = wheelLevel
        ? categories[wheelCat].ids
        : categories.map((_, i) => i),
      n = items.length,
      point = (r: LegacyValue, a: LegacyValue) => [
        cx + r * Math.sin(a),
        cy - r * Math.cos(a),
      ],
      path = (i: LegacyValue) => {
        let a = ((i - 0.5) * Math.PI * 2) / n + 0.025,
          b = ((i + 0.5) * Math.PI * 2) / n - 0.025,
          A = point(286, a),
          B = point(286, b),
          C = point(113, b),
          D = point(113, a);
        return `M${A} A286 286 0 0 1 ${B} L${C} A113 113 0 0 0 ${D} Z`;
      };
    $("buyTitle").textContent = wheelLevel
      ? categories[wheelCat].name
      : "Waffenkategorien";
    $("wheelSVG").innerHTML =
      items
        .map((id, i) => {
          let [x, y] = point(207, (i * 2 * Math.PI) / n),
            w = weapons[id],
            g = categories[id],
            active = wheelLevel
              ? id === player.weapon
              : g.ids.includes(player.weapon),
            locked =
              wheelLevel &&
              matchType === "royale" &&
              br &&
              !br.unlocked.has(id),
            icon = weaponIcon(wheelLevel ? id : g.ids[0]).replace(
              '<svg class="gunIcon"',
              `<svg x="${x - 58}" y="${y - 40}" width="116" height="37" class="gunIcon"`,
            );
          return `<g class="wheelOption ${locked ? "locked" : ""}" role="button" tabindex="0" aria-disabled="${!!locked}" aria-label="${wheelLevel ? w.name.slice(5) : g.name}" data-wheel-${wheelLevel ? "weapon" : "cat"}="${id}"><path d="${path(i)}" class="sector ${active ? "active" : ""}"/>${icon}<text x="${x}" y="${y + 10}" class="slotName">${wheelLevel ? w.name.slice(5) : g.name}</text><text x="${x}" y="${y + 25}" class="slotAmmo">${wheelLevel ? (locked ? "GESPERRT" : player.ammo[id] + " / " + player.reserve[id]) : g.ids.length + " Waffen"}</text>${wheelLevel ? `<text x="${x}" y="${y + 39}" class="slotAmmo">${w.dmg} DMG · ${Math.round(60 / w.delay)}/min</text>` : ""}</g>`;
        })
        .join("") +
      `<g class="wheelOption" data-wheel-back="1" role="button" tabindex="0"><circle cx="320" cy="320" r="105" class="wheelCenter"/><text x="320" y="309" class="wheelTitle">${wheelLevel ? "ZURÜCK" : "AUSRÜSTUNG"}</text><text x="320" y="332" class="wheelHint">${wheelLevel ? "Kategorien" : "Kategorie wählen"}</text><text x="320" y="350" class="wheelHint">${wheelLevel ? "" : "TAB · SCHLIESSEN"}</text></g>`;
  }
  function chooseCat(i: LegacyValue) {
    if (!categories[i]) return;
    wheelCat = i;
    wheelLevel = 1;
    wheelDraw();
  }
  function openWheel() {
    if (matchType === "royale" && br?.phase !== "ground") return;
    if (mode !== "playing" || matchType === "gun" || wheelOpen) return;
    wheelOpen = true;
    wheelLevel = 0;
    wheelCat = categories.findIndex((c) => c.ids.includes(player.weapon));
    fire = aim = false;
    keys.clear();
    $("wheel").hidden = false;
    wheelDraw();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  function closeWheel(relock = false) {
    if (!wheelOpen) return;
    wheelOpen = false;
    $("wheel").hidden = true;
    if (relock && mode === "playing") resume();
  }
  function wheelBack() {
    if (wheelLevel) {
      wheelLevel = 0;
      wheelDraw();
    } else closeWheel(true);
  }
  function wheelAction(e: LegacyValue) {
    let item = e.target.closest(
      "[data-wheel-cat],[data-wheel-weapon],[data-wheel-back]",
    );
    if (!item) return;
    if (item.dataset.wheelCat !== undefined) chooseCat(+item.dataset.wheelCat);
    else if (item.dataset.wheelWeapon !== undefined) {
      let id = +item.dataset.wheelWeapon;
      if (matchType === "royale" && br && !br.unlocked.has(id)) {
        return;
      }
      selectWeapon(id);
      closeWheel(true);
    } else if (wheelLevel) wheelBack();
  }
  $("wheel").addEventListener("click", wheelAction);
  $("wheel").addEventListener("keydown", (e) => {
    if (
      (e.key === "Enter" || e.key === " ") &&
      (e.target! as LegacyValue).closest(".wheelOption")
    ) {
      e.preventDefault();
      wheelAction(e);
    }
  });
  $("wheelCancel").onclick = () => closeWheel(true);
  function bossSpawn() {
    if (enemies.some((e) => e.boss)) return false;
    for (let i = 0; i < 240; i++) {
      let a = rand(0, Math.PI * 2),
        r = rand(9, 21),
        x = player.x + Math.cos(a) * r,
        z = player.z + Math.sin(a) * r;
      if (
        blocked(x, z, 0.72, 0, 2.9) ||
        dist(x - player.x, z - player.z) < 8 ||
        enemies.some((e) => dist(x - e.x, z - e.z) < 1.9)
      )
        continue;
      let hp = Math.round(
        (bossType.hp + wave * 300) * [0.75, 1, 1.3][difficulty],
      );
      enemies.push({
        x,
        z,
        type: bossType,
        hp,
        max: hp,
        phase: rand(0, 6),
        hurt: 0,
        attack: 2,
        boss: true,
        id: ++bossSerial,
        summon: 1.2,
      });
      note("OMEGA / BOSS ERSCHIENEN", 3);
      sfx("wave");
      return true;
    }
    return false;
  }
  function bossUpdate(dt: number) {
    if (!["survival", "boss"].includes(matchType)) return;
    let b = enemies.find((e) => e.boss);
    if (!b) {
      bossClock -= dt;
      if (bossClock <= 0 || kills >= bossAt) {
        if (bossSpawn()) {
          bossClock = 40;
          bossAt = kills + 15;
        } else bossClock = 2;
      }
      return;
    }
    b.summon -= dt;
    if (b.summon > 0) return;
    b.summon = 3.5;
    let count = enemies.filter((e) => e.guard).length;
    if (count >= 3) return;
    for (let i = 0; i < 60; i++) {
      let a = rand(0, Math.PI * 2),
        r = rand(2, 4.2),
        x = b.x + Math.sin(a) * r,
        z = b.z + Math.cos(a) * r;
      if (
        blocked(x, z, 0.48, b.floor || 0, 1.9) ||
        dist(x - player.x, z - player.z) < 2.4 ||
        enemies.some((e) => dist(x - e.x, z - e.z) < 1.1)
      )
        continue;
      enemies.push({
        x,
        z,
        floor: b.floor || 0,
        type: guardType,
        hp: guardType.hp,
        max: guardType.hp,
        phase: rand(0, 6),
        hurt: 0,
        attack: 1.5,
        guard: true,
        owner: b.id,
      });
      break;
    }
  }
  function hurtPlayer(n: LegacyValue) {
    let a = Math.min(player.armor || 0, n * 0.65);
    player.armor = Math.max(0, player.armor - a);
    player.hp = Math.max(0, player.hp - (n - a));
  }

  // Local render state, not replicated or used by the game simulation.
  let visualCorpses: LegacyValue[] = [];
  const actorMotion = new WeakMap<object, { x: number; z: number; at: number; gait: number; blend: number; speed: number; yaw: number; aiming: boolean; aimChanged: number }>();
  function robot(e: LegacyValue) {
    const s = e.type.scale, col = e.type.color;
    const targetYaw = e.yaw ?? Math.atan2(player.x - e.x, player.z - e.z);
    const now = performance.now();
    let m = actorMotion.get(e);
    if (!m) {
      m = { x: e.x, z: e.z, at: now, gait: e.phase || 0, blend: 0, speed: 0, yaw: targetYaw, aiming: false, aimChanged: -Infinity };
      actorMotion.set(e, m);
    }
    const dt = Math.min(0.1, Math.max(0, (now - m.at) / 1000));
    const travel = Math.hypot(e.x - m.x, e.z - m.z);
    if (dt > 0) {
      const grounded = e.airV === undefined && (e.state === undefined || e.state === "ground" || e.state === "landed");
      const moving = travel < 3 && grounded;
      m.speed += ((moving ? travel / dt : 0) - m.speed) * Math.min(1, dt * 13);
      m.blend += ((moving ? Math.min(1, travel / dt / 2.4) : 0) - m.blend) * Math.min(1, dt * 13);
      if (moving) m.gait = (m.gait + travel * 7.5 / s) % (Math.PI * 2);
      m.yaw += Math.atan2(Math.sin(targetYaw - m.yaw), Math.cos(targetYaw - m.yaw)) * Math.min(1, dt * 18);
    }
    m.x = e.x; m.z = e.z; m.at = now;
    const ang = m.yaw, co = Math.cos(ang), si = Math.sin(ang);
    const near = !gl.isSoftware && Math.hypot(e.x - player.x, e.z - player.z) < 30;
    const shade = e.hurt > 0 ? [0.85, 0.6, 0.45] : [0.32, 0.35, 0.32];
    const fabric = [0.17, 0.20, 0.18], armor = [0.21, 0.24, 0.23];
    const gloves = [0.11, 0.13, 0.12], metal = [0.13, 0.15, 0.17];
    const bob = Math.abs(Math.sin(m.gait)) * 0.035 * m.blend;
    function part(x: number, y: number, z: number, w: number, h: number, d: LegacyValue, c: LegacyValue, glow = 0) {
      box(e.x + (co * x + si * z) * s, y * s + (e.floor || 0),
        e.z + (-si * x + co * z) * s, w * s, h * s, d * s, c, ang, glow);
    }
    const typeIndex = types.indexOf(e.type);
    const modelIndex = e.isPeerPlayer ? 0 : e.botType !== undefined ? e.botType + 1 : e.boss ? 6 : e.guard ? 7 : Math.max(0, typeIndex) + 1;
    const airborne = e.airV !== undefined || (e.state && e.state !== "ground" && e.state !== "landed");
    const aiming=e.aimUntil>now;
    if(aiming!==m.aiming){m.aiming=aiming;m.aimChanged=now;}
    const clip = e.corpse ? "Death" : airborne ? "Jump" : e.shotUntil > now ? "Shoot" :
      e.reloadUntil > now ? "Reload" : (e.hurt > 0 || e.hitUntil > now) ? "Hit" :
      m.speed > 4.0 ? (aiming ? "Aim_Walk" : "Run") :
      m.speed > .20 ? (aiming ? "Aim_Walk" : "Walk") :
      now-m.aimChanged<360 ? (aiming?"Aim_In":"Aim_Out") : aiming?"Aim_Hold":"Idle";
    const rendered = near && !!gl.characterRenderer?.actor(
      e, modelIndex, e.x, e.floor || 0, e.z, ang, e.modelHeight ?? 1.75*s, clip, dt, e.weapon ?? 0, e.isPeerPlayer ? e.type.color : undefined,
    );
    if (e.corpse) return;
    if (!rendered) {
    part(0, 0.78 + bob, 0, 0.43, 0.22, 0.31, fabric);
    part(0, 1.09 + bob, 0, 0.54, 0.48, 0.33, shade);
    part(0, 1.49 + bob, 0, 0.36, 0.33, 0.35, armor);
    part(0, 1.51 + bob, 0.178, 0.30, 0.075, 0.045, col, 0.16);
    if (near) {
      part(0, 1.12 + bob, 0.16, 0.43, 0.36, 0.13, armor);
      part(0, 0.88 + bob, 0.17, 0.45, 0.09, 0.09, gloves);
      part(0, 1.64 + bob, -0.015, 0.29, 0.08, 0.31, shade);
      part(0, 1.38 + bob, 0.09, 0.24, 0.10, 0.23, gloves);
      part(0, 1.1 + bob, -0.20, 0.39, 0.39, 0.16, fabric);
      for (const i of [-1, 1]) {
        part(i * 0.13, 0.99 + bob, 0.24, 0.105, 0.17, 0.065, fabric);
        part(i * 0.275, 1.25 + bob, 0, 0.16, 0.16, 0.26, armor);
      }
    }
    // Arms and hands share the same held visual prop.
    const carry = 1.13 + bob, sway = Math.sin(m.gait) * 0.025 * m.blend;
    part(0.31, 1.14 + bob, 0.05, 0.17, 0.30, 0.20, fabric);
    part(-0.31, 1.14 + bob, 0.09, 0.17, 0.30, 0.23, fabric);
    part(0.25, carry - 0.11, 0.23 + sway, 0.16, 0.16, 0.28, shade);
    part(-0.19, carry - 0.08, 0.35 + sway, 0.18, 0.15, 0.31, shade);
    part(0.15, carry - 0.075, 0.34 + sway, 0.15, 0.15, 0.15, gloves);
    part(-0.03, carry - 0.055, 0.52 + sway, 0.15, 0.13, 0.17, gloves);
    part(0.12, carry, 0.39 + sway, 0.15, 0.15, 0.44, metal);
    part(0.12, carry, 0.67 + sway, 0.10, 0.10, 0.18, metal);
    if (near) {
      part(0.12, carry + 0.07, 0.40 + sway, 0.13, 0.045, 0.43, [0.25, 0.27, 0.28]);
      part(0.12, carry - 0.13, 0.41 + sway, 0.12, 0.19, 0.12, gloves);
      part(0.12, carry + 0.13, 0.38 + sway, 0.09, 0.07, 0.12, armor);
    }
    // Distance-driven gait, rather than a constant clock animation.
    for (const i of [-1, 1]) {
      const step = Math.sin(m.gait) * i * m.blend;
      const lift = Math.max(0, Math.cos(m.gait) * i) * m.blend * 0.12;
      const stride = step * 0.20;
      if (near) {
        part(i * 0.15, 0.60 + bob + lift * 0.4, stride * 0.40, 0.21, 0.33, 0.23, fabric);
        part(i * 0.15, 0.31 + lift, stride * 0.80, 0.19, 0.32, 0.21, fabric);
        part(i * 0.15, 0.43 + lift, stride * 0.65 + 0.10, 0.19, 0.15, 0.07, armor);
      } else {
        part(i * 0.15, 0.43 + lift, stride * 0.65, 0.21, 0.60, 0.23, fabric);
      }
      part(i * 0.15, 0.085 + lift, stride + 0.055, 0.23, 0.17, 0.32, gloves);
    }
    if (e.boss) {
      part(0, 1.04, -0.2, 0.78, 0.85, 0.23, [0.16, 0.17, 0.18]);
      for (let i of [-1, 1]) {
        part(i * 0.48, 1.18, 0, 0.39, 0.36, 0.48, [0.52, 0.25, 0.17]);
        part(i * 0.25, 1.78, 0, 0.13, 0.18, 0.15, col, 0.4);
      }
    }
    }
    if (e.hp < e.max) {
      box(
        e.x,
        2 * s + (e.floor || 0),
        e.z,
        0.72 * s,
        0.065,
        0.045,
        palette.dark,
        ang,
      );
      box(
        e.x,
        2 * s + 0.005 + (e.floor || 0),
        e.z,
        (0.72 * s * e.hp) / e.max,
        0.04,
        0.05,
        col,
        ang,
        1,
      );
    }
  }
  function sfx(kind: LegacyValue) {
    if (!sound) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") audio.resume().catch(() => {});
      let t = audio.currentTime,
        o = audio.createOscillator(),
        g = audio.createGain(),
        v = (
          {
            shot: [155, 45, 0.095, 0.07],
            shotgun: [85, 28, 0.2, 0.13],
            precision: [115, 30, 0.24, 0.14],
            hit: [460, 160, 0.08, 0.055],
            hurt: [100, 45, 0.15, 0.08],
            reload: [350, 610, 0.12, 0.04],
            wave: [330, 800, 0.3, 0.06],
            pickup: [650, 1100, 0.15, 0.05],
            swing: [210, 75, 0.15, 0.035],
            titan: [110, 42, .075, .055],
            nova: [530, 75, .32, .095],
            plasma: [770, 230, .17, .062],
            pulse: [1150, 130, .25, .085],
            shock: [330, 100, .20, .075],
            inferno: [90, 35, .14, .065],
          } as LegacyValue
        )[kind];
      if (!v) return;
      o.type =
        kind === "shot" || kind === "shotgun" || kind === "precision" || kind === "titan" || kind === "inferno"
          ? "sawtooth"
          : "triangle";
      o.frequency.setValueAtTime(v[0], t);
      o.frequency.exponentialRampToValueAtTime(v[1], t + v[2]);
      g.gain.setValueAtTime(v[3], t);
      g.gain.exponentialRampToValueAtTime(0.001, t + v[2]);
      o.connect(g);
      g.connect(audio.destination);
      o.start(t);
      o.stop(t + v[2]);
    } catch (e: LegacyValue) {}
  }
  function note(msg: LegacyValue, t = 2) {
    $("notice").textContent = msg;
    notice = t;
  }
  function nextWave() {
    wave++;
    queue = botCount + Math.min(18, (wave - 1) * 3);
    spawnTimer = 0.08;
    between = 0;
    player.hp = Math.min(100, player.hp + (wave > 1 ? 18 : 0));
    note("WELLE " + String(wave).padStart(2, "0") + " / KONTAKT", 2.4);
    sfx("wave");
  }
  function addVisualCorpse(target: LegacyValue) {
    if (!gl.characterRenderer) return;
    visualCorpses.push({ ...target, yaw: target.yaw ?? Math.atan2(player.x-target.x,player.z-target.z),
      corpse: true, deathUntil: performance.now()+1600, hp: 0 });
    if (visualCorpses.length>16) visualCorpses.shift();
  }
  function onKill(target: LegacyValue, weaponId = player.weapon) {
    addVisualCorpse(target);
    kills++;
    score += target.type.points * (player.double > 0 ? 2 : 1);
    if (target.boss) {
      bossKills++;
      bossClock = matchType === "boss" ? 6 : 40;
      bossAt = kills + 15;
      note("OMEGA BESIEGT / BONUS-LOOT", 3);
      player.hp = Math.min(100, player.hp + 30);
    }
    feed.unshift({
      msg: weapons[weaponId].name.slice(5) + "  /  " + target.type.name,
      t: 4,
    });
    feed = feed.slice(0, 4);
    if (matchType === "timed" && !target.boss && !target.guard) {
      queue++;
      player.hp = Math.min(100, player.hp + 3);
      if (kills >= goal) {
        won = true;
        menu("over");
      }
    }
    if (matchType === "boss" && bossKills >= goal) {
      won = true;
      menu("over");
    }
    if (matchType === "gun") {
      if (!target.boss && !target.guard) queue++;
      player.hp = Math.min(100, player.hp + 9);
      if (kills % 4 === 0) {
        gunStep++;
        if (gunStep >= weapons.length) {
          won = true;
          menu("over");
        } else {
          player.weapon = gunStep;
          player.ammo[gunStep] = weapons[gunStep].max;
          player.reserve[gunStep] = weapons[gunStep].max * 3;
          player.reload = 0;
          player.cool = 0.26;
          note("NEUE WAFFE / " + weapons[gunStep].name, 2);
          sfx("wave");
        }
      }
    }
  }

  function start() {
    visualCorpses = [];
    if (maps[mapIndex].royale) matchType = "royale";
    else if (matchType === "royale") matchType = "survival";
    br = null;
    $("buildHud").hidden = true;
    (document.querySelector(".weaponhud")! as LegacyValue).style.visibility =
      "";
    $("cross").style.visibility = "";
    $("brHUD").hidden = true;
    $("bigMap").hidden = true;
    applyMap();
    let spawnPoint =
      maps[mapIndex].spawn ||
      [
        [0, 13],
        [0, 14],
        [0, 16],
        [0, 15],
        [0, 15],
        [0, 16],
      ][mapIndex];
    spawnPoint = safeSpawn(...spawnPoint) as LegacyValue;
    player = {
      x: spawnPoint[0],
      z: spawnPoint[1],
      y: EYE,
      yaw: 0,
      pitch: 0,
      vy: 0,
      hp: 100,
      weapon: 0,
      ammo: weapons.map((w) => w.max),
      reserve: weapons.map((w) => w.max * 3),
      insta: 0,
      armor: 50,
      rapid: 0,
      double: 0,
      sprint: false,
      cool: 0,
      reload: 0,
      dash: 0,
      dashTime: 0,
      recoil: 0,
      muzzle: 0,
      bob: 0,
      walk: 0,
      bloom: 0,
    };
    enemies = [];
    pickups = [];
    sparks = [];
    traces = [];
    precisionShots = [];
    zoomIndex = 0;
    opticReadAt = -1;
    feed = [];
    damageEvents = [];
    gunStep = 0;
    won = false;
    aim = false;
    wave = score = kills = queue = between = damage = hit = elapsed = 0;
    navTime = 0;
    bossClock = 24;
    bossAt = 12;
    bossSerial = 0;
    headFlash = 0;
    bossKills = 0;
    goal = matchType === "timed" ? 35 : matchType === "boss" ? 3 : botCount;
    roundTime = 180;
    closeWheel(false);
    if (matchType === "royale") {
      startRoyale();
      resume();
      return;
    }
    nextWave();
    if (matchType === "boss") {
      queue = Math.min(botCount, 6);
      bossClock = 0.1;
    }
    updateNav();
    for (let i = 0, n = Math.min(botCount, queue); i < n; i++) {
      if (spawn()) queue--;
    }
    if (matchType === "gun")
      note("GUN GAME / " + weapons.length * 4 + " ELIMINIERUNGEN", 3);
    resume();
  }
  function resume() {
    mode = "playing";
    $("hud").hidden = false;
    $("overlay").hidden = true;
    keys.clear();
    fire = false;
    hud();
    if (matchType === "royale" && br) royaleHUD();
    try {
      let p = canvas.requestPointerLock();
      if (p?.catch) p.catch(() => lockFail());
    } catch (e: LegacyValue) {
      lockFail();
    }
  }
  function lockFail() {
    if (mode === "playing" && !wheelOpen) {
      menu("pause");
      $("error").textContent =
        "Maus konnte nicht erfasst werden. Klicke erneut auf Weiterspielen.";
    }
  }
  $("menu").onclick = (e) => {
    let tab: LegacyValue = e.target.closest("[data-home]");
    if (tab) {
      homePage = tab.dataset.home;
      menu("menu");
      $("overlay").scrollTop = 0;
      return;
    }
    let quick: LegacyValue = e.target.closest("[data-quick]");
    if (quick) {
      if (quick.hasAttribute("data-quick-play")) homePage = "play";
      if (quick.dataset.quick === "royale") {
        mapIndex = maps.length - 1;
        matchType = "royale";
        mapFilter = "br";
      } else if (maps[mapIndex].royale) {
        mapIndex = 10;
        matchType = "survival";
        mapFilter = "all";
      }
      applyMap();
      menu("menu");
      return;
    }
    let filter: LegacyValue = e.target.closest("[data-filter]");
    if (filter) {
      let y = $("overlay").scrollTop;
      mapFilter = filter.dataset.filter;
      menu("menu");
      $("overlay").scrollTop = y;
      document
        .querySelector<HTMLElement>('[data-filter][aria-pressed="true"]')
        ?.focus({ preventScroll: true });
      return;
    }
    let card: LegacyValue = e.target.closest("[data-map]");
    if (card) {
      let y = $("overlay").scrollTop;
      mapIndex = +card.dataset.map;
      if (maps[mapIndex].royale) matchType = "royale";
      else if (matchType === "royale") matchType = "survival";
      applyMap();
      menu("menu");
      $("overlay").scrollTop = y;
      document
        .querySelector<HTMLElement>('[data-map][aria-pressed="true"]')
        ?.focus({ preventScroll: true });
      return;
    }
    let a = (e.target.closest("[data-act]") as LegacyValue)?.dataset.act;
    if (a === "onlineLobby" || (a === "menu" && online.joinedGame))
      returnOnline();
    else if (a === "start") {
      online.joinedGame = false;
      netEyeFix = null;
      onlinePanels();
      start();
    } else if (a === "resume") resume();
    else if (a === "sound") {
      sound = !sound;
      syncGameplaySettings();
      saveGameplaySettings();
    } else if (a === "graphics") graphicsMenu();
    else if (a === "graphicsBack") menu(settingsFrom);
    else if (a === "gfxRestart") {
      saveGfx();
      try {
        sessionStorage.removeItem(gpuRecoveryKey);
      } catch {}
      location.reload();
    } else if (a === "gfxReset") {
      gfx = { ...defaults };
      saveGfx();
      let old = settingsFrom;
      mode = old;
      graphicsMenu();
    } else if (a === "menu" || a === "help") {
      if (a === "menu") homePage = "home";
      menu(a);
    }
  };
  let ignoreRecenterMotion = false;
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement === canvas) ignoreRecenterMotion = true;
    if (
      document.pointerLockElement !== canvas &&
      mode === "playing" &&
      !wheelOpen &&
      !netChatOpen
    )
      menu("pause");
  });
  document.addEventListener("pointerlockerror", lockFail);
  document.addEventListener("mousemove", (e) => {
    if (wheelOpen) return;
    if (mode === "playing" && document.pointerLockElement === canvas) {
      if (ignoreRecenterMotion) {
        ignoreRecenterMotion = false;
        if (Math.hypot(e.movementX, e.movementY) > 85) return;
      }
      let factor = scoped() ? 1 / currentZoom() : 1;
      player.yaw += e.movementX * 0.0022 * sens * factor;
      player.pitch = clamp(
        player.pitch - e.movementY * 0.0022 * sens * factor,
        -1.35,
        1.35,
      );
    }
  });
  document.addEventListener("mousedown", (e) => {
    if (
      mode === "playing" &&
      !wheelOpen &&
      document.pointerLockElement === canvas &&
      e.button === 0
    ) {
      fire = true;
      shoot();
    }
  });
  document.addEventListener("mouseup", (e) => {
    if (e.button === 0) fire = false;
    if (e.button === 2) aim = false;
  });
  document.addEventListener("mousedown", (e) => {
    if (
      e.button === 2 &&
      mode === "playing" &&
      !wheelOpen &&
      !br?.build &&
      !br?.pickaxe &&
      $("bigMap").hidden
    )
      aim = true;
  });
  document.addEventListener(
    "wheel",
    (e) => {
      if (!scoped()) return;
      e.preventDefault();
      let n = weapons[player.weapon].zooms!.length;
      zoomIndex = clamp(zoomIndex + (e.deltaY < 0 ? 1 : -1), 0, n - 1);
      opticReadAt = -1;
    },
    { passive: false },
  );
  document.addEventListener("contextmenu", (e) => {
    if (mode === "playing") e.preventDefault();
  });
  window.addEventListener("blur", () => {
    if (mode === "playing") menu("pause");
  });
  document.addEventListener("keydown", (e) => {
    if (mode !== "playing") return;
    let k = gameKey(e.code);
    if (onlineKeys(k, e)) return;
    if (k === "Tab") {
      e.preventDefault();
      if (matchType === "royale" && br && !$("bigMap").hidden) return;
      if (!e.repeat) {
        if (wheelOpen) wheelBack();
        else openWheel();
      }
      return;
    }
    if (wheelOpen) {
      if (k === "Escape") {
        e.preventDefault();
        wheelBack();
        return;
      }
      if (/^Digit[1-6]$/.test(k)) {
        let i = +k.slice(-1) - 1;
        if (!wheelLevel) chooseCat(i);
        else if (categories[wheelCat].ids[i] !== undefined) {
          let id = categories[wheelCat].ids[i];
          if (matchType !== "royale" || br.unlocked.has(id)) {
            selectWeapon(id);
            closeWheel(true);
          }
        }
      }
      return;
    }
    if (matchType === "royale" && br && royaleKey(k, e)) return;
    if (
      ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)
    )
      e.preventDefault();
    keys.add(k);
    if (k === "Escape") {
      menu("pause");
      return;
    }
    if (k === "KeyR") reload();
    if (matchType !== "gun" && /^Digit[1-6]$/.test(k) && !e.repeat) {
      let ids = categories[+k.slice(-1) - 1].ids;
      selectWeapon(ids[(ids.indexOf(player.weapon) + 1) % ids.length]);
    }
    if (
      (matchType === "royale" ? k === "KeyT" : k === "KeyQ") &&
      !e.repeat &&
      player.dash <= 0
    ) {
      player.dash = 2.4;
      player.dashTime = 0.17;
    }
    if (
      k === "Space" &&
      !e.repeat &&
      Math.abs(
        player.y - EYE - surface(player.x, player.z, player.y - EYE, 0.025, PR),
      ) < 0.05
    )
      player.vy = 6.1;
  });
  document.addEventListener("keyup", (e) => {
    keys.delete(gameKey(e.code));
  });
  function reload() {
    if (online.joinedGame) {
      netActions |= NET_KEYS.Reload;
      return;
    }
    let p = player,
      w = weapons[p.weapon];
    if (
      mode === "playing" &&
      !br?.pickaxe &&
      !br?.build &&
      !br?.pickaxe &&
      !p.reload &&
      p.ammo[p.weapon] < w.max &&
      p.reserve[p.weapon] > 0
    ) {
      p.reload = w.reload;
      sfx("reload");
    }
  }
  function rayBox(
    o: LegacyValue,
    d: LegacyValue,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    depth: number,
    limit = 300,
  ) {
    let lo = 0,
      hi = limit;
    for (let i = 0; i < 3; i++) {
      let c = [x, y, z][i],
        s = [w, h, depth][i] / 2;
      if (Math.abs(d[i]) < 1e-7) {
        if (o[i] < c - s || o[i] > c + s) return Infinity;
        continue;
      }
      let a = (c - s - o[i]) / d[i],
        b = (c + s - o[i]) / d[i];
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
      if (lo > hi) return Infinity;
    }
    return lo;
  }
  function rayRamp(
    o: LegacyValue,
    d: LegacyValue,
    b: LegacyValue,
    limit = 300,
  ) {
    let lo = 0,
      hi = limit;
    let planes = [
      [1, 0, 0, b.x + b.w / 2],
      [-1, 0, 0, -b.x + b.w / 2],
      [0, 0, 1, b.z + b.d / 2],
      [0, 0, -1, -b.z + b.d / 2],
      [0, -1, 0, -b.base],
      b.axis === "x"
        ? [
            (-b.h * b.slope) / b.w,
            1,
            0,
            b.base + b.h / 2 - (b.h * b.slope * b.x) / b.w,
          ]
        : [
            0,
            1,
            (-b.h * b.slope) / b.d,
            b.base + b.h / 2 - (b.h * b.slope * b.z) / b.d,
          ],
    ];
    for (let [x, y, z, c] of planes) {
      let a = x * o[0] + y * o[1] + z * o[2] - c,
        k = x * d[0] + y * d[1] + z * d[2];
      if (Math.abs(k) < 1e-8) {
        if (a > 0) return Infinity;
      } else if (k > 0) hi = Math.min(hi, -a / k);
      else lo = Math.max(lo, -a / k);
      if (lo > hi) return Infinity;
    }
    return lo;
  }
  function wallHit(o: LegacyValue, d: LegacyValue, limit = 300) {
    let t = limit;
    for (let b of solids) {
      if (
        maps[mapIndex].royale &&
        (Math.abs(o[0] - b.x) > limit + b.w / 2 ||
          Math.abs(o[2] - b.z) > limit + b.d / 2)
      )
        continue;
      t = Math.min(
        t,
        rayBox(o, d, b.x, b.base + b.h / 2, b.z, b.w, b.h, b.d, limit),
      );
    }
    for (let b of ramps) {
      if (
        Math.abs(o[0] - b.x) > limit + b.w / 2 ||
        Math.abs(o[2] - b.z) > limit + b.d / 2
      )
        continue;
      t = Math.min(t, rayRamp(o, d, b, limit));
    }
    for (let s of [-1, 1]) {
      t = Math.min(
        t,
        rayBox(o, d, s * HALF, 2.5, 0, 1, 5, HALF * 2 + 1, limit),
        rayBox(o, d, 0, 2.5, s * HALF, HALF * 2 + 1, 5, 1, limit),
      );
    }
    if (maps[mapIndex].royale) {
      let gap = (q: LegacyValue) =>
        o[1] + d[1] * q - terrain(o[0] + d[0] * q, o[2] + d[2] * q);
      for (
        let a = 0, b = Math.min(4, t);
        b > a;
        a = b, b = Math.min(t, b + 4)
      ) {
        if (gap(b) <= 0) {
          for (let i = 0; i < 10; i++) {
            let m = (a + b) / 2;
            if (gap(m) > 0) a = m;
            else b = m;
          }
          t = Math.min(t, b);
          break;
        }
      }
    } else if (d[1] < -0.0001) {
      let g = -o[1] / d[1];
      if (g >= 0) t = Math.min(t, g);
    }
    return t;
  }
  function burst(x: number, y: number, z: number, c: LegacyValue) {
    for (let i = 0; i < 8; i++)
      sparks.push({
        x,
        y,
        z,
        vx: rand(-3, 3),
        vy: rand(0, 3),
        vz: rand(-3, 3),
        t: rand(0.16, 0.4),
        c,
      });
  }
  function precisionImpact(o: LegacyValue, d: LegacyValue, limit: number) {
    let t = wallHit(o, d, limit),
      target: LegacyValue = null,
      head = false;
    for (let e of enemies) {
      if (
        e.hp <= 0 ||
        Math.abs(o[0] - e.x) > limit + 2 ||
        Math.abs(o[2] - e.z) > limit + 2
      )
        continue;
      const kind = e.botType ?? (e.boss ? 5 : e.guard ? 6 : types.indexOf(e.type));
      const yaw = e.yaw ?? Math.atan2(player.x-e.x,player.z-e.z);
      const region = characterHit(o,d,e.x,e.floor||0,e.z,yaw,e.modelHeight??1.75*e.type.scale,kind,limit);
      const v = region.distance;
      if (v < t) {
        t = v;
        target = e;
        head = region.head;
      }
    }
    return { t, target, head };
  }
  function tickPrecision(dt: number) {
    let keep: LegacyValue[] = [];
    for (let b of precisionShots) {
      let w = weapons[b.id],
        remaining = dt,
        alive = true;
      while (remaining > 1e-6 && alive) {
        let step = Math.min(
          remaining,
          0.012,
          (w.reach! - b.distance) / Math.max(1, w.flight as LegacyValue),
        );
        if (step < 1e-6) {
          alive = false;
          break;
        }
        let o = b.pos,
          delta = [
            b.v[0] * step,
            b.v[1] * step - 0.5 * w.arc! * step * step,
            b.v[2] * step,
          ],
          len = Math.hypot(...delta),
          dir = delta.map((x) => x / len),
          h = precisionImpact(o, dir, len);
        b.pos = o.map((x: number, i: LegacyValue) => x + dir[i] * h.t);
        b.distance += h.t;
        b.v[1] -= w.arc! * step;
        remaining -= step;
        if (h.target || h.t < len - 1e-7) {
          alive = false;
          let e = h.target;
          if (e) {
            let amount = weaponDamage(w, b.distance, h.head, e.boss, b.insta);
            e.hp -= amount;
            damageEvents.push({
              amount: Number.isFinite(amount) ? amount : e.max,
              head: h.head,
              t: 0.65,
            });
            if (h.head) {
              headFlash = 0.28;
              note("HEADSHOT ×10", 0.7);
            }
            e.hurt = 0.12;
            hit = 0.13;
            sfx("hit");
            (burst as LegacyValue)(...b.pos, e.type.color);
            if (e.hp <= 0) {
              let idx = enemies.indexOf(e);
              if (idx >= 0) enemies.splice(idx, 1);
              onKill(e, b.id);
              dropLoot(e);
              burst(e.x, 1 + (e.floor || 0), e.z, e.type.color);
            }
          } else (burst as LegacyValue)(...b.pos, [0.9, 0.7, 0.4]);
        }
        if (b.distance >= w.reach! - 0.01) alive = false;
        if (mode !== "playing") return;
      }
      if (alive) keep.push(b);
    }
    precisionShots = keep;
  }
  function accuracy(p: LegacyValue, w: number) {
    let moving =
        p.moving ||
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
        ].some((k) => keys.has(k)),
      air =
        Math.abs(p.vy || 0) > 0.12 ||
        p.y - EYE > surface(p.x, p.z, p.y - EYE, 0.025, PR) + 0.08,
      run =
        p.sprint ||
        (moving && (keys.has("ShiftLeft") || keys.has("ShiftRight")) && !aim),
      stance = air ? 3.1 : run ? 2.45 : moving ? 1.8 : 1;
    return Math.min(
      0.25,
      (w as LegacyValue).spread * stance * (scoped() ? 0.24 : aim ? 0.45 : 1) +
        (p.bloom || 0) * (scoped() ? 0.35 : aim ? 0.7 : 1),
    );
  }
  function shoot() {
    if (online.joinedGame) {
      netFireTap = true;
      if (br?.pickaxe && !br.pickCool) {
        br.pickCool = PICK_DELAY;
        sfx("swing");
      }
      return;
    }
    if (matchType === "royale" && br) {
      if (br.phase !== "ground" || !$("bigMap").hidden) return;
      if (br.pickaxe) {
        swingPickaxe();
        return;
      }
      if (br.build) {
        if (br.placeCool <= 0) placeBuild();
        return;
      }
    }
    let p = player;
    if (mode !== "playing" || wheelOpen || p.cool > 0 || p.reload > 0) return;
    let w = weapons[p.weapon];
    if (p.ammo[p.weapon] <= 0) {
      reload();
      return;
    }
    p.ammo[p.weapon]--;
    p.cool = w.delay * (p.rapid > 0 ? 0.52 : 1);
    p.recoil = w.pellets > 1 || w.dmg >= 100 ? 0.18 : 0.08;
    p.muzzle = 0.055;
    sfx(shotSound(p.weapon));
    let o = [p.x, p.y, p.z],
      cone = accuracy(p, w as LegacyValue),
      yaw = p.yaw,
      pitch = p.pitch;
    p.bloom = Math.min(0.13, (p.bloom || 0) + Math.max(0.006, w.spread * 0.65));
    p.pitch = clamp(
      p.pitch +
        (w.pellets > 1 ? 0.035 : w.dmg > 90 ? 0.024 : 0.009) * (aim ? 0.65 : 1),
      -1.35,
      1.35,
    );
    p.yaw += rand(-0.004, 0.004);
    if (w.zooms) {
      let theta = rand(0, Math.PI * 2),
        radius = Math.sqrt(Math.random()) * cone,
        a = yaw + Math.cos(theta) * radius,
        b = pitch + Math.sin(theta) * radius,
        d = [
          Math.sin(a) * Math.cos(b),
          Math.sin(b),
          -Math.cos(a) * Math.cos(b),
        ];
      precisionShots.push({
        id: p.weapon,
        pos: o,
        v: d.map((x) => x * w.flight!),
        distance: 0,
        insta: p.insta > 0,
      });
      return;
    }
    for (let i = 0; i < w.pellets; i++) {
      let theta = rand(0, Math.PI * 2),
        radius = Math.sqrt(Math.random()) * cone,
        a = yaw + Math.cos(theta) * radius,
        b = pitch + Math.sin(theta) * radius,
        d = [
          Math.sin(a) * Math.cos(b),
          Math.sin(b),
          -Math.cos(a) * Math.cos(b),
        ],
        t = wallHit(o, d),
        target: LegacyValue = null,
        head = false;
      for (let e of enemies) {
        const kind = e.botType ?? (e.boss ? 5 : e.guard ? 6 : types.indexOf(e.type));
      const yaw = e.yaw ?? Math.atan2(player.x-e.x,player.z-e.z);
      const region = characterHit(o,d,e.x,e.floor||0,e.z,yaw,e.modelHeight??1.75*e.type.scale,kind,t);
      const v = region.distance;
        if (v < t) {
          t = v;
          target = e;
          head = region.head;
        }
      }
      let end = o.map((v, j) => v + d[j] * t);
      if (i === 0) traces.push({ x: end[0], y: end[1], z: end[2], t: 0.07, color: specialFX[p.weapon]?.color });
      if (target) {
        let amount = weaponDamage(w, t, head, target.boss, p.insta > 0);
        target.hp -= amount;
        damageEvents.push({
          amount: Math.min(
            Number.isFinite(amount) ? amount : target.max,
            target.max,
          ),
          head,
          t: 0.65,
        });
        if (head) {
          headFlash = 0.28;
          note("HEADSHOT ×10", 0.7);
        }
        target.hurt = 0.12;
        hit = 0.13;
        sfx("hit");
        (burst as LegacyValue)(...end, target.type.color);
        if (target.hp <= 0) {
          onKill(target);
          enemies.splice(enemies.indexOf(target), 1);
          dropLoot(target);
          burst(target.x, 1 + (target.floor || 0), target.z, target.type.color);
          if (won) break;
        }
      } else (burst as LegacyValue)(...end, [0.9, 0.7, 0.4]);
    }
  }
  const lootColors: LegacyValue = {
    health: [0.22, 0.84, 0.38],
    ammo: [0.24, 0.6, 1],
    insta: [1, 0.77, 0.16],
    armor: [0.32, 0.82, 0.92],
    rapid: [0.88, 0.42, 0.9],
    double: [1, 0.48, 0.12],
  };
  function dropLoot(e: LegacyValue) {
    const add = (type: LegacyValue, x: number, z: number) => {
      let y = surface(x, z, e.floor || 0, 0.05);
      if (!blocked(x, z, 0.12, y, 0.35)) pickups.push({ x, z, y, type, t: 55 });
      else pickups.push({ x: e.x, z: e.z, y: e.floor || 0, type, t: 55 });
    };
    let list;
    if (e.boss) {
      list = [
        "ammo",
        "ammo",
        "health",
        "health",
        "armor",
        "insta",
        "rapid",
        "double",
      ];
    } else {
      if (Math.random() >= 0.3) return;
      const roll = Math.random();
      list = [
        roll < 0.4
          ? "ammo"
          : roll < 0.75
            ? "health"
            : roll < 0.88
              ? "armor"
              : roll < 0.94
                ? "rapid"
                : roll < 0.98
                  ? "double"
                  : "insta",
      ];
    }
    list.forEach((v, i) => {
      let a = i * 2.4,
        r = i === 0 ? 0 : 0.42 + Math.floor(i / 3) * 0.35;
      add(v, e.x + Math.cos(a) * r, e.z + Math.sin(a) * r);
    });
    if (pickups.length > 180) pickups.splice(0, pickups.length - 180);
  }
  function collectLoot(p: LegacyValue, a: LegacyValue) {
    if (a.type === "health") {
      if (p.hp >= 100) return false;
      p.hp = Math.min(100, p.hp + 40);
      note("+40 HP", 1);
    } else if (a.type === "ammo") {
      let ids =
        matchType === "royale" && br
          ? [...br.unlocked]
          : weapons.map((_, i) => i);
      if (ids.every((i) => p.reserve[i] >= weapons[i].max * 7)) return false;
      for (let i of ids)
        p.reserve[i] = Math.min(
          weapons[i].max * 7,
          p.reserve[i] + weapons[i].max * 3,
        );
      note("MUNITION +3 MAGAZINE", 1);
    } else if (a.type === "armor") {
      if (p.armor >= 100) return false;
      p.armor = Math.min(100, p.armor + 45);
      note("+45 PANZERUNG", 1);
    } else if (a.type === "rapid") {
      p.rapid = 25;
      note("RAPID FIRE AKTIV", 2);
    } else if (a.type === "double") {
      p.double = 30;
      note("DOPPELTE PUNKTE", 2);
    } else {
      p.insta = 25;
      note("INSTA-KILL AKTIV", 2);
    }
    sfx("pickup");
    return true;
  }
  function spawn() {
    let x: LegacyValue,
      z: LegacyValue,
      ok = false;
    for (let i = 0; i < 240; i++) {
      let a = rand(0, Math.PI * 2),
        r = rand(8, 24);
      x = player.x + Math.cos(a) * r;
      z = player.z + Math.sin(a) * r;
      if (
        !blocked(x, z, 0.75) &&
        enemies.every((e) => dist(x - e.x, z - e.z) > 1.05) &&
        Number.isFinite(nav[cell(x, z)])
      ) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
    let type = types[Math.floor(rand(0, types.length))];
    let hp = Math.round(
      (type.hp + Math.min(180, Math.max(0, wave - 1) * 7)) *
        [0.72, 1, 1.3][difficulty],
    );
    enemies.push({
      x,
      z,
      type,
      hp,
      max: hp,
      phase: rand(0, 6),
      hurt: 0,
      attack: rand(0.8, 2.2),
    });
    return true;
  }
  let spatialCache = new WeakMap();
  function nearby(x: number, z: number, list: LegacyValue) {
    if (!maps[mapIndex].royale) return list;
    let data = spatialCache.get(list);
    if (!data || data.n !== list.length) {
      let buckets = new Map();
      for (let b of list)
        for (
          let X = Math.floor((b.x - b.w / 2 - 5) / 32);
          X <= Math.floor((b.x + b.w / 2 + 5) / 32);
          X++
        )
          for (
            let Z = Math.floor((b.z - b.d / 2 - 5) / 32);
            Z <= Math.floor((b.z + b.d / 2 + 5) / 32);
            Z++
          ) {
            let k = X + "," + Z;
            if (!buckets.has(k)) buckets.set(k, []);
            buckets.get(k).push(b);
          }
      data = { n: list.length, buckets };
      spatialCache.set(list, data);
    }
    return (
      data.buckets.get(Math.floor(x / 32) + "," + Math.floor(z / 32)) || []
    );
  }
  function cell(x: number, z: number) {
    return (
      clamp(Math.floor((x - navOriginX) / navCell), 0, NAVSIZE - 1) +
      NAVSIZE * clamp(Math.floor((z - navOriginZ) / navCell), 0, NAVSIZE - 1)
    );
  }
  function center(i: LegacyValue) {
    return [
      navOriginX + ((i % NAVSIZE) + 0.5) * navCell,
      navOriginZ + (Math.floor(i / NAVSIZE) + 0.5) * navCell,
    ];
  }
  function navFloor(x: number, z: number) {
    let base = maps[mapIndex].royale ? terrain(x, z) : 0,
      levels = [base];
    for (let b of nearby(x, z, solids)) {
      let h = b.base + b.h;
      if (inside(b, x, z, 0.17) && h <= base + 2.55) levels.push(h);
    }
    for (let b of nearby(x, z, ramps))
      if (inside(b, x, z, 0.14)) levels.push(rampTop(b, z, x));
    levels.sort((a, b) => a - b);
    for (let h of levels) if (!blocked(x, z, 0.35, h, 1.7)) return h;
    return NaN;
  }
  const NAVDIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  function updateNav() {
    let size = NAVSIZE,
      isBR = maps[mapIndex].royale;
    if (isBR) {
      navCell = 3;
      let X = Math.floor(player.x / 12) * 12 - (size * navCell) / 2,
        Z = Math.floor(player.z / 12) * 12 - (size * navCell) / 2;
      if (X !== navOriginX || Z !== navOriginZ) {
        navOriginX = X;
        navOriginZ = Z;
        navReady = false;
      }
    }
    if (!navReady) {
      navHeight = Array.from({ length: size * size }, (_, i) =>
        (navFloor as LegacyValue)(...center(i)),
      );
      navPass = navHeight.map(Number.isFinite);
      navReady = true;
      navGoal = -1;
    }
    let target = cell(player.x, player.z);
    if (target === navGoal && nav.length === navPass.length && !isBR) return;
    navGoal = target;
    nav = Array(size * size).fill(Infinity);
    navNext = Array(size * size).fill(-1);
    let best = Infinity,
      root = -1;
    for (let i = 0; i < navPass.length; i++)
      if (navPass[i]) {
        let [x, z] = center(i),
          cost =
            Math.hypot(x - player.x, z - player.z) +
            Math.abs(navHeight[i] - (player.y - EYE)) * 0.8;
        if (cost < best) {
          best = cost;
          root = i;
        }
      }
    if (root < 0) return;
    let heap: LegacyValue[] = [];
    function push(i: LegacyValue, d: LegacyValue) {
      let k = heap.length;
      heap.push([d, i]);
      while (k) {
        let p = (k - 1) >> 1;
        if (heap[p][0] <= d) break;
        heap[k] = heap[p];
        k = p;
      }
      heap[k] = [d, i];
    }
    function pop() {
      let r = heap[0],
        v = heap.pop();
      if (heap.length) {
        let k = 0;
        while (k * 2 + 1 < heap.length) {
          let c = k * 2 + 1;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[c][0] >= v[0]) break;
          heap[k] = heap[c];
          k = c;
        }
        heap[k] = v;
      }
      return r;
    }
    nav[root] = 0;
    push(root, 0);
    while (heap.length) {
      let [cost, i] = pop();
      if (cost !== nav[i]) continue;
      let x = i % size,
        z = Math.floor(i / size);
      for (let [dx, dz] of NAVDIRS) {
        let X = x + dx,
          Z = z + dz,
          k = X + Z * size;
        if (X < 0 || Z < 0 || X >= size || Z >= size || !navPass[k]) continue;
        let rise = navHeight[i] - navHeight[k];
        if (rise > 2.6 || rise < -6) continue;
        if (
          dx &&
          dz &&
          (!navPass[x + dx + z * size] || !navPass[x + (z + dz) * size])
        )
          continue;
        let [ax, az] = center(k),
          [bx, bz] = center(i),
          h = Math.max(navHeight[i], navHeight[k]);
        if (blocked((ax + bx) / 2, (az + bz) / 2, 0.34, h, 1.65)) continue;
        let d = cost + (dx && dz ? 1.414 : 1) + Math.max(0, rise) * 0.7;
        if (d < nav[k]) {
          nav[k] = d;
          navNext[k] = i;
          push(k, d);
        }
      }
    }
  }
  function navDir(e: LegacyValue, dx: number, dz: number, l: LegacyValue) {
    let feet = e.floor || 0,
      tx = player.x,
      tz = player.z;
    let direct =
      Math.abs(player.y - EYE - feet) < 1.5 &&
      wallHit([e.x, feet + 0.65, e.z], [dx / l, 0, dz / l]) >=
        Math.min(l - 0.3, 40);
    let i = cell(e.x, e.z),
      k = navNext[i];
    if (!direct && k >= 0) {
      [tx, tz] = center(k);
    } else if (!direct && !Number.isFinite(nav[i])) {
      let best = Infinity;
      for (let j = 0; j < nav.length; j++) {
        if (!Number.isFinite(nav[j])) continue;
        let [x, z] = center(j),
          d = Math.hypot(e.x - x, e.z - z);
        if (d < best) {
          best = d;
          tx = x;
          tz = z;
        }
      }
    }
    let d = Math.hypot(tx - e.x, tz - e.z) || 1;
    return [(tx - e.x) / d, (tz - e.z) / d];
  }
  function botMove(
    e: LegacyValue,
    nx: LegacyValue,
    nz: LegacyValue,
    speed: number,
    dt: number,
    l: LegacyValue,
  ) {
    let feet = e.floor || 0,
      r = 0.36 * e.type.scale,
      height = 1.75 * e.type.scale;
    e.jumpCD = Math.max(0, (e.jumpCD || 0) - dt);
    let ox = e.x,
      oz = e.z;
    let ground = surface(e.x, e.z, feet, 0.07, r);
    if (e.airV !== undefined) {
      let old = feet;
      e.airV -= 17 * dt;
      let next = old + e.airV * dt;
      if (e.airV > 0) {
        for (let b of nearby(e.x, e.z, solids).concat(nearby(e.x, e.z, ramps)))
          if (
            inside(b, e.x, e.z, r) &&
            old + height <= b.base + 0.025 &&
            next + height >= b.base
          ) {
            next = b.base - height;
            e.airV = 0;
          }
      } else {
        let floor = Math.max(
          maps[mapIndex].royale ? terrain(e.x, e.z) : 0,
          surface(e.x, e.z, old, 0.04, r),
        );
        if (next <= floor) {
          next = floor;
          e.airV = undefined;
        }
      }
      e.floor = next;
    } else if (feet - ground > 0.1) e.airV = 0;
    if (l > 1.15 || e.airV !== undefined) {
      let s = speed * (e.airV !== undefined ? 1.12 : 1);
      move(e, nx * s, nz * s, r);
      if (
        Math.hypot(e.x - ox, e.z - oz) < s * 0.35 &&
        e.airV === undefined &&
        e.jumpCD <= 0
      ) {
        let probe = Math.max(0.65, s + r + 0.24),
          x = e.x + nx * probe,
          z = e.z + nz * probe;
        let top = surface(x, z, feet, 2.55, r);
        if (
          top > feet + 0.2 &&
          top <= feet + 2.55 &&
          !blocked(x, z, r, top, height)
        ) {
          e.airV = Math.sqrt(2 * 17 * (top - feet + 0.45));
          e.jumpCD = 1.1;
        } else {
          e.stuck = (e.stuck || 0) + dt;
          let side = Math.sin(e.phase + Math.floor(elapsed / 2)) > 0 ? 1 : -1;
          move(e, -nz * s * side, nx * s * side, r);
          if (e.stuck > 0.9) {
            navTime = 0;
            e.stuck = 0;
          }
        }
      } else e.stuck = 0;
      for (let a of enemies) {
        if (a === e || Math.abs((a.floor || 0) - (e.floor || 0)) > 1.4)
          continue;
        let x = e.x - a.x,
          z = e.z - a.z,
          q = Math.hypot(x, z);
        if (q > 0.001 && q < 0.75) move(e, (x / q) * dt, (z / q) * dt, r);
      }
    }
  }
  function update(dt: number) {
    if (matchType === "royale" && br && br.phase !== "ground") {
      airUpdate(dt);
      return;
    }
    if (matchType === "royale" && br) royaleTick(dt);
    if (mode !== "playing") return;
    let p = player;
    p.bloom = Math.max(0, (p.bloom || 0) - dt * (p.cool > 0 ? 0.018 : 0.105));
    elapsed += dt;
    damageEvents = damageEvents.filter((e) => (e.t -= dt) > 0);
    if (matchType === "timed") {
      roundTime = Math.max(0, roundTime - dt);
      if (roundTime <= 0) {
        won = false;
        menu("over");
        return;
      }
    }
    if (matchType === "elimination" && queue === 0 && !enemies.length) {
      won = true;
      menu("over");
      return;
    }
    headFlash = Math.max(0, headFlash - dt);
    for (let k of ["insta", "rapid", "double"]) p[k] = Math.max(0, p[k] - dt);
    bossUpdate(dt);
    navTime -= dt;
    if (navTime <= 0) {
      updateNav();
      navTime = 0.42;
    }
    feed.forEach((f) => (f.t -= dt));
    feed = feed.filter((f) => f.t > 0);
    for (let k of ["cool", "dash", "dashTime", "recoil", "muzzle"])
      p[k] = Math.max(0, p[k] - dt * (k === "recoil" ? 1.5 : 1));
    if (p.reload > 0) {
      p.reload -= dt;
      if (p.reload <= 0) {
        p.reload = 0;
        let n = Math.min(
          weapons[p.weapon].max - p.ammo[p.weapon],
          p.reserve[p.weapon],
        );
        p.ammo[p.weapon] += n;
        p.reserve[p.weapon] -= n;
      }
    }
    let f =
        (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
        (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0),
      r =
        (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
        (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    if (p.dashTime > 0 && !f && !r) f = 1;
    p.moving = !!(f || r);
    p.sprint =
      !!(f || r) &&
      (keys.has("ShiftLeft") || keys.has("ShiftRight")) &&
      !aim &&
      !fire;
    let n = dist(f, r) || 1,
      sp =
        (p.dashTime > 0 ? 16 : p.sprint ? 9.6 : 6) *
        dt *
        (matchType === "royale" ? (terrain(p.x, p.z) < 1 ? 1.25 : 2.7) : 1);
    move(
      p,
      ((Math.sin(p.yaw) * f + Math.cos(p.yaw) * r) * sp) / n,
      ((-Math.cos(p.yaw) * f + Math.sin(p.yaw) * r) * sp) / n,
      PR,
    );
    p.walk += f || r ? dt * (p.sprint ? 15 : 10) : 0;
    p.bob +=
      ((f || r ? Math.sin(p.walk) * 0.045 : 0) - p.bob) * Math.min(1, dt * 10);
    vertical(p, dt);
    tickPrecision(dt);
    if (mode !== "playing") return;
    if (fire && !br?.build && (br?.pickaxe || weapons[p.weapon].auto)) shoot();
    if (mode !== "playing") return;
    if (
      queue > 0 &&
      enemies.filter((e) => !e.boss && !e.guard).length <
        botCount + Math.min(8, wave - 1)
    ) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        if (spawn()) queue--;
        spawnTimer =
          matchType === "gun" ? 0.65 : Math.max(0.18, 0.48 - wave * 0.025);
      }
    } else if (!enemies.length && queue === 0 && matchType === "survival") {
      between += dt;
      if (between > 2) nextWave();
      else note("SEKTOR GESICHERT", 0.2);
    }
    for (let e of enemies) {
      if (matchType === "royale" && br && remoteBot(e, dt)) continue;
      e.hurt = Math.max(0, e.hurt - dt);
      e.attack -= dt;
      let dx = p.x - e.x,
        dz = p.z - e.z,
        l = dist(dx, dz) || 1;
      let speed =
        (e.type.speed + Math.min(1.7, wave * 0.08)) *
        dt *
        [0.8, 1, 1.15][difficulty];
      let [nx, nz] = navDir(e, dx, dz, l);
      botMove(e, nx, nz, speed, dt, l);
      if (
        l < 1.05 + PR + 0.18 * e.type.scale &&
        e.attack <= 0 &&
        Math.abs(p.y - EYE - (e.floor || 0)) < 0.8
      ) {
        hurtPlayer(
          (e.boss ? 23 : e.type === types[1] ? 13 : 7) *
            [0.5, 0.85, 1.2][difficulty],
        );
        e.attack = 1.05;
        damage = 0.34;
        sfx("hurt");
      }
      if (
        (e.boss || e.guard || e.type === types[2] || e.type === types[4]) &&
        l < (e.boss ? 16 : 11) &&
        l > 2 &&
        e.attack <= 0
      ) {
        let o = [e.x, 1.3 + (e.floor || 0), e.z],
          dy = p.y - o[1],
          range = dist(dx, dy, dz),
          d = [dx / range, dy / range, dz / range];
        let spread = 0.055 + [0.025, 0, -0.015][difficulty];
        let shot = [
            d[0] + rand(-spread, spread),
            d[1] + rand(-spread, spread),
            d[2] + rand(-spread, spread),
          ],
          len = Math.hypot(...shot);
        shot = shot.map((v) => v / len);
        let impact = wallHit(o, shot),
          body = rayBox(
            o,
            shot,
            p.x,
            p.y - EYE + PH / 2,
            p.z,
            PR * 2,
            PH,
            PR * 2,
          );
        e.attack = 1.65 + rand(0, 0.65);
        e.shotUntil = performance.now() + 300;
        e.aimUntil = performance.now() + 900;
        if (body < impact) {
          hurtPlayer(
            (e.boss ? 12 : e.guard ? 6 : 4) * [0.5, 0.85, 1.2][difficulty],
          );
          damage = 0.25;
          sfx("hurt");
        }
        let t = Math.min(impact, body, range + 0.8);
        traces.push({
          x: o[0] + shot[0] * t,
          y: o[1] + shot[1] * t,
          z: o[2] + shot[2] * t,
          t: 0.09,
        });
      }
    }
    for (let a of pickups) {
      a.t -= dt;
      if (
        dist(p.x - a.x, p.z - a.z) < 1.2 &&
        Math.abs(p.y - EYE - a.y) < 0.8 &&
        collectLoot(p, a)
      )
        a.t = 0;
    }
    pickups = pickups.filter((a) => a.t > 0);
    for (let s of sparks) {
      s.t -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy -= 8 * dt;
    }
    sparks = sparks.filter((s) => s.t > 0);
    traces = traces.filter((t) => (t.t -= dt) > 0);
    damage = Math.max(0, damage - dt);
    hit = Math.max(0, hit - dt);
    notice = Math.max(0, notice - dt);
    if (score > best) {
      best = score;
      try {
        localStorage.setItem("neon-strike-3d-best", best as LegacyValue);
      } catch (e: LegacyValue) {}
    }
    if (p.hp <= 0) {
      p.hp = 0;
      menu("over");
    }
    hud();
    if (matchType === "royale" && br) royaleHUD();
  }
  function pickHUD() {
    let active = matchType === "royale" && br?.phase === "ground" && br.pickaxe;
    $("hud").classList.toggle("pick-mode", !!active);
    let h = active ? pickTarget() : null;
    $("pickTargetHUD").hidden = !h;
    if (h) {
      $("pickName").textContent = pickName(h as LegacyValue);
      $("pickHP").textContent =
        (h.target.pickHP ?? pickMax(h as LegacyValue)) +
        " / " +
        pickMax(h as LegacyValue);
      $("pickFill").style.width =
        (100 * (h.target.pickHP ?? pickMax(h as LegacyValue))) /
          pickMax(h as LegacyValue) +
        "%";
    }
    if (!active) return;
    lastWeapon = -1;
    $("weaponSilhouette").innerHTML =
      '<svg viewBox="0 0 220 75"><path d="M72 66L133 12" stroke="currentColor" stroke-width="8"/><path d="M75 12Q135 -8 167 43L142 30 120 18Z" fill="currentColor"/></svg>';
    $("weapon").textContent = "SPITZHACKE";
    $("firemode").textContent = "WERKZEUG · ABBAUEN";
    $("ammo").textContent = "∞";
    $("ammo").style.color = "";
    $("reload").textContent = "F · ZURÜCK ZUR WAFFE";
    $("cross").style.setProperty("--gap", "3px");
  }
  function updateWeaponHUD(p: LegacyValue) {
    let w = weapons[p.weapon],
      cat = categories.find((c) => c.ids.includes(p.weapon));
    if (lastWeapon !== p.weapon) {
      lastWeapon = p.weapon;
      let type = w.model || cat!.short,
        short = ["pistol", "revolver"].includes(type),
        sniper = type === "sniper" || p.weapon === 3,
        lmg = type === "lmg",
        sg = cat!.short === "Shotgun",
        end = short ? 100 : sniper ? 210 : sg ? 190 : 165;
      let body = short
        ? "M55 22H101V39H76L72 66H54L57 39H45V27Z"
        : "M12 30L42 18H113L124 28H" +
          end +
          "V35H122L112 42H86L92 64H70L64 42H46L35 53H12Z";
      $("weaponSilhouette").innerHTML =
        `<svg viewBox="0 0 220 75" aria-hidden="true"><path fill="currentColor" d="${body}"/>${sniper ? '<path fill="currentColor" d="M58 10h52v10H58zM63 20h5v8h-5zM100 20h5v8h-5z"/>' : ""}${lmg ? '<rect x="66" y="39" width="38" height="26" rx="3" fill="currentColor"/>' : ""}<path d="M48 33h48" stroke="#222" stroke-width="2"/></svg>`;
      $("firemode").textContent =
        cat!.short.toUpperCase() + " · " + (w.auto ? "AUTO" : "SEMI");
    }
    let count = Math.min(w.max, 20),
      filled = Math.ceil((p.ammo[p.weapon] / w.max) * count);
    let key = count + ":" + filled;
    if ($("magSegments").dataset.key !== key) {
      $("magSegments").dataset.key = key;
      $("magSegments").innerHTML = Array.from(
        { length: count },
        (_, i) => `<i class="${i < filled ? "loaded" : ""}"></i>`,
      ).join("");
    }
    $("ammo").style.color =
      p.ammo[p.weapon] <= Math.ceil(w.max * 0.2) ? "#ffae87" : "";
  }
  function hudText(id: string, value: string | number) {
    const node = $(id);
    const text = String(value ?? "");
    if (node.textContent !== text) node.textContent = text;
  }
  let lastFeedHtml = "";
  function hud() {
    opticHUD();
    let p = player,
      cone = accuracy(p, weapons[p.weapon] as LegacyValue),
      fov = cameraFov(),
      gap = Math.max(
        3,
        Math.min(
          70,
          (Math.tan(cone) * canvas.clientHeight) / (2 * Math.tan(fov / 2)),
        ),
      );
    $("cross").style.setProperty("--gap", gap + "px");
    hudText("hp", Math.ceil(p.hp));
    $("health").style.width = p.hp + "%";
    $("dashbar").style.width = (1 - p.dash / 2.4) * 100 + "%";
    $("dashlabel").textContent = p.sprint
      ? "SPRINT"
      : (matchType === "royale" ? "T" : "Q") +
        (p.dash ? " · Dash lädt" : " · Dash bereit");
    hudText("reserve", p.reserve[p.weapon]);
    hudText("armorValue", Math.ceil(p.armor));
    $("armorFill").style.width = p.armor + "%";
    $("hp").style.color = p.hp < 26 ? "#ff8b79" : "";
    let effects = [
      ["INSTA-KILL", p.insta],
      ["RAPID FIRE", p.rapid],
      ["2× PUNKTE", p.double],
    ].filter((a) => a[1] > 0);
    $("power").hidden = !effects.length;
    $("power").textContent = effects
      .map((a) => a[0] + " " + Math.ceil(a[1]) + "s")
      .join("  ·  ");
    let b = enemies.find((e) => e.boss);
    $("bossHUD").hidden = !b;
    if (b) {
      $("bossHP").textContent = Math.ceil(b.hp) + " / " + b.max;
      $("bossFill").style.width = (100 * b.hp) / b.max + "%";
      $("bossInfo").textContent =
        "VERSTÄRKUNG " + enemies.filter((e) => e.guard).length + " / 3";
    }
    $("cross").classList.toggle("head", headFlash > 0);
    hudText("kills", kills);
    $("matchlabel").textContent = {
      gun: "GUN GAME",
      survival: "WELLE",
      elimination: "ELIMINATION",
      timed:
        "BLITZ · " +
        Math.floor(roundTime / 60) +
        ":" +
        String(Math.floor(roundTime % 60)).padStart(2, "0"),
      boss: "BOSS RUSH",
    }[matchType] as LegacyValue;
    $("wave").textContent =
      matchType === "gun"
        ? kills + " / " + weapons.length * 4
        : matchType === "boss"
          ? bossKills + " / " + goal
          : matchType === "survival"
            ? String(wave).padStart(2, "0")
            : kills + " / " + goal;
    if (!online.joinedGame) hudText("remaining", enemies.length + " aktive Bots");
    hudText("mapname", maps[mapIndex].name.toUpperCase());
    ($("progress").firstElementChild! as LegacyValue).style.width =
      (matchType === "gun"
        ? (kills / (weapons.length * 4)) * 100
        : matchType === "boss"
          ? (bossKills / goal) * 100
          : matchType === "survival"
            ? (100 * enemies.length) / Math.max(1, queue + enemies.length)
            : Math.min(100, (kills / goal) * 100)) + "%";
    const feedHtml = feed.map((f) => "<div>" + f.msg + "</div>").join("");
    if (feedHtml !== lastFeedHtml) {
      lastFeedHtml = feedHtml;
      $("feed").innerHTML = feedHtml;
    }
    hudText("score", score);
    hudText("best", "REKORD " + best);
    hudText("ammo", p.ammo[p.weapon]);
    hudText("weapon", weapons[p.weapon].name.slice(5));
    updateWeaponHUD(p);
    let d = damageEvents.at(-1);
    $("damageNumber").textContent = d
      ? (d.head ? "HEADSHOT  " : "") + d.amount
      : "";
    $("damageNumber").style.color = d?.head ? "#f6d186" : "#fff";
    $("damageNumber").style.opacity = d
      ? Math.min(1, d.t * 3)
      : (0 as LegacyValue);
    $("reload").textContent = p.reload
      ? "NACHLADEN …"
      : p.reserve[p.weapon] === 0
        ? "MUNITION SAMMELN"
        : "R · NACHLADEN";
    pickHUD();
    $("damage").style.opacity = (damage * 2) as LegacyValue;
    $("cross").classList.toggle("hit", hit > 0);
    $("notice").style.opacity = notice > 0 ? 1 : (0 as LegacyValue);
    if (matchType === "royale" && br) return;
    let m = $("map").getContext("2d");
    m!.clearRect(0, 0, 132, 132);
    m!.strokeStyle = "#526775";
    m!.strokeRect(4, 4, 124, 124);
    let scale = 62 / HALF,
      q = (v: LegacyValue) => 66 + v * scale;
    m!.fillStyle = "#536775";
    for (let b of blocks)
      m!.fillRect(q(b.x - b.w / 2), q(b.z - b.d / 2), b.w * scale, b.d * scale);
    for (let b of ramps) {
      m!.fillStyle = "#ab8954";
      m!.fillRect(q(b.x - b.w / 2), q(b.z - b.d / 2), b.w * scale, b.d * scale);
    }
    for (let e of enemies) {
      m!.fillStyle = e.boss ? "#ffd060" : e.guard ? "#fb9c49" : "#ff7467";
      let sz = e.boss ? 8 : 4;
      m!.fillRect(q(e.x) - sz / 2, q(e.z) - sz / 2, sz, sz);
    }
    for (let a of pickups) {
      m!.fillStyle = (
        {
          health: "#96e7ac",
          ammo: "#a7d7ff",
          insta: "#ffdc76",
          armor: "#87dce9",
          rapid: "#f4a8f3",
          double: "#ff9c59",
        } as LegacyValue
      )[a.type];
      m!.fillRect(q(a.x) - 1.5, q(a.z) - 1.5, 3, 3);
    }
    m!.fillStyle = "#e3d3b1";
    m!.beginPath();
    m!.arc(q(p.x), q(p.z), 3, 0, Math.PI * 2);
    m!.fill();
    m!.strokeStyle = "#e3d3b1";
    m!.beginPath();
    m!.moveTo(q(p.x), q(p.z));
    m!.lineTo(q(p.x) + Math.sin(p.yaw) * 8, q(p.z) - Math.cos(p.yaw) * 8);
    m!.stroke();
  }
  let visualAim = 0, visualAimAt = 0, visualSprint = 0, visualEquip = 0, visualWeapon = -1, viewPhase = 0;
  // Presentation only; these presets never alter server-side damage or input.
  const specialFX: Record<number,{color:number[];size:number;length:number;sound:string}> = {
    15:{color:[1,.46,.12],size:.19,length:.32,sound:"titan"},
    16:{color:[.20,.85,1],size:.28,length:.42,sound:"nova"},
    17:{color:[.68,.24,1],size:.20,length:.30,sound:"plasma"},
    18:{color:[.52,.92,1],size:.105,length:.70,sound:"pulse"},
    19:{color:[.32,1,.44],size:.26,length:.24,sound:"shock"},
    20:{color:[1,.31,.08],size:.27,length:.40,sound:"inferno"},
  };
  function shotSound(id:number){
    const w=weapons[id];
    return specialFX[id]?.sound??(w.zooms?"precision":w.pellets>1?"shotgun":"shot");
  }
  function gun() {
    const p = player, k = p.weapon, v = weaponVisuals[k];
    if (!v) return;
    const bob = p.bob || 0, recoil = p.recoil || 0;
    const reload = p.reload ? Math.sin((p.reload / weapons[k].reload) * Math.PI) : 0;
    const now = performance.now();
    const dt = Math.min(.1, Math.max(0, (now - visualAimAt) / 1000));
    visualAimAt = now;
    visualAim += ((aim ? 1 : 0) - visualAim) * (1 - Math.exp(-dt * 16));
    if(visualWeapon!==k){visualWeapon=k;visualEquip=1;}
    visualEquip=Math.max(0,visualEquip-dt*4.5);
    visualSprint+=((p.sprint?1:0)-visualSprint)*(1-Math.exp(-dt*12));
    viewPhase+=dt*(p.moving?(p.sprint?13:8):1.4);
    const sway = bob * (.6 - .48 * visualAim)+Math.sin(viewPhase)*.008*(1-visualAim);
    const x = .31 * (1 - visualAim) + sway + visualSprint*.07,
      y = -.32 + .16 * visualAim + bob * (1 - .7 * visualAim) - reload * .24 - visualSprint*.12 - visualEquip*.22,
      z = -0.78 + recoil + visualEquip*.06;
    const pitch=-reload*.36-visualSprint*.22-visualEquip*.36+recoil*.35;
    const roll=reload*.38+visualSprint*.14+visualEquip*.18+Math.sin(viewPhase)*.016*(1-visualAim);
    const part = (dx: number, dy: number, dz: number, w: number, h: number, d: number, c: LegacyValue, glow = 0) =>
      box(x + dx * .84, y + dy * .84, z + dz * .84, w * .84, h * .84, d * .84, c, 0, glow);
    if (!gl.characterRenderer?.weapon(k, x, y, z, pitch, roll))
      for (const [px, py, pz, w, h, d, material] of v.parts)
        part(px, py, pz, w, h, d, visualPalette[material]);
    // Blender hands share the same transform as the viewmodel and animate independently during reload.
    if (!gl.characterRenderer?.arms(x,y,z,pitch,roll,v.hold,reload,v.kind==="sidearm")) {
    // Procedural fallback for software/WebGL devices and asset loading.
    const glove = [0.13, .15, .14], sleeve = [.23, .25, .23], pad = [.20, .22, .21];
    part(.09, -.16, .19, .17, .18, .22, glove);
    part(.14, -.21, .35, .18, .17, .34, sleeve);
    part(.10, -.10, .15, .11, .06, .13, pad);
    const supportZ = v.hold + reload * .15;
    part(-.09, -.12 - reload * .09, supportZ, .17, .15, .22, glove);
    part(-.16, -.19 - reload * .09, supportZ + .18, .18, .16, .32, sleeve);
    part(-.13, -.09 - reload * .09, supportZ, .09, .07, .16, pad);
    }
    if (p.muzzle > 0) {
      const fx=specialFX[k]??{color:[1,.65,.23],size:.15,length:.25};
      // Presentation follows the weapon even while its pose is blending.
      const flashZ=v.tip-.12, cy=Math.cos(roll),sy=Math.sin(roll),cp=Math.cos(pitch),sp=Math.sin(pitch);
      const rotatedY=.035*cp-flashZ*sp,rotatedZ=.035*sp+flashZ*cp;
      part(-rotatedY*sy,rotatedY*cy,rotatedZ,fx.size,fx.size,fx.length,fx.color,1);
      part(-rotatedY*sy,rotatedY*cy,rotatedZ-.10,fx.size*.42,fx.size*.42,fx.length*.72,[1,.96,.85],1);
      if(k===19||k===17) for(const side of [-1,1])
        part(side*fx.size*.65,rotatedY,rotatedZ,fx.size*.25,fx.size*.25,fx.length*.7,fx.color,1);
    }
  }
  function render() {
    let dpr =
        Math.min(devicePixelRatio || 1, gl.isSoftware ? 1 : 1.5) *
        Math.min(gfx.scale, gl.isSoftware ? 1 : 1.5),
      w = Math.max(1, Math.round(canvas.clientWidth * dpr)),
      h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    if (!gl.isGPU && !gl.isSoftware) gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let p = player,
      menuView =
        mode === "menu" ||
        mode === "help" ||
        (mode === "graphics" && settingsFrom === "menu"),
      eye = menuView
        ? maps[mapIndex].style === "matrix"
          ? [9, 7, 14]
          : [14, 7, 17]
        : [
            p.x + (netEyeFix?.x ?? 0),
            p.y + (p.bob || 0) + (netEyeFix?.y ?? 0),
            p.z + (netEyeFix?.z ?? 0),
          ],
      yaw = menuView
        ? maps[mapIndex].style === "matrix"
          ? -0.61
          : -0.67
        : p.yaw,
      pitch = menuView ? -0.23 : p.pitch;
    if (menuView && maps[mapIndex].name === "Docklands") {
      eye = [38, 18, 52];
      yaw = -0.6;
      pitch = -0.22;
    } else if (menuView && maps[mapIndex].name === "Crossroads") {
      eye = [17, 22, 29];
      yaw = -1.01;
      pitch = -0.33;
    }
    if (maps[mapIndex].royale && menuView) {
      eye = [804, terrain(700, 450) + 79, 578];
      yaw = -0.68;
      pitch = -0.43;
    }
    let projection = perspective(
      mode === "playing" ? cameraFov() : (gfx.fov * Math.PI) / 180,
      w / h,
      maps[mapIndex].royale ? 0.25 : 0.05,
      maps[mapIndex].royale ? 9000 : 320,
    );
    let vp = mul(projection, (view as LegacyValue)(...eye, yaw, pitch));
    gl.uniformMatrix4fv(U.uVP, false, vp);
    gl.uniform3fv(U.uEye, eye);
    gl.uniform3fv(U.uSun, sunlight());
    gl.uniform3fv(U.uTint, sunTint());
    gl.uniform1f(
      U.uDetails,
      gfx.materials ? (gfx.textureQuality === "low" ? 0.55 : 1) : 0,
    );
    const activeMap = maps[mapIndex];
    const distanceFog = activeMap.royale
      ? 0.039
      : clamp(54 / activeMap.size, 0.31, 1);
    gl.uniform1f(U.uFog, gfx.fog ? distanceFog : 0);
    if (!gl.isGPU && !gl.isSoftware) gl.clearColor(0, 0, 0, 0);
    drawAtmosphere(vp, eye);
    world();
    if (!menuView && maps[mapIndex].royale) renderAirBots();
    if (menuView && !maps[mapIndex].royale) {
      for (let [x, z, i] of [
        [5, 4, 0],
        [1, -3, 1],
        [10, -5, 2],
      ])
        robot({ x, z, type: types[i], phase: i, hurt: 0, hp: 100, max: 100 });
    } else {
      for (let e of enemies)
        if (
          !maps[mapIndex].royale ||
          (Math.hypot(e.x - p.x, e.z - p.z) <
            (scoped() ? weapons[p.weapon].reach! + 20 : 350) &&
            (!gl.isSoftware ||
              !terrainOccluded(
                e.x,
                (e.floor || 0) + e.type.scale * 1.7,
                e.z,
                eye,
              )))
        )
          robot(e);
      visualCorpses = visualCorpses.filter(e => e.deathUntil > performance.now());
      for (const e of visualCorpses) robot(e);
      for (let a of pickups) {
        if (maps[mapIndex].royale && Math.hypot(a.x - p.x, a.z - p.z) > 180)
          continue;
        let y = a.y + 0.3 + Math.sin(elapsed * 4) * 0.07,
          c = lootColors[a.type];
        box(a.x, a.y + 0.025, a.z, 0.62, 0.045, 0.62, c, 0, 0.4);
        box(a.x, y, a.z, 0.45, 0.36, 0.45, c, elapsed * 0.85, 0.45);
        if (a.type === "health") {
          box(
            a.x,
            y + 0.22,
            a.z,
            0.12,
            0.08,
            0.42,
            [0.9, 1, 0.9],
            elapsed * 0.85,
            1,
          );
          box(
            a.x,
            y + 0.22,
            a.z,
            0.42,
            0.08,
            0.12,
            [0.9, 1, 0.9],
            elapsed * 0.85,
            1,
          );
        } else if (a.type === "ammo") {
          for (let i = -1; i <= 1; i++)
            box(
              a.x + i * 0.12,
              y + 0.23,
              a.z,
              0.065,
              0.18,
              0.065,
              [0.96, 0.88, 0.58],
              0,
              0.7,
            );
        } else {
          box(
            a.x,
            y + 0.28,
            a.z,
            0.25,
            0.25,
            0.25,
            [1, 0.92, 0.6],
            elapsed * 2,
            1,
          );
        }
      }
      for (let b of precisionShots)
        (box as LegacyValue)(
          ...b.pos,
          0.085,
          0.085,
          0.085,
          [1, 0.87, 0.42],
          0,
          1,
        );
      for (let s of sparks) box(s.x, s.y, s.z, 0.055, 0.055, 0.055, s.c, 0, 1);
      for (let t of traces)
        box(t.x, t.y, t.z, 0.08, 0.08, 0.08, t.color??[1, 0.9, 0.45], 0, 1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(
        U.uVP,
        false,
        perspective(Math.PI / 2.65, w / h, 0.05, 110),
      );
      gl.uniform3f(U.uEye, 0, 0, 0);
      // Loaded meshes need this camera even when no fallback boxes or shot flash are drawn.
      gl.captureViewModelCamera?.();
      if (maps[mapIndex].royale && br?.phase === "ground" && br.pickaxe)
        pickaxeModel();
      else if (
        !scoped() &&
        (!maps[mapIndex].royale || (br?.phase === "ground" && !br.build))
      )
        gun();
      else if (br?.phase === "chute") chuteModel();
    }
  }
  function softwareGL(cv: HTMLCanvasElement) {
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    let u: Record<string, LegacyValue> = {},
      faces: LegacyValue[] = [],
      bg = "#131b26";
    const noop = () => {},
      api: LegacyValue = {
        clearColor(r: LegacyValue, g: LegacyValue, b: LegacyValue) {
          bg =
            "rgb(" + [r, g, b].map((v) => Math.round(v * 255)).join(",") + ")";
        },
        isSoftware: true,
        ARRAY_BUFFER: 1,
        STATIC_DRAW: 2,
        FLOAT: 3,
        TRIANGLES: 4,
        DEPTH_TEST: 5,
        COLOR_BUFFER_BIT: 16,
        DEPTH_BUFFER_BIT: 32,
        createShader: () => ({}),
        createProgram: () => ({}),
        createBuffer: () => ({}),
        getShaderParameter: () => true,
        getProgramParameter: () => true,
        getAttribLocation: () => 0,
        getUniformLocation: (_: LegacyValue, n: LegacyValue) => n,
        uniform4f: (n: LegacyValue, ...v: LegacyValue[]) => (u[n] = v),
        uniform3f: (n: LegacyValue, ...v: LegacyValue[]) =>
          ((u as LegacyValue)[n] = v),
        uniform3fv: (n: LegacyValue, v: LegacyValue) =>
          ((u as LegacyValue)[n] = Array.from(v)),
        uniform1f: (n: LegacyValue, v: LegacyValue) =>
          ((u as LegacyValue)[n] = v),
        uniformMatrix4fv: (n: LegacyValue, _: LegacyValue, v: LegacyValue) =>
          ((u as LegacyValue)[n] = Array.from(v)),
        clear(bits: LegacyValue) {
          if (bits & 16) {
            faces = [];
            let grad = ctx.createLinearGradient(0, 0, 0, cv.height);
            grad.addColorStop(0, gfx.sun === "golden" ? "#777b99" : "#5289bc");
            grad.addColorStop(1, gfx.sun === "golden" ? "#d9b48c" : bg);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, cv.width, cv.height);
          } else if (bits & 32) api.flush();
        },
        groundShadows() {
          if (!gfx.shadows) return;
          let m = (u as LegacyValue).uVP,
            s = sunlight(),
            hull = (points: LegacyValue) => {
              points.sort(
                (a: LegacyValue, b: LegacyValue) => a[0] - b[0] || a[1] - b[1],
              );
              let cross = (o: LegacyValue, a: LegacyValue, b: LegacyValue) =>
                  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
                half = (arr: LegacyValue) => {
                  let h: LegacyValue[] = [];
                  for (let p of arr) {
                    while (
                      h.length > 1 &&
                      cross(h[h.length - 2], h[h.length - 1], p) <= 0
                    )
                      h.pop();
                    h.push(p);
                  }
                  return h;
                };
              return half(points)
                .slice(0, -1)
                .concat(half(points.slice().reverse()).slice(0, -1));
            };
          let clip = (
            pts: LegacyValue,
            inside: LegacyValue,
            intersect: LegacyValue,
          ) => {
            let r: LegacyValue[] = [];
            for (let i = 0; i < pts.length; i++) {
              let a = pts[i],
                b = pts[(i + 1) % pts.length],
                ia = inside(a),
                ib = inside(b);
              if (ia) r.push(a);
              if (ia !== ib) r.push(intersect(a, b));
            }
            return r;
          };
          ctx.save();
          ctx.fillStyle =
            gfx.sun === "golden" ? "rgba(26,34,52,.34)" : "rgba(28,38,57,.28)";
          ctx.beginPath();
          let objects = solids.concat(ramps).concat(
            enemies.map((e) => ({
              x: e.x,
              z: e.z,
              w: 0.65 * e.type.scale,
              d: 0.55 * e.type.scale,
              h: 1.75 * e.type.scale,
              base: e.floor || 0,
            })),
          );
          for (let b of objects) {
            let pts: LegacyValue[] = [];
            for (let dx of [-b.w / 2, b.w / 2])
              for (let dz of [-b.d / 2, b.d / 2])
                for (let y of [b.base, b.base + b.h])
                  pts.push([
                    b.x + dx - (s[0] * y) / s[1],
                    b.z + dz - (s[2] * y) / s[1],
                  ]);
            pts = hull(pts);
            for (let ax of [0, 1])
              for (let side of [-1, 1]) {
                let bound = (HALF - 0.55) * side;
                pts = clip(
                  pts,
                  (p: LegacyValue) => p[ax] * side <= HALF - 0.55,
                  (a: LegacyValue, b: LegacyValue) => {
                    let t = (bound - a[ax]) / (b[ax] - a[ax]);
                    return a.map(
                      (v: LegacyValue, k: LegacyValue) => v + (b[k] - v) * t,
                    );
                  },
                );
              }
            let pp = pts.map(([x, z]) => [
              m[0] * x + m[8] * z + m[12],
              m[1] * x + m[9] * z + m[13],
              m[3] * x + m[11] * z + m[15],
            ]);
            pp = clip(
              pp,
              (p: LegacyValue) => p[2] > 0.055,
              (a: LegacyValue, b: LegacyValue) => {
                let t = (0.055 - a[2]) / (b[2] - a[2]);
                return a.map(
                  (v: LegacyValue, k: LegacyValue) => v + (b[k] - v) * t,
                );
              },
            );
            if (pp.length < 3) continue;
            for (let [i, p] of pp.entries()) {
              let x = ((p[0] / p[2] + 1) * cv.width) / 2,
                y = ((1 - p[1] / p[2]) * cv.height) / 2;
              if (i) ctx.lineTo(x, y);
              else ctx.moveTo(x, y);
            }
            ctx.closePath();
          }
          ctx.fill();
          ctx.restore();
        },
        flush() {
          faces.sort((a, b) => b.depth - a.depth);
          for (let f of faces) {
            ctx.fillStyle = f.color;
            ctx.beginPath();
            for (let i = 0; i < f.p.length; i++) {
              let p = f.p[i];
              let x = ((p[0] / p[3] + 1) * cv.width) / 2,
                y = ((1 - p[1] / p[3]) * cv.height) / 2;
              if (i) ctx.lineTo(x, y);
              else ctx.moveTo(x, y);
            }
            ctx.closePath();
            ctx.fill();
            if (f.terrain) {
              ctx.strokeStyle = f.color;
              ctx.lineWidth = 0.85;
              ctx.stroke();
            }
            if (f.lines?.length) {
              ctx.save();
              ctx.clip();
              for (let [A, B, major] of f.lines) {
                ctx.beginPath();
                ctx.moveTo(
                  ((A[0] / A[3] + 1) * cv.width) / 2,
                  ((1 - A[1] / A[3]) * cv.height) / 2,
                );
                ctx.lineTo(
                  ((B[0] / B[3] + 1) * cv.width) / 2,
                  ((1 - B[1] / B[3]) * cv.height) / 2,
                );
                ctx.lineWidth = major ? 1.2 : 0.55;
                ctx.strokeStyle = major
                  ? "rgba(246,239,222,.36)"
                  : "rgba(246,239,222,.18)";
                ctx.stroke();
              }
              for (let [A, B] of f.labels || []) {
                let x = ((A[0] / A[3] + 1) * cv.width) / 2,
                  y = ((1 - A[1] / A[3]) * cv.height) / 2,
                  sz = Math.min(
                    24,
                    Math.abs(((A[1] / A[3] - B[1] / B[3]) * cv.height) / 2),
                  );
                if (sz >= 4) {
                  ctx.fillStyle = "rgba(255,244,215,.72)";
                  ctx.font = sz + "px monospace";
                  ctx.fillText("6x6", x, y);
                }
              }
              ctx.restore();
            }
          }
          faces = [];
        },
        drawArrays() {
          let [x, y, z] = (u as LegacyValue).uCenter,
            [w, h, d] = (u as LegacyValue).uSize,
            slope = (u as LegacyValue).uSlope || 0,
            grid = (u as LegacyValue).uGrid || 0,
            a = (u as LegacyValue).uAngle,
            co = Math.cos(a),
            si = Math.sin(a),
            m = (u as LegacyValue).uVP,
            eye = (u as LegacyValue).uEye,
            col = (u as LegacyValue).uColor,
            glow = (u as LegacyValue).uGlow;
          let pts = [
            [-1, -1, -1],
            [1, -1, -1],
            [1, 1, -1],
            [-1, 1, -1],
            [-1, -1, 1],
            [1, -1, 1],
            [1, 1, 1],
            [-1, 1, 1],
          ].map(([i, j, k]) => {
            let X = (i * w) / 2,
              Z = (k * d) / 2,
              Y =
                slope === 2
                  ? j > 0
                    ? (u as LegacyValue).uTerrain[
                        (i > 0 ? 1 : 0) + (k > 0 ? 2 : 0)
                      ]
                    : -2
                  : slope
                    ? (((j + 1) * h) / 2) * clamp(0.5 + (k * slope) / 2, 0, 1) -
                      h / 2 +
                      y
                    : (j * h) / 2 + y;
            return [x + co * X + si * Z, Y, z - si * X + co * Z];
          });
          let sides = [
            [
              [0, 3, 2, 1],
              [0, 0, -1],
            ],
            [
              [4, 5, 6, 7],
              [0, 0, 1],
            ],
            [
              [0, 4, 7, 3],
              [-1, 0, 0],
            ],
            [
              [1, 2, 6, 5],
              [1, 0, 0],
            ],
            [
              [3, 7, 6, 2],
              [0, 1, 0],
            ],
            [
              [0, 1, 5, 4],
              [0, -1, 0],
            ],
          ];
          if (slope === 2)
            sides = [
              [
                [7, 6, 2],
                [0, 1, 0],
              ],
              [
                [7, 2, 3],
                [0, 1, 0],
              ],
            ];
          for (let [ids, n0] of sides) {
            let n =
              slope === 2
                ? (() => {
                    let A = pts[ids[0]],
                      B = pts[ids[1]],
                      C = pts[ids[2]],
                      a = B.map((v, i) => v - A[i]),
                      b = C.map((v, i) => v - A[i]),
                      n = [
                        a[1] * b[2] - a[2] * b[1],
                        a[2] * b[0] - a[0] * b[2],
                        a[0] * b[1] - a[1] * b[0],
                      ],
                      q = Math.hypot(...n) || 1;
                    return n.map((v) => v / q);
                  })()
                : slope && n0[1] > 0
                  ? [
                      0,
                      1 / Math.hypot(1, h / d),
                      (-slope * h) / d / Math.hypot(1, h / d),
                    ]
                  : n0;
            let nx = co * n[0] + si * n[2],
              ny = n[1],
              nz = -si * n[0] + co * n[2],
              center = ids.reduce(
                (a, i) => a.map((v, j) => v + pts[i][j] / ids.length),
                [0, 0, 0],
              );
            if (
              nx * (eye[0] - center[0]) +
                ny * (eye[1] - center[1]) +
                nz * (eye[2] - center[2]) <=
              0
            )
              continue;
            let p = ids.map((i) => {
              let [X, Y, Z] = pts[i];
              return [
                m[0] * X + m[4] * Y + m[8] * Z + m[12],
                m[1] * X + m[5] * Y + m[9] * Z + m[13],
                m[2] * X + m[6] * Y + m[10] * Z + m[14],
                m[3] * X + m[7] * Y + m[11] * Z + m[15],
              ];
            });
            let clipped: LegacyValue[] = [];
            for (let i = 0; i < p.length; i++) {
              let A = p[i],
                B = p[(i + 1) % p.length],
                a = A[3] >= 0.055,
                b = B[3] >= 0.055;
              if (a) clipped.push(A);
              if (a !== b) {
                let t = (0.055 - A[3]) / (B[3] - A[3]);
                clipped.push(A.map((v, j) => v + (B[j] - v) * t));
              }
            }
            if (clipped.length < 3) continue;
            let depth = clipped.reduce((v, p) => v + p[3], 0) / clipped.length,
              sun = sunlight(),
              l =
                0.45 +
                0.65 *
                  Math.max(
                    0,
                    (sun[0] * nx + sun[1] * ny + sun[2] * nz) /
                      Math.hypot(...sun),
                  ),
              fog = gfx.fog
                ? 1 -
                  Math.exp(
                    -Math.hypot(
                      center[0] - eye[0],
                      center[1] - eye[1],
                      center[2] - eye[2],
                    ) * (maps[mapIndex].royale ? 0.00035 : 0.009),
                  )
                : 0;
            let rgb = col.map((v: LegacyValue, i: LegacyValue) =>
              Math.round(
                255 *
                  clamp(
                    v *
                      (l + (1 - l) * glow) *
                      (1 - fog) *
                      (0.7 + 0.3 * sunTint()[i]) +
                      [0.48, 0.51, 0.51][i] * fog,
                    0,
                    1,
                  ),
              ),
            );
            let lines: LegacyValue[] = [],
              labels: LegacyValue[] = [];
            if (grid) {
              let axis = n0[1] ? [0, 2] : n0[0] ? [2, 1] : [0, 1];
              let corners = ids.map((i) => pts[i]);
              let project = ([X, Y, Z]: LegacyValue) => [
                m[0] * X + m[4] * Y + m[8] * Z + m[12],
                m[1] * X + m[5] * Y + m[9] * Z + m[13],
                m[2] * X + m[6] * Y + m[10] * Z + m[14],
                m[3] * X + m[7] * Y + m[11] * Z + m[15],
              ];
              if (!n0[1] && !slope) {
                let lo = axis.map((ax) =>
                    Math.min(...corners.map((p) => p[ax])),
                  ),
                  hi = axis.map((ax) => Math.max(...corners.map((p) => p[ax])));
                for (let a = Math.ceil(lo[0] / 3) * 3; a < hi[0] - 0.2; a += 3)
                  for (
                    let y = Math.ceil(lo[1] / 3) * 3;
                    y < hi[1] - 0.3;
                    y += 3
                  ) {
                    let P = center.slice();
                    P[axis[0]] = a + 0.16;
                    P[axis[1]] = y + 0.23;
                    let Q = P.slice();
                    Q[1] += 0.22;
                    let pp = project(P as LegacyValue),
                      qq = project(Q as LegacyValue);
                    if (pp[3] > 0.3 && qq[3] > 0.3) labels.push([pp, qq]);
                  }
              }
              for (let ax of axis) {
                let min = Math.min(...corners.map((p) => p[ax])),
                  max = Math.max(...corners.map((p) => p[ax]));
                for (let q = Math.ceil(min + 0.01); q < max - 0.01; q++) {
                  let pair: LegacyValue[] = [];
                  for (let j = 0; j < 4; j++) {
                    let A = corners[j],
                      B = corners[(j + 1) % 4];
                    if (
                      (A[ax] <= q && B[ax] > q) ||
                      (B[ax] <= q && A[ax] > q)
                    ) {
                      let t = (q - A[ax]) / (B[ax] - A[ax]);
                      pair.push(
                        project(
                          A.map((v, k) => v + (B[k] - v) * t) as LegacyValue,
                        ),
                      );
                    }
                  }
                  if (pair.length === 2) {
                    let [A, B] = pair;
                    if (A[3] < 0.055 && B[3] < 0.055) continue;
                    if (A[3] < 0.055) {
                      let t = (0.055 - A[3]) / (B[3] - A[3]);
                      A = A.map(
                        (v: LegacyValue, k: LegacyValue) => v + (B[k] - v) * t,
                      );
                    }
                    if (B[3] < 0.055) {
                      let t = (0.055 - B[3]) / (A[3] - B[3]);
                      B = B.map(
                        (v: LegacyValue, k: LegacyValue) => v + (A[k] - v) * t,
                      );
                    }
                    lines.push([A, B, q % 3 === 0]);
                  }
                }
              }
            }
            faces.push({
              p: clipped,
              depth,
              color: "rgb(" + rgb.join(",") + ")",
              lines,
              labels,
              terrain: slope === 2,
            });
          }
        },
      };
    for (let k of [
      "shaderSource",
      "compileShader",
      "attachShader",
      "linkProgram",
      "useProgram",
      "bindBuffer",
      "bufferData",
      "enableVertexAttribArray",
      "vertexAttribPointer",
      "enable",
      "viewport",
    ])
      api[k] = noop;
    return api;
  }
  let fpsCount = 0,
    fpsTime = performance.now();
  function drawAtmosphere(m: LegacyValue, eye: LegacyValue) {
    let cv = $("atmosphere"),
      w = Math.max(1, Math.round(canvas.clientWidth * 0.65)),
      h = Math.max(1, Math.round(canvas.clientHeight * 0.65));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    let ctx = cv.getContext("2d");
    ctx!.clearRect(0, 0, w, h);
    if (!gfx.rays) return;
    let sun = sunlight(),
      l = Math.hypot(...sun);
    sun = sun.map((v) => v / l) as LegacyValue;
    let [X, Y, Z] = eye.map(
        (v: LegacyValue, i: LegacyValue) => v + sun[i] * 80,
      ),
      p = [
        m[0] * X + m[4] * Y + m[8] * Z + m[12],
        m[1] * X + m[5] * Y + m[9] * Z + m[13],
        m[3] * X + m[7] * Y + m[11] * Z + m[15],
      ];
    if (p[2] <= 0) return;
    let sx = ((p[0] / p[2] + 1) * w) / 2,
      sy = ((1 - p[1] / p[2]) * h) / 2;
    if (sx < -0.25 * w || sx > 1.25 * w || sy < -0.25 * h || sy > 1.25 * h)
      return;
    if (wallHit(eye, sun) < 54.9) return;
    let r = Math.min(w, h) * 0.42,
      grad = ctx!.createRadialGradient(sx, sy, 0, sx, sy, r);
    grad.addColorStop(0, "rgba(255,244,208,.88)");
    grad.addColorStop(0.025, "rgba(255,244,220,.95)");
    grad.addColorStop(0.08, "rgba(255,201,133,.25)");
    grad.addColorStop(0.32, "rgba(255,208,156,.07)");
    grad.addColorStop(1, "rgba(255,200,130,0)");
    ctx!.fillStyle = grad;
    ctx!.fillRect(0, 0, w, h);
    ctx!.save();
    ctx!.translate(sx, sy);
    ctx!.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) {
      ctx!.rotate(Math.PI / 6);
      let rg = ctx!.createLinearGradient(0, 0, r * 0.85, 0);
      rg.addColorStop(0, "rgba(255,226,180,.08)");
      rg.addColorStop(1, "rgba(255,226,180,0)");
      ctx!.fillStyle = rg;
      ctx!.beginPath();
      ctx!.moveTo(0, -2);
      ctx!.lineTo(r * 0.85, 0);
      ctx!.lineTo(0, 2);
      ctx!.fill();
    }
    ctx!.restore();
    for (let i = 1; i <= 4; i++) {
      let t = i * 0.26,
        x = sx + (w / 2 - sx) * t * 2,
        y = sy + (h / 2 - sy) * t * 2,
        rr = h * (0.012 + i * 0.005),
        g = ctx!.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, "rgba(230,194,132,.10)");
      g.addColorStop(1, "rgba(230,194,132,0)");
      ctx!.fillStyle = g;
      ctx!.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  }
  function islandPreview() {
    let parts: LegacyValue[] = [];
    for (let z = -HALF_ISLAND(); z < HALF_ISLAND(); z += 256)
      for (let x = -HALF_ISLAND(); x < HALF_ISLAND(); x += 256) {
        let h = terrain(x + 128, z + 128),
          c = biome(x, z, h).map((v) => Math.round(v * 255));
        parts.push(
          `<rect x="${x + 3072}" y="${z + 3072}" width="256" height="256" fill="rgb(${c.join(",")})"/>`,
        );
      }
    for (let [x, z] of towns)
      parts.push(
        `<rect x="${x + 3040}" y="${z + 3040}" width="64" height="64" fill="#ddd8b9"/>`,
      );
    return `<svg viewBox="0 0 6144 6144" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">${parts.join("")}</svg>`;
  }
  function HALF_ISLAND() {
    return ISLAND_SIZE / 2;
  }
  function terrainOccluded(x: number, y: number, z: number, eye: LegacyValue) {
    let d = Math.hypot(x - eye[0], z - eye[2]);
    if (d < 40) return false;
    let n = Math.min(24, Math.ceil(d / 40));
    for (let i = 1; i < n; i++) {
      let t = i / n;
      if (
        terrain(eye[0] + (x - eye[0]) * t, eye[2] + (z - eye[2]) * t) >
        eye[1] + (y - eye[1]) * t + 1.5
      )
        return true;
    }
    return false;
  }
  function terrainPatch(x: number, z: number, h: number[], c: LegacyValue) {
    gl.uniform4f(U.uTerrain, ...h);
    box(x, 0, z, TILE, 1, TILE, c, 0, 0, 0, 2);
  }
  // Static terrain never changes during an online match. Cache heights and tint once per tile.
  const onlineTerrainTiles = new Map<number, { h: number[]; c: number[] }>();
  function islandWorld() {
    let p = player,
      preview =
        mode === "menu" ||
        mode === "help" ||
        (mode === "graphics" && settingsFrom === "menu"),
      px = preview ? 400 : p.x,
      pz = preview ? 900 : p.z,
      air = preview || br?.phase !== "ground";
    let range =
      (air ? 4400 : gl.isSoftware ? 1150 : 1900) *
      (Number(gfx.viewDistance) || 1);
    for (let iz = 0; iz < 48; iz++)
      for (let ix = 0; ix < 48; ix++) {
        let X = (ix + 0.5) * TILE - 3072,
          Z = (iz + 0.5) * TILE - 3072;
        if (Math.hypot(X - px, Z - pz) > range) continue;
        const key = iz * 48 + ix;
        let tile = online.joinedGame ? onlineTerrainTiles.get(key) : undefined;
        if (!tile) {
          const h = tileHeights(ix, iz);
          tile = { h, c: biome(X, Z, (h[0]! + h[1]! + h[2]! + h[3]!) / 4) };
          if (online.joinedGame) onlineTerrainTiles.set(key, tile);
        }
        terrainPatch(X, Z, tile.h, tile.c);
      }
    if (gl.isSoftware) gl.flush();
    for (let b of blocks) {
      let d = Math.hypot(b.x - px, b.z - pz);
      if (
        d >
          (air
            ? 2200
            : scoped()
              ? Math.max(650, weapons[p.weapon].reach! + 20)
              : 650) *
            (Number(gfx.viewDistance) || 1) ||
        (gl.isSoftware &&
          !air &&
          terrainOccluded(b.x, b.base + b.h, b.z, [p.x, p.y, p.z]))
      )
        continue;
      let base = b.base;
      if (b.mat?.startsWith("relay-")) {
        const beacon = b.mat === "relay-beacon",
          mast = b.mat === "relay-mast";
        box(
          b.x,
          base + b.h / 2,
          b.z,
          b.w,
          b.h,
          b.d,
          beacon
            ? [0.91, 0.57, 0.17]
            : mast
              ? [0.36, 0.41, 0.38]
              : [0.4, 0.43, 0.37],
          0,
          beacon ? 0.43 : 0,
        );
        if (mast && d < 370)
          for (let y = 1; y < b.h - 1; y += 2)
            box(
              b.x,
              base + y,
              b.z,
              b.w + 0.12,
              0.14,
              b.d + 0.12,
              [0.7, 0.61, 0.41],
              0,
              0.06,
            );
        continue;
      }
      if (b.mat === "tree") {
        box(b.x, base + 3.5, b.z, b.w, 7, b.d, [0.26, 0.19, 0.12]);
        for (let k = 0; k < 3; k++)
          box(
            b.x,
            base + 5 + k * 1.4,
            b.z,
            6 - k * 1.5,
            2.2,
            6 - k * 1.5,
            [0.16, 0.33 + k * 0.03, 0.18],
            Math.PI / 4,
          );
        continue;
      }
      let c =
        b.mat === "built"
          ? [0.59, 0.41, 0.23]
          : b.mat === "crate"
            ? [0.65, 0.45, 0.24]
            : b.mat === "roof"
              ? [0.24, 0.3, 0.34]
              : [0.66, 0.61, 0.48];
      box(b.x, base + b.h / 2, b.z, b.w, b.h, b.d, c);
      if (b.mat === "front" && d < 160) {
        for (let dx = -b.w / 2 + 1; dx < b.w / 2 - 0.65; dx += 2.6)
          for (let y = 2; y < b.h - 1; y += 3)
            box(
              b.x + dx,
              base + y,
              b.z + b.d / 2 + 0.03,
              1.1,
              1.1,
              0.06,
              [0.19, 0.33, 0.41],
            );
      }
      if (b.mat === "built" && d < 100 && b.h > 1) {
        let narrow = b.w < b.d;
        for (let i = 1; i < 6; i++)
          box(
            b.x,
            base + (b.h * i) / 6,
            b.z,
            narrow ? b.w + 0.025 : b.w,
            0.025,
            narrow ? b.d : b.d + 0.025,
            [0.33, 0.25, 0.16],
          );
        for (let sign of [-1, 1])
          box(
            b.x + (narrow ? 0 : sign * (b.w / 2 - 0.1)),
            base + b.h / 2,
            b.z + (narrow ? sign * (b.d / 2 - 0.1) : 0),
            narrow ? b.w + 0.055 : 0.17,
            b.h,
            narrow ? 0.17 : b.d + 0.055,
            [0.43, 0.3, 0.19],
          );
      }
      if (b.mat === "house") {
        box(
          b.x,
          base + b.h + 0.18,
          b.z,
          b.w + 0.4,
          0.36,
          b.d + 0.4,
          [0.24, 0.3, 0.34],
        );
        if (d < 160) {
          for (let dx = -b.w / 2 + 2; dx < b.w / 2 - 1; dx += 3)
            for (let y = 2; y < b.h - 1; y += 3)
              box(
                b.x + dx,
                base + y,
                b.z + b.d / 2 + 0.03,
                1.3,
                1.1,
                0.06,
                [0.19, 0.33, 0.41],
              );
          box(
            b.x,
            base + 1.1,
            b.z + b.d / 2 + 0.05,
            1.5,
            2.2,
            0.09,
            [0.24, 0.24, 0.21],
          );
        }
      }
    }
    for (let b of ramps)
      if (
        Math.hypot(b.x - px, b.z - pz) <
        (scoped() ? Math.max(650, weapons[p.weapon].reach! + 20) : 650)
      )
        box(
          b.x,
          b.base + b.h / 2,
          b.z,
          b.axis === "x" ? b.d : b.w,
          b.h,
          b.axis === "x" ? b.w : b.d,
          [0.65, 0.45, 0.26],
          b.axis === "x" ? Math.PI / 2 : 0,
          0,
          0,
          b.slope,
        );
    if (br)
      for (let c of br.caches)
        if (!c.used && Math.hypot(c.x - px, c.z - pz) < 250) {
          box(
            c.x,
            c.y + 0.35,
            c.z,
            1.1,
            0.7,
            0.75,
            [0.62, 0.45, 0.18],
            0,
            0.12,
          );
          box(c.x, c.y + 0.73, c.z, 1.15, 0.12, 0.8, [0.9, 0.75, 0.32], 0, 0.5);
        }
    if (!preview && br && br.busMoving) {
      let x = br.busX,
        y = br.busY,
        z = br.busZ;
      box(x, y, z, 17, 5, 6, [0.14, 0.36, 0.72]);
      box(x, y - 2.7, z, 16, 0.5, 6, [0.12, 0.14, 0.18]);
      box(x, y + 2, z, 15, 0.4, 6, [0.72, 0.79, 0.81]);
      for (let a = -6; a <= 6; a += 3)
        for (let side of [-1, 1])
          box(
            x + a,
            y + 0.6,
            z + side * 3.05,
            2.1,
            1.55,
            0.08,
            [0.21, 0.43, 0.56],
          );
      for (let a of [-5, 5])
        for (let side of [-1, 1])
          box(x + a, y - 2, z + side * 3.15, 2, 2, 0.8, [0.09, 0.11, 0.13]);
      for (let a of [-5, 5])
        box(x + a, y + 8, z, 0.18, 12, 0.18, [0.78, 0.79, 0.71]);
      for (let i = 0; i < 5; i++) {
        let w = [8, 13, 16, 13, 8][i];
        box(
          x,
          y + 13 + i * 2,
          z,
          w,
          2.2,
          w * 0.78,
          [0.13, 0.53, 0.74],
          0,
          0.12,
        );
      }
    }
    if (br && br.phase === "ground") {
      for (let i = 0; i < 96; i++) {
        let a = (i * Math.PI) / 48,
          x = br.zoneX + Math.cos(a) * br.radius,
          z = br.zoneZ + Math.sin(a) * br.radius;
        if (Math.hypot(x - px, z - pz) < 850)
          box(x, terrain(x, z) + 13, z, 2, 26, 2, [0.45, 0.53, 0.94], 0, 0.7);
      }
      if (br.build) {
        let b = buildCandidate();
        if (b) {
          let valid = validBuild(b),
            c = valid ? [0.26, 0.78, 0.82] : [0.87, 0.31, 0.23];
          if (b.slope) {
            box(
              b.x,
              b.base + b.h / 2,
              b.z,
              b.axis === "x" ? b.d : b.w,
              b.h,
              b.axis === "x" ? b.w : b.d,
              c,
              b.axis === "x" ? Math.PI / 2 : 0,
              0.55,
              0,
              b.slope,
            );
          } else if (b.buildKind === "floor" || b.buildKind === "roof") {
            box(b.x, b.base + b.h / 2 + 0.025, b.z, b.w, b.h, b.d, c, 0, 0.55);
          } else {
            let narrow = b.w < b.d;
            for (let a of [-1, 1])
              box(
                b.x + (narrow ? 0 : a * (b.w / 2 - 0.05)),
                b.base + b.h / 2,
                b.z + (narrow ? a * (b.d / 2 - 0.05) : 0),
                0.1,
                b.h,
                0.1,
                c,
                0,
                0.65,
              );
            for (let y of [0.05, b.h - 0.05])
              box(b.x, b.base + y, b.z, b.w, 0.1, b.d, c, 0, 0.65);
            for (let i = 1; i < 4; i++)
              box(
                b.x,
                b.base + (b.h * i) / 4,
                b.z,
                b.w,
                0.045,
                b.d,
                c,
                0,
                0.65,
              );
          }
        }
      }
    }
  }

  function chuteModel() {
    for (let i = -3; i <= 3; i++)
      box(
        i * 0.19,
        0.39 + (0.1 - Math.abs(i) * 0.023),
        -1.0,
        0.2,
        0.08,
        0.54,
        [0.78, 0.53, 0.22],
        0,
        0.3,
      );
    for (let i of [-1, 1])
      box(i * 0.31, 0.1, -0.82, 0.012, 0.6, 0.012, [0.85, 0.88, 0.84], 0, 0.25);
  }
  function startRoyale() {
    let p = player;
    br = {
      phase: "bus",
      busX: -2440,
      busY: 410,
      busZ: 150,
      age: 0,
      groundTime: 0,
      zoneX: 0,
      zoneZ: 0,
      radius: 2900,
      build: "",
      buildSlot: "weapon",
      pickaxe: false,
      pickCool: 0,
      material: Infinity,
      placeCool: 0,
      interactCool: 0,
      unlocked: new Set([4]),
      caches: [],
      duel: 0,
      zoneDamage: 0,
      busMoving: true,
      airBots: [],
    };
    for (let i = 0; i < ROYALE_BOTS; i++) {
      let type = types[i % types.length],
        hp = type.hp + 45;
      let [tx, tz] = towns[i % towns.length];
      br.airBots.push({
        state: "bus",
        jumpAt: 1 + ((i + Math.random()) * 24) / ROYALE_BOTS,
        x: br.busX,
        z: br.busZ,
        floor: br.busY,
        type,
        hp,
        max: hp,
        phase: rand(0, 6),
        hurt: 0,
        attack: rand(1, 3),
        tx: tx + rand(-100, 100),
        tz: tz + rand(-100, 100),
        openAt: rand(75, 145),
        slot: i,
      });
    }
    p.x = br.busX - 50;
    p.z = br.busZ + 32;
    p.y = br.busY + 28;
    p.yaw = Math.atan2(50, 32);
    p.pitch = -0.31;
    p.weapon = 4;
    p.armor = 25;
    p.ammo = weapons.map((w, i) => (i === 4 ? w.max : 0));
    p.reserve = weapons.map((w, i) => (i === 4 ? w.max * 3 : 0));
    goal = ROYALE_BOTS;
    wave = 1;
    queue = 0;
    for (let [x, z] of towns) {
      for (let i = 0; i < 12; i++) {
        let X = x + rand(-58, 58),
          Z = z + rand(-58, 58),
          h = terrain(X, Z);
        if (!blocked(X, Z, 0.4, h, 0.6))
          br.caches.push({
            x: X,
            z: Z,
            y: h,
            used: false,
            weapon: Math.floor(rand(0, weapons.length)),
          });
      }
    }
    $("brHUD").hidden = false;
    note("BATTLE BUS / LEERTASTE ZUM ABSPRUNG", 4);
    royaleHUD();
  }
  function landingFloor(x: number, z: number, r: LegacyValue) {
    return Math.max(terrain(x, z), surface(x, z, 1000, 0, r));
  }
  function landRoyale() {
    let p = player;
    br.phase = "ground";
    p.y = landingFloor(p.x, p.z, PR) + EYE;
    p.pitch = clamp(p.pitch, -0.2, 0.85);
    p.vy = 0;
    p.bob = 0;
    navTime = 0;
    navReady = false;
    for (let i = 0; i < 12; i++) {
      let a = rand(0, Math.PI * 2),
        r = rand(7, 32),
        x = p.x + Math.cos(a) * r,
        z = p.z + Math.sin(a) * r,
        y = terrain(x, z);
      if (
        Math.abs(x) < HALF - 4 &&
        Math.abs(z) < HALF - 4 &&
        Math.abs(y - terrain(p.x, p.z)) < 8 &&
        !blocked(x, z, 0.4, y, 0.6)
      )
        br.caches.push({
          x,
          z,
          y,
          used: false,
          weapon: Math.floor(rand(0, weapons.length)),
        });
    }
    note("GELANDET / SAMMLE LOOT / BAUMATERIAL UNBEGRENZT", 3);
    royaleHUD();
  }
  function airUpdate(dt: number) {
    let p = player;
    tickAirBots(dt);
    elapsed += dt;
    notice = Math.max(0, notice - dt);
    if (br.phase === "bus") {
      p.x = br.busX - 50;
      p.z = br.busZ + 32;
      p.y = br.busY + 28;
      if (!br.busMoving) jumpBus();
    } else {
      let f = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0),
        r = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0),
        n = Math.hypot(f, r) || 1,
        sp = br.phase === "chute" ? 100 : 145;
      p.x = clamp(
        p.x + ((Math.sin(p.yaw) * f + Math.cos(p.yaw) * r) * sp * dt) / n,
        -3000,
        3000,
      );
      p.z = clamp(
        p.z + ((-Math.cos(p.yaw) * f + Math.sin(p.yaw) * r) * sp * dt) / n,
        -3000,
        3000,
      );
      let floor = landingFloor(p.x, p.z, PR);
      if (p.y - EYE - floor < 95) br.phase = "chute";
      p.y -= dt * (br.phase === "chute" ? 14 : 65);
      if (p.y <= floor + EYE) landRoyale();
    }
    hud();
    royaleHUD();
  }
  function tickAirBots(dt: number) {
    br.age += dt;
    if (br.busMoving) {
      br.busX += 185 * dt;
      if (br.busX >= 2450) br.busMoving = false;
    }
    for (let e of br.airBots) {
      if (e.state === "bus") {
        e.x = br.busX - 5 + (e.slot % 5) * 2;
        e.z = br.busZ + ((e.slot % 3) - 1) * 1.4;
        e.floor = br.busY;
        if (br.age >= e.jumpAt || !br.busMoving) {
          e.state = "fall";
          e.floor = br.busY - 4;
          e.z += 4;
          let d = Math.hypot(e.tx - e.x, e.tz - e.z) || 1;
          if (d > 1400) {
            e.tx = e.x + ((e.tx - e.x) * 1400) / d;
            e.tz = e.z + ((e.tz - e.z) * 1400) / d;
          }
        }
        continue;
      }
      let g = Math.max(terrain(e.x, e.z), surface(e.x, e.z, 600, 0, 0.36));
      if (e.floor - g < e.openAt) e.state = "chute";
      let dx = e.tx - e.x,
        dz = e.tz - e.z,
        d = Math.hypot(dx, dz) || 1,
        sp = Math.min(d, (e.state === "chute" ? 85 : 125) * dt);
      e.x = clamp(e.x + (dx / d) * sp, -2980, 2980);
      e.z = clamp(e.z + (dz / d) * sp, -2980, 2980);
      let floor = Math.max(terrain(e.x, e.z), surface(e.x, e.z, 600, 0, 0.36));
      e.floor -= dt * (e.state === "chute" ? 14 : 65);
      if (e.floor <= floor) {
        e.floor = floor;
        e.state = "landed";
        enemies.push(e);
      }
    }
    br.airBots = br.airBots.filter((e: LegacyValue) => e.state !== "landed");
  }
  function renderAirBots() {
    if (!br) return;
    for (let e of br.airBots) {
      if (
        e.state === "bus" ||
        Math.hypot(e.x - player.x, e.z - player.z) > 1700
      )
        continue;
      robot(e);
      if (e.state === "chute") {
        let y = e.floor + 5;
        for (let i = -2; i <= 2; i++)
          box(
            e.x + i * 0.83,
            y - Math.abs(i) * 0.27,
            e.z,
            0.9,
            0.22,
            2.1,
            [0.83, 0.56, 0.24],
          );
        for (let a of [-1, 1])
          box(
            e.x + a * 0.75,
            e.floor + 3.1,
            e.z,
            0.035,
            3.8,
            0.035,
            [0.82, 0.85, 0.82],
          );
      }
    }
  }
  function jumpBus() {
    if (br.phase !== "bus") return;
    br.phase = "fall";
    player.pitch = -0.65;
    note("FREIER FALL / LEERTASTE FÜR FALLSCHIRM", 3);
  }
  function royaleKey(k: LegacyValue, e: LegacyValue) {
    if (
      (k === "KeyM" || (k === "Escape" && !$("bigMap").hidden)) &&
      !e.repeat
    ) {
      $("bigMap").hidden = !$("bigMap").hidden;
      keys.clear();
      fire = aim = false;
      if (!$("bigMap").hidden)
        drawIslandMap($("islandMap") as LegacyValue, true);
      return true;
    }
    if (!$("bigMap").hidden) return true;
    if (br.phase !== "ground") {
      if (k === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          if (br.phase === "bus") jumpBus();
          else if (br.phase === "fall") br.phase = "chute";
        }
        return true;
      }
      return false;
    }
    const binds: LegacyValue = {
      KeyZ: "wall",
      KeyY: "wall",
      KeyX: "floor",
      KeyC: "ramp",
      KeyV: "roof",
      F2: "floor",
      F3: "ramp",
      F4: "roof",
    };
    if (binds[k]) {
      e.preventDefault();
      if (!e.repeat) setBuild((binds as LegacyValue)[k]);
      return true;
    }
    if (k === "KeyQ" || k === "KeyB") {
      e.preventDefault();
      if (!e.repeat)
        setBuild(br.build || br.pickaxe ? "weapon" : br.lastBuild || "wall");
      return true;
    }
    if (e.repeat) return false;
    if (k === "KeyE") {
      lootCache();
      return true;
    }
    if (k === "KeyF") {
      setBuild(br.pickaxe ? "weapon" : "pickaxe");
      return true;
    }
    return false;
  }
  const BUILD_GRID = 3,
    BUILD_RISE = 3,
    BUILD_THICK = 0.16;
  function buildDir(yaw: number) {
    let x = Math.sin(yaw),
      z = -Math.cos(yaw);
    return Math.abs(x) > Math.abs(z)
      ? { dx: Math.sign(x), dz: 0, axis: "x", slope: Math.sign(x) }
      : { dx: 0, dz: Math.sign(z), axis: "z", slope: Math.sign(z) };
  }
  function buildCandidate() {
    let p = player;
    if (!br?.build || br.phase !== "ground") return null;
    const { dx, dz, axis, slope } = buildDir(
        p.yaw + (online.joinedGame ? (netRotation * Math.PI) / 2 : 0),
      ),
      kind = br.build,
      feet = p.y - EYE;
    let reach = p.pitch < -0.55 ? 2.45 : 3.75;
    let x =
        Math.round((p.x + Math.sin(p.yaw) * reach) / BUILD_GRID) * BUILD_GRID,
      z = Math.round((p.z - Math.cos(p.yaw) * reach) / BUILD_GRID) * BUILD_GRID;
    // A ramp is exactly one cell. When standing on it, extend at its upper edge.
    const standing = nearby(p.x, p.z, ramps).find(
      (b: LegacyValue) =>
        b.mat === "built" &&
        inside(b, p.x, p.z, 0.04) &&
        Math.abs(rampTop(b, p.z, p.x) - feet) < 0.4 &&
        b.axis === axis &&
        b.slope === slope,
    );
    if (standing && kind !== "wall" && feet > standing.base + 0.45) {
      x = standing.x + dx * BUILD_GRID;
      z = standing.z + dz * BUILD_GRID;
    }
    const ground = (X: number, Z: number) => terrain(X, Z);
    let h = BUILD_GRID / 2,
      corners = [
        [-h, -h],
        [-h, h],
        [h, -h],
        [h, h],
        [0, 0],
      ].map(([a, b]) => ground(x + a, z + b));
    let groundTop = Math.max(...corners),
      lowX = x - dx * h,
      lowZ = z - dz * h;
    let lowGround = Math.max(
      ground(lowX, lowZ),
      ground(lowX + dz * h, lowZ + dx * h),
      ground(lowX - dz * h, lowZ - dx * h),
    );
    // Prefer nearby connected floor or ramp elevations over rounding the player's height.
    let supports: LegacyValue[] = [];
    for (let b of nearby(x, z, solids).concat(nearby(x, z, ramps))) {
      if (b.mat !== "built") continue;
      if (
        Math.abs(x - b.x) > (b.w + BUILD_GRID) / 2 + 0.05 ||
        Math.abs(z - b.z) > (b.d + BUILD_GRID) / 2 + 0.05
      )
        continue;
      if (b.buildKind === "wall") continue;
      if (b.slope) {
        if (
          b.axis === axis &&
          b.slope === slope &&
          Math.abs(b.x + dx * BUILD_GRID - x) < 0.05 &&
          Math.abs(b.z + dz * BUILD_GRID - z) < 0.05
        )
          supports.push(b.base + b.h);
        else if (
          kind === "floor" &&
          Math.abs(b.x - x) < 0.05 &&
          Math.abs(b.z - z) < 0.05
        )
          supports.push(b.base + b.h);
      } else if (b.buildKind === "floor") supports.push(b.base + b.h);
    }
    let targetGround = kind === "ramp" ? lowGround : groundTop;
    let level = targetGround + (kind === "floor" ? 0.12 : 0);
    const nearbyLevel = kind === "floor" ? 1.5 : 1.25;
    supports = supports
      .filter(
        (v) => v >= targetGround - 0.1 && Math.abs(v - feet) <= nearbyLevel,
      )
      .sort((a, b) => Math.abs(a - feet) - Math.abs(b - feet));
    if (supports.length) level = supports[0];
    if (standing && kind !== "wall" && feet > standing.base + 0.45)
      level = Math.max(targetGround, standing.base + standing.h);
    if (kind === "wall") {
      // Wall lies on the cell boundary, leaving floor interiors open.
      x -= dx * h;
      z -= dz * h;
      let edgeGround = Math.max(
        ground(x, z),
        ground(x + dz * h, z + dx * h),
        ground(x - dz * h, z - dx * h),
      );
      level = supports.length ? Math.max(edgeGround, supports[0]) : edgeGround;
      return {
        x,
        z,
        base: level,
        w: dx ? BUILD_THICK : BUILD_GRID,
        d: dx ? BUILD_GRID : BUILD_THICK,
        h: BUILD_RISE,
        mat: "built",
        buildKind: kind,
      };
    }
    if (kind === "floor")
      return {
        x,
        z,
        base: level - BUILD_THICK,
        w: BUILD_GRID,
        d: BUILD_GRID,
        h: BUILD_THICK,
        mat: "built",
        buildKind: kind,
      };
    if (kind === "roof")
      return {
        x,
        z,
        base: Math.max(level, feet) + BUILD_RISE - BUILD_THICK,
        w: BUILD_GRID,
        d: BUILD_GRID,
        h: BUILD_THICK,
        mat: "built",
        buildKind: kind,
      };
    if (kind === "pyramid")
      return {
        x,
        z,
        base: level,
        w: BUILD_GRID,
        d: BUILD_GRID,
        h: 1.5,
        mat: "built",
        buildKind: kind,
      };
    return {
      x,
      z,
      base: level,
      w: BUILD_GRID,
      d: BUILD_GRID,
      h: BUILD_RISE,
      axis,
      slope,
      mat: "built",
      buildKind: kind,
    };
  }
  function buildOverlap(a: LegacyValue, b: LegacyValue) {
    const x0 = Math.max(a.x - a.w / 2, b.x - b.w / 2),
      x1 = Math.min(a.x + a.w / 2, b.x + b.w / 2),
      z0 = Math.max(a.z - a.d / 2, b.z - b.d / 2),
      z1 = Math.min(a.z + a.d / 2, b.z + b.d / 2);
    if (x1 - x0 <= 0.015 || z1 - z0 <= 0.015) return false;
    // Adjacent wall/floor edge joints and perpendicular corner joints are allowed.
    if (
      a.mat === "built" &&
      b.mat === "built" &&
      (a.buildKind === "wall" || b.buildKind === "wall")
    ) {
      if (Math.min(x1 - x0, z1 - z0) <= BUILD_THICK / 2 + 0.02) return false;
      if (
        a.buildKind === "wall" &&
        b.buildKind === "wall" &&
        Math.abs(a.w - b.w) > 1
      )
        return false;
    }
    const top = (q: LegacyValue, x: number, z: number) =>
      q.slope ? rampTop(q, z, x) : q.base + q.h;
    for (let x of [x0 + 0.001, (x0 + x1) / 2, x1 - 0.001])
      for (let z of [z0 + 0.001, (z0 + z1) / 2, z1 - 0.001]) {
        if (
          Math.min(top(a, x, z), top(b, x, z)) - Math.max(a.base, b.base) >
          0.025
        )
          return true;
      }
    return false;
  }
  function validBuild(b: LegacyValue) {
    if (
      !b ||
      Math.abs(b.x) + b.w / 2 > HALF - 1 ||
      Math.abs(b.z) + b.d / 2 > HALF - 1
    )
      return false;
    let p = player,
      feet = p.y - EYE;
    if (
      inside(b, p.x, p.z, PR) &&
      b.base < feet + PH - 0.015 &&
      (b.slope ? rampTop(b, p.z, p.x) : b.base + b.h) > feet + 0.025
    )
      return false;
    return !nearby(b.x, b.z, solids)
      .concat(nearby(b.x, b.z, ramps))
      .some((a: LegacyValue) => buildOverlap(a, b));
  }
  function placeBuild() {
    if (
      mode !== "playing" ||
      wheelOpen ||
      !br ||
      br.phase !== "ground" ||
      !$("bigMap").hidden ||
      br.placeCool > 0
    )
      return false;
    let b = buildCandidate();
    if (!b) return false;
    if (!validBuild(b)) {
      br.placeCool = 0.12;
      note("BAUPLATZ BLOCKIERT", 0.5);
      return false;
    }
    if (b.slope) ramps.push(b);
    else {
      blocks.push(b);
      solids.push(b);
    }
    br.placeCool = 0.16;
    navReady = false;
    navTime = 0;
    note("GEBAUT", 0.35);
    return true;
  }
  function setBuild(kind: LegacyValue) {
    if (!br || br.phase !== "ground") return;
    if (online.joinedGame) {
      if (kind === "pickaxe") netActions |= NET_KEYS.Pickaxe;
      else netBuild = NET_BUILDS.indexOf(kind);
    }
    fire = aim = false;
    br.pickaxe = kind === "pickaxe";
    br.build = kind === "weapon" || br.pickaxe ? "" : kind;
    br.buildSlot = kind;
    if (br.build) br.lastBuild = kind;
    player.reload = 0;
    player.recoil = 0;
    player.muzzle = 0;
    updateBuildHUD();
  }

  function lootCache() {
    if (online.joinedGame) {
      netActions |= NET_KEYS.Interact;
      return;
    }
    if (br.interactCool > 0) return;
    let p = player,
      c = br.caches.find(
        (c: LegacyValue) =>
          !c.used &&
          Math.hypot(c.x - p.x, c.z - p.z) < 5 &&
          Math.abs(p.y - EYE - c.y) < 3,
      );
    if (!c) {
      note("KEINE KISTE IN REICHWEITE", 0.8);
      return;
    }
    grantCache(c);
  }
  function grantCache(c: LegacyValue) {
    if (c.used) return;
    c.used = true;
    br.interactCool = 0.4;
    let p = player;
    br.unlocked.add(c.weapon);
    p.ammo[c.weapon] = weapons[c.weapon].max;
    p.reserve[c.weapon] += weapons[c.weapon].max * 3;
    p.armor = Math.min(100, p.armor + 15);
    p.hp = Math.min(100, p.hp + 15);
    if (!br.pickaxe) selectWeapon(c.weapon);
    note("LOOT / " + weapons[c.weapon].name.slice(5), 2);
  }
  const PICK_RANGE = 3.5,
    PICK_DAMAGE = 50,
    PICK_DELAY = 0.48;
  function pickTarget() {
    if (!br || br.phase !== "ground") return null;
    let p = player,
      o = [p.x, p.y, p.z],
      d = [
        Math.sin(p.yaw) * Math.cos(p.pitch),
        Math.sin(p.pitch),
        -Math.cos(p.yaw) * Math.cos(p.pitch),
      ],
      t = PICK_RANGE,
      target: LegacyValue = null,
      kind = "";
    for (let b of nearby(p.x, p.z, solids).concat(nearby(p.x, p.z, ramps))) {
      let q = b.slope
        ? rayRamp(o, d, b, PICK_RANGE)
        : rayBox(o, d, b.x, b.base + b.h / 2, b.z, b.w, b.h, b.d, PICK_RANGE);
      if (q < t) {
        t = q;
        target = b;
        kind = ["tree", "crate", "built"].includes(b.mat)
          ? "object"
          : "blocked";
      }
    }
    for (let c of br.caches) {
      if (c.used || Math.hypot(c.x - p.x, c.z - p.z) > PICK_RANGE + 1) continue;
      let q = rayBox(o, d, c.x, c.y + 0.4, c.z, 1.15, 0.82, 0.8, PICK_RANGE);
      if (q < t) {
        t = q;
        target = c;
        kind = "cache";
      }
    }
    if (!target || kind === "blocked") return null;
    for (let q = 0.15; q < t - 0.01; q += 0.15)
      if (o[1] + d[1] * q < terrain(o[0] + d[0] * q, o[2] + d[2] * q) - 0.015)
        return null;
    return { target, kind, point: o.map((v, i) => v + d[i] * t) };
  }
  function pickMax(h: number) {
    return (h as LegacyValue).kind === "cache" ||
      (h as LegacyValue).target.mat === "crate"
      ? 50
      : (h as LegacyValue).target.mat === "tree"
        ? 150
        : 100;
  }
  function pickName(h: number) {
    return (h as LegacyValue).kind === "cache"
      ? "LOOT-KISTE"
      : (h as LegacyValue).target.mat === "tree"
        ? "BAUM"
        : (h as LegacyValue).target.mat === "crate"
          ? "KISTE"
          : (
              {
                wall: "WAND",
                floor: "BODEN",
                ramp: "RAMPE",
                roof: "DACH",
              } as LegacyValue
            )[(h as LegacyValue).target.buildKind] || "BAUTEIL";
  }
  function swingPickaxe() {
    if (
      mode !== "playing" ||
      wheelOpen ||
      !br?.pickaxe ||
      br.phase !== "ground" ||
      !$("bigMap").hidden ||
      br.pickCool > 0
    )
      return false;
    br.pickCool = PICK_DELAY;
    sfx("swing");
    let h = pickTarget();
    if (!h) return false;
    let b = h.target;
    b.pickHP = Math.max(
      0,
      (b.pickHP ?? pickMax(h as LegacyValue)) - PICK_DAMAGE,
    );
    (burst as LegacyValue)(...h.point, [0.73, 0.51, 0.28]);
    sfx("hit");
    if (b.pickHP > 0) {
      note(
        pickName(h as LegacyValue) +
          " · " +
          b.pickHP +
          " / " +
          pickMax(h as LegacyValue),
        0.6,
      );
      return true;
    }
    if (h.kind === "cache") {
      grantCache(b);
      return true;
    }
    for (let list of [blocks, solids, ramps]) {
      let i = list.indexOf(b);
      if (i !== -1) list.splice(i, 1);
      spatialCache.delete(list);
    }
    navReady = false;
    navTime = 0;
    note(pickName(h as LegacyValue) + " ABGEBAUT", 0.9);
    return true;
  }
  function pickaxeModel() {
    let phase =
        br.pickCool > 0
          ? Math.sin(Math.PI * (1 - br.pickCool / PICK_DELAY))
          : 0,
      a = -0.58 + phase * 1.48,
      c = Math.cos(a),
      q = Math.sin(a),
      cx = 0.4 - phase * 0.52,
      cy = -0.5 + phase * 0.18,
      z = -0.83 + phase * 0.12;
    function piece(
      x: number,
      y: number,
      w: number,
      h: number,
      d: LegacyValue,
      col: LegacyValue,
    ) {
      box(cx + x * c - y * q, cy + x * q + y * c, z, w, h, d, col);
    }
    for (let i = 0; i < 18; i++)
      piece(0, i * 0.047, 0.065, 0.068, 0.065, [0.3, 0.23, 0.16]);
    for (let i = -9; i <= 9; i++) {
      let x = i * 0.035,
        y = 0.79 - Math.abs(i) * 0.013;
      piece(x, y, 0.046, 0.09 - Math.abs(i) * 0.004, 0.095, [0.4, 0.53, 0.6]);
    }
    piece(0, 0.78, 0.13, 0.14, 0.12, [0.16, 0.22, 0.25]);
    piece(0, 0.15, 0.13, 0.19, 0.15, [0.17, 0.2, 0.21]);
    piece(0, 0.31, 0.14, 0.18, 0.15, [0.17, 0.2, 0.21]);
  }
  function remoteBot(e: LegacyValue, dt: number) {
    let p = player,
      d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d < 48) return false;
    let tx = br.zoneX,
      tz = br.zoneZ;
    if (d < 400 || br.radius < 160) {
      tx = p.x;
      tz = p.z;
    } else if (Math.hypot(e.x - tx, e.z - tz) < br.radius * 0.55) {
      let a = e.phase + elapsed * 0.004;
      tx = br.zoneX + Math.sin(a) * br.radius * 0.45;
      tz = br.zoneZ + Math.cos(a) * br.radius * 0.45;
    }
    let dx = tx - e.x,
      dz = tz - e.z,
      l = Math.hypot(dx, dz) || 1,
      sp = Math.min(l, dt * (d < 400 ? 12 : 19)),
      a = Math.atan2(dz, dx),
      r = 0.36 * e.type.scale,
      h = 1.75 * e.type.scale,
      feet = e.floor || 0;
    let side = e.avoidSide || (e.phase > 3 ? 1 : -1),
      best = null;
    for (let off of [
      0,
      side * 0.4,
      -side * 0.4,
      side * 0.8,
      -side * 0.8,
      side * 1.3,
      -side * 1.3,
      side * 1.8,
      -side * 1.8,
      side * 2.5,
      -side * 2.5,
      Math.PI,
    ]) {
      let ang = a + off,
        x = e.x + Math.cos(ang) * sp,
        z = e.z + Math.sin(ang) * sp,
        g = terrain(x, z);
      let top = surface(x, z, feet, 2.55, r),
        next = Math.max(g, top);
      if (next - feet > 2.55 || blocked(x, z, r, Math.max(feet, next), h))
        continue;
      let probeX = x + Math.cos(ang) * 1.6,
        probeZ = z + Math.sin(ang) * 1.6;
      if (
        blocked(probeX, probeZ, r, Math.max(feet, next), h) &&
        Math.abs(off) < 0.8
      )
        continue;
      best = { x, z, next, off };
      break;
    }
    if (best) {
      if (best.next > feet + 0.2 && e.airV === undefined)
        e.airV = Math.sqrt(34 * (best.next - feet + 0.35));
      if (e.airV !== undefined || feet > best.next + 0.12) {
        e.airV = (e.airV ?? 0) - 17 * dt;
        e.floor = Math.max(best.next, feet + e.airV * dt);
        if (e.floor <= best.next + 0.001 && e.airV <= 0) e.airV = undefined;
      } else e.floor = best.next;
      e.x = best.x;
      e.z = best.z;
      if (Math.abs(best.off) > 0.3) e.avoidSide = Math.sign(best.off);
      e.stuck = 0;
    } else {
      e.stuck = (e.stuck || 0) + dt;
      if (e.stuck > 1) {
        e.avoidSide = -side;
        e.stuck = 0;
      }
    }
    return true;
  }
  function royaleTick(dt: number) {
    tickAirBots(dt);
    br.groundTime += dt;
    br.pickCool = Math.max(0, br.pickCool - dt);
    br.placeCool = Math.max(0, br.placeCool - dt);
    br.interactCool = Math.max(0, br.interactCool - dt);
    let time = br.groundTime,
      progress = clamp((time - 50) / 330, 0, 1);
    br.radius = 2900 * (1 - progress) ** 1.35 + 18 * progress;
    br.zoneX = 200 * progress;
    br.zoneZ = -150 * progress;
    if (Math.hypot(player.x - br.zoneX, player.z - br.zoneZ) > br.radius) {
      player.hp -= dt * (2 + progress * 8);
      damage = Math.max(damage, 0.18);
    }
    for (let e of enemies)
      if (Math.hypot(e.x - br.zoneX, e.z - br.zoneZ) > br.radius)
        e.hp -= dt * (1.3 + progress * 6);
    br.duel -= dt;
    if (br.duel <= 0) {
      br.duel = 2.2;
      for (let e of enemies) {
        let other = enemies.find(
          (a) => a !== e && Math.hypot(a.x - e.x, a.z - e.z) < 28,
        );
        if (other && Math.hypot(e.x - player.x, e.z - player.z) > 32) {
          other.hp -= rand(4, 23);
          e.hp -= rand(2, 12);
        }
      }
    }
    for (let i = enemies.length - 1; i >= 0; i--)
      if (enemies[i].hp <= 0) {
        let e = enemies[i];
        enemies.splice(i, 1);
        dropLoot(e);
      }
    if (player.hp <= 0) {
      player.hp = 0;
      won = false;
      menu("over");
      return;
    }
    if (!enemies.length && !br.airBots.length) {
      won = true;
      menu("over");
      return;
    }
    if (br.build && fire && br.placeCool <= 0 && $("bigMap").hidden)
      placeBuild();
  }
  const onlineIslandBackdrops = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  function drawIslandMap(cv: HTMLCanvasElement, large: LegacyValue) {
    let ctx = cv.getContext("2d"),
      W = cv.width,
      H = cv.height,
      scale = W / 6144,
      q = (v: LegacyValue) => (v + 3072) * scale;
    ctx!.clearRect(0, 0, W, H);
    const drawTerrain = (target: CanvasRenderingContext2D) => {
      let tile = large ? 128 : 256;
      for (let x = -3072; x < 3072; x += tile)
        for (let z = -3072; z < 3072; z += tile) {
          const c = biome(x, z, terrain(x + tile / 2, z + tile / 2)).map((v) =>
            Math.round(v * 255),
          );
          target.fillStyle = "rgb(" + c.join(",") + ")";
          target.fillRect(q(x), q(z), tile * scale + 1, tile * scale + 1);
        }
    };
    if (online.joinedGame) {
      let backdrop = onlineIslandBackdrops.get(cv);
      if (!backdrop || backdrop.width !== W || backdrop.height !== H) {
        backdrop = document.createElement("canvas");
        backdrop.width = W;
        backdrop.height = H;
        drawTerrain(backdrop.getContext("2d")!);
        onlineIslandBackdrops.set(cv, backdrop);
      }
      ctx!.drawImage(backdrop, 0, 0);
    } else drawTerrain(ctx!);
    ctx!.strokeStyle = "#e2f2ff";
    ctx!.lineWidth = large ? 2 : 1;
    ctx!.beginPath();
    ctx!.arc(q(br.zoneX), q(br.zoneZ), br.radius * scale, 0, Math.PI * 2);
    ctx!.stroke();
    for (let [x, z, n] of towns) {
      ctx!.fillStyle = "#eee2bd";
      ctx!.fillRect(q(x) - 2, q(z) - 2, 4, 4);
      if (large) {
        ctx!.font = "bold 11px system-ui";
        ctx!.textAlign = "center";
        ctx!.fillStyle = "#fff";
        ctx!.fillText(n, q(x), q(z) - 7);
      }
    }
    if (br.phase === "bus") {
      ctx!.strokeStyle = "#e2bf68";
      ctx!.setLineDash([6, 4]);
      ctx!.beginPath();
      ctx!.moveTo(q(-2500), q(br.busZ));
      ctx!.lineTo(q(2500), q(br.busZ));
      ctx!.stroke();
      ctx!.setLineDash([]);
    }
    ctx!.fillStyle = "#fff";
    ctx!.beginPath();
    ctx!.arc(q(player.x), q(player.z), large ? 5 : 3, 0, Math.PI * 2);
    ctx!.fill();
    ctx!.strokeStyle = "#fff";
    ctx!.beginPath();
    ctx!.moveTo(q(player.x), q(player.z));
    ctx!.lineTo(
      q(player.x) + Math.sin(player.yaw) * 10,
      q(player.z) - Math.cos(player.yaw) * 10,
    );
    ctx!.stroke();
  }
  function updateBuildHUD() {
    let hud = $("buildHud");
    if (!hud) return;
    let active = br?.pickaxe ? "pickaxe" : br?.build || "weapon";
    hud
      .querySelectorAll(".buildslot")
      .forEach((el: LegacyValue) =>
        el.classList.toggle("active", el.dataset.build === active),
      );
    let weaponCost = hud.querySelector(".buildslot.weapon .cost");
    if (weaponCost)
      weaponCost.textContent = active === "weapon" ? "AKTIV" : "MODUS";
    let h = $("buildStatus");
    if (h) {
      let b = buildCandidate();
      h.textContent =
        active === "pickaxe"
          ? "LINKSKLICK · ABBAUEN"
          : active === "weapon"
            ? "BAUMATERIAL ∞"
            : validBuild(b)
              ? "BAUPLATZ FREI · LINKSKLICK"
              : "BAUPLATZ BLOCKIERT";
      h.classList.toggle("blocked", !!b && !validBuild(b));
    }
  }
  function royaleHUD() {
    if (mode !== "playing") return;
    $("brHUD").hidden = false;
    (document.querySelector(".weaponhud")! as LegacyValue).style.visibility =
      br.phase === "ground" ? "visible" : "hidden";
    $("cross").style.visibility = br.phase === "ground" ? "visible" : "hidden";
    $("buildHud").hidden = !(br.phase === "ground");
    $("matchlabel").textContent = "BATTLE ROYALE";
    hudText("wave", online.joinedGame
      ? netDeltaState + " / " + (online.latest?.total ?? 0)
      : enemies.length + br.airBots.length + 1 + " / " + (ROYALE_BOTS + 1));
    $("remaining").textContent =
      br.phase === "ground"
        ? "Überlebende · Zone " + Math.round(br.radius) + " m"
        : "Im Bus: " +
          br.airBots.filter((e: LegacyValue) => e.state === "bus").length +
          " · In der Luft: " +
          br.airBots.filter((e: LegacyValue) => e.state !== "bus").length;
    ($("progress").firstElementChild! as LegacyValue).style.width =
      (br.radius / 2900) * 100 + "%";
    $("brHUD").textContent =
      br.phase === "bus"
        ? "LEERTASTE · ABSPRINGEN   /   M · INSELKARTE"
        : br.phase === "fall"
          ? "FREIER FALL · WASD LENKEN / LEERTASTE FALLSCHIRM"
          : br.phase === "chute"
            ? "FALLSCHIRM · WASD LENKEN / " +
              Math.round(player.y - terrain(player.x, player.z)) +
              " m"
            : "MATERIAL ∞" +
              "   /   " +
              (br.pickaxe
                ? "SPITZHACKE · LINKSKLICK ABBAUEN"
                : br.build
                  ? "AKTIV: " +
                    (
                      {
                        wall: "WAND",
                        floor: "BODEN",
                        ramp: "RAMPE",
                        roof: "DACH",
                      } as LegacyValue
                    )[br.build] +
                    " · LINKSKLICK BAUEN · Q WAFFE"
                  : "Q BAUEN/WAFFE · Z WAND · X BODEN · C RAMPE · V DACH") +
              "\n" +
              (br.caches.some(
                (c: LegacyValue) =>
                  !c.used &&
                  Math.hypot(c.x - player.x, c.z - player.z) < 5 &&
                  Math.abs(c.y - player.y + EYE) < 3,
              )
                ? "E · KISTE ÖFFNEN  /  "
                : "") +
              "F SPITZHACKE · M KARTE · ZONE " +
              Math.round(br.radius) +
              " m";
    updateBuildHUD();
    if (Math.floor(elapsed * 5) !== br.miniTick) {
      br.miniTick = Math.floor(elapsed * 5);
      drawIslandMap($("map") as LegacyValue, false);
    }
    if (!$("bigMap").hidden && Math.floor(elapsed * 5) !== br.mapTick) {
      br.mapTick = Math.floor(elapsed * 5);
      drawIslandMap($("islandMap") as LegacyValue, true);
    }
  }

  const online = new Online();
  (window as Window & {gridGame?:{game:string;currentRoom:()=>string|null;joinRoom:(code:string)=>Promise<boolean>}}).gridGame={
    game:'neon-strike',
    currentRoom:()=>online.portalRoom(),
    async joinRoom(code){
      if(mode==='playing')return false;
      homePage='online';
      menu('menu');
      return online.joinFromPortal(code);
    }
  };
  const motionDebug = new URLSearchParams(location.search).get("motion-debug") === "1";
  const NET_KEYS = {
    Forward: 1,
    Back: 2,
    Left: 4,
    Right: 8,
    Jump: 16,
    Fire: 32,
    Reload: 64,
    Sprint: 128,
    Aim: 256,
    Interact: 512,
    Pickaxe: 1024,
    Rotate: 2048,
    Edit: 4096,
    Drop: 8192,
    Dash: 16384,
  };
  const NET_BUILDS = ["weapon", "wall", "floor", "ramp", "roof", "pyramid"];
  let netActions = 0,
    netWeapon = -1,
    netBuild = -1,
    netSeq = 0,
    netFrameTick = -1,
    netTimer = 0,
    netHudAt = 0,
    netPositioned = false,
    netSelfId: LegacyValue;
  const netClock = new SnapshotClock();
  let netFireTap = false,
    netChatOpen = false,
    netScoreOpen = false,
    netSpectate = 0,
    netPeers = new Map(),
    netHistory = new LocalMotionHistory(),
    netMotionActions = 0,
    netMotionAck = 0,
    netSnapshotAt = -Infinity,
    netStatic: LegacyValue[] = [],
    netRamps: LegacyValue[] = [],
    netExtra: LegacyValue[] = [],
    netShapes = "";
  let netLookSeed = false,
    netLastHealth = 100,
    netRotation = 0,
    netFrametime = 0,
    netLastDraw = 0,
    netLastPhase = "",
    netEyeFix: LegacyValue = null,
    netDeltaState = 0;

  function onlineShell() {
    const hudNode = $("hud");
    if (!$("onlineInfo")) {
      hudNode.insertAdjacentHTML(
        "beforeend",
        `<div id="onlineInfo" class="ns-online-info" hidden></div><div id="onlineDead" class="ns-online-dead" hidden></div><aside id="onlineChat" class="ns-online-chat" hidden><div data-match-chat-messages></div><form><input id="onlineChatInput" placeholder="Nachricht …" aria-label="Match-Chat" maxlength="140" autocomplete="off"><small>ENTER · SENDEN / ESC · SCHLIESSEN</small></form></aside><aside id="onlineScore" class="ns-online-score" hidden><h2>Scoreboard</h2><table class="ns-score"><thead><tr><th>Spieler</th><th>Kills</th><th>Punkte</th></tr></thead><tbody></tbody></table><small>O · SCHLIESSEN</small></aside>`,
      );
      $("onlineChat")
        .querySelector("form")!
        .addEventListener("submit", (e) => {
          e.preventDefault();
          const input = $("onlineChatInput");
          if (online.chat(input.value)) input.value = "";
          hideMatchChat();
        });
      $("onlineChatInput").addEventListener("keydown", (e) => {
        if (e.code === "Escape") {
          e.preventDefault();
          hideMatchChat();
        }
        e.stopPropagation();
      });
    }
    onlinePanels();
  }
  function onlinePanels() {
    if (!$("onlineInfo")) return;
    const active = online.joinedGame;
    $("onlineInfo").hidden = !active;
    $("onlineScore").hidden = !active || !netScoreOpen;
    $("onlineChat").hidden = !active || !netChatOpen;
    if (!active) $("onlineDead").hidden = true;
  }
  function showMatchChat() {
    netChatOpen = true;
    onlinePanels();
    keys.clear();
    fire = aim = false;
    document.exitPointerLock();
    $("onlineChatInput").focus();
    onlineChatLines();
  }
  function hideMatchChat() {
    netChatOpen = false;
    onlinePanels();
    $("onlineChatInput").blur();
    if (mode === "playing") resume();
  }
  function onlineChatLines() {
    const node = $("onlineChat")?.querySelector("[data-match-chat-messages]");
    if (!node || !netChatOpen) return;
    node.replaceChildren(
      ...online.messages.slice(-12).map((m) => {
        const line = document.createElement("p"),
          strong = document.createElement("b");
        strong.textContent = m.name + ": ";
        line.append(strong, document.createTextNode(m.text));
        return line;
      }),
    );
    node.scrollTop = node.scrollHeight;
  }
  function renderScore() {
    const node = $("onlineScore")?.querySelector("tbody"),
      data = online.scoreboard.length
        ? online.scoreboard
        : (online.latest?.entities ?? []);
    if (!node || !netScoreOpen) return;
    node.replaceChildren(
      ...[...data]
        .sort((a, b) => b.kills! - a.kills! || b.score! - a.score!)
        .slice(0, 40)
        .map((e) => {
          const tr = document.createElement("tr");
          for (const s of [
            e.name ?? (e.bot ? "Bot " + e.id : "Spieler " + e.id),
            e.kills,
            e.score,
          ]) {
            let td = document.createElement("td");
            td.textContent = String(s);
            tr.append(td);
          }
          return tr;
        }),
    );
  }
  function onlineStatus() {
    if (!$("onlineInfo") || !online.joinedGame) return;
    $("onlineInfo").textContent = online.connected
      ? "PING " +
        (online.ping ?? "—") +
        " ms  ·  " +
        online.tickRate +
        " Hz  ·  HEARTBEATS verspätet " +
        online.lateRate +
        " %  ·  " +
        netFrametime.toFixed(1) +
        " ms  ·  ENTER Chat / O Scoreboard"
      : "VERBINDUNG UNTERBROCHEN · VERBINDUNG WIRD WIEDERHERGESTELLT";
  }
  online.onChange = () => {
    onlineStatus();
    if (netScoreOpen) renderScore();
  };
  online.onMatch = () => {
    netSeq = 0;
    netFrameTick = -1;
    netHistory.clear();
    netMotionActions = netMotionAck = 0;
    netSnapshotAt = -Infinity;
    netTimer = 0;
  };
  online.onChat = onlineChatLines;
  online.onResult = () => {
    if (!online.joinedGame) return;
    won = online.result?.winner === online.id;
    if (mode === "playing") menu("over");
  };

  function startOnline() {
    const start = online.match;
    if (!start || !maps[start.map]) return;
    online.joinedGame = true;
    mode = "pause";
    mapIndex = start.map;
    matchType = start.mode;
    applyMap();
    netStatic = blocks.slice();
    netRamps = ramps.slice();
    netExtra = extra.slice();
    netShapes = "";
    netActions = 0;
    netWeapon = netBuild = -1;
    netFireTap = false;
    netTimer = 0;
    netSpectate = 0;
    netFrameTick = -1;
    netHudAt = 0;
    netClock.reset();
    netPositioned = false;
    netSelfId = undefined;
    netLookSeed = false;
    netLastHealth = 100;
    netPeers.clear();
    netHistory.clear();
    netMotionActions = netMotionAck = 0;
    netSnapshotAt = -Infinity;
    netChatOpen = netScoreOpen = false;
    netRotation = 0;
    netLastPhase = "";
    netEyeFix = null;
    netDeltaState = 0;
    const spawn = maps[mapIndex].spawn || [0, 13],
      floor = maps[mapIndex].royale ? terrain(...spawn) : 0;
    player = {
      x: spawn[0],
      z: spawn[1],
      y: floor + EYE,
      yaw: 0,
      pitch: 0,
      vy: 0,
      hp: 100,
      weapon: 0,
      ammo: weapons.map((w) => w.max),
      reserve: weapons.map((w) => w.max * 3),
      insta: 0,
      armor: 0,
      rapid: 0,
      double: 0,
      sprint: false,
      cool: 0,
      reload: 0,
      dash: 0,
      dashTime: 0,
      recoil: 0,
      muzzle: 0,
      bob: 0,
      walk: 0,
      bloom: 0,
    };
    br =
      matchType === "royale"
        ? {
            phase: "bus",
            busX: -2440,
            busY: 410,
            busZ: 150,
            age: 0,
            groundTime: 0,
            zoneX: 0,
            zoneZ: 0,
            radius: 2900,
            build: "",
            buildSlot: "weapon",
            pickaxe: false,
            pickCool: 0,
            material: Infinity,
            placeCool: 0,
            interactCool: 0,
            unlocked: new Set([4]),
            caches: [],
            duel: 0,
            zoneDamage: 0,
            busMoving: true,
            airBots: [],
          }
        : null;
    enemies = [];
    pickups = [];
    sparks = [];
    traces = [];
    precisionShots = [];
    damageEvents = [];
    feed = [];
    won = false;
    aim = false;
    wave = 1;
    score = kills = queue = between = damage = hit = elapsed = bossKills = 0;
    goal = 0;
    roundTime = 180;
    zoomIndex = 0;
    $("cross").style.visibility = "";
    (document.querySelector(".weaponhud")! as LegacyValue).style.visibility =
      "";
    closeWheel(false);
    onlineShell();
    if (online.latest) receiveOnline(online.latest);
    resume();
  }
  function returnOnline() {
    visualCorpses = [];
    online.joinedGame = false;
    netChatOpen = false;
    netScoreOpen = false;
    onlinePanels();
    online.page = "lobby";
    homePage = "online";
    menu("menu");
    applyMap();
  }
  function peerRobot(e: LegacyValue) {
    const phase = (e.id % 40) * 0.31,
      namedKind = [...types,bossType,guardType].findIndex(t => e.name === t.name || String(e.name??"").startsWith(t.name+" ")),
      kind = e.botType ?? (e.bot ? (namedKind>=0?namedKind:e.id%types.length) : -1);
    const modelHeight = onlineActorHeight(e.bot?kind:undefined);
    const originalType = [...types,bossType,guardType][kind] ?? types[0];
    const type = e.bot
      ? { ...originalType, scale: modelHeight/1.75 }
      : {
          ...types[2],
          hp: 100,
          scale: modelHeight/1.75,
          color: e.team % 2 === 0 ? [0.34, 0.73, 1] : [0.97, 0.55, 0.31],
        };
    const heading = Math.PI - e.yaw;
    return {
      x: e.x,
      z: e.z,
      floor: e.y - EYE,
      type,
      phase,
      yaw: heading,
      hurt: 0,
      hp: e.hp,
      max: e.maxHp ?? type.hp,
      netId: e.id,
      isPeerPlayer: !e.bot,
      botType: e.bot?kind:undefined,
      modelHeight,
      weapon: e.weapon,
      boss: e.bot&&kind===5,
      guard: e.bot&&kind===6,
      state: e.phase,
    };
  }
  function predictedMotion(input: LegacyValue, dt: number, dash = false) {
    const p = player,
      b = input.buttons,
      f = (b & 1 ? 1 : 0) - (b & 2 ? 1 : 0),
      r = (b & 8 ? 1 : 0) - (b & 4 ? 1 : 0);
    p.moving = !!(f || r);
    p.sprint = p.moving && !!(b & 128) && !(b & (32 | 256));
    if (br && br.phase !== "ground") return;
    if (dash) p.dashTime = 0.17;
    const v =
      (p.dashTime > 0 ? 16 : p.sprint ? 9.6 : 6) *
      (br ? (terrain(p.x, p.z) < 1 ? 1.25 : 2.7) : 1);
    const n = Math.hypot(f, r) || 1,
      a = f || r ? f : p.dashTime > 0 ? 1 : 0;
    if (a || r) move(
      p,
      ((Math.sin(input.yaw) * a + Math.cos(input.yaw) * r) * v * dt) / n,
      ((-Math.cos(input.yaw) * a + Math.sin(input.yaw) * r) * v * dt) / n,
      PR,
    );
    if (
      b & 16 &&
      Math.abs(p.y - EYE - surface(p.x, p.z, p.y - EYE, 0.025, PR)) < 0.055
    )
      p.vy = 6.1;
    vertical(p, dt);
    p.dashTime = Math.max(0, p.dashTime - dt);
  }
  function receiveOnline(s: LegacyValue) {
    if (!online.joinedGame || s.tick === netFrameTick) return;
    netFrameTick = s.tick;
    netSnapshotAt = performance.now();
    netMotionAck = s.ack;
    netClock.push(s.tick, netSnapshotAt, online.tickRate);
    const p = player,
      me = s.entities.find((e: LegacyValue) => e.id === online.id),
      oldPhase = netLastPhase;
    const target = s.entities.filter(
      (e: LegacyValue) => e.id !== online.id && e.phase !== "dead",
    );
    for (const e of s.entities) {
      const prior=netPeers.get(e.id);
      if (e.phase==="dead" && prior && prior.b.phase!=="dead") addVisualCorpse(prior.ghost);
    }
    const nextPeers = new Map();
    for (const e of target) {
      const prior = netPeers.get(e.id);
      if (prior) {
        const previous = prior.b;
        const teleported = Math.hypot(e.x - previous.x, e.y - previous.y, e.z - previous.z) > 24;
        prior.track.push(s.tick, e, teleported);
        prior.b = e;
        prior.view.phase = e.phase;
        prior.view.name = e.name;
        if (previous.team !== e.team) prior.ghost.type = peerRobot(e).type;
        if (previous.weapon===e.weapon && e.mag<previous.mag) {prior.ghost.shotUntil=performance.now()+300;prior.ghost.aimUntil=performance.now()+900;}
        if (e.hp < prior.ghost.hp) prior.ghost.hitUntil=performance.now()+220;
        prior.ghost.hp = e.hp;
        prior.ghost.max = e.maxHp ?? prior.ghost.type.hp;
        prior.ghost.state = e.phase;
        nextPeers.set(e.id, prior);
      } else {
        const track = new PoseBuffer();
        track.push(s.tick, e);
        nextPeers.set(e.id, { track, b: e, view: { ...e }, ghost: peerRobot(e) });
      }
    }
    netPeers = nextPeers;
    if (me) {
      netSelfId = me.id;
      netLastPhase = me.phase;
      if (me.hp < netLastHealth) {
        damage = 0.26;
        sfx("hurt");
      }
      netLastHealth = me.hp;
      p.hp = me.hp;
      p.armor = me.armor;
      kills = me.kills;
      score = me.score;
      if (me.weapon >= 0 && me.weapon < weapons.length) {
        if (p.weapon !== me.weapon) {
          zoomIndex = 0;
          opticReadAt = -1;
        }
        p.weapon = me.weapon;
        p.ammo[p.weapon] = me.mag;
        p.reserve[p.weapon] = me.reserve;
        p.reload = me.reload ?? 0;
      }
      netHistory.acknowledge(s.ack);
      if (me.phase !== "dead") {
        if (!netLookSeed || oldPhase === "dead") {
          p.yaw = me.yaw;
          p.pitch = me.pitch;
          netLookSeed = true;
        }
        const prior = [p.x, p.y, p.z];
        p.x = me.x;
        p.y = me.y;
        p.z = me.z;
        p.vy = me.vy ?? 0;
        if (br) br.phase = me.phase;
        if (netPositioned && oldPhase === me.phase && me.phase === "ground") {
          // Rewind the visual pose only; the server still owns gameplay.
          p.dashTime = netHistory.replayStartDash(p.dashTime);
          netHistory.replay((frame, dt, dash) => stepLocalMotion(frame, dt, dash, predictedMotion));
          const dx = p.x - prior[0],
            dy = p.y - prior[1],
            dz = p.z - prior[2];
          if (Math.hypot(dx, dy, dz) < 1.6) {
            // Keep the displayed eye continuous across successive corrections.
            netEyeFix = {
              x: (netEyeFix?.x ?? 0) - dx,
              y: (netEyeFix?.y ?? 0) - dy,
              z: (netEyeFix?.z ?? 0) - dz,
            };
            if (Math.hypot(netEyeFix.x, netEyeFix.y, netEyeFix.z) >= 1.6) netEyeFix = null;
          } else netEyeFix = null;
        } else {
          netEyeFix = null;
          netHistory.clear();
          p.dashTime = 0;
        }
        netPositioned = true;
      } else {
        netHistory.clear();
        netEyeFix = null;
      }
    }
    if (br) {
      if (s.zone) {
        br.zoneX = s.zone.x;
        br.zoneZ = s.zone.z;
        br.radius = s.zone.radius;
      }
      if (s.bus) {
        br.busX = s.bus.x;
        br.busY = s.bus.y;
        br.busZ = s.bus.z;
      }
      br.busMoving = !!s.bus;
      if (me?.unlocked) br.unlocked = new Set(me.unlocked);
      else if (me?.unlockedMask !== undefined)
        br.unlocked = new Set(
          weapons.flatMap((w, i) => (me.unlockedMask & (1 << i) ? [i] : [])),
        );
      if (me) br.unlocked.add(me.weapon);
      br.caches = s.loot.map((c: LegacyValue) => ({
        id: c.id,
        x: c.x,
        y: c.y,
        z: c.z,
        used: c.used,
        weapon: c.weapon,
        rarity: c.rarity,
      }));
      const shape =
        s.builds
          .map((b: LegacyValue) =>
            [b.id, b.kind, b.rotation, b.edit, b.hp].join(":"),
          )
          .join("|") +
        ";" +
        (s.destroyed ?? []).join(",");
      if (shape !== netShapes) {
        netShapes = shape;
        const destroyed = new Set(s.destroyed ?? []);
        const placed: LegacyValue[] = [],
          inclines: LegacyValue[] = [];
        for (const b of s.builds) {
          const k =
            typeof b.kind === "number" ? b.kind : NET_BUILDS.indexOf(b.kind);
          const kind = NET_BUILDS[k] ?? "wall",
            odd = b.rotation % 2 === 1;
          const base = {
            x: b.x,
            z: b.z,
            base: b.y,
            w: k === 1 && odd ? 0.16 : 3,
            d: k === 1 && !odd ? 0.16 : 3,
            h: k === 1 || k === 3 ? 3 : k === 5 ? 1.5 : 0.16,
            mat: "built",
            buildKind: kind,
            hp: b.hp,
            netId: b.id,
          };
          if (k === 3) {
            inclines.push({
              ...base,
              axis: odd ? "x" : "z",
              slope: b.rotation === 0 || b.rotation === 3 ? -1 : 1,
            });
            continue;
          }
          if (k === 1 && b.edit) {
            const half = 3,
              opening = b.edit === 2 ? 1.18 : 1.4,
              column = (half - opening) / 2,
              offset = opening / 2 + column / 2,
              bottom = b.edit === 2 ? 0 : 0.92,
              top = b.edit === 2 ? 2.16 : 2.18;
            for (const sign of [-1, 1])
              placed.push({
                ...base,
                x: b.x + (odd ? 0 : sign * offset),
                z: b.z + (odd ? sign * offset : 0),
                w: odd ? 0.16 : column,
                d: odd ? column : 0.16,
              });
            if (bottom)
              placed.push({
                ...base,
                w: odd ? 0.16 : opening,
                d: odd ? opening : 0.16,
                h: bottom,
              });
            placed.push({
              ...base,
              w: odd ? 0.16 : opening,
              d: odd ? opening : 0.16,
              base: b.y + top,
              h: 3 - top,
            });
          } else placed.push({ ...base, pickHP: b.hp });
        }
        blocks = netStatic
          .filter((_, idx) => !destroyed.has(idx + 1))
          .concat(placed);
        ramps = netRamps.concat(inclines);
        solids = blocks.concat(netExtra);
      }
    }
    wave = s.wave ?? wave;
    goal = s.total ?? s.remaining ?? 0;
    netDeltaState =
      s.alive ?? target.length + (me && me.phase !== "dead" ? 1 : 0);
    for (const e of s.events) {
      const now = performance.now();
      const actor = netPeers.get(e.actor)?.ghost;
      if (actor && e.type === "shot") {
        actor.shotUntil = now + 300;
        actor.aimUntil = now + 900;
      }
      if (actor && e.type === "reload") actor.reloadUntil = now + 1400;
      const name = (ident: LegacyValue) =>
        s.entities.find((x: number) => (x as LegacyValue).id === ident)?.name ??
        online.room?.members.find((x) => x.id === ident)?.name ??
        "Bot " + ident;
      if (e.type === "kill") {
        const safe = (v: LegacyValue) =>
          String(v).replace(
            /[&<>]/g,
            (c) =>
              ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as LegacyValue,
          );
        feed.unshift({
          msg: safe(name(e.actor)) + " → " + safe(name(e.target)),
          t: 5,
        });
        if (feed.length > 6) feed.length = 6;
      } else if (e.type === "shot" && e.actor === online.id) {
        const w = weapons[p.weapon];
        p.cool = w.delay;
        p.muzzle = 0.055;
        p.recoil = w.pellets > 1 ? 0.18 : 0.08;
        p.bloom = Math.min(0.13, p.bloom + 0.02);
        sfx(shotSound(p.weapon));
      } else if (e.type === "reload" && e.actor === online.id) sfx("reload");
      else if (e.type === "hit" && e.actor === online.id) {
        hit = 0.13;
        sfx("hit");
        if (e.value)
          damageEvents.push({
            amount: Math.round(e.value),
            head: false,
            t: 0.6,
          });
      } else if (e.type === "loot" && e.actor === online.id)
        note("LOOT ERHALTEN", 1);
      if (
        e.type === "shot" &&
        Number.isFinite(e.x) &&
        Number.isFinite(e.y) &&
        Number.isFinite(e.z)
      )
        traces.push({ x: e.x, y: e.y, z: e.z, t: 0.08, color: specialFX[e.value]?.color });
    }
    if (s.status === "ended" && mode === "playing") {
      won = s.winner === online.id;
      menu("over");
    }
  }
  online.onSnapshot = receiveOnline;
  function updateOnline(dt: number, now: number) {
    if (!online.joinedGame) return;
    const active =
      mode === "playing" &&
      !wheelOpen &&
      !netChatOpen &&
      !netScoreOpen &&
      $("bigMap").hidden;
    const held = (...codes: LegacyValue[]) => codes.some((k) => keys.has(k));
    const p = player,
      dead = netLastPhase === "dead" || (!netSelfId && online.spectating);
    netFrametime = netLastDraw ? Math.min(500, now - netLastDraw) : 0;
    netLastDraw = now;
    elapsed += dt;
    notice = Math.max(0, notice - dt);
    damage = Math.max(0, damage - dt);
    hit = Math.max(0, hit - dt);
    if (br) {
      br.pickCool = Math.max(0, br.pickCool - dt);
      br.placeCool = Math.max(0, br.placeCool - dt);
    }
    if (matchType === "timed")
      roundTime = Math.max(0, 180 - netFrameTick / online.tickRate);
    p.dash = Math.max(0, p.dash - dt);
    p.cool = Math.max(0, p.cool - dt);
    p.recoil = Math.max(0, p.recoil - dt * 1.5);
    p.muzzle = Math.max(0, p.muzzle - dt);
    p.bloom = Math.max(0, p.bloom - dt * 0.105);
    damageEvents = damageEvents.filter((e) => (e.t -= dt) > 0);
    traces = traces.filter((e) => (e.t -= dt) > 0);
    feed = feed.filter((e) => (e.t -= dt) > 0);
    const dtInput = 1 / online.tickRate;
    netTimer += dt;
    let buttons = 0;
    if (active && !dead) {
      buttons = netActions;
      if (held("KeyW", "ArrowUp")) buttons |= 1;
      if (held("KeyS", "ArrowDown")) buttons |= 2;
      if (held("KeyA", "ArrowLeft")) buttons |= 4;
      if (held("KeyD", "ArrowRight")) buttons |= 8;
      if (netFireTap || (fire && (weapons[p.weapon].auto || br?.build || br?.pickaxe))) buttons |= 32;
      if (held("ShiftLeft", "ShiftRight")) buttons |= 128;
      if (aim) buttons |= 256;
    }
    const input = {
      seq: netSeq + 1,
      buttons,
      yaw: Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)),
      pitch: p.pitch,
      weapon: active ? netWeapon : -1,
      build: active ? netBuild : -1,
      tick: Math.max(0, netFrameTick),
    };
    // Predict every animation frame, even when no packet is due. Samples are
    // associated with the next outgoing input so an ACK can retire them.
    if (netPositioned && !dead && netLastPhase === "ground" && online.connected &&
        now - netSnapshotAt < 1000 && dt > 0) {
      const edges = buttons & (16 | 16384) & ~netMotionActions;
      netMotionActions |= edges;
      const dash = !!(edges & 16384) && p.dash <= 0;
      if (dash) p.dash = 2.4;
      const motion = { buttons: (buttons & ~16) | (edges & 16), yaw: input.yaw };
      const span = Math.min(dt, 0.1);
      netHistory.append(input.seq, motion, span, dash, p.dashTime);
      stepLocalMotion(motion, span, dash, predictedMotion);
    } else {
      p.moving = p.sprint = false;
    }
    if (netTimer >= dtInput) {
      netTimer %= dtInput;
      if (online.input(input)) {
        netSeq = input.seq;
        netActions = netMotionActions = 0;
        netFireTap = false;
        netWeapon = netBuild = -1;
      }
    }
    const renderTick = netClock.renderTick(now, online.tickRate, online.snapshotRate);
    const ground: LegacyValue[] = [],
      air: LegacyValue[] = [];
    for (const item of netPeers.values()) {
      const { track, view, ghost, b } = item;
      track.sample(renderTick, view);
      ghost.x = view.x;
      ghost.z = view.z;
      ghost.floor = view.y - EYE;
      ghost.yaw = Math.PI - view.yaw;
      ghost.weapon = b.weapon;
      ghost.state = b.phase;
      if (br && b.phase !== "ground") air.push(ghost);
      else ground.push(ghost);
    }
    enemies = ground;
    if (br) br.airBots = air;
    if (dead) {
      const candidates = [...netPeers.values()].filter(
        (x) =>
          x.b.phase === "ground" ||
          x.b.phase === "fall" ||
          x.b.phase === "chute",
      );
      const focus =
        candidates[
          ((netSpectate % candidates.length) + candidates.length) %
            candidates.length
        ]?.view;
      if (focus) {
        p.x = focus.x - Math.sin(p.yaw) * 2.65;
        p.z = focus.z + Math.cos(p.yaw) * 2.65;
        p.y = focus.y + 0.85;
        if (br) br.phase = focus.phase;
      }
      $("onlineDead").textContent = focus
        ? "ZUSCHAUER · " + (focus.name ?? "BOT") + " · LEERTASTE WECHSELT"
        : "ZUSCHAUER · WARTE AUF TEILNEHMER";
      if (br && !focus) br.phase = "ground";
    }
    if ($("onlineDead").hidden === dead) $("onlineDead").hidden = !dead;
    if (netEyeFix) {
      const ease = Math.exp(-dt * 13);
      netEyeFix.x *= ease;
      netEyeFix.y *= ease;
      netEyeFix.z *= ease;
    }
    if (motionDebug && netPositioned) {
      $("onlineInfo").dataset.motion = JSON.stringify({
        x: p.x + (netEyeFix?.x ?? 0), z: p.z + (netEyeFix?.z ?? 0),
        ack: netMotionAck, seq: netSeq, frameMs: netFrametime, active, phase: netLastPhase,
      });
    }
    p.walk += p.moving ? dt * (p.sprint ? 15 : 10) : 0;
    p.bob +=
      ((p.moving ? Math.sin(p.walk) * 0.042 : 0) - p.bob) *
      Math.min(1, dt * 10);
    if (mode === "playing" && netPositioned && now >= netHudAt) {
      netHudAt = now + 50;
      hud();
      if (br) royaleHUD();
      if (!br) hudText("remaining", netDeltaState + " Teilnehmer sichtbar");
    }
    if (
      netScoreOpen &&
      Math.floor(elapsed * 5) !== Math.floor((elapsed - dt) * 5)
    )
      renderScore();
  }
  function onlineKeys(k: LegacyValue, e: LegacyValue) {
    if (!online.joinedGame) return false;
    if (k === "Enter" && !e.repeat) {
      e.preventDefault();
      showMatchChat();
      return true;
    }
    if (k === "KeyO" && !e.repeat) {
      netScoreOpen = !netScoreOpen;
      onlinePanels();
      renderScore();
      keys.clear();
      fire = false;
      return true;
    }
    if (k === "Escape" && netScoreOpen) {
      netScoreOpen = false;
      onlinePanels();
      return true;
    }
    if (
      k === "Space" &&
      !e.repeat &&
      (netLastPhase === "dead" || (!netSelfId && online.spectating))
    ) {
      e.preventDefault();
      netSpectate++;
      return true;
    }
    if (k === "Space" && !e.repeat && !wheelOpen && $("bigMap").hidden) {
      e.preventDefault();
      netActions |= NET_KEYS.Jump;
      return true;
    }
    if (
      (matchType === "royale" ? k === "KeyT" : k === "KeyQ") &&
      !e.repeat &&
      !wheelOpen
    ) {
      netActions |= NET_KEYS.Dash;
      return true;
    }
    if (
      br &&
      br.phase === "ground" &&
      !e.repeat &&
      !wheelOpen &&
      $("bigMap").hidden
    ) {
      if (k === "KeyG" && br.build) {
        netActions |= NET_KEYS.Rotate;
        netRotation = (netRotation + 1) % 4;
        return true;
      }
      if (k === "KeyH" && br.build) {
        netActions |= NET_KEYS.Edit;
        return true;
      }
      if (k === "KeyJ") {
        netActions |= NET_KEYS.Drop;
        return true;
      }
      if (k === "F5") {
        e.preventDefault();
        setBuild("pyramid");
        return true;
      }
    }
    return false;
  }

  let last = performance.now(),
    nextDraw = 0,
    lastLimit = -1;
  function loop(now: number) {
    let dt = Math.min(0.2, Math.max(0, (now - last) / 1000));
    last = now;
    if (now - fpsTime > 600) {
      $("fpsLabel").textContent = gfx.showFPS
        ? Math.round((fpsCount * 1000) / (now - fpsTime)) +
          " FPS  ·  " +
          ((now - fpsTime) / Math.max(1, fpsCount)).toFixed(1) +
          " ms  ·  " +
          rendererLabel
        : "";
      fpsTime = now;
      fpsCount = 0;
    }
    if (online.joinedGame) updateOnline(dt, now);
    else if (mode === "playing" && !wheelOpen) {
      while (dt > 0 && mode === "playing") {
        let step = Math.min(0.05, dt);
        update(step);
        dt -= step;
      }
    }
    let cap = Number(gfx.fpsLimit) || 0;
    if (cap !== lastLimit) {
      nextDraw = 0;
      lastLimit = cap;
    }
    if (!cap || now >= nextDraw - 0.5) {
      if (cap) {
        let interval = 1000 / cap;
        nextDraw = nextDraw
          ? Math.max(now - interval, nextDraw) + interval
          : now + interval;
      }
      fpsCount++;
      if (mode === "playing") opticHUD();
      render();
      if (gl.flush) gl.flush();
    }
    requestAnimationFrame(loop);
  }
  if (location.hash === "#multiplayer") homePage = "online";
  menu("menu");
  requestAnimationFrame(loop);
})().catch((e) => {
  console.error(e);
  document.getElementById("menu")!.textContent = "Startfehler: " + e.message;
});
