import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import source from './jewel-case.glb?url';
import type { CaseView } from './jewel-display';

const width = 125;
const distance = 794.8;

// A stationary studio. Tilting the lid changes which panes it reflects.
function studio(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(.018,.019,.023);
  const quad = new THREE.PlaneGeometry();
  const panels: THREE.MeshBasicMaterial[] = [];
  function panel(x: number,y: number,z: number,w: number,h: number,power: number,tint: number,rx=0,ry=0,rz=0) {
    const color = new THREE.Color(tint).multiplyScalar(power);
    const material = new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide});
    panels.push(material);
    const light = new THREE.Mesh(quad,material);
    light.position.set(x,y,z);
    light.rotation.set(rx,ry,rz);
    light.scale.set(w,h,1);
    room.add(light);
  }
  panel(-3.8,1,10.3,5.1,9.2,.27,0xcfe1ff,0,0,-.22);
  for (const [left,right,p] of [[-5.8,-3.8,1.82],[-3.63,-2.31,3.02],[-2.16,-1.72,1.45]]) {
    for (const [low,high,light] of [[-2.9,.55,.49],[.76,5.3,1]]) {
      const a=-.32,x=(left+right)/2,y=(low+high)/2;
      panel(x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),10,right-left,high-low,p*light,0xe2efff,0,0,a);
    }
  }
  panel(4,-.2,10,1.4,8.9,.78,0xffebd6,0,0,.2);
  panel(4.94,-.3,10,.12,8.9,3.5,0xfff8ef,0,0,.2);
  panel(-1,9,1,15,3.9,3.2,0xfff4e8,Math.PI/2);
  panel(-2,-9,2,13,1.7,1.6,0xfff4e9,Math.PI/2);
  panel(10,1,2,2.4,15,5.1,0xfff5ef,0,Math.PI/2);
  panel(-10,-1,0,5,18,4.7,0xe7efff,0,Math.PI/2);
  panel(-4,10,1,4,2.7,6.4,0xfffbf4,Math.PI/2);
  panel(4,-10,1,6,2.2,4.9,0xdbe3ee,Math.PI/2);
  panel(0,4.6,9,11.3,.77,1.95,0xfff7ef,0,0,-.05);
  panel(0,-6.4,8,8.3,2.39,1.5,0xfff7ef,0,0,-.07);
  panel(0,2,-11,22,14,.22,0xfff9eb);
  panel(-7,4,-9,4,16,3.1,0xfff5e9,0,0,.17);
  const probe = new THREE.PMREMGenerator(renderer);
  const environment = probe.fromScene(room,0,.1,40,{size:256});
  probe.dispose();
  for (const material of panels) material.dispose();
  quad.dispose();
  return environment;
}

function texture(image: HTMLImageElement | HTMLCanvasElement) {
  const map = new THREE.Texture(image);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

function shadow() {
  const image = document.createElement('canvas');
  image.width = 384;
  image.height = 340;
  const c=image.getContext('2d');
  if (c) {
    c.shadowColor='#29121e';
    c.shadowBlur=20;
    c.shadowOffsetX=450;
    c.fillRect(36-450,33,312,274);
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(156,156),
    new THREE.MeshBasicMaterial({map:texture(image),transparent:true,opacity:.24,depthWrite:false}));
}

function polystyrene(thickness: number, roughness: number, attenuationDistance: number) {
  return new THREE.MeshPhysicalMaterial({
    roughness, ior:1.585, transmission:1, thickness, attenuationDistance, attenuationColor:0xe3e8eb
  });
}

function makeScene(renderer: THREE.WebGLRenderer, model: THREE.Group) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(15,1,440,1100);
  camera.position.z = 800;
  function part(name: string) {
    const node = model.getObjectByName(name);
    if (!node) throw Error(`Missing jewel case part ${name}`);
    return node;
  }
  const hinge = part('Hinge');
  const disc = part('Disc');
  part('Case').scale.setScalar(1); // Model, optics and camera use millimetres.
  const lid = polystyrene(1.6,.063,48);
  // The print touches the clear lid. Keep its refracted ray at full resolution.
  lid.onBeforeCompile = (program) => {
    const shader = THREE.ShaderChunk.transmission_pars_fragment.replace(
      'textureBicubic( transmissionSamplerMap, fragCoord.xy, lod )',
      'textureLod( transmissionSamplerMap, fragCoord.xy, 0.0 )'
    );
    program.fragmentShader = program.fragmentShader.replace('#include <transmission_pars_fragment>',shader);
  };
  const frame = polystyrene(2.6,.098,3.6);
  frame.side = THREE.DoubleSide;
  const front = new THREE.MeshBasicMaterial();
  // Shelf and detail have different <img> nodes for the same printed cover.
  const jackets = new Map<string, THREE.Texture>();
  const insert = new THREE.MeshBasicMaterial();
  const label = new THREE.MeshBasicMaterial();
  const surfaces: Record<string,THREE.Material> = {
    Lid: lid, Frame: frame, Front: front, Insert: insert, Disc: label,
    Edge: new THREE.MeshBasicMaterial({color:0xc8c1b2}),
    Tray: new THREE.MeshStandardMaterial({color:0x24232a,roughness:.42}),
    Metal: new THREE.MeshStandardMaterial({color:0xe5e1df,roughness:.206,metalness:.87}),
  };
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const surface = surfaces[mesh.material.name];
    if (!surface) throw Error('Unknown case surface');
    mesh.material.dispose();
    mesh.material = surface;
  });
  const environment = studio(renderer);
  scene.environment = environment.texture;
  const paper = new THREE.MeshBasicMaterial({depthWrite:false});
  const background = new THREE.Mesh(new THREE.PlaneGeometry(950,550),paper);
  background.position.z = -32;
  background.renderOrder = -10;
  background.onBeforeRender = (r) => {
    // The page is visible only in the transmission pass; keep the canvas transparent.
    paper.colorWrite = !!r.getRenderTarget();
  };
  const baseShadow = shadow();
  baseShadow.position.set(1.1,-3.2,-20);
  baseShadow.scale.set(1.019,1.022,1);
  const lidShadow = baseShadow.clone();
  lidShadow.material = baseShadow.material.clone();
  lidShadow.position.set(0,-2.4,-9);
  model.add(baseShadow,lidShadow);
  scene.add(model,background);
  const {smoothstep} = THREE.MathUtils;

  function paint(view: CaseView, x: number, y: number, lift: number, color: string) {
    const {canvas,image,mode} = view;
    const large = mode === 'viewer';
    const open = large ? view.angle/180 : 0;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const size = large ? Math.min(565,h*.865,w*.785) : view.shadow.clientWidth;
    if (!size) return;
    const ratio = Math.min(2,Math.max(mode === 'shelf' ? 1 : 1.5,devicePixelRatio),1200/size);
    const px = Math.round(w*ratio);
    const py = Math.round(h*ratio);
    if (canvas.width !== px || canvas.height !== py) {
      canvas.width = px;
      canvas.height = py;
    }
    if (renderer.domElement.width !== px || renderer.domElement.height !== py) renderer.setSize(px,py,false);
    let jacket = jackets.get(image.src);
    if (!jacket) {
      jacket = texture(image);
      jacket.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy());
      jackets.set(image.src, jacket);
    }
    front.map = jacket;
    if (large && insert.map?.image !== view.print.booklet) {
      insert.map?.dispose();
      label.map?.dispose();
      insert.map = texture(view.print.booklet);
      label.map = texture(view.print.disc);
      insert.needsUpdate = label.needsUpdate = true;
    }
    const fit = Math.min(1,w*.468/size);
    const scale = 1-.66*smoothstep(open,0,.52);
    camera.aspect = w/h;
    camera.fov = 2*Math.atan(h/size*width/2/distance)*180/Math.PI;
    camera.zoom = large ? (1+(fit-1)*smoothstep(open,.06,.93))*(1-.137*Math.sin(open*Math.PI)**2) : 1+.027*lift;
    camera.updateProjectionMatrix();
    model.position.set(-hinge.position.x*smoothstep(open,.26,.935),width*.0138*lift,0);
    model.rotation.set((-y*.197-.059*lift)*scale,(x*.24+.0314*lift)*scale,0);
    hinge.rotation.y = -open*Math.PI;
    disc.visible = open > 0;
    baseShadow.visible = large;
    lidShadow.visible = open > .5;
    if (large) {
      const extent = -Math.cos(open*Math.PI);
      lidShadow.material.opacity=.22*extent*extent;
      lidShadow.position.x=hinge.position.x-extent*width/2;
      lidShadow.scale.x=Math.max(0,extent)*1.025;
    } else {
      view.shadow.style.transform = x || y || lift
        ? `perspective(${distance*size/width}px) scale(${camera.zoom}) translateY(${-model.position.y/width*100}%) rotateX(${-model.rotation.x}rad) rotateY(${model.rotation.y}rad)`
        : '';
    }
    paper.color.set(color);
    renderer.render(scene,camera);
    const target = canvas.getContext('2d');
    if (!target || renderer.getContext().isContextLost()) throw Error('Jewel case renderer unavailable');
    target.globalCompositeOperation = 'copy';
    target.drawImage(renderer.domElement,0,0);
  }

  function dispose() {
    const resources = new Set<{dispose(): void}>([environment, ...jackets.values()]);
    scene.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      resources.add(mesh.geometry);
      resources.add(mesh.material);
      if (mesh.material.map) resources.add(mesh.material.map);
    });
    for (const resource of resources) resource.dispose();
  }
  return {paint,dispose,hasCover: (src:string) => jackets.has(src)};
}

export async function loadCase(signal: AbortSignal, onLost: () => void) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
  if (!context) return;
  const renderer = new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  function release() {
    canvas.removeEventListener('webglcontextlost',onLost);
    renderer.dispose();
    renderer.forceContextLoss();
  }
  canvas.addEventListener('webglcontextlost',onLost);
  try {
    const response = await fetch(source,{signal});
    if (!response.ok) throw Error('Jewel case asset unavailable');
    const {scene} = await new GLTFLoader().parseAsync(await response.arrayBuffer(),'');
    signal.throwIfAborted();
    const model = makeScene(renderer,scene);
    return {
      paint:model.paint,
      hasCover:model.hasCover,
      dispose() {
        model.dispose();
        release();
      }
    };
  } catch (error) {
    release();
    throw error;
  }
}
