"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { cn } from "cn";

export function SikkaSculpture3D({
  variant = "coin",
  className,
}: {
  variant?: "coin" | "vault";
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isCompact = variant === "coin";
    let renderer: THREE.WebGLRenderer;

    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      queueMicrotask(() => setWebglFailed(true));
      return;
    }

    const width = container.clientWidth || (isCompact ? 220 : 480);
    const height = container.clientHeight || (isCompact ? 180 : 520);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.z = isCompact ? 4.3 : 5.0;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const emeraldLight = new THREE.PointLight(0x10b981, 2.8, 18);
    emeraldLight.position.set(3, 3, 4);
    scene.add(emeraldLight);

    const rimLight = new THREE.PointLight(0x38bdf8, 1.4, 16);
    rimLight.position.set(-3.5, -2.5, 3);
    scene.add(rimLight);

    const group = new THREE.Group();
    scene.add(group);

    const coreGeo = new THREE.OctahedronGeometry(isCompact ? 0.92 : 1.22, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      metalness: 0.78,
      roughness: 0.2,
      emissive: 0x064e3b,
      emissiveIntensity: 0.55,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    group.add(coreMesh);

    const wireGeo = new THREE.IcosahedronGeometry(isCompact ? 1.42 : 1.88, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      wireframe: true,
      transparent: true,
      opacity: isCompact ? 0.28 : 0.24,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    group.add(wireMesh);

    const torusGeo = new THREE.TorusGeometry(isCompact ? 1.72 : 2.28, 0.024, 16, 80);
    const torusMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.52,
    });
    const torusMesh = new THREE.Mesh(torusGeo, torusMat);
    torusMesh.rotation.x = Math.PI / 3;
    group.add(torusMesh);

    let targetRotX = 0;
    let targetRotY = 0;

    const onMouseMove = (event: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      targetRotY = nx * 0.85;
      targetRotX = ny * 0.55;
    };

    const onMouseLeave = () => {
      targetRotX = 0;
      targetRotY = 0;
    };

    container.addEventListener("mousemove", onMouseMove);
    container.addEventListener("mouseleave", onMouseLeave);

    const ro = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
      }
    });
    ro.observe(container);

    let frameId = 0;
    const animate = () => {
      frameId = window.requestAnimationFrame(animate);
      coreMesh.rotation.y += 0.01;
      coreMesh.rotation.x += 0.004;
      wireMesh.rotation.y -= 0.005;
      torusMesh.rotation.z += 0.007;

      group.rotation.y += (targetRotY - group.rotation.y) * 0.07;
      group.rotation.x += (targetRotX - group.rotation.x) * 0.07;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      container.removeEventListener("mousemove", onMouseMove);
      container.removeEventListener("mouseleave", onMouseLeave);
      ro.disconnect();
      coreGeo.dispose();
      coreMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      torusGeo.dispose();
      torusMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [variant]);

  if (webglFailed) {
    return (
      <div className={cn("flex items-center justify-center", className)}>
        <div className="flex size-24 items-center justify-center rounded-full border border-buy/30 bg-buy/10">
          <svg
            className="size-10 text-buy"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
            <line x1="12" y1="22" x2="12" y2="12" />
            <polyline points="21 7 12 12 3 7" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-hidden
      className={cn("cursor-grab active:cursor-grabbing", className)}
    />
  );
}
