import * as THREE from 'three';

export interface AyeshaCharacterHandle {
  setActive(active: boolean): void;
  dispose(): void;
}

const COLORS = {
  hair: 0x8790a9,
  hairLight: 0xc6c7d6,
  hairDark: 0x454e68,
  hairPink: 0xef73bb,
  skin: 0xf5c7be,
  skinShade: 0xd99491,
  dress: 0xf2e7f0,
  dressPink: 0xd85f93,
  eye: 0xb33a91,
  eyeLight: 0xf06cb7,
  gold: 0xe9bf78,
  pearl: 0xffe5f0,
};

function makePhysicalMaterial(
  color: number,
  options: Partial<THREE.MeshPhysicalMaterialParameters> = {},
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.28,
    clearcoatRoughness: 0.35,
    ...options,
  });
}

function addSphere(
  parent: THREE.Object3D,
  geometry: THREE.SphereGeometry,
  material: THREE.Material,
  position: THREE.Vector3,
  scale: THREE.Vector3,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  mesh.scale.copy(scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addTube(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  tubularSegments = 36,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, 8, false);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function addFlower(
  parent: THREE.Object3D,
  sphere: THREE.SphereGeometry,
  x: number,
  y: number,
  z: number,
  petalMaterial: THREE.Material,
  centerMaterial: THREE.Material,
  scale = 1,
): void {
  for (let index = 0; index < 5; index += 1) {
    const angle = (index / 5) * Math.PI * 2;
    addSphere(
      parent,
      sphere,
      petalMaterial,
      new THREE.Vector3(x + Math.cos(angle) * 0.085 * scale, y + Math.sin(angle) * 0.075 * scale, z),
      new THREE.Vector3(0.055 * scale, 0.083 * scale, 0.035 * scale),
    );
  }
  addSphere(
    parent,
    sphere,
    centerMaterial,
    new THREE.Vector3(x, y, z + 0.035),
    new THREE.Vector3(0.045 * scale, 0.045 * scale, 0.035 * scale),
  );
}

function createFaceGeometry(
  root: THREE.Group,
  sphere: THREE.SphereGeometry,
  skin: THREE.Material,
  skinShade: THREE.Material,
  dark: THREE.Material,
  gold: THREE.Material,
  white: THREE.Material,
  iris: THREE.Material,
  irisGlow: THREE.Material,
): { eyes: THREE.Group[]; mouth: THREE.Mesh } {
  const face = addSphere(
    root,
    sphere,
    skin,
    new THREE.Vector3(0, 0.39, 0),
    new THREE.Vector3(0.73, 0.9, 0.56),
  );
  face.name = 'Ayesha porcelain face';

  const nose = addSphere(
    root,
    sphere,
    skinShade,
    new THREE.Vector3(0, 0.015, 0.55),
    new THREE.Vector3(0.047, 0.071, 0.042),
  );
  nose.name = 'soft nose highlight';

  const eyes: THREE.Group[] = [];
  for (const x of [-0.275, 0.275]) {
    const eye = new THREE.Group();
    eye.position.set(x, 0.37, 0.515);
    root.add(eye);
    eyes.push(eye);

    addSphere(
      eye,
      sphere,
      white,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.205, 0.135, 0.057),
    );
    addSphere(
      eye,
      sphere,
      iris,
      new THREE.Vector3(0, -0.004, 0.044),
      new THREE.Vector3(0.112, 0.119, 0.045),
    );
    addSphere(
      eye,
      sphere,
      irisGlow,
      new THREE.Vector3(0.007, -0.027, 0.077),
      new THREE.Vector3(0.083, 0.062, 0.024),
    );
    addSphere(
      eye,
      sphere,
      dark,
      new THREE.Vector3(0.005, 0.003, 0.094),
      new THREE.Vector3(0.047, 0.072, 0.022),
    );
    addSphere(
      eye,
      sphere,
      white,
      new THREE.Vector3(-0.033, 0.052, 0.112),
      new THREE.Vector3(0.028, 0.032, 0.015),
    );
    addSphere(
      eye,
      sphere,
      white,
      new THREE.Vector3(0.05, -0.047, 0.109),
      new THREE.Vector3(0.014, 0.016, 0.011),
    );

    addTube(
      eye,
      [
        new THREE.Vector3(-0.2, 0.04, 0.035),
        new THREE.Vector3(-0.12, 0.145, 0.045),
        new THREE.Vector3(0, 0.17, 0.05),
        new THREE.Vector3(0.13, 0.12, 0.04),
        new THREE.Vector3(0.2, 0.025, 0.015),
      ],
      0.018,
      dark,
      24,
    );
  }

  for (const x of [-0.28, 0.28]) {
    addTube(
      root,
      [
        new THREE.Vector3(x - 0.15, 0.61, 0.54),
        new THREE.Vector3(x - 0.04, 0.68, 0.56),
        new THREE.Vector3(x + 0.08, 0.66, 0.55),
        new THREE.Vector3(x + 0.16, 0.61, 0.52),
      ],
      0.022,
      makePhysicalMaterial(COLORS.hairDark, { roughness: 0.55 }),
      24,
    );
  }

  const mouth = addSphere(
    root,
    sphere,
    makePhysicalMaterial(0x9f4d69, { roughness: 0.52 }),
    new THREE.Vector3(0, -0.17, 0.542),
    new THREE.Vector3(0.086, 0.018, 0.024),
  );
  mouth.name = 'animated speaking mouth';
  addTube(
    root,
    [
      new THREE.Vector3(-0.082, -0.165, 0.548),
      new THREE.Vector3(0, -0.19, 0.564),
      new THREE.Vector3(0.082, -0.165, 0.548),
    ],
    0.009,
    makePhysicalMaterial(0xe59795, { roughness: 0.6 }),
    18,
  );

  // Ears and fine gold drops, kept behind the cheek silhouette.
  for (const side of [-1, 1]) {
    addSphere(
      root,
      sphere,
      skin,
      new THREE.Vector3(side * 0.695, 0.32, -0.015),
      new THREE.Vector3(0.145, 0.22, 0.11),
    );
    addSphere(
      root,
      sphere,
      gold,
      new THREE.Vector3(side * 0.742, 0.16, 0.115),
      new THREE.Vector3(0.027, 0.027, 0.022),
    );
    addTube(
      root,
      [
        new THREE.Vector3(side * 0.742, 0.14, 0.13),
        new THREE.Vector3(side * 0.76, 0.045, 0.15),
        new THREE.Vector3(side * 0.77, -0.09, 0.13),
      ],
      0.012,
      gold,
      12,
    );
    addSphere(
      root,
      sphere,
      makePhysicalMaterial(COLORS.gold, { metalness: 0.62, roughness: 0.26 }),
      new THREE.Vector3(side * 0.77, -0.14, 0.13),
      new THREE.Vector3(0.027, 0.09, 0.026),
    );
  }

  // Tiny nose glint and cheek warmth.
  addSphere(
    root,
    sphere,
    makePhysicalMaterial(0xffece8, { roughness: 0.34 }),
    new THREE.Vector3(-0.015, 0.04, 0.594),
    new THREE.Vector3(0.025, 0.035, 0.015),
  );
  for (const side of [-1, 1]) {
    const blush = makePhysicalMaterial(0xec8699, { transparent: true, opacity: 0.23, roughness: 0.8 });
    addSphere(
      root,
      sphere,
      blush,
      new THREE.Vector3(side * 0.42, 0.04, 0.455),
      new THREE.Vector3(0.12, 0.05, 0.025),
    );
  }

  return { eyes, mouth };
}

function createHair(
  root: THREE.Group,
  sphere: THREE.SphereGeometry,
  hair: THREE.Material,
  hairLight: THREE.Material,
  hairDark: THREE.Material,
  pink: THREE.Material,
  flowerWhite: THREE.Material,
  gold: THREE.Material,
): void {
  // Back curtain and crown establish the silver-blue twin-tail silhouette.
  addSphere(
    root,
    sphere,
    hairDark,
    new THREE.Vector3(0, 0.55, -0.22),
    new THREE.Vector3(0.82, 1.0, 0.43),
  );
  addSphere(
    root,
    sphere,
    hair,
    new THREE.Vector3(0, 0.96, -0.075),
    new THREE.Vector3(0.81, 0.62, 0.61),
  );

  // Flowing locks are separate 3D tubes so they catch the rim light while she turns.
  for (const side of [-1, 1]) {
    addTube(
      root,
      [
        new THREE.Vector3(side * 0.56, 1.18, -0.12),
        new THREE.Vector3(side * 0.84, 0.9, -0.06),
        new THREE.Vector3(side * 0.89, 0.24, 0.015),
        new THREE.Vector3(side * 0.79, -0.48, 0.04),
        new THREE.Vector3(side * 0.91, -1.08, 0.08),
      ],
      0.17,
      hair,
      52,
    );
    addTube(
      root,
      [
        new THREE.Vector3(side * 0.48, 0.92, 0.08),
        new THREE.Vector3(side * 0.68, 0.48, 0.16),
        new THREE.Vector3(side * 0.66, -0.08, 0.18),
        new THREE.Vector3(side * 0.74, -0.72, 0.12),
      ],
      0.075,
      hairLight,
      44,
    );
    addTube(
      root,
      [
        new THREE.Vector3(side * 0.75, 0.75, 0.17),
        new THREE.Vector3(side * 0.91, 0.19, 0.19),
        new THREE.Vector3(side * 0.84, -0.4, 0.18),
        new THREE.Vector3(side * 0.95, -0.9, 0.16),
      ],
      0.025,
      pink,
      40,
    );

    // Twin buns with soft flowers echo the reference animation.
    addSphere(
      root,
      sphere,
      hair,
      new THREE.Vector3(side * 0.64, 1.38, -0.08),
      new THREE.Vector3(0.32, 0.27, 0.3),
    );
    addSphere(
      root,
      sphere,
      hairLight,
      new THREE.Vector3(side * 0.68, 1.4, 0.12),
      new THREE.Vector3(0.21, 0.16, 0.12),
    );
    addFlower(root, sphere, side * 0.69, 1.39, 0.31, flowerWhite, gold, 0.9);
  }

  // Sculpted fringe: several tapered locks rest above her eyes rather than masking them.
  const fringe = new THREE.Shape();
  fringe.moveTo(-0.72, 1.28);
  fringe.bezierCurveTo(-0.38, 1.52, 0.3, 1.53, 0.72, 1.23);
  fringe.bezierCurveTo(0.62, 1.08, 0.67, 0.83, 0.53, 0.66);
  fringe.bezierCurveTo(0.4, 0.82, 0.45, 1.08, 0.27, 1.18);
  fringe.bezierCurveTo(0.12, 1.06, 0.18, 0.8, 0.04, 0.66);
  fringe.bezierCurveTo(-0.09, 0.82, -0.02, 1.08, -0.23, 1.17);
  fringe.bezierCurveTo(-0.38, 1.03, -0.31, 0.78, -0.48, 0.64);
  fringe.bezierCurveTo(-0.59, 0.83, -0.53, 1.08, -0.72, 1.28);
  const fringeMesh = new THREE.Mesh(
    new THREE.ShapeGeometry(fringe, 32),
    makePhysicalMaterial(COLORS.hairLight, { side: THREE.DoubleSide, roughness: 0.3, metalness: 0.1 }),
  );
  fringeMesh.position.z = 0.56;
  fringeMesh.castShadow = true;
  root.add(fringeMesh);

  // Fine cool highlights and two rose streaks across the fringe.
  const streaks: Array<{ points: THREE.Vector3[]; material: THREE.Material; radius: number }> = [
    { points: [new THREE.Vector3(-0.52, 1.24, 0.62), new THREE.Vector3(-0.48, 1.05, 0.64), new THREE.Vector3(-0.52, 0.83, 0.63)], material: hairDark, radius: 0.012 },
    { points: [new THREE.Vector3(-0.22, 1.39, 0.62), new THREE.Vector3(-0.19, 1.16, 0.64), new THREE.Vector3(-0.23, 0.9, 0.63)], material: hairDark, radius: 0.011 },
    { points: [new THREE.Vector3(0.18, 1.39, 0.62), new THREE.Vector3(0.17, 1.16, 0.64), new THREE.Vector3(0.21, 0.91, 0.63)], material: pink, radius: 0.018 },
    { points: [new THREE.Vector3(0.5, 1.27, 0.62), new THREE.Vector3(0.47, 1.05, 0.64), new THREE.Vector3(0.52, 0.82, 0.63)], material: pink, radius: 0.014 },
    { points: [new THREE.Vector3(0.02, 1.37, 0.63), new THREE.Vector3(0.03, 1.18, 0.65), new THREE.Vector3(0.06, 1.02, 0.64)], material: hairDark, radius: 0.012 },
  ];
  for (const streak of streaks) addTube(root, streak.points, streak.radius, streak.material, 20);
}

function createCharacter(scene: THREE.Scene): {
  character: THREE.Group;
  eyes: THREE.Group[];
  mouth: THREE.Mesh;
  stateRings: THREE.Mesh[];
  dispose: () => void;
} {
  const character = new THREE.Group();
  character.name = 'Ayesha stylized 3D character';
  scene.add(character);

  const sphere = new THREE.SphereGeometry(1, 36, 28);
  const skin = makePhysicalMaterial(COLORS.skin, { roughness: 0.48, clearcoat: 0.12 });
  const skinShade = makePhysicalMaterial(COLORS.skinShade, { roughness: 0.58 });
  const hair = makePhysicalMaterial(COLORS.hair, { roughness: 0.28, metalness: 0.14, clearcoat: 0.8 });
  const hairLight = makePhysicalMaterial(COLORS.hairLight, { roughness: 0.26, metalness: 0.08, clearcoat: 0.74 });
  const hairDark = makePhysicalMaterial(COLORS.hairDark, { roughness: 0.38, metalness: 0.08 });
  const pink = makePhysicalMaterial(COLORS.hairPink, { roughness: 0.3, metalness: 0.08, clearcoat: 0.6 });
  const gold = makePhysicalMaterial(COLORS.gold, { metalness: 0.72, roughness: 0.25 });
  const pearl = makePhysicalMaterial(COLORS.pearl, { roughness: 0.22, clearcoat: 0.85 });
  const sclera = makePhysicalMaterial(0xfff5f4, { roughness: 0.22, clearcoat: 0.55 });
  const iris = makePhysicalMaterial(COLORS.eye, { roughness: 0.2, clearcoat: 0.75 });
  const irisGlow = makePhysicalMaterial(COLORS.eyeLight, { roughness: 0.2, clearcoat: 0.8 });
  const dress = makePhysicalMaterial(COLORS.dress, { roughness: 0.35, clearcoat: 0.35 });
  const dressPink = makePhysicalMaterial(COLORS.dressPink, { roughness: 0.32, clearcoat: 0.45 });
  const neck = new THREE.CylinderGeometry(1, 1, 1, 32);

  // A light kimono-inspired shoulder silhouette, neck band and flower clasp.
  addSphere(character, sphere, dress, new THREE.Vector3(0, -1.08, -0.035), new THREE.Vector3(0.92, 0.39, 0.49));
  addSphere(character, sphere, dressPink, new THREE.Vector3(0, -1.28, 0.13), new THREE.Vector3(0.58, 0.36, 0.38));
  addSphere(character, sphere, pearl, new THREE.Vector3(0, -0.99, 0.36), new THREE.Vector3(0.57, 0.16, 0.11));
  addSphere(character, sphere, dressPink, new THREE.Vector3(-0.17, -1.12, 0.44), new THREE.Vector3(0.1, 0.28, 0.07));
  addSphere(character, sphere, dressPink, new THREE.Vector3(0.17, -1.12, 0.44), new THREE.Vector3(0.1, 0.28, 0.07));
  const neckMesh = new THREE.Mesh(neck, skin);
  neckMesh.position.set(0, -0.55, 0.015);
  neckMesh.scale.set(0.22, 0.53, 0.2);
  neckMesh.castShadow = true;
  character.add(neckMesh);

  const choker = new THREE.Mesh(
    new THREE.TorusGeometry(0.22, 0.026, 8, 48),
    makePhysicalMaterial(COLORS.gold, { metalness: 0.68, roughness: 0.28 }),
  );
  choker.position.set(0, -0.74, 0.055);
  choker.rotation.x = 0.08;
  character.add(choker);
  addFlower(character, sphere, 0, -0.9, 0.45, dressPink, gold, 0.72);

  const face = createFaceGeometry(character, sphere, skin, skinShade, hairDark, gold, sclera, iris, irisGlow);
  createHair(character, sphere, hair, hairLight, hairDark, pink, pearl, gold);

  // Two gentle holographic gyros frame the bust without covering the face.
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xf18bbd,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fineRingMaterial = new THREE.MeshBasicMaterial({
    color: 0xeec8dc,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringOne = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.012, 8, 100), ringMaterial);
  ringOne.position.set(0, 0.04, -0.9);
  ringOne.rotation.set(0.82, 0.1, -0.12);
  character.add(ringOne);
  const ringTwo = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.008, 8, 100), fineRingMaterial);
  ringTwo.position.set(0, 0.02, -0.98);
  ringTwo.rotation.set(-0.58, -0.1, 0.12);
  character.add(ringTwo);

  const stateRings = [ringOne, ringTwo];
  return {
    character,
    eyes: face.eyes,
    mouth: face.mouth,
    stateRings,
    dispose: () => {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        if (Array.isArray(object.material)) object.material.forEach((material) => materials.add(material));
        else materials.add(object.material);
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}

const STATE_TINTS: Record<string, number> = {
  idle: 0xf18bbd,
  listening: 0xf052b6,
  thinking: 0xa282ed,
  speaking: 0xff4f99,
  success: 0x7dc6a6,
  error: 0xef6371,
  paused: 0xa6a0b0,
};

export function createAyeshaCharacter(canvas: HTMLCanvasElement): AyeshaCharacterHandle {
  const stageParent = canvas.parentElement;
  if (!stageParent) throw new Error('Ayesha character canvas must have a stage parent.');
  const stage: HTMLElement = stageParent;

  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
  } catch (error) {
    stage.classList.add('is-webgl-fallback');
    console.warn('Ayesha 3D view is unavailable; showing the reference poster instead.', error);
    return { setActive: () => {}, dispose: () => stage.classList.remove('is-webgl-fallback') };
  }

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 30);
  camera.position.set(0, 0.02, 7.4);
  camera.lookAt(0, 0.02, 0);

  scene.add(new THREE.HemisphereLight(0xffeaf4, 0x45435f, 2.15));
  const keyLight = new THREE.DirectionalLight(0xffe5ef, 3.1);
  keyLight.position.set(-3.3, 4.4, 5.2);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x9db1ff, 1.65);
  fillLight.position.set(3.6, 1.6, 3.1);
  scene.add(fillLight);
  const rimLight = new THREE.PointLight(0xff55ad, 2.8, 8);
  rimLight.position.set(0.2, 1.35, -1.6);
  scene.add(rimLight);

  const model = createCharacter(scene);
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = false;
  let frameId = 0;
  let startedAt = 0;
  let targetX = 0;
  let targetY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let lastState = '';
  let ringTint = new THREE.Color(STATE_TINTS.idle);
  const resizeObserver = new ResizeObserver(resize);

  function resize(): void {
    if (!renderer) return;
    const bounds = stage.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function updatePointer(event: PointerEvent): void {
    const bounds = stage.getBoundingClientRect();
    pointerX = Math.max(-1, Math.min(1, ((event.clientX - bounds.left) / Math.max(bounds.width, 1) - 0.5) * 2));
    pointerY = Math.max(-1, Math.min(1, ((event.clientY - bounds.top) / Math.max(bounds.height, 1) - 0.5) * 2));
  }

  function resetPointer(): void {
    pointerX = 0;
    pointerY = 0;
  }

  function renderFrame(now: number): void {
    if (!renderer || !active) return;
    const t = (now - startedAt) / 1000;
    const motion = motionPreference.matches ? 0.16 : 1;
    const app = document.getElementById('app');
    const state = app?.dataset.state || 'idle';
    const tint = new THREE.Color(STATE_TINTS[state] || STATE_TINTS.idle);
    ringTint.lerp(tint, 0.065);

    model.character.position.y = Math.sin(t * 1.05) * 0.028 * motion;
    targetX += (pointerX * 0.19 - targetX) * 0.035;
    targetY += (pointerY * 0.075 - targetY) * 0.035;
    model.character.rotation.y = targetX + Math.sin(t * 0.33) * 0.018 * motion;
    model.character.rotation.x = -targetY;
    model.character.rotation.z = Math.sin(t * 0.55) * 0.008 * motion;

    if (state !== lastState) {
      lastState = state;
      model.stateRings.forEach((ring, index) => {
        const material = ring.material as THREE.MeshBasicMaterial;
        material.color.copy(ringTint);
        material.opacity = index === 0 ? 0.46 : 0.25;
      });
    } else {
      model.stateRings.forEach((ring, index) => {
        const material = ring.material as THREE.MeshBasicMaterial;
        material.color.copy(ringTint);
        material.opacity = (index === 0 ? 0.36 : 0.2) + (Math.sin(t * 1.7 + index) + 1) * 0.04 * motion;
      });
    }

    const blinkPhase = t % 4.7;
    const blink = blinkPhase > 4.51 && blinkPhase < 4.65
      ? Math.max(0.12, Math.abs((blinkPhase - 4.58) / 0.07))
      : 1;
    model.eyes.forEach((eye) => {
      eye.scale.y = blink;
    });
    const talking = state === 'speaking' ? Math.abs(Math.sin(t * 11.5)) : 0;
    model.mouth.scale.y = 0.018 + talking * 0.052;

    renderer.render(scene, camera);
    frameId = window.requestAnimationFrame(renderFrame);
  }

  function setActive(nextActive: boolean): void {
    if (active === nextActive) return;
    active = nextActive;
    if (active) {
      stage.classList.add('is-webgl-ready');
      resize();
      startedAt = performance.now();
      frameId = window.requestAnimationFrame(renderFrame);
    } else {
      stage.classList.remove('is-webgl-ready');
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  stage.addEventListener('pointermove', updatePointer, { passive: true });
  stage.addEventListener('pointerleave', resetPointer, { passive: true });
  resizeObserver.observe(stage);
  window.addEventListener('resize', resize, { passive: true });

  return {
    setActive,
    dispose: () => {
      setActive(false);
      resizeObserver.disconnect();
      stage.removeEventListener('pointermove', updatePointer);
      stage.removeEventListener('pointerleave', resetPointer);
      window.removeEventListener('resize', resize);
      model.dispose();
      renderer?.dispose();
      renderer?.forceContextLoss();
      stage.classList.remove('is-webgl-ready', 'is-webgl-fallback');
    },
  };
}
