import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { browserClock } from '../lib/clock';
import {
  FACES,
  approach,
  blinkAmount,
  breath,
  currentLook,
  mouthOpen,
  nextBlink,
  nextGaze,
  postureOffsets,
  statePose,
  sway,
  type AvatarModel,
  type Face,
  type StageProfile,
} from '../lib/talk';

/** Where the talk page loads the avatar model from (yuki-web serves it to the owner). */
export const AVATAR_URL = '/talk/avatar.vrm';

/** Everything the rig needs for one frame, already smoothed. */
type Frame = {
  face: Partial<Record<Face, number>>;
  blink: number;
  mouth: number;
  gaze: { x: number; y: number };
  headPitch: number;
  headTilt: number;
  headTurn: number;
  spine: number;
  armsUp: number;
  armsIn: number;
  shoulders: number;
  breath: number;
  sway: { x: number; y: number; z: number };
};

interface Rig {
  readonly root: THREE.Object3D;
  apply(f: Frame, dtSec: number): void;
  dispose(): void;
}

/** A VRM model: expressions by name (custom ones when the model has them), bones, spring bones. */
function vrmRig(vrm: VRM, camera: THREE.Camera): Rig {
  const target = new THREE.Object3D();
  camera.add(target);
  if (vrm.lookAt) vrm.lookAt.target = target;
  const em = vrm.expressionManager;
  const has = (n: string): boolean => em?.getExpression(n) !== null && em !== undefined;
  const bone = (n: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(n);
  const set = (n: string, v: number): void => {
    if (has(n)) em?.setValue(n, Math.max(0, Math.min(1, v)));
  };
  return {
    root: vrm.scene,
    apply(f, dt) {
      for (const face of FACES) set(face, f.face[face] ?? 0);
      set('blink', f.blink);
      set('aa', f.mouth * 0.8);
      set('oh', f.mouth * 0.25);
      target.position.set(f.gaze.x * 0.6, f.gaze.y * 0.4, -1);
      const head = bone('head');
      const neck = bone('neck');
      const spine = bone('spine');
      const chest = bone('chest') ?? bone('upperChest');
      if (head)
        head.rotation.set(
          f.headPitch * 0.6 + f.sway.x,
          f.headTurn + f.sway.y,
          f.headTilt + f.sway.z,
        );
      if (neck) neck.rotation.set(f.headPitch * 0.4, f.headTurn * 0.4, 0);
      if (spine) spine.rotation.set(f.spine + f.breath * 0.01, f.sway.y * 0.3, f.sway.z * 0.5);
      if (chest) chest.rotation.set(f.breath * 0.015, 0, 0);
      // Arms from the T-pose down to the sides, then raised and brought in by the posture.
      const down = 1.25 - f.armsUp * 0.9;
      const lu = bone('leftUpperArm');
      const ru = bone('rightUpperArm');
      const ll = bone('leftLowerArm');
      const rl = bone('rightLowerArm');
      if (lu) lu.rotation.set(0, -f.armsIn * 0.9, -down);
      if (ru) ru.rotation.set(0, f.armsIn * 0.9, down);
      if (ll) ll.rotation.set(0, -f.armsIn * 1.4, 0);
      if (rl) rl.rotation.set(0, f.armsIn * 1.4, 0);
      const ls = bone('leftShoulder');
      const rs = bone('rightShoulder');
      if (ls) ls.rotation.set(0, 0, f.shoulders + f.breath * 0.01);
      if (rs) rs.rotation.set(0, 0, -f.shoulders - f.breath * 0.01);
      vrm.update(dt);
    },
    dispose() {
      camera.remove(target);
      VRMUtils.deepDispose(vrm.scene);
    },
  };
}

/** The placeholder: a simple figure with eyes, brows, a mouth and blush, showing the same layers. */
function placeholderRig(): Rig {
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xf3d9cc, roughness: 0.8 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x6b5b95, roughness: 0.9 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x241a2e });
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff7a8a, transparent: true, opacity: 0 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 8, 16), cloth);
  body.position.y = 0.95;
  const torso = new THREE.Group();
  torso.position.y = 0.7;
  body.position.y = 0.25;
  torso.add(body);
  root.add(torso);
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.72;
  torso.add(headPivot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 24), skin);
  head.position.y = 0.16;
  headPivot.add(head);
  const eye = (x: number) => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), dark);
    e.position.set(x, 0.18, 0.18);
    headPivot.add(e);
    return e;
  };
  const eyes = [eye(-0.07), eye(0.07)];
  const brow = (x: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.01), dark);
    b.position.set(x, 0.24, 0.185);
    headPivot.add(b);
    return b;
  };
  const brows = [brow(-0.07), brow(0.07)];
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), dark);
  mouth.position.set(0, 0.08, 0.19);
  headPivot.add(mouth);
  const blush = [-0.11, 0.11].map((x) => {
    const b = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), blushMat);
    b.position.set(x, 0.12, 0.19);
    headPivot.add(b);
    return b;
  });
  const arm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.25, 0.55, 0);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.42, 6, 10), cloth);
    a.position.y = -0.24;
    pivot.add(a);
    torso.add(pivot);
    return pivot;
  };
  const arms = [arm(-1), arm(1)] as const;
  return {
    root,
    apply(f) {
      const happy = f.face.happy ?? 0;
      const sad = f.face.sad ?? 0;
      const lids = Math.max(f.blink, (f.face.halfLidded ?? 0) * 0.5, (f.face.relaxed ?? 0) * 0.2);
      for (const [i, e] of eyes.entries()) {
        e.scale.y = Math.max(0.08, 1 - lids);
        e.position.x = (i === 0 ? -0.07 : 0.07) + f.gaze.x * 0.012;
        e.position.y = 0.18 + f.gaze.y * 0.008;
      }
      const raise = (f.face.browRaise ?? 0) * 0.02 + (f.face.surprised ?? 0) * 0.025;
      for (const [i, b] of brows.entries()) {
        b.position.y = 0.24 + raise - (f.face.angry ?? 0) * 0.012;
        b.rotation.z = (i === 0 ? 1 : -1) * ((f.face.angry ?? 0) * 0.4 - sad * 0.3);
      }
      const smug = f.face.smug ?? 0;
      mouth.scale.set(
        1 + happy * 0.8 + smug * 0.4 - (f.face.pout ?? 0) * 0.3,
        0.25 + f.mouth * 1.6 + (f.face.surprised ?? 0) * 0.8,
        1,
      );
      mouth.rotation.z = smug * 0.25;
      blushMat.opacity = Math.min(0.8, f.face.blush ?? 0);
      for (const b of blush) b.visible = blushMat.opacity > 0.01;
      headPivot.rotation.set(f.headPitch + f.sway.x, f.headTurn + f.sway.y, f.headTilt + f.sway.z);
      torso.rotation.set(f.spine, f.sway.y * 0.3, f.sway.z * 0.5);
      torso.scale.set(1 + f.breath * 0.006, 1 + f.breath * 0.01, 1 + f.breath * 0.006);
      arms[0].rotation.set(-f.armsUp * 1.2, 0, -0.08 - f.armsIn * 0.5 - f.shoulders);
      arms[1].rotation.set(-f.armsUp * 1.2, 0, 0.08 + f.armsIn * 0.5 + f.shoulders);
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      });
      for (const m of [skin, cloth, dark, blushMat]) m.dispose();
    },
  };
}

/** Load the VRM file, or null when this server has none (404) or it cannot be read. */
async function loadVrm(): Promise<VRM | null> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  try {
    const head = await fetch(AVATAR_URL, { method: 'HEAD', credentials: 'same-origin' });
    if (!head.ok) return null;
    const gltf = await loader.loadAsync(AVATAR_URL);
    const vrm = (gltf.userData as { vrm?: VRM }).vrm ?? null;
    if (vrm === null) return null;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    return vrm;
  } catch {
    return null;
  }
}

/**
 * Her avatar on a full-size canvas. Every frame it reads the avatar state (`model()`) and the
 * body language, and runs the motion rules of `lib/talk`: life (breathing, blinking, gaze,
 * sway), the conversation state and the mood. A VRM file on the server is used when there is
 * one; otherwise a placeholder figure shows the same layers.
 */
export function TalkAvatar({
  model,
  profile,
}: {
  model: () => AvatarModel;
  profile: StageProfile;
}) {
  const host = useRef<HTMLDivElement>(null);
  const profileRef = useRef(profile);
  const [kind, setKind] = useState<'loading' | 'vrm' | 'placeholder' | 'no_webgl'>('loading');

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      // Reported from a callback, not the effect body.
      queueMicrotask(() => {
        setKind('no_webgl');
      });
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    camera.position.set(0, 1.35, 2.6);
    camera.lookAt(0, 1.25, 0);
    scene.add(camera);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8888aa, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1, 2, 2);
    scene.add(key);

    let rig: Rig | null = null;
    let disposed = false;
    void loadVrm().then((vrm) => {
      if (disposed) {
        if (vrm) VRMUtils.deepDispose(vrm.scene);
        return;
      }
      rig = vrm ? vrmRig(vrm, camera) : placeholderRig();
      scene.add(rig.root);
      setKind(vrm ? 'vrm' : 'placeholder');
    });

    const resize = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // Motion state carried between frames.
    const random = Math.random;
    const startMs = performance.now();
    let last = startMs;
    let blinkAt = startMs + 1500;
    let blinkDouble = false;
    let gazeTarget = { x: 0, y: 0 };
    let gazeUntil = startMs;
    const s = {
      gx: 0,
      gy: 0,
      lean: 0,
      tilt: 0,
      pitch: 0,
      turn: 0,
      armsUp: 0,
      armsIn: 0,
      shoulders: 0,
      closed: 0,
      mouth: 0,
    };
    const face: Partial<Record<Face, number>> = {};
    let raf = 0;

    const frame = (t: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, t - last);
      last = t;
      const now = browserClock.now();
      const m = model();
      const p = profileRef.current;
      const look = currentLook(p, m.mood, now);
      const pose = statePose(m);
      const post = postureOffsets(look.posture);
      const tempo = look.tempo;

      if (t >= gazeUntil) {
        const g = nextGaze(random);
        gazeTarget = { x: g.x, y: g.y };
        gazeUntil = t + g.holdMs;
      }
      const gaze = pose.gaze ?? gazeTarget;
      s.gx = approach(s.gx, gaze.x, dt, 120);
      s.gy = approach(s.gy, gaze.y, dt, 120);
      const slow = 450 / Math.max(0.25, tempo);
      s.lean = approach(s.lean, pose.lean + post.spine, dt, slow);
      s.tilt = approach(s.tilt, pose.tilt + post.headTilt, dt, slow);
      s.pitch = approach(s.pitch, pose.pitch, dt, slow);
      s.turn = approach(s.turn, post.headTurn + s.gx * 0.15, dt, slow);
      s.armsUp = approach(s.armsUp, post.armsUp, dt, slow * 1.3);
      s.armsIn = approach(s.armsIn, post.armsIn, dt, slow * 1.3);
      s.shoulders = approach(s.shoulders, post.shoulders, dt, slow);
      s.closed = approach(s.closed, pose.eyesClosed, dt, 600);
      s.mouth = approach(s.mouth, mouthOpen(m.speech, now), dt, 40);
      for (const f of FACES) face[f] = approach(face[f] ?? 0, look.face[f] ?? 0, dt, 350);

      if (t >= blinkAt + 500) {
        const b = nextBlink(p.baseline.blink_seconds, random, m.state);
        blinkAt = t + b.inMs;
        blinkDouble = b.double;
      }
      const blink = Math.max(blinkAmount(t - blinkAt, blinkDouble), s.closed);
      const elapsed = t - startMs;
      rig?.apply(
        {
          face,
          blink,
          mouth: s.mouth,
          gaze: { x: s.gx, y: s.gy },
          headPitch: s.pitch,
          headTilt: s.tilt,
          headTurn: s.turn,
          spine: s.lean,
          armsUp: s.armsUp,
          armsIn: s.armsIn,
          shoulders: s.shoulders,
          breath: breath(elapsed, tempo),
          sway: sway(elapsed, tempo),
        },
        dt / 1000,
      );
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      rig?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [model]);

  return (
    <div ref={host} className="absolute inset-0" aria-hidden="true" data-avatar={kind}>
      {kind === 'no_webgl' && (
        <p className="absolute inset-x-0 top-1/3 text-center text-sm text-muted">
          This browser cannot draw her (no WebGL).
        </p>
      )}
    </div>
  );
}
