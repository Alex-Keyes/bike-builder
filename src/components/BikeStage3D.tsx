import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildBike3D, type BuiltBike3D } from '../three/buildBike3D';
import type { BikeConfig } from '../types';

export type CameraViewId = 'angled' | 'side' | 'drive' | 'front' | 'top';

interface BikeStage3DProps {
  config: BikeConfig;
  cameraView: CameraViewId;
  showGrid: boolean;
  isSpinning: boolean;
  theme: 'dark' | 'light';
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onGlbLoaded?: (hasGlb: boolean) => void;
}

const CAMERA_PRESETS: Record<CameraViewId, { pos: [number, number, number]; target: [number, number, number] }> = {
  angled: { pos: [1.35, 0.96, 1.85], target: [0.0, 0.5, 0.0] },
  side: { pos: [0.0, 0.54, 2.38], target: [0.0, 0.52, 0.0] },
  drive: { pos: [-0.08, 0.36, 1.05], target: [-0.08, 0.34, 0.05] },
  front: { pos: [2.25, 0.64, 0.16], target: [0.0, 0.52, 0.0] },
  top: { pos: [0.05, 2.35, 0.18], target: [0.0, 0.45, 0.0] },
};

export const BikeStage3D: React.FC<BikeStage3DProps> = ({
  config,
  cameraView,
  showGrid,
  isSpinning,
  theme,
  canvasRef,
  onGlbLoaded,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const bikeRef = useRef<BuiltBike3D | null>(null);
  const glbGroupRef = useRef<THREE.Group | null>(null);
  const manifestRef = useRef<Record<string, { url: string }> | null>(null);
  const gridRef = useRef<THREE.Group | null>(null);
  const spinningRef = useRef(isSpinning);
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3 | null>(null);

  spinningRef.current = isSpinning;

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 25);
    camera.position.set(...CAMERA_PRESETS.angled.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.32;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.65;
    controls.maxDistance = 4.6;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(...CAMERA_PRESETS.angled.target);
    controls.update();
    controlsRef.current = controls;

    // Cancel camera tween if user grabs orbit manually
    const onControlStart = () => {
      targetCamPos.current = null;
      targetLookAt.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // 4-Point Bright Studio Lighting
    const hemi = new THREE.HemisphereLight('#ffffff', '#68736e', 1.45);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fffaf2', 2.6);
    keyLight.position.set(2.4, 3.8, 2.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 1.4;
    keyLight.shadow.camera.bottom = -1.4;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#dbeaff', 1.65);
    fillLight.position.set(-2.5, 1.8, 2.2);
    scene.add(fillLight);

    const frontLowFill = new THREE.DirectionalLight('#ffffff', 1.15);
    frontLowFill.position.set(0.4, 0.35, 2.8);
    scene.add(frontLowFill);

    const rimLight = new THREE.DirectionalLight('#ffd0ad', 1.1);
    rimLight.position.set(-0.6, 2.2, -2.6);
    scene.add(rimLight);

    // Shadow-receiving studio floor
    const floorGeom = new THREE.PlaneGeometry(8, 8);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.34 });
    const floor = new THREE.Mesh(floorGeom, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    // 3D Millimeter Grid Group (100mm major divisions)
    const gridGroup = new THREE.Group();
    const floorGrid = new THREE.GridHelper(3.0, 30, 0xff8a4c, 0x55605b);
    floorGrid.position.y = 0.001;
    (floorGrid.material as THREE.Material).opacity = 0.35;
    (floorGrid.material as THREE.Material).transparent = true;
    gridGroup.add(floorGrid);

    const wallGrid = new THREE.GridHelper(2.4, 24, 0xff8a4c, 0x55605b);
    wallGrid.rotation.x = Math.PI / 2;
    wallGrid.position.set(0, 1.2, -0.45);
    (wallGrid.material as THREE.Material).opacity = 0.22;
    (wallGrid.material as THREE.Material).transparent = true;
    gridGroup.add(wallGrid);

    gridGroup.visible = false;
    scene.add(gridGroup);
    gridRef.current = gridGroup;

    // Resize Observer
    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(container);

    // Animation loop
    let rafId = 0;
    let lastTime = performance.now();
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Smooth camera preset transition
      if (targetCamPos.current && targetLookAt.current) {
        camera.position.lerp(targetCamPos.current, 0.12);
        controls.target.lerp(targetLookAt.current, 0.12);
        if (
          camera.position.distanceTo(targetCamPos.current) < 0.008 &&
          controls.target.distanceTo(targetLookAt.current) < 0.008
        ) {
          camera.position.copy(targetCamPos.current);
          controls.target.copy(targetLookAt.current);
          targetCamPos.current = null;
          targetLookAt.current = null;
        }
      }

      // Pedal / spin animation
      if (spinningRef.current && bikeRef.current) {
        bikeRef.current.crankGroup.rotation.z -= dt * 3.2;
        bikeRef.current.rearWheel.rotation.z -= dt * 5.4;
        bikeRef.current.frontWheel.rotation.z -= dt * 5.4;
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      floorGeom.dispose();
      floorMat.dispose();
      renderer.dispose();
    };
  }, [canvasRef]);

  // Rebuild 3D bike whenever config changes (and load compiled .glb frame if present in manifest)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (bikeRef.current) {
      scene.remove(bikeRef.current.root);
      bikeRef.current.dispose();
    }
    if (glbGroupRef.current) {
      scene.remove(glbGroupRef.current);
      glbGroupRef.current = null;
    }

    const built = buildBike3D(config);
    scene.add(built.root);
    bikeRef.current = built;

    let cancelled = false;
    const loadGlbIfAvailable = async () => {
      try {
        if (!manifestRef.current) {
          const res = await fetch('/models/manifest.json');
          manifestRef.current = res.ok ? ((await res.json()) as Record<string, { url: string }>) : {};
        }
        const entry = manifestRef.current?.[config.frameModelId] as
          | { url: string; hasDecals?: boolean; source?: string }
          | undefined;
        // Skip single-photo AI meshes (which warp thin frame tubes) in favor of our accurate sculpted frame
        if (!entry || !entry.hasDecals || entry.source === 'replicate-trellis' || cancelled) {
          onGlbLoaded?.(false);
          return;
        }
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(entry.url);
        if (cancelled) return;

        // Auto-fit & align AI-generated TRELLIS GLB to the exact bounding box of our procedural frame+fork
        const refBox = new THREE.Box3().setFromObject(built.frameGroup);
        const refSize = new THREE.Vector3();
        const refCenter = new THREE.Vector3();
        refBox.getSize(refSize);
        refBox.getCenter(refCenter);

        const box0 = new THREE.Box3().setFromObject(gltf.scene);
        const size0 = new THREE.Vector3();
        box0.getSize(size0);
        if (size0.z > size0.x) {
          gltf.scene.rotation.y = -Math.PI / 2;
          gltf.scene.updateMatrixWorld(true);
        }

        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        if (size.x > 0 && size.y > 0 && refSize.x > 0 && refSize.y > 0) {
          const scale = Math.min(refSize.x / size.x, refSize.y / size.y);
          gltf.scene.scale.setScalar(scale);
          gltf.scene.position.set(
            refCenter.x - center.x * scale,
            refBox.min.y - box.min.y * scale,
            -center.z * scale,
          );
        }

        // Strip blurry AI-baked texture and apply our clean live paint material
        const cleanColor = new THREE.Color(
          config.paintFinish === 'raw' ? '#858d94' : config.frameColor,
        );
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            obj.material = new THREE.MeshPhysicalMaterial({
              color: cleanColor,
              metalness: config.paintFinish === 'raw' ? 0.85 : config.paintFinish === 'metallic' ? 0.6 : 0.16,
              roughness: config.paintFinish === 'matte' ? 0.68 : 0.26,
              clearcoat: config.paintFinish === 'matte' || config.paintFinish === 'raw' ? 0 : 0.8,
              clearcoatRoughness: 0.14,
            });
          }
        });
        // Hide procedural frame tubes so only the photoreal AI GLB frame renders,
        // and snap the saddleGroup down onto the GLB's actual seat-tube top!
        const glbBox = new THREE.Box3().setFromObject(gltf.scene);
        built.saddleGroup.position.y += glbBox.max.y - refBox.max.y - 0.015;
        built.frameGroup.visible = false;
        scene.add(gltf.scene);
        glbGroupRef.current = gltf.scene;
        onGlbLoaded?.(true);
      } catch {
        onGlbLoaded?.(false);
      }
    };
    loadGlbIfAvailable();

    return () => {
      cancelled = true;
    };
  }, [config, onGlbLoaded]);

  // Camera view preset changes (auto-pulls back slightly on narrow mobile portrait screens)
  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraView];
    if (!preset) return;
    const container = containerRef.current;
    const aspect = container ? container.clientWidth / Math.max(1, container.clientHeight) : 1.5;
    const mobileScale = aspect < 1.1 ? 1.26 : 1.0;
    const tgt = new THREE.Vector3(...preset.target);
    const pos = new THREE.Vector3(...preset.pos)
      .sub(tgt)
      .multiplyScalar(mobileScale)
      .add(tgt);
    targetCamPos.current = pos;
    targetLookAt.current = tgt;
  }, [cameraView]);

  // Toggle 3D grid visibility
  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
    }
  }, [showGrid, theme]);

  return (
    <div ref={containerRef} className="stage-3d-wrap">
      <canvas ref={canvasRef} className="stage-3d-canvas" />
    </div>
  );
};
