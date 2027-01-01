import * as THREE from 'three';

export interface WheelDetailOptions {
  radius: number;
  width: number;
  spokeCount: number;
  rimRadius: number;
}

export function buildTreadBlocks(options: WheelDetailOptions): THREE.InstancedMesh {
  const { radius, width } = options;
  const segments = 48;
  const rows = 3;
  const geometry = new THREE.BoxGeometry(width * 0.22, radius * 0.038, radius * 0.068);
  const material = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.92 });
  const mesh = new THREE.InstancedMesh(geometry, material, segments * rows);
  const dummy = new THREE.Object3D();
  let index = 0;
  for (let segment = 0; segment < segments; segment++) {
    const angle = segment / segments * Math.PI * 2;
    for (let row = 0; row < rows; row++) {
      const lateral = (row - 1) * width * 0.27;
      dummy.position.set(lateral, Math.cos(angle) * (radius * 0.998), Math.sin(angle) * (radius * 0.998));
      dummy.rotation.set(angle, 0, 0);
      dummy.scale.set(1, row === 1 ? 1.2 : 0.82, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  mesh.castShadow = true;
  return mesh;
}

export function buildRimSpokes(radius: number, width: number, rimRadius: number, spokeCount: number, spokeWidth: number): THREE.InstancedMesh {
  const geometry = new THREE.BoxGeometry(width * 0.14, rimRadius * 0.88, spokeWidth);
  const material = new THREE.MeshStandardMaterial({ color: 0xb7c0c9, metalness: 0.91, roughness: 0.2 });
  const mesh = new THREE.InstancedMesh(geometry, material, spokeCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spokeCount; i++) {
    const angle = i / spokeCount * Math.PI * 2;
    dummy.position.set(width * 0.36, 0, 0);
    dummy.rotation.set(angle, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  mesh.castShadow = true;
  return mesh;
}

export function buildWheelLugNuts(radius: number, width: number, count = 5): THREE.InstancedMesh {
  const geometry = new THREE.CylinderGeometry(radius * 0.025, radius * 0.025, width * 0.035, 8);
  geometry.rotateZ(Math.PI * 0.5);
  const material = new THREE.MeshStandardMaterial({ color: 0xe2e5e9, metalness: 0.95, roughness: 0.16 });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = i / count * Math.PI * 2;
    dummy.position.set(width * 0.39, Math.cos(angle) * radius * 0.22, Math.sin(angle) * radius * 0.22);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  return mesh;
}

export function buildRotorDrillPattern(radius: number, width: number, holes = 28): THREE.InstancedMesh {
  const holeGeo = new THREE.CylinderGeometry(radius * 0.018, radius * 0.018, width * 0.012, 6);
  holeGeo.rotateZ(Math.PI * 0.5);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x292d32 });
  const mesh = new THREE.InstancedMesh(holeGeo, holeMat, holes);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < holes; i++) {
    const angle = i / holes * Math.PI * 2;
    dummy.position.set(width * 0.095, Math.cos(angle) * radius * 0.56, Math.sin(angle) * radius * 0.56);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  return mesh;
}
