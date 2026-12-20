/** Arquivos da maquete: .glb (Android, computador) e .usdz (iPhone/iPad, abre em RA sem internet). */
import type { Object3D } from "three";

export async function toGlb(root: Object3D): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const buf = (await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 2048 })) as ArrayBuffer;
  return new Blob([buf], { type: "model/gltf-binary" });
}

export async function toUsdz(root: Object3D): Promise<Blob> {
  const { USDZExporter } = await import("three/examples/jsm/exporters/USDZExporter.js");
  const bytes = await new USDZExporter().parseAsync(root, { maxTextureSize: 2048, quickLookCompatible: true });
  return new Blob([bytes as BlobPart], { type: "model/vnd.usdz+zip" });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** iPhone/iPad: abre o .usdz direto no Quick Look em realidade aumentada. */
export function canQuickLook(): boolean {
  const a = document.createElement("a");
  return a.relList?.supports?.("ar") ?? false;
}

export function openQuickLook(blob: Blob) {
  const a = document.createElement("a");
  a.rel = "ar";
  a.href = URL.createObjectURL(blob);
  // O Quick Look exige uma imagem dentro do link
  a.appendChild(document.createElement("img"));
  document.body.append(a);
  a.click();
  a.remove();
}

/** Nome de arquivo sem acento nem espaço. */
export function fileSafe(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "fazenda";
}
