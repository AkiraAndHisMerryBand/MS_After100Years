import "server-only";
import path from "node:path";
import { mkdir, writeFile, readFile } from "node:fs/promises";

// アセットの保存先を取得
function getAssetRootPath(): string {
  const rootPath = process.env.ASSET_ROOT_PATH;

  if (!rootPath || !path.isAbsolute(rootPath)) {
    throw new Error("アセットの保存先が正しく設定されていません");
  }

  return rootPath;
}

// 生物アセットを保存
export async function saveCreatureAsset(
  creatureId: string,
  fileName: string,
  fileData: Buffer
) {
  // 生物IDの形式を確認
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(creatureId)) {
    throw new Error("生物IDが正しくありません");
  }

  // 保存可能なファイル名を制限
  if (!["image.png", "model.glb"].includes(fileName)) {
    throw new Error("ファイル名が正しくありません");
  }

  const rootPath = getAssetRootPath();

  // 生物ごとのフォルダパス
  const creatureDir = path.join(rootPath, creatureId);

  // フォルダがなければ作成
  await mkdir(creatureDir, { recursive: true });

  // ファイルの保存先
  const filePath = path.join(creatureDir, fileName);

  // ファイルを書き込む
  await writeFile(filePath, fileData, { flag: "wx" });

  // DB登録に使用する情報を返す
  return {
    storage_path: `${creatureId}/${fileName}`,
    file_format: path.extname(fileName).slice(1),
    file_size: fileData.length,
  };
}

// 保存済みの生物アセットを読み込む
export async function readCreatureAsset(
  storagePath: string
): Promise<Buffer> {

  // 許可された相対パスの形式を確認
  const assetPathPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(image\.png|model\.glb)$/i;

  if (!assetPathPattern.test(storagePath)) {
    throw new Error("アセットのパスが正しくありません");
  }

  const rootPath = getAssetRootPath();

  const filePath = path.join(rootPath, storagePath);

  return await readFile(filePath);
}