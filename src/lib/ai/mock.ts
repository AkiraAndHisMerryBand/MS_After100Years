import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Environment } from "../types";
import type { GenerationProvider } from "./types";

const images: Record<Environment, string> = {
  land: "dog.png",
  ocean: "tuna.png",
  cave: "bat.png",
};

function makeGlb(): Buffer {
  // A small tetrahedron fixture, with no external resources.
  const positions = [0, 1, 0, -0.6, 0, -0.4, 0.6, 0, -0.4, 0, 0, 0.6];
  const indices = [0, 2, 1, 0, 3, 2, 0, 1, 3, 1, 2, 3];
  const bin = Buffer.alloc(72);
  positions.forEach((value, index) => bin.writeFloatLE(value, index * 4));
  indices.forEach((value, index) => bin.writeUInt16LE(value, 48 + index * 2));
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ doubleSided: true, extensions: { KHR_materials_unlit: {} },
      pbrMetallicRoughness: { baseColorFactor: [0.15, 0.65, 0.9, 1] } }],
    extensionsUsed: ["KHR_materials_unlit"],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 48, target: 34962 },
      { buffer: 0, byteOffset: 48, byteLength: 24, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3",
        min: [-0.6, 0, -0.4], max: [0.6, 1, 0.6] },
      { bufferView: 1, componentType: 5123, count: 12, type: "SCALAR" },
    ],
  }));
  const paddedJson = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(paddedJson);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + paddedJson.length + bin.length, 8);
  header.writeUInt32LE(paddedJson.length, 12);
  header.write("JSON", 16);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(bin.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, paddedJson, binaryHeader, bin]);
}

export const mockProvider: GenerationProvider = {
  async generateImage({ environment }) {
    const bytes = await readFile(path.join(process.cwd(), "public", "images", images[environment]));
    return { bytes, contentType: "image/png" };
  },
  async generateModel() {
    return { bytes: makeGlb(), contentType: "model/gltf-binary" };
  },
};
