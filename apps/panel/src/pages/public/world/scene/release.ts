// Gives back what a scene holds on the graphics card: shapes, materials and the pictures in them.

import type { Material, Mesh, Object3D, Texture } from "three";

export function letGo(root: Object3D): void {
  root.traverse((x) => {
    const mesh = x as Partial<Mesh>;
    mesh.geometry?.dispose();
    for (const m of [mesh.material ?? []].flat() as Material[]) {
      for (const u of Object.values((m as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {})) {
        const t = u.value as Partial<Texture> | null;
        if (t?.isTexture) t.dispose?.();
      }
      m.dispose();
    }
  });
}
